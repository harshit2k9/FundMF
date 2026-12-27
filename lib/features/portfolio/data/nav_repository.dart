import 'dart:convert';

import 'package:http/http.dart' as http;

import '../../../core/constants/app_constants.dart';
import '../domain/nav_quote.dart';
import '../domain/scheme_details.dart';
import 'nav_local_cache.dart';

/// One holding sent to the backend for NAV resolution.
class SchemeLookup {
  const SchemeLookup({
    required this.key,
    required this.schemeCode,
    required this.schemeName,
  });

  /// Key used by the portfolio calculator to join quotes to holdings.
  final String key;

  /// Scheme code stored on the transaction (may be an RTA code or 0).
  final int schemeCode;
  final String schemeName;
}

/// NAV and scheme details from the Fundmf backend.
///
/// The backend reads the official AMFI NAV file, converts CAMS/RTA scheme codes
/// to AMFI codes (by code when it is valid, else by scheme name) and returns
/// the AMFI NAV, scheme name and details:
///
///   POST /api/schemes/resolve   holdings: [{ code, name }]
///   GET  /api/schemes/:code     details + NAV history + returns
///
/// Quotes are cached for [AppConstants.navCacheTtl]. When the backend is
/// unreachable the last synced NAV is kept: first the in-memory cache, then the
/// copy saved on this device while the backend was live. The next successful
/// refresh replaces the saved copy.
class NavRepository {
  NavRepository({
    http.Client? client,
    Duration cacheTtl = AppConstants.navCacheTtl,
    NavLocalCache? localCache,
  })  : _client = client ?? http.Client(),
        _cacheTtl = cacheTtl,
        _localCache = localCache ?? NavLocalCache();

  final http.Client _client;
  final Duration _cacheTtl;
  final NavLocalCache _localCache;
  final Map<String, _CachedNav> _cache = <String, _CachedNav>{};
  final Map<int, _CachedDetails> _detailsCache = <int, _CachedDetails>{};

  static const int _chunkSize = 100;
  static const Duration _requestTimeout = Duration(seconds: 25);
  /// After a backend failure, use the saved NAVs before retrying.
  static const Duration _backendCooldown = Duration(seconds: 30);
  static const int _maxStoredQuotes = 800;

  DateTime? _backendDownUntil;
  Map<String, NavQuote>? _storedQuotes;

  static String _itemKey(int code, String name) =>
      '${code > 0 ? code : 0}|${name.trim().toLowerCase()}';

  /// Resolves each holding to its AMFI scheme and latest NAV. The result is
  /// keyed by [SchemeLookup.key]; unresolved holdings are left out unless a
  /// previous NAV was saved for them.
  Future<Map<String, NavQuote>> resolveHoldings(List<SchemeLookup> holdings) async {
    final result = <String, NavQuote>{};
    if (holdings.isEmpty) return result;

    final now = DateTime.now();
    final pending = <_PendingResolution>[];
    for (final holding in holdings) {
      final cacheKey = _itemKey(holding.schemeCode, holding.schemeName);
      final cached = _cache[cacheKey];
      if (cached != null && now.difference(cached.fetchedAt) < _cacheTtl) {
        if (cached.quote != null) result[holding.key] = cached.quote!;
        continue;
      }
      pending.add(_PendingResolution(holding: holding, cacheKey: cacheKey));
    }
    if (pending.isEmpty) return result;

    // Identical lookups within one call are sent once.
    final unique = <String, SchemeLookup>{};
    for (final item in pending) {
      unique.putIfAbsent(item.cacheKey, () => item.holding);
    }
    final entries = unique.entries.toList(growable: false);

    final fresh = <String, NavQuote>{};
    for (var start = 0; start < entries.length; start += _chunkSize) {
      final end = (start + _chunkSize).clamp(0, entries.length).toInt();
      final chunk = entries.sublist(start, end);
      final quotes = await _resolveChunk(
        chunk.map((entry) => entry.value).toList(growable: false),
      );
      for (var i = 0; i < chunk.length; i++) {
        final quote = quotes[i];
        // A failed or unmatched item keeps the previous cached quote.
        if (quote != null) {
          _cache[chunk[i].key] = _CachedNav(quote);
          fresh[chunk[i].key] = quote;
        }
      }
    }
    if (fresh.isNotEmpty) await _rememberQuotes(fresh);

    for (final item in pending) {
      final quote = _cache[item.cacheKey]?.quote;
      if (quote != null) result[item.holding.key] = quote;
    }

    // Backend asleep or unreachable: keep the last synced NAV saved on this
    // device while the backend was live. An old fetchedAt makes the next call
    // ask the backend again as soon as it is back.
    final missing = pending
        .where((item) => !result.containsKey(item.holding.key))
        .toList(growable: false);
    if (missing.isNotEmpty) {
      final stored = await _loadStoredQuotes();
      for (final item in missing) {
        final quote = stored[item.cacheKey];
        if (quote != null) {
          _cache[item.cacheKey] = _CachedNav(
            quote,
            fetchedAt: DateTime.fromMillisecondsSinceEpoch(0),
          );
          result[item.holding.key] = quote;
        }
      }
    }
    return result;
  }

