import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:intl/intl.dart';

import '../../../core/constants/app_constants.dart';
import '../domain/nav_quote.dart';

/// Fetches the latest NAV for an AMFI scheme code from api.mfapi.in.
///
/// MFAPI publishes one JSON document per scheme whose `data` array is ordered
/// newest-first. Quotes are cached for [AppConstants.navCacheTtl] and identical
/// concurrent requests share a single HTTP call — the dashboard rebuilds on
/// every transaction snapshot, so this matters.
class NavRepository {
  NavRepository({
    http.Client? client,
    Duration cacheTtl = AppConstants.navCacheTtl,
  })  : _client = client ?? http.Client(),
        _cacheTtl = cacheTtl;

  final http.Client _client;
  final Duration _cacheTtl;
  final Map<int, _CachedNav> _cache = <int, _CachedNav>{};
  final Map<int, Future<NavQuote?>> _inFlight = <int, Future<NavQuote?>>{};
  final Map<String, _CachedNav> _nameCache = <String, _CachedNav>{};
  final Map<String, Future<int?>> _codeLookups = <String, Future<int?>>{};

  static final DateFormat _mfApiDate = DateFormat('dd-MM-yyyy');
  static Future<dynamic>? _catalogueFuture;

  /// Words that describe the plan rather than the fund, so they are ignored
  /// when matching a CAMS scheme name against MFAPI results.
  static const Set<String> _stopWords = <String>{
    'fund',
    'plan',
    'scheme',
    'option',
    'mutual',
    'regular',
    'direct',
    'growth',
    'idcw',
    'dividend',
    'payout',
    'reinvestment',
    'the',
    'and',
    'of',
    'to',
    'formerly',
    'known',
    'as',
  };

  static final RegExp _wordSplit = RegExp(r'[^a-z0-9]+');

  /// Checks that a numeric-code response is actually the requested scheme.
  /// AMFI codes and CAMS/RTA codes are not interchangeable; accepting a valid
  /// response for the wrong scheme produces plausible but incorrect P&L.
  bool matchesSchemeName(String expectedName, NavQuote quote) {
    final expected = expectedName.toLowerCase();
    final actual = quote.schemeName.toLowerCase();
    final target = _tokens(expectedName).toSet();
    final candidate = _tokens(quote.schemeName).toSet();
    final overlap = target.intersection(candidate).length;
    if (overlap < 2) return false;

    if (expected.contains('direct') && actual.contains('regular')) return false;
    if ((expected.contains('regular') || !expected.contains('direct')) &&
        actual.contains('direct')) return false;
    if ((expected.contains('growth') || !expected.contains('idcw')) &&
        (actual.contains('idcw') || actual.contains('dividend'))) {
      return false;
    }
    if ((expected.contains('idcw') || expected.contains('dividend')) &&
        actual.contains('growth')) {
      return false;
    }
    return true;
  }

  /// Returns the latest quote, or null when the scheme is unknown/offline.
  Future<NavQuote?> latestNav(int schemeCode) async {
    if (schemeCode <= 0) return null;

    final cached = _cache[schemeCode];
    if (cached != null &&
        DateTime.now().difference(cached.fetchedAt) < _cacheTtl) {
      return cached.quote;
    }

    final pending = _inFlight[schemeCode];
    if (pending != null) return pending;

    final future = _fetch(schemeCode);
    _inFlight[schemeCode] = future;
    try {
      return await future;
    } finally {
      _inFlight.remove(schemeCode);
    }
  }

  /// Fetches many schemes in small parallel chunks so a large portfolio does
  /// not open dozens of sockets at once.
  Future<Map<int, NavQuote>> latestNavBatch(
    Iterable<int> schemeCodes, {
    int chunkSize = 6,
  }) async {
    final unique = schemeCodes.where((code) => code > 0).toSet().toList()
      ..sort();
    final result = <int, NavQuote>{};

    for (var start = 0; start < unique.length; start += chunkSize) {
      final end = (start + chunkSize).clamp(0, unique.length);
      final chunk = unique.sublist(start, end);
      final quotes = await Future.wait(
        chunk.map((code) => latestNav(code)),
      );
      for (var i = 0; i < chunk.length; i++) {
        final quote = quotes[i];
        if (quote != null) result[chunk[i]] = quote;
      }
    }

    return result;
  }

