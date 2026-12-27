import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

/// File-backed NAV cache in the app's private support directory.
///
/// One small JSON file holds the last synced quotes (`quotes`) and the scheme
/// details (`scheme_<code>`). Read and write errors never break valuation.
class NavLocalCache {
  NavLocalCache();

  static const String _fileName = 'nav_cache.json';

  Future<File> _file() async {
    final directory = await getApplicationSupportDirectory();
    if (!await directory.exists()) {
      await directory.create(recursive: true);
    }
    return File('${directory.path}/$_fileName');
  }

  Future<Map<String, dynamic>> _readAll() async {
    try {
      final file = await _file();
      if (!await file.exists()) return <String, dynamic>{};
      final decoded = jsonDecode(await file.readAsString());
      if (decoded is Map<String, dynamic>) return decoded;
      if (decoded is Map) return Map<String, dynamic>.from(decoded);
      return <String, dynamic>{};
    } catch (_) {
      return <String, dynamic>{};
    }
  }

  Future<void> _writeAll(Map<String, dynamic> data) async {
    try {
      final file = await _file();
      await file.writeAsString(jsonEncode(data), flush: true);
    } catch (_) {
      // A full or read-only disk must not break portfolio valuation.
    }
  }

  Future<Map<String, dynamic>> readQuotes() async {
    final all = await _readAll();
    final quotes = all['quotes'];
    if (quotes is Map<String, dynamic>) return quotes;
    if (quotes is Map) return Map<String, dynamic>.from(quotes);
    return <String, dynamic>{};
  }

  Future<void> writeQuotes(Map<String, dynamic> quotes) async {
    final all = await _readAll();
    all['quotes'] = quotes;
    await _writeAll(all);
  }

  Future<Map<String, dynamic>?> readDetails(int code) async {
    final all = await _readAll();
    final details = all['scheme_$code'];
    if (details is Map<String, dynamic>) return details;
    if (details is Map) return Map<String, dynamic>.from(details);
    return null;
  }

  Future<void> writeDetails(int code, Map<String, dynamic> details) async {
    final all = await _readAll();
    all['scheme_$code'] = details;
    await _writeAll(all);
  }
}
