/// One scheme currently held by an investor, with everything the holdings card
/// and the allocation chart need.
class SchemeHolding {
  const SchemeHolding({
    required this.schemeCode,
    this.amfiCode = 0,
    required this.schemeName,
    this.fundHouse = '',
    this.category = '',
    this.schemeType = '',
    this.plan = '',
    this.option = '',
    this.isin = '',
    required this.folios,
    required this.units,
    required this.investedAmount,
    required this.averageNav,
    required this.currentNav,
    required this.currentValue,
    required this.pnl,
    required this.pnlPercent,
    required this.allocationPercent,
    this.cagrPercent = 0,
    required this.navAvailable,
    this.navDate,
  });

  /// Scheme code stored on the transaction (may be an RTA code or 0).
  final int schemeCode;

  /// AMFI scheme code resolved by the backend; 0 when no match was found.
  final int amfiCode;
  final String schemeName;
  final String fundHouse;
  final String category;
  final String schemeType;
  final String plan;
  final String option;
  final String isin;
  final List<String> folios;

  /// Net active units (purchases + switches in − redemptions − switches out).
  final double units;

  /// Remaining cost basis after deducting redeemed principal (average-cost).
  final double investedAmount;
  final double averageNav;
  final double currentNav;
  final double currentValue;
  final double pnl;
  final double pnlPercent;
  final double allocationPercent;
  final double cagrPercent;

  /// False when the NAV service had no quote — the app then falls back to
  /// average NAV so the portfolio still renders instead of failing the whole
  /// screen.
  final bool navAvailable;
  final DateTime? navDate;

  String get folioLabel => folios.isEmpty ? '—' : folios.join(', ');

  String get shortName {
    if (schemeName.length <= 36) return schemeName;
    return '${schemeName.substring(0, 33)}…';
  }

  SchemeHolding copyWith({double? allocationPercent, double? cagrPercent}) {
    return SchemeHolding(
      schemeCode: schemeCode,
      amfiCode: amfiCode,
      schemeName: schemeName,
      fundHouse: fundHouse,
      category: category,
      schemeType: schemeType,
      plan: plan,
      option: option,
      isin: isin,
      folios: folios,
      units: units,
      investedAmount: investedAmount,
      averageNav: averageNav,
      currentNav: currentNav,
      currentValue: currentValue,
      pnl: pnl,
      pnlPercent: pnlPercent,
      allocationPercent: allocationPercent ?? this.allocationPercent,
      cagrPercent: cagrPercent ?? this.cagrPercent,
      navAvailable: navAvailable,
      navDate: navDate,
    );
  }
}
