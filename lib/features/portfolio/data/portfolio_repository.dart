import '../../transactions/data/transaction_repository.dart';
import '../../transactions/domain/transaction_model.dart';
import '../domain/nav_quote.dart';
import '../domain/portfolio_calculator.dart';
import '../domain/portfolio_summary.dart';
import 'nav_repository.dart';

/// Orchestrates the two data sources the P&L engine needs: CAMS transactions
/// from Firestore and live AMFI NAVs from the Fundmf backend.
class PortfolioRepository {
  PortfolioRepository({
    required TransactionRepository transactions,
    required NavRepository navs,
    PortfolioCalculator calculator = const PortfolioCalculator(),
  })  : _transactions = transactions,
        _navs = navs,
        _calculator = calculator;

  final TransactionRepository _transactions;
  final NavRepository _navs;
  final PortfolioCalculator _calculator;

  /// Used by the admin directory for clients who are not signed in.
  Future<PortfolioSummary> forPan(String pan) async {
    final transactions = await _transactions.fetchForPan(pan);
    return fromTransactions(transactions);
  }

  /// Used by the investor dashboard with an already-streamed transaction list.
  Future<PortfolioSummary> fromTransactions(
    List<FundTransaction> transactions,
  ) async {
    if (transactions.isEmpty) return PortfolioSummary.empty;

    // One lookup per holding. The stored code may be an RTA code or 0, so the
    // backend resolves the true AMFI code from the code and the scheme name.
    final holdings = <String, FundTransaction>{};
    for (final transaction in transactions) {
      holdings.putIfAbsent(
        PortfolioCalculator.schemeKeyOf(transaction),
        () => transaction,
      );
    }

    final lookups = holdings.entries
        .map(
          (entry) => SchemeLookup(
            key: entry.key,
            schemeCode: entry.value.schemeCode,
            schemeName: entry.value.schemeName,
          ),
        )
        .toList(growable: false);

    final Map<String, NavQuote> navByKey = await _navs.resolveHoldings(lookups);

    return _calculator.calculate(
      transactions: transactions,
      navByKey: navByKey,
    );
  }
}
