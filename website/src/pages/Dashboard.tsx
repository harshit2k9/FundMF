import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { AllocationDonut } from '../components/Donut';
import { Shell, investorNav } from '../components/Shell';
import { EmptyState, Loading } from '../components/ui';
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
import type { FundTransaction, PortfolioSummary } from '../lib/types';

export default function DashboardPage() {
  const { profile } = useAuth();
  const pan = profile?.pan ?? '';
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [transactions, setTransactions] = useState<FundTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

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

  const monthlyFlow = useMemo(() => {
    const map = new Map<string, { inflow: number; outflow: number }>();
    for (const transaction of transactions) {
      const key = transaction.transactionDate.toISOString().slice(0, 7);
      const entry = map.get(key) ?? { inflow: 0, outflow: 0 };
      const amount = Math.abs(transaction.amount);
      if (
        transaction.kind === 'Purchase' ||
        transaction.kind === 'SIP' ||
        transaction.kind === 'Switch-In'
      ) {
        entry.inflow += amount;
      } else if (
        transaction.kind === 'Redemption' ||
        transaction.kind === 'Switch-Out'
      ) {
        entry.outflow += amount;
      }
      map.set(key, entry);
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12);
  }, [transactions]);

  const maxFlow = monthlyFlow.reduce(
    (max, [, value]) => Math.max(max, value.inflow, value.outflow),
    0,
  );

  return (
    <Shell
      items={investorNav}
      title={greeting(today)}
      subtitle={
        profile?.fullName ? `${firstName} · ${fmtDate(today)}` : fmtDate(today)
      }
      actions={
        <button type="button" className="btn btn-outline btn-sm" onClick={refresh}>
          ⟳ Refresh
        </button>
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
            <SummaryHero summary={summary} />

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
                        : ''}
                    </div>
                  </section>

                  <div className="stack" style={{ gap: 12 }}>
                    <div className="section-head" style={{ marginBottom: 0 }}>
                      <span className="section-title">Holdings</span>
                      <Link className="link-arrow" to="/transactions">
                        View transactions →
                      </Link>
                    </div>
                    {summary.holdings.map((holding) => (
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

                {monthlyFlow.length > 0 ? (
                  <section className="card">
                    <div className="card-head">
                      <span className="section-title">Monthly flow</span>
                      <span className="tiny muted">
                        Last {monthlyFlow.length} months
                      </span>
                    </div>
                    <div className="flow-chart">
                      {monthlyFlow.map(([month, value]) => (
                        <div className="flow-col" key={month}>
                          <div className="flow-bars">
                            <div
                              className="flow-bar in"
                              style={{
                                height:
                                  maxFlow > 0
                                    ? `${(value.inflow / maxFlow) * 100}%`
                                    : '0%',
                              }}
                              title={`In ${fmtCurrency(value.inflow)}`}
                            />
                            <div
                              className="flow-bar out"
                              style={{
                                height:
                                  maxFlow > 0
                                    ? `${(value.outflow / maxFlow) * 100}%`
                                    : '0%',
                              }}
                              title={`Out ${fmtCurrency(value.outflow)}`}
                            />
                          </div>
                          <div className="flow-label">{month.slice(5)}</div>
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
                  </section>
                ) : null}
              </>
            )}
          </>
        ) : null}
      </div>
    </Shell>
  );
}

function SummaryHero({ summary }: { summary: PortfolioSummary }) {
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
          <span>Absolute P&amp;L</span>
          <strong>{fmtSignedCurrency(summary.absolutePnl)}</strong>
        </div>
        <div className="hero-cell">
          <span>CAGR</span>
          <strong>{fmtPercent(summary.cagrPercent)}</strong>
        </div>
        <div className="hero-cell">
          <span>Total units</span>
          <strong>{fmtUnits(summary.totalUnits)}</strong>
        </div>
        <div className="hero-cell">
          <span>Schemes</span>
          <strong>{summary.holdings.length}</strong>
        </div>
      </div>
    </section>
  );
}
