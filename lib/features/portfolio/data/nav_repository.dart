import 'dart:convert';

import 'package:http/http.dart' as http;

import '../../../core/constants/app_constants.dart';
import '../domain/nav_quote.dart';
import '../domain/scheme_details.dart';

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
/// unreachable the portfolio still renders with the average-cost estimate.
class NavRepository {
  NavRepository({
    http.Client? client,
    Duration cacheTtl = AppConstants.navCacheTtl,
  })  : _client = client ?? http.Client(),
        _cacheTtl = cacheTtl;

  final http.Client _client;
  final Duration _cacheTtl;
  final Map<String, _CachedNav> _cache = <String, _CachedNav>{};
  final Map<int, _CachedDetails> _detailsCache = <int, _CachedDetails>{};

  static const int _chunkSize = 100;
  static const Duration _requestTimeout = Duration(seconds: 25);

  static String _itemKey(int code, String name) =>
      '${code > 0 ? code : 0}|${name.trim().toLowerCase()}';

  /// Resolves each holding to its AMFI scheme and latest NAV. The result is
  /// keyed by [SchemeLookup.key]; unresolved holdings are left out.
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

    for (var start = 0; start < entries.length; start += _chunkSize) {
      final end = (start + _chunkSize).clamp(0, entries.length).toInt();
      final chunk = entries.sublist(start, end);
      final quotes = await _resolveChunk(
        chunk.map((entry) => entry.value).toList(growable: false),
      );
      for (var i = 0; i < chunk.length; i++) {
        final quote = quotes[i];
        if (quote != null) {
          _cache[chunk[i].key] = _CachedNav(quote);
        } else {
          _cache.remove(chunk[i].key);
        }
      }
    }

    for (final item in pending) {
      final quote = _cache[item.cacheKey]?.quote;
      if (quote != null) result[item.holding.key] = quote;
    }
    return result;
  }

  Future<List<NavQuote?>> _resolveChunk(List<SchemeLookup> chunk) async {
    final result = List<NavQuote?>.filled(chunk.length, null);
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
      if (response.statusCode != 200) return result;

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
      // Offline or backend asleep: the portfolio falls back to average cost.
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
      if (response.statusCode != 200) return null;

      final body = jsonDecode(response.body);
      final scheme = body is Map ? body['scheme'] : null;
      if (scheme is! Map<String, dynamic>) return null;

      final details = SchemeDetails.fromJson(scheme);
      _detailsCache[amfiCode] = _CachedDetails(details);
      return details;
    } catch (_) {
      return null;
    }
  }

  void dispose() => _client.close();
}

class _PendingResolution {
  const _PendingResolution({required this.holding, required this.cacheKey});

  final SchemeLookup holding;
  final String cacheKey;
}

class _CachedNav {
  _CachedNav(this.quote) : fetchedAt = DateTime.now();

  final NavQuote? quote;
  final DateTime fetchedAt;
}

class _CachedDetails {
  _CachedDetails(this.details) : fetchedAt = DateTime.now();

  final SchemeDetails details;
  final DateTime fetchedAt;
}
