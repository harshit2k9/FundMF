import type {
  FundTransaction,
  PortfolioSummary,
  SchemeHolding,
} from './types';

/**
 * Read-only aggregates derived from the transaction ledger, ported from the
 * Flutter `PortfolioAnalytics` so both clients show the same figures.
 */

export interface MonthlyFlow {
  /** First day of the month, local time. */
  month: Date;
  /** `yyyy-mm`. */
  key: string;
  invested: number;
  redeemed: number;
  transactions: number;
  net: number;
}

export interface YearFlow {
  year: number;
  invested: number;
  redeemed: number;
  transactions: number;
  net: number;
}

export interface PortfolioAnalytics {
  /** Oldest to newest, one entry per calendar month, gaps filled with zeroes. */
  monthly: MonthlyFlow[];
  /** Newest to oldest. */
  yearly: YearFlow[];
  sipCount: number;
  folioCount: number;
  transactionCount: number;
  totalInvestedOverTime: number;
  totalRedeemed: number;
  averageMonthlyInvestment: number;
  activeMonths: number;
  firstInvestmentDate: Date | null;
  bestHolding: SchemeHolding | null;
  weakestHolding: SchemeHolding | null;
}

export const emptyAnalytics = (): PortfolioAnalytics => ({
  monthly: [],
  yearly: [],
  sipCount: 0,
  folioCount: 0,
  transactionCount: 0,
  totalInvestedOverTime: 0,
  totalRedeemed: 0,
  averageMonthlyInvestment: 0,
  activeMonths: 0,
  firstInvestmentDate: null,
  bestHolding: null,
  weakestHolding: null,
});

const isInflow = (kind: FundTransaction['kind']): boolean =>
  kind === 'Purchase' || kind === 'SIP' || kind === 'Switch-In';

const isOutflow = (kind: FundTransaction['kind']): boolean =>
  kind === 'Redemption' || kind === 'Switch-Out';

const monthKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export function computeAnalytics(
  transactions: FundTransaction[],
  summary: PortfolioSummary,
  now: Date = new Date(),
  months = 12,
): PortfolioAnalytics {
  if (transactions.length === 0) return emptyAnalytics();

  const byMonth = new Map<string, FundTransaction[]>();
  const byYear = new Map<number, FundTransaction[]>();
  const folios = new Set<string>();
  let sipCount = 0;
  let invested = 0;
  let redeemed = 0;
  let firstDate: Date | null = null;

  for (const transaction of transactions) {
    const date = transaction.transactionDate;
    const key = monthKey(date);
    const monthRows = byMonth.get(key) ?? [];
    monthRows.push(transaction);
    byMonth.set(key, monthRows);

    const yearRows = byYear.get(date.getFullYear()) ?? [];
    yearRows.push(transaction);
    byYear.set(date.getFullYear(), yearRows);

    const folio = transaction.folioNumber.trim();
    if (folio) folios.add(folio);
    if (transaction.kind === 'SIP') sipCount += 1;
    if (isInflow(transaction.kind)) invested += transaction.amount;
    if (isOutflow(transaction.kind)) redeemed += transaction.amount;
    if (!firstDate || date < firstDate) firstDate = date;
  }

  const totalFor = (rows: FundTransaction[], inflow: boolean): number =>
    rows
      .filter((row) => (inflow ? isInflow(row.kind) : isOutflow(row.kind)))
      .reduce((sum, row) => sum + row.amount, 0);

  const monthly: MonthlyFlow[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const month = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = monthKey(month);
    const rows = byMonth.get(key) ?? [];
    const monthInvested = totalFor(rows, true);
    const monthRedeemed = totalFor(rows, false);
    monthly.push({
      month,
      key,
      invested: monthInvested,
      redeemed: monthRedeemed,
      transactions: rows.length,
      net: monthInvested - monthRedeemed,
    });
  }

  const yearly: YearFlow[] = [...byYear.keys()]
    .sort((a, b) => b - a)
    .map((year) => {
      const rows = byYear.get(year) ?? [];
      const yearInvested = totalFor(rows, true);
      const yearRedeemed = totalFor(rows, false);
      return {
        year,
        invested: yearInvested,
        redeemed: yearRedeemed,
        transactions: rows.length,
        net: yearInvested - yearRedeemed,
      };
    });

  const holdings = summary.holdings.filter(
    (holding) => holding.investedAmount > 0,
  );
  let bestHolding: SchemeHolding | null = null;
  let weakestHolding: SchemeHolding | null = null;
  for (const holding of holdings) {
    if (!bestHolding || holding.pnlPercent > bestHolding.pnlPercent) {
      bestHolding = holding;
    }
    if (!weakestHolding || holding.pnlPercent < weakestHolding.pnlPercent) {
      weakestHolding = holding;
    }
  }

  const activeMonths = monthly.filter((flow) => flow.transactions > 0).length;

  return {
    monthly,
    yearly,
    sipCount,
    folioCount: folios.size,
    transactionCount: transactions.length,
    totalInvestedOverTime: invested,
    totalRedeemed: redeemed,
    averageMonthlyInvestment: activeMonths === 0 ? 0 : invested / activeMonths,
    activeMonths,
    firstInvestmentDate: firstDate,
    bestHolding,
    weakestHolding,
  };
}
