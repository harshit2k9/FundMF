/// Latest official AMFI NAV for a scheme, resolved to its AMFI scheme code by
/// the Fundmf backend (`POST /api/schemes/resolve`).
class NavQuote {
  const NavQuote({
    required this.schemeCode,
    required this.schemeName,
    required this.fundHouse,
    required this.nav,
    required this.date,
    this.category = '',
    this.schemeType = '',
    this.plan = '',
    this.option = '',
    this.isin = '',
  });

  /// AMFI scheme code (converted from an RTA/CAMS code when required).
  final int schemeCode;
  final String schemeName;
  final String fundHouse;
  final String category;
  final String schemeType;
  final String plan;
  final String option;
  final String isin;
  final double nav;
  final DateTime date;
}
