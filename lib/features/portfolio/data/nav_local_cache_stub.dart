/// In-memory NAV cache used on platforms without `dart:io`.
class NavLocalCache {
  NavLocalCache();

  static final Map<String, dynamic> _quotes = <String, dynamic>{};
  static final Map<int, Map<String, dynamic>> _details =
      <int, Map<String, dynamic>>{};

  Future<Map<String, dynamic>> readQuotes() async =>
      Map<String, dynamic>.from(_quotes);

  Future<void> writeQuotes(Map<String, dynamic> quotes) async {
    _quotes
      ..clear()
      ..addAll(quotes);
  }

  Future<Map<String, dynamic>?> readDetails(int code) async {
    final details = _details[code];
    return details == null ? null : Map<String, dynamic>.from(details);
  }

  Future<void> writeDetails(int code, Map<String, dynamic> details) async {
    _details[code] = Map<String, dynamic>.from(details);
  }
}