  /// Latest NAV for a scheme that has no AMFI code in the statement.
  ///
  /// The CAMS R9/R10 feed only carries the RTA scheme code, so the AMFI code
  /// is resolved from the scheme name first. Successful matches are cached
  /// like any other quote; misses back off for [_cacheTtl].
  Future<NavQuote?> latestNavForName(String schemeName) async {
    final key = _nameKey(schemeName);
    if (key.isEmpty) return null;

    final cached = _nameCache[key];
    if (cached != null &&
        DateTime.now().difference(cached.fetchedAt) < _cacheTtl) {
      return cached.quote;
    }

    final code = await _resolveSchemeCode(key, schemeName);
    if (code == null) return null;

    final quote = await latestNav(code);
    if (quote == null) return null;
    _nameCache[key] = _CachedNav(quote);
    return quote;
  }

  String _nameKey(String schemeName) => schemeName.trim().toLowerCase();

  Future<int?> _resolveSchemeCode(String key, String schemeName) async {
    final pending = _codeLookups[key];
    if (pending != null) return pending;

    final future = _searchSchemeCode(schemeName);
    _codeLookups[key] = future;
    final code = await future;
    // Do not cache a transient failure (offline) for the whole session.
    if (code == null) _codeLookups.remove(key);
    return code;
  }

  Future<int?> _searchSchemeCode(String schemeName) async {
    // Load the complete MFAPI catalogue once per repository instance. Its
    // /search endpoint is only a small substring result set and misses many
    // abbreviated CAMS names which are present in the full catalogue.
    try {
      _catalogueFuture ??= _client
          .get(Uri.parse(AppConstants.mfApiBaseUrl))
          .timeout(const Duration(seconds: 30))
          .then((response) {
            if (response.statusCode != 200) {
              throw Exception('MFAPI catalogue unavailable');
            }
            return jsonDecode(response.body);
          });
      final catalogue = await _catalogueFuture!;
      final code = _bestMatch(schemeName, catalogue);
      if (code != null) return code;
    } catch (_) {
      _catalogueFuture = null;
      // Fall through to the smaller search endpoint.
    }

    final tokens = _tokens(schemeName);
    if (tokens.isEmpty) return null;
    for (final query in <String>{
      tokens.take(8).join(' '),
      tokens.take(5).join(' '),
    }.where((query) => query.isNotEmpty)) {
      final uri = Uri.parse('${AppConstants.mfApiBaseUrl}/search')
          .replace(queryParameters: <String, String>{'q': query});
      try {
        final response = await _client
            .get(uri)
            .timeout(const Duration(seconds: 12));
        if (response.statusCode != 200) continue;
        final code = _bestMatch(schemeName, jsonDecode(response.body));
        if (code != null) return code;
      } catch (_) {
        // The next portfolio refresh retries the request.
      }
    }
    return null;
  }

  /// Picks the closest regular-plan growth scheme from the search results.
  int? _bestMatch(String schemeName, dynamic body) {
    if (body is! List) return null;

    final target = _tokens(schemeName).toSet();
    if (target.isEmpty) return null;

    final lower = schemeName.toLowerCase();
    final wantRegular = lower.contains('regular') || !lower.contains('direct');
    final wantGrowth = lower.contains('growth') || !lower.contains('idcw');

    int? bestCode;
    var bestScore = 0;
    var bestOverlap = 0;

    for (final item in body) {
      if (item is! Map) continue;
      final code = item['schemeCode'];
      final name = item['schemeName'];
      if (code is! int || name is! String) continue;

      final candidateTokens = _tokens(name).toSet();
      final overlap = target.intersection(candidateTokens).length;
      if (overlap < 2) continue;

      final candidate = name.toLowerCase();
      // Never cross Direct/Regular or Growth/IDCW variants.
      if (lower.contains('direct') && !candidate.contains('direct')) continue;
      if (!lower.contains('direct') && candidate.contains('direct')) continue;
      if (wantGrowth &&
          RegExp(r'idcw|dividend|payout|reinvestment').hasMatch(candidate)) {
        continue;
      }
      if (!wantGrowth && candidate.contains('growth')) continue;
      var score = overlap * 10;
      if (wantRegular && candidate.contains('regular')) score += 6;
      if (!wantRegular && candidate.contains('direct')) score += 6;
      if (wantRegular && candidate.contains('direct')) score -= 8;
      if (wantGrowth && candidate.contains('growth')) score += 6;
      // Prefer the exact scheme over a longer look-alike (e.g. an "Omni FOF"
      // variant of the same fund house).
      score -= (candidateTokens.length - overlap).clamp(0, 5).toInt() * 2;
      if (!wantGrowth &&
          (candidate.contains('idcw') || candidate.contains('dividend'))) {
        score += 4;
      }

      if (score > bestScore || (score == bestScore && overlap > bestOverlap)) {
        bestScore = score;
        bestOverlap = overlap;
        bestCode = code;
      }
    }

    // One shared word (usually the fund house) is not enough to trust.
    return bestOverlap >= 2 ? bestCode : null;
  }

