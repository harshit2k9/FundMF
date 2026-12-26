import '../../transactions/data/transaction_repository.dart';
import '../../transactions/domain/transaction_model.dart';
import '../domain/nav_quote.dart';
import '../domain/portfolio_calculator.dart';
import '../domain/portfolio_summary.dart';
import 'nav_repository.dart';

/// Orchestrates the two data sources the P&L engine needs: CAMS transactions
/// from Firestore and live NAVs from MFAPI.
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

    final codes = <int>{
      for (final transaction in transactions)
        if (transaction.schemeCode > 0) transaction.schemeCode,
    };
    final quotes = await _navs.latestNavBatch(codes);

    // Resolve by holding key. A positive code is not proof that it is an AMFI
    // code: older CAMS imports sometimes persisted RTA codes, and a valid
    // MFAPI response can still belong to an unrelated scheme. Verify the
    // returned scheme identity before using it, then fall back to name search.
    final holdings = <String, FundTransaction>{};
    for (final transaction in transactions) {
      holdings.putIfAbsent(PortfolioCalculator.schemeKeyOf(transaction), () => transaction);
    }

    final resolved = await Future.wait(
      holdings.entries.map((entry) async {
        final transaction = entry.value;
        final codeQuote = transaction.schemeCode > 0
            ? quotes[transaction.schemeCode]
            : null;
        if (codeQuote != null &&
            _navs.matchesSchemeName(transaction.schemeName, codeQuote)) {
          return MapEntry<String, NavQuote?>(entry.key, codeQuote);
        }

        final nameQuote = transaction.schemeName.trim().isEmpty
            ? null
            : await _navs.latestNavForName(transaction.schemeName);
        if (nameQuote != null &&
            _navs.matchesSchemeName(transaction.schemeName, nameQuote)) {
          return MapEntry<String, NavQuote?>(entry.key, nameQuote);
        }
        return MapEntry<String, NavQuote?>(entry.key, null);
      }),
    );

    final navByKey = <String, NavQuote>{
      for (final entry in resolved)
        if (entry.value != null) entry.key: entry.value!,
    };

    return _calculator.calculate(
      transactions: transactions,
      navByKey: navByKey,
    );
  }
}