  Future<List<NavQuote?>> _resolveChunk(List<SchemeLookup> chunk) async {
    final result = List<NavQuote?>.filled(chunk.length, null);
    final downUntil = _backendDownUntil;
    if (downUntil != null && DateTime.now().isBefore(downUntil)) return result;
    try {
      final response = await _client
          .post(
            Uri.parse('${AppConstants.apiBaseUrl}${AppConstants.schemeResolvePath}'),
            headers: const <String, String>{
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
            body: jsonEncode(<String, dynamic>{
              'holdings': chunk
                  .map(
                    (item) => <String, dynamic>{
                      'code': item.schemeCode > 0 ? item.schemeCode : 0,
                      'name': item.schemeName,
                    },
                  )
                  .toList(growable: false),
            }),
          )
          .timeout(_requestTimeout);
      if (response.statusCode != 200) {
        if (response.statusCode >= 500 || response.statusCode == 429) {
          _backendDownUntil = DateTime.now().add(_backendCooldown);
        }
        return result;
      }

      final body = jsonDecode(response.body);
      final resolved = body is Map ? body['resolved'] : null;
      if (resolved is! List) return result;

      for (var position = 0; position < resolved.length; position++) {
        final item = resolved[position];
        if (item is! Map<String, dynamic>) continue;
        final rawIndex = item['index'];
        final index = rawIndex is int && rawIndex >= 0 && rawIndex < chunk.length
            ? rawIndex
            : position;
        if (index < 0 || index >= chunk.length) continue;
        final quote = _quoteFromJson(item);
        if (quote != null) result[index] = quote;
      }
    } catch (_) {
      // Offline or backend asleep: the caller falls back to the saved NAV.
      _backendDownUntil = DateTime.now().add(_backendCooldown);
    }
    return result;
  }

  NavQuote? _quoteFromJson(Map<String, dynamic> item) {
    final rawCode = item['schemeCode'];
    final code = rawCode is int
        ? rawCode
        : (rawCode is num ? rawCode.toInt() : int.tryParse('${rawCode ?? ''}') ?? 0);
    final rawNav = item['nav'];
    final nav = rawNav is num ? rawNav.toDouble() : double.tryParse('${rawNav ?? ''}');
    final date = DateTime.tryParse((item['date'] ?? '').toString());
    if (code <= 0 || nav == null || nav <= 0 || date == null) return null;

    final isinGrowth = (item['isinGrowth'] ?? '').toString();
    final isinReinvest = (item['isinReinvest'] ?? '').toString();
    return NavQuote(
      schemeCode: code,
      schemeName: (item['schemeName'] ?? '').toString(),
      fundHouse: (item['fundHouse'] ?? '').toString(),
      category: (item['category'] ?? '').toString(),
      schemeType: (item['schemeType'] ?? '').toString(),
      plan: (item['plan'] ?? '').toString(),
      option: (item['option'] ?? '').toString(),
      isin: isinGrowth.isNotEmpty ? isinGrowth : isinReinvest,
      nav: nav,
      date: date,
    );
  }

  Map<String, dynamic> _quoteToJson(NavQuote quote) => <String, dynamic>{
        'schemeCode': quote.schemeCode,
        'schemeName': quote.schemeName,
        'fundHouse': quote.fundHouse,
        'category': quote.category,
        'schemeType': quote.schemeType,
        'plan': quote.plan,
        'option': quote.option,
        'isinGrowth': quote.isin,
        'isinReinvest': '',
        'nav': quote.nav,
        'date': quote.date.toIso8601String(),
      };

  Future<Map<String, NavQuote>> _loadStoredQuotes() async {
    final cached = _storedQuotes;
    if (cached != null) return cached;
    final loaded = <String, NavQuote>{};
    try {
      final raw = await _localCache.readQuotes();
      raw.forEach((key, value) {
        if (value is Map) {
          final quote = _quoteFromJson(Map<String, dynamic>.from(value));
          if (quote != null) loaded[key] = quote;
        }
      });
    } catch (_) {
      // No readable cache: start empty.
    }
    _storedQuotes = loaded;
    return loaded;
  }

  Future<void> _rememberQuotes(Map<String, NavQuote> fresh) async {
    final stored = await _loadStoredQuotes();
    stored.addAll(fresh);
    if (stored.length > _maxStoredQuotes) {
      final keys = stored.keys.toList(growable: false);
      for (final key in keys.take(stored.length - _maxStoredQuotes)) {
        stored.remove(key);
      }
    }
    await _localCache.writeQuotes(
      stored.map((key, quote) => MapEntry(key, _quoteToJson(quote))),
    );
  }

  /// Scheme details, NAV history and returns for one AMFI scheme code.
  Future<SchemeDetails?> schemeDetails(int amfiCode) async {
    if (amfiCode <= 0) return null;

    final cached = _detailsCache[amfiCode];
    if (cached != null && DateTime.now().difference(cached.fetchedAt) < _cacheTtl) {
      return cached.details;
    }

    try {
      final response = await _client
          .get(
            Uri.parse(
              '${AppConstants.apiBaseUrl}${AppConstants.schemeDetailsPath(amfiCode)}',
            ),
            headers: const <String, String>{'Accept': 'application/json'},
          )
          .timeout(_requestTimeout);
      if (response.statusCode == 200) {
        final body = jsonDecode(response.body);
        final scheme = body is Map ? body['scheme'] : null;
        if (scheme is Map<String, dynamic>) {
          final details = SchemeDetails.fromJson(scheme);
          _detailsCache[amfiCode] = _CachedDetails(details);
          await _localCache.writeDetails(amfiCode, details.toJson());
          return details;
        }
      }
    } catch (_) {
      // Backend asleep or offline: keep the saved details below.
    }

    // Keep the previous details instead of losing them while the backend is down.
    if (cached != null) return cached.details;

    try {
      final data = await _localCache.readDetails(amfiCode);
      if (data != null) {
        final details = SchemeDetails.fromJson(data);
        if (details.schemeCode > 0) {
          _detailsCache[amfiCode] = _CachedDetails(
            details,
            fetchedAt: DateTime.fromMillisecondsSinceEpoch(0),
          );
          return details;
        }
      }
    } catch (_) {
      // Unreadable saved details: treat as unavailable.
    }
    return null;
  }

  void dispose() => _client.close();
}

class _PendingResolution {
  const _PendingResolution({required this.holding, required this.cacheKey});

  final SchemeLookup holding;
  final String cacheKey;
}

class _CachedNav {
  _CachedNav(this.quote, {DateTime? fetchedAt})
      : fetchedAt = fetchedAt ?? DateTime.now();

  final NavQuote? quote;
  final DateTime fetchedAt;
}

class _CachedDetails {
  _CachedDetails(this.details, {DateTime? fetchedAt})
      : fetchedAt = fetchedAt ?? DateTime.now();

  final SchemeDetails details;
  final DateTime fetchedAt;
}
