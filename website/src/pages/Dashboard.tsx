import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { AllocationDonut } from '../components/Donut';
import { Shell, investorNav } from '../components/Shell';
import { EmptyState, Loading } from '../components/ui';
import { computeAnalytics, emptyAnalytics } from '../lib/analytics';
import { useAuth } from '../lib/auth';
import { watchTransactionsForPan } from '../lib/data';
import {
  changeClass,
  fmtCurrency,
  fmtDate,
  fmtNav,
  fmtPercent,
  fmtSignedCurrency,
  fmtSignedPercent,
  fmtUnits,
  greeting,
  firstName as firstNameOf,
} from '../lib/format';
import { summaryForTransactions } from '../lib/portfolio';
import { downloadPortfolioStatementPdf, kindLabel } from '../lib/reports';
import type { FundTransaction, PortfolioSummary } from '../lib/types';

type HoldingSort = 'value' | 'return' | 'name';

const SORTS: Array<{ id: HoldingSort; label: string }> = [
  { id: 'value', label: 'Value' },
  { id: 'return', label: 'Return %' },
  { id: 'name', label: 'Name' },
];

const monthShort = new Intl.DateTimeFormat('en-IN', { month: 'short' });

const isInflow = (kind: FundTransaction['kind']): boolean =>
  kind === 'Purchase' || kind === 'SIP' || kind === 'Switch-In';

