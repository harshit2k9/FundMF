/// One NAV history point (end-of-day AMFI NAV).
class NavPoint {
  const NavPoint({required this.date, required this.nav});

  factory NavPoint.fromJson(Map<String, dynamic> json) => NavPoint(
        date: DateTime.tryParse((json['date'] ?? '').toString()) ??
            DateTime.fromMillisecondsSinceEpoch(0),
        nav: _asDouble(json['nav']),
      );

  Map<String, dynamic> toJson() => <String, dynamic>{
        'date': date.toIso8601String(),
        'nav': nav,
      };

  final DateTime date;
  final double nav;
}

/// Trailing returns in percent (annualised CAGR for 1Y, 3Y and 5Y).
class SchemeReturns {
  const SchemeReturns({
    this.oneYear,
    this.threeYear,
    this.fiveYear,
    this.sinceInception,
  });

  factory SchemeReturns.fromJson(Map<String, dynamic> json) => SchemeReturns(
        oneYear: _asNullableDouble(json['oneYear']),
        threeYear: _asNullableDouble(json['threeYear']),
        fiveYear: _asNullableDouble(json['fiveYear']),
        sinceInception: _asNullableDouble(json['sinceInception']),
      );

  Map<String, dynamic> toJson() => <String, dynamic>{
        'oneYear': oneYear,
        'threeYear': threeYear,
        'fiveYear': fiveYear,
        'sinceInception': sinceInception,
      };

  final double? oneYear;
  final double? threeYear;
  final double? fiveYear;
  final double? sinceInception;
}

/// Full scheme details from `GET /api/schemes/:code`.
class SchemeDetails {
  const SchemeDetails({
    required this.schemeCode,
    required this.schemeName,
    required this.baseName,
    required this.fundHouse,
    required this.category,
    required this.schemeType,
    required this.plan,
    required this.option,
    required this.isinGrowth,
    required this.isinReinvest,
    required this.nav,
    required this.navDate,
    required this.history,
    required this.returns,
    required this.source,
  });

  factory SchemeDetails.fromJson(Map<String, dynamic> json) {
    final history = <NavPoint>[];
    final rawHistory = json['history'];
    if (rawHistory is List) {
      for (final item in rawHistory) {
        if (item is Map<String, dynamic>) history.add(NavPoint.fromJson(item));
      }
    }
    final rawReturns = json['returns'];
    return SchemeDetails(
      schemeCode: _asInt(json['schemeCode']),
      schemeName: (json['schemeName'] ?? '').toString(),
      baseName: (json['baseName'] ?? '').toString(),
      fundHouse: (json['fundHouse'] ?? '').toString(),
      category: (json['category'] ?? '').toString(),
      schemeType: (json['schemeType'] ?? '').toString(),
      plan: (json['plan'] ?? '').toString(),
      option: (json['option'] ?? '').toString(),
      isinGrowth: (json['isinGrowth'] ?? '').toString(),
      isinReinvest: (json['isinReinvest'] ?? '').toString(),
      nav: _asDouble(json['nav']),
      navDate: DateTime.tryParse((json['date'] ?? '').toString()),
      history: List<NavPoint>.unmodifiable(history),
      returns: rawReturns is Map<String, dynamic>
          ? SchemeReturns.fromJson(rawReturns)
          : const SchemeReturns(),
      source: (json['source'] ?? '').toString(),
    );
  }

  final int schemeCode;
  final String schemeName;
  final String baseName;
  final String fundHouse;
  final String category;
  final String schemeType;
  final String plan;
  final String option;
  final String isinGrowth;
  final String isinReinvest;
  final double nav;
  final DateTime? navDate;
  final List<NavPoint> history;
  final SchemeReturns returns;
  final String source;

  String get isin => isinGrowth.isNotEmpty ? isinGrowth : isinReinvest;

  Map<String, dynamic> toJson() => <String, dynamic>{
        'schemeCode': schemeCode,
        'schemeName': schemeName,
        'baseName': baseName,
        'fundHouse': fundHouse,
        'category': category,
        'schemeType': schemeType,
        'plan': plan,
        'option': option,
        'isinGrowth': isinGrowth,
        'isinReinvest': isinReinvest,
        'nav': nav,
        'date': navDate?.toIso8601String() ?? '',
        'history': history.map((point) => point.toJson()).toList(growable: false),
        'returns': returns.toJson(),
        'source': source,
      };
}

int _asInt(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  return int.tryParse((value ?? '').toString()) ?? 0;
}

double _asDouble(dynamic value) {
  if (value is num) return value.toDouble();
  return double.tryParse((value ?? '').toString().replaceAll(',', '')) ?? 0;
}

double? _asNullableDouble(dynamic value) {
  if (value == null) return null;
  if (value is num) return value.toDouble();
  return double.tryParse(value.toString().replaceAll(',', ''));
}