  /// Significant, de-duplicated words of a scheme name, in order.
  List<String> _tokens(String name) {
    var cleaned = name.toLowerCase();
    final formerly = cleaned.indexOf('(formerly');
    if (formerly > 0) cleaned = cleaned.substring(0, formerly);

    final seen = <String>{};
    final tokens = <String>[];
    for (final word in cleaned.split(_wordSplit)) {
      if (word.length < 2 || _stopWords.contains(word)) continue;
      if (seen.add(word)) tokens.add(word);
    }
    return tokens;
  }

  Future<NavQuote?> _fetch(int schemeCode) async {
    // Official AMFI daily NAV snapshot through FundMF's cached backend proxy.
    // This is independent of CAMS transaction ingestion and needs no API key.
    try {
      final uri = Uri.parse('${AppConstants.apiBaseUrl}/api/nav/latest')
          .replace(queryParameters: <String, String>{
        'codes': schemeCode.toString(),
      });
      final response = await _client
          .get(uri, headers: const {'Accept': 'application/json'})
          .timeout(const Duration(seconds: 25));
      if (response.statusCode == 200) {
        final body = jsonDecode(response.body);
        final quotes = body is Map ? body['quotes'] : null;
        if (quotes is List) {
          for (final item in quotes) {
            if (item is! Map || item['schemeCode'] != schemeCode) continue;
            final nav = double.tryParse((item['nav'] ?? '').toString());
            final date = DateTime.tryParse((item['date'] ?? '').toString());
            if (nav == null || nav <= 0 || date == null) continue;
            final quote = NavQuote(
              schemeCode: schemeCode,
              schemeName: (item['schemeName'] ?? '').toString(),
              fundHouse: '',
              nav: nav,
              date: date,
            );
            _cache[schemeCode] = _CachedNav(quote);
            return quote;
          }
        }
      }
    } catch (_) {
      // AMFI proxy unavailable: use MFAPI as a free fallback.
    }

    try {
      final response = await _client
          .get(Uri.parse('${AppConstants.mfApiBaseUrl}/$schemeCode'))
          .timeout(const Duration(seconds: 12));
      if (response.statusCode != 200) return null;

      final body = jsonDecode(response.body);
      if (body is! Map<String, dynamic>) return null;
      final meta = body['meta'];
      final data = body['data'];
      if (data is! List || data.isEmpty) return null;
      final latest = data.first;
      if (latest is! Map) return null;

      final navText = (latest['nav'] ?? '').toString().replaceAll(',', '').trim();
      final nav = double.tryParse(navText);
      final date = _mfApiDate.tryParse((latest['date'] ?? '').toString().trim());
      if (nav == null || nav <= 0 || date == null) return null;

      final metaMap = meta is Map ? meta : const <String, dynamic>{};
      final quote = NavQuote(
        schemeCode: schemeCode,
        schemeName: (metaMap['scheme_name'] ?? '').toString(),
        fundHouse: (metaMap['fund_house'] ?? '').toString(),
        nav: nav,
        date: date,
      );
      _cache[schemeCode] = _CachedNav(quote);
      return quote;
    } catch (_) {
      return null;
    }
  }

  void dispose() => _client.close();
}

class _CachedNav {
  _CachedNav(this.quote) : fetchedAt = DateTime.now();

  final NavQuote quote;
  final DateTime fetchedAt;
}