export default function DashboardPage() {
  const { profile } = useAuth();
  const pan = profile?.pan ?? '';
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [transactions, setTransactions] = useState<FundTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [sortBy, setSortBy] = useState<HoldingSort>('value');

  useEffect(() => {
    if (!pan) {
      setSummary(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    let recompute = 0;
    setLoading(true);
    setError(null);

    const unsubscribe = watchTransactionsForPan(
      pan,
      (nextTransactions) => {
        setTransactions(nextTransactions);
        const run = ++recompute;
        void summaryForTransactions(nextTransactions)
          .then((next) => {
            if (cancelled || run !== recompute) return;
            setSummary(next);
            setLoading(false);
          })
          .catch((caught: Error) => {
            if (cancelled) return;
            setError(caught.message);
            setLoading(false);
          });
      },
      (caught) => {
        if (cancelled) return;
        setError(
          caught.message ||
            'Could not load transactions. Check your connection and try again.',
        );
        setLoading(false);
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [pan, reloadKey]);

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const firstName = firstNameOf(profile?.fullName ?? '');
  const today = new Date();

  const analytics = useMemo(
    () =>
      summary
        ? computeAnalytics(transactions, summary, new Date())
        : emptyAnalytics(),
    [transactions, summary],
  );

  const sortedHoldings = useMemo(() => {
    if (!summary) return [];
    const holdings = [...summary.holdings];
    if (sortBy === 'value') {
      holdings.sort((a, b) => b.currentValue - a.currentValue);
    } else if (sortBy === 'return') {
      holdings.sort((a, b) => b.pnlPercent - a.pnlPercent);
    } else {
      holdings.sort((a, b) => a.schemeName.localeCompare(b.schemeName));
    }
    return holdings;
  }, [summary, sortBy]);

  const largestPositions = useMemo(() => {
    if (!summary) return [];
    return [...summary.holdings]
      .sort((a, b) => b.currentValue - a.currentValue)
      .slice(0, 5);
  }, [summary]);

  const recent = useMemo(
    () =>
      [...transactions]
        .sort(
          (a, b) =>
            b.transactionDate.getTime() - a.transactionDate.getTime(),
        )
        .slice(0, 5),
    [transactions],
  );

  const maxFlow = analytics.monthly.reduce(
    (max, flow) => Math.max(max, flow.invested, flow.redeemed),
    0,
  );

  const topValue = largestPositions[0]?.currentValue ?? 0;

  return (
    <Shell
      items={investorNav}
      title={greeting(today)}
      subtitle={
        profile?.fullName ? `${firstName} · ${fmtDate(today)}` : fmtDate(today)
      }
      actions={
        <>
          {profile && summary && summary.holdings.length > 0 ? (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => downloadPortfolioStatementPdf(summary, profile)}
            >
              ↓ Statement
            </button>
          ) : null}
          <button type="button" className="btn btn-outline btn-sm" onClick={refresh}>
            ⟳ Refresh
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        {loading ? <Loading label="Valuing your portfolio…" /> : null}

        {error ? (
          <div className="alert alert-error">
            {error}{' '}
            <button type="button" className="btn btn-ghost btn-sm" onClick={refresh}>
              Retry
            </button>
          </div>
        ) : null}

        {!loading && !error && summary ? (
          <>
            <SummaryHero summary={summary} analyticsFolios={analytics.folioCount} />

            {summary.holdings.length === 0 ? (
              <div className="card">
                <EmptyState title="No holdings yet">
                  Your portfolio appears once a CAMS or KFintech statement has
                  been synced for PAN {profile?.pan || '—'}. Ask the admin to run
                  a sync if you expect data here.
                </EmptyState>
              </div>
            ) : (
              <>
                <div className="two-col">
                  <section className="card">
                    <div className="card-head">
                      <span className="section-title">Allocation</span>
                      <span className="tiny muted">{summary.holdings.length} schemes</span>
                    </div>
                    <AllocationDonut holdings={summary.holdings} />
                    <div className="tiny muted" style={{ marginTop: 16 }}>
                      {summary.hasLiveNav
                        ? 'Valued with the latest official AMFI NAVs.'
                        : 'Live NAVs unavailable — showing average cost.'}
                      {summary.closedSchemes > 0
                        ? ` ${summary.closedSchemes} fully redeemed scheme(s) hidden.`
                        : ''}{' '}
                      Valued as of {fmtDate(summary.asOf)}.
                    </div>
                  </section>

                  <div className="stack" style={{ gap: 12 }}>
                    <div className="section-head" style={{ marginBottom: 0 }}>
                      <span className="section-title">Holdings</span>
                      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                        <div className="seg" role="group" aria-label="Sort holdings">
                          {SORTS.map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              className={sortBy === option.id ? 'on' : ''}
                              aria-pressed={sortBy === option.id}
                              onClick={() => setSortBy(option.id)}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                        <Link className="link-arrow" to="/transactions">
                          View transactions →
                        </Link>
                      </div>
                    </div>

                    {sortedHoldings.map((holding) => (
                      <article
                        className="holding"
                        key={`${holding.schemeCode}-${holding.schemeName}`}
                      >
                        <div className="holding-head">
                          <div style={{ minWidth: 0 }}>
                            <div className="holding-name">{holding.schemeName}</div>
                            <div className="holding-meta">
                              {holding.amfiCode > 0
                                ? `AMFI ${holding.amfiCode} · `
                                : ''}
                              Folio {holding.folios.join(', ') || '—'}
                            </div>
                            {holding.fundHouse || holding.category ? (
                              <div className="holding-fund">
                                {[holding.fundHouse, holding.category]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            ) : null}
                            <div
                              className={`nav-status ${
                                holding.navAvailable ? 'is-live' : 'is-estimate'
                              }`}
                            >
                              <span className="nav-status-dot" />
                              {holding.navAvailable
                                ? `Live NAV · ${fmtDate(holding.navDate ?? null)}`
                                : 'NAV unavailable · estimated at average cost'}
                            </div>
                          </div>
                          <div className="holding-value">
                            <strong>{fmtCurrency(holding.currentValue)}</strong>
                            <span className={changeClass(holding.pnl)}>
                              {fmtSignedCurrency(holding.pnl)} (
                              {fmtSignedPercent(holding.pnlPercent)})
                            </span>
                          </div>
                        </div>

                        <div className="alloc-bar">
                          <span
                            style={{
                              width: `${Math.min(100, Math.max(0, holding.allocationPercent))}%`,
                            }}
                          />
                        </div>

                        <div className="holding-grid">
                          <div>
                            <span>Units</span>
                            <strong>{fmtUnits(holding.units)}</strong>
                          </div>
                          <div>
                            <span>Avg NAV</span>
                            <strong>{fmtNav(holding.averageNav)}</strong>
                          </div>
                          <div>
                            <span>Current NAV</span>
                            <strong>{fmtNav(holding.currentNav)}</strong>
                          </div>
                          <div>
                            <span>Invested</span>
                            <strong>{fmtCurrency(holding.investedAmount)}</strong>
                          </div>
                          <div>
                            <span>Allocation</span>
                            <strong>{holding.allocationPercent.toFixed(1)}%</strong>
                          </div>
                          <div>
                            <span>CAGR</span>
                            <strong>{fmtPercent(holding.cagrPercent)}</strong>
                          </div>
                        </div>

                        <div className="holding-foot">
                          {!holding.navAvailable ? (
                            <span className="tiny muted">
                              No live NAV found — valued at average cost.
                            </span>
                          ) : (
                            <span className="tiny faint">
                              {holding.plan || holding.option
                                ? [holding.plan, holding.option]
                                    .filter(Boolean)
                                    .join(' · ')
                                : 'Average-cost method'}
                            </span>
                          )}
                          {holding.amfiCode > 0 ? (
                            <Link
                              className="link-arrow"
                              to={`/schemes/${holding.amfiCode}`}
                            >
                              Scheme details →
                            </Link>
                          ) : null}
                        </div>
                      </article>
                    ))}
                  </div>
                </div>

                <div className="two-col even">
                  <section className="card">
                    <div className="card-head">
                      <span className="section-title">Investment momentum</span>
                      <span className="tiny muted">Last {analytics.monthly.length} months</span>
                    </div>
                    <div className="flow-chart">
                      {analytics.monthly.map((flow) => (
                        <div className="flow-col" key={flow.key}>
                          <div className="flow-bars">
                            <div
                              className="flow-bar in"
                              style={{
                                height:
                                  maxFlow > 0
                                    ? `${(flow.invested / maxFlow) * 100}%`
                                    : '0%',
                              }}
                              title={`${monthShort.format(flow.month)} in ${fmtCurrency(flow.invested)}`}
                            />
                            <div
                              className="flow-bar out"
                              style={{
                                height:
                                  maxFlow > 0
                                    ? `${(flow.redeemed / maxFlow) * 100}%`
                                    : '0%',
                              }}
                              title={`${monthShort.format(flow.month)} out ${fmtCurrency(flow.redeemed)}`}
                            />
                          </div>
                          <div className="flow-label">
                            {monthShort.format(flow.month)}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flow-legend">
                      <span>
                        <i style={{ background: 'var(--pine)' }} />
                        Money in
                      </span>
                      <span>
                        <i style={{ background: '#d8a98f' }} />
                        Money out
                      </span>
                    </div>

                    <div className="stat-grid">
                      <div>
                        <span>SIP instalments</span>
                        <strong>{analytics.sipCount}</strong>
                      </div>
                      <div>
                        <span>Folios</span>
                        <strong>{analytics.folioCount}</strong>
                      </div>
                      <div>
                        <span>Avg monthly</span>
                        <strong>{fmtCurrency(analytics.averageMonthlyInvestment)}</strong>
                      </div>
                      <div>
                        <span>First investment</span>
                        <strong>{fmtDate(analytics.firstInvestmentDate)}</strong>
                      </div>
                    </div>
                  </section>

                  <section className="card">
                    <div className="card-head">
                      <span className="section-title">Portfolio pulse</span>
                      <span className="tiny muted">
                        {analytics.transactionCount} transactions
                      </span>
                    </div>

                    <div className="pulse-grid">
                      <PerformerCard
                        label="Best performer"
                        holding={analytics.bestHolding}
                      />
                      <PerformerCard
                        label="Weakest performer"
                        holding={analytics.weakestHolding}
                      />
                    </div>

                    <div className="section-title" style={{ fontSize: 13, marginTop: 16, marginBottom: 6 }}>
                      Largest positions
                    </div>
                    <div className="stack" style={{ gap: 4 }}>
                      {largestPositions.map((holding) => (
                        <div className="rank-row" key={`${holding.schemeCode}-${holding.schemeName}`}>
                          <span className="grow" style={{ minWidth: 0 }}>
                            <span className="rank-name">{holding.schemeName}</span>
                            <span className="rank-track">
                              <span
                                style={{
                                  width: `${
                                    topValue > 0
                                      ? Math.max(4, (holding.currentValue / topValue) * 100)
                                      : 0
                                  }%`,
                                }}
                              />
                            </span>
                            <span className="rank-sub">
                              {holding.allocationPercent.toFixed(1)}% of portfolio ·{' '}
                              {fmtSignedCurrency(holding.pnl)}
                            </span>
                          </span>
                          <span className="rank-value">
                            <strong>{fmtCurrency(holding.currentValue)}</strong>
                            <span className={changeClass(holding.pnl)}>
                              {fmtSignedPercent(holding.pnlPercent)}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                {analytics.yearly.length > 0 ? (
                  <section className="card">
                    <div className="card-head">
                      <span className="section-title">Yearly investments</span>
                      <span className="tiny muted">
                        {analytics.yearly.length} year(s) of activity
                      </span>
                    </div>
                    <div className="table-wrap" style={{ border: 0 }}>
                      <table>
                        <thead>
                          <tr>
                            <th>Year</th>
                            <th className="num">Transactions</th>
                            <th className="num">Invested</th>
                            <th className="num">Redeemed</th>
                            <th className="num">Net</th>
                          </tr>
                        </thead>
                        <tbody>
                          {analytics.yearly.map((year) => (
                            <tr key={year.year}>
                              <td>
                                <strong>{year.year}</strong>
                              </td>
                              <td className="num">{year.transactions}</td>
                              <td className="num gain">{fmtCurrency(year.invested)}</td>
                              <td className="num loss">{fmtCurrency(year.redeemed)}</td>
                              <td className={`num ${changeClass(year.net)}`}>
                                <strong>{fmtSignedCurrency(year.net)}</strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="tiny muted" style={{ marginTop: 12 }}>
                      Total invested {fmtCurrency(analytics.totalInvestedOverTime)} ·
                      redeemed {fmtCurrency(analytics.totalRedeemed)} ·
                      average monthly investment{' '}
                      {fmtCurrency(analytics.averageMonthlyInvestment)} across{' '}
                      {analytics.activeMonths} active month(s).
                    </div>
                  </section>
                ) : null}
              </>
            )}

            {recent.length > 0 ? (
              <section className="card">
                <div className="card-head">
                  <span className="section-title">Recent transactions</span>
                  <Link className="link-arrow" to="/transactions">
                    View all →
                  </Link>
                </div>
                <div className="recent-list">
                  {recent.map((transaction) => (
                    <div className="recent-row" key={transaction.id}>
                      <span
                        className={`tx-icon ${isInflow(transaction.kind) ? 'in' : 'out'}`}
                      >
                        {isInflow(transaction.kind) ? '↓' : '↑'}
                      </span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="tx-title">{transaction.schemeName}</span>
                        <span className="tx-sub">
                          {fmtDate(transaction.transactionDate)} ·{' '}
                          {kindLabel(transaction.kind)} · {fmtUnits(transaction.units)} u
                        </span>
                      </span>
                      <span
                        className={`tx-amount ${isInflow(transaction.kind) ? 'gain' : 'loss'}`}
                      >
                        {isInflow(transaction.kind) ? '+' : '−'}
                        {fmtCurrency(transaction.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </Shell>
  );
}

function PerformerCard({
  label,
  holding,
}: {
  label: string;
  holding: SchemeHoldingLike | null;
}) {
  return (
    <div className="perf-card">
      <span className="metric-label">{label}</span>
      {holding ? (
        <>
          <div className="perf-name">{holding.schemeName}</div>
          <div className={`perf-return ${changeClass(holding.pnlPercent)}`}>
            {fmtSignedPercent(holding.pnlPercent)}
          </div>
          <div className="tiny muted">
            {fmtSignedCurrency(holding.pnl)} unrealised
          </div>
        </>
      ) : (
        <div className="small muted">No active holding yet.</div>
      )}
    </div>
  );
}

type SchemeHoldingLike = PortfolioSummary['holdings'][number];

function SummaryHero({
  summary,
  analyticsFolios,
}: {
  summary: PortfolioSummary;
  analyticsFolios: number;
}) {
  const positive = summary.absolutePnl >= 0;
  return (
    <section className="hero-card">
      <div className="hero-top">
        <div>
          <div className="hero-label">Portfolio value</div>
          <div className="hero-value">{fmtCurrency(summary.currentValue)}</div>
          <div className="hero-sub">
            Invested {fmtCurrency(summary.totalInvested)} · as of{' '}
            {fmtDate(summary.asOf)}
          </div>
        </div>
        <span className={`hero-pill${positive ? '' : ' neg'}`}>
          {positive ? '▲' : '▼'} {fmtSignedPercent(summary.returnPercent)}
        </span>
      </div>

      <div className="hero-cells">
        <div className="hero-cell">
          <span>Unrealised P&amp;L</span>
          <strong>{fmtSignedCurrency(summary.absolutePnl)}</strong>
        </div>
        <div className="hero-cell">
          <span>CAGR</span>
          <strong>{fmtPercent(summary.cagrPercent)}</strong>
        </div>
        <div className="hero-cell">
          <span>Units held</span>
          <strong>{fmtUnits(summary.totalUnits)}</strong>
        </div>
        <div className="hero-cell">
          <span>Schemes · folios</span>
          <strong>
            {summary.holdings.length} · {analyticsFolios || '—'}
          </strong>
        </div>
      </div>

      <div className="hero-sub" style={{ marginTop: 14 }}>
        {summary.hasLiveNav
          ? 'Valuation uses live official AMFI NAVs.'
          : 'Valuation uses average purchase cost where a live NAV is unavailable.'}
      </div>
    </section>
  );
}
