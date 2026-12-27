import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { AllocationDonut } from '../../components/Donut';
import { Shell, adminNav } from '../../components/Shell';
import { AccountBadge, EmptyState, Loading } from '../../components/ui';
import { fetchProfile, fetchTransactionsForPan } from '../../lib/data';
import {
  changeClass,
  fmtCurrency,
  fmtDate,
  fmtPercent,
  fmtSignedCurrency,
  fmtSignedPercent,
  fmtUnits,
  initials,
  maskPan,
} from '../../lib/format';
import { summaryForTransactions } from '../../lib/portfolio';
import { downloadClientStatementPdf } from '../../lib/reports';
import type { PortfolioSummary, UserProfile } from '../../lib/types';

/** Admin view of one client: profile plus a live-valued portfolio by PAN. */
export default function AdminClientDetailPage() {
  const { email = '' } = useParams();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const next = await fetchProfile(decodeURIComponent(email));
        if (cancelled) return;
        setProfile(next);

        if (!next || !next.pan) {
          setSummary(null);
          setLoading(false);
          return;
        }

        const transactions = await fetchTransactionsForPan(next.pan);
        const computed = await summaryForTransactions(transactions);
        if (cancelled) return;
        setSummary(computed);
      } catch (caught) {
        if (cancelled) return;
        setError((caught as Error).message || 'Could not load this client.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [email]);

  const missingNav =
    summary?.holdings.filter((holding) => !holding.navAvailable).length ?? 0;

  return (
    <Shell
      items={adminNav}
      title={profile?.fullName || 'Client'}
      subtitle={profile?.email ?? decodeURIComponent(email)}
      actions={
        <>
          {profile && summary ? (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => downloadClientStatementPdf(profile, summary)}
            >
              ↓ Statement PDF
            </button>
          ) : null}
          <Link className="btn btn-outline btn-sm" to="/admin/clients">
            ← All clients
          </Link>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        {loading ? <Loading label="Valuing portfolio…" /> : null}
        {error ? <div className="alert alert-error">{error}</div> : null}

        {!loading && !profile ? (
          <div className="card">
            <EmptyState title="Client not found">This profile may have been deleted.</EmptyState>
          </div>
        ) : null}

        {profile ? (
          <>
            <section className="card">
              <div className="row-between" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div className="row" style={{ gap: 14 }}>
                  <div className="avatar" style={{ width: 50, height: 50, fontSize: 18 }}>
                    {initials(profile.fullName)}
                  </div>
                  <div>
                    <div className="serif" style={{ fontSize: 22, lineHeight: 1.2 }}>
                      {profile.fullName || '—'}
                    </div>
                    <div className="small muted" style={{ marginTop: 3, wordBreak: 'break-word' }}>
                      {profile.email}
                    </div>
                  </div>
                </div>
                <AccountBadge approved={profile.isApproved} linked={!!profile.uid} />
              </div>

              <div className="info-list" style={{ marginTop: 18 }}>
                <div className="info-row">
                  <span>Client ID</span>
                  <strong>{profile.clientId || '—'}</strong>
                </div>
                <div className="info-row">
                  <span>PAN</span>
                  <strong>{maskPan(profile.pan)}</strong>
                </div>
                <div className="info-row">
                  <span>Phone</span>
                  <strong>{profile.phone || '—'}</strong>
                </div>
                <div className="info-row">
                  <span>Provisioned</span>
                  <strong>{fmtDate(profile.createdAt ?? null)}</strong>
                </div>
                <div className="info-row">
                  <span>Claimed</span>
                  <strong>{profile.uid ? fmtDate(profile.linkedAt ?? null) : 'Not yet'}</strong>
                </div>
              </div>
            </section>

            {summary ? (
              <>
                {missingNav > 0 ? (
                  <div className="alert alert-warning">
                    Live NAV is unavailable for {missingNav} of {summary.holdings.length}{' '}
                    holdings. Values for those holdings use average purchase cost as an
                    estimate, not a current market quote.
                  </div>
                ) : null}

                <div className="metrics">
                  <div className="metric">
                    <span className="metric-label">Invested</span>
                    <span className="metric-value">{fmtCurrency(summary.totalInvested)}</span>
                  </div>
                  <div className="metric">
                    <span className="metric-label">Current value</span>
                    <span className="metric-value">{fmtCurrency(summary.currentValue)}</span>
                  </div>
                  <div className="metric">
                    <span className="metric-label">Absolute P&amp;L</span>
                    <span className={`metric-value ${changeClass(summary.absolutePnl)}`}>
                      {fmtSignedCurrency(summary.absolutePnl)}
                    </span>
                  </div>
                  <div className="metric">
                    <span className="metric-label">Return / CAGR</span>
                    <span className="metric-value">
                      {fmtSignedPercent(summary.returnPercent)}
                    </span>
                    <span className="metric-hint">CAGR {fmtPercent(summary.cagrPercent)}</span>
                  </div>
                </div>

                {summary.holdings.length === 0 ? (
                  <div className="card">
                    <EmptyState title="No holdings">
                      No transactions are mapped to this PAN yet.
                    </EmptyState>
                  </div>
                ) : (
                  <div className="two-col">
                    <section className="card">
                      <div className="card-head">
                        <span className="section-title">Allocation</span>
                        <span className="tiny muted">{summary.holdings.length} schemes</span>
                      </div>
                      <AllocationDonut holdings={summary.holdings} />
                    </section>

                    <div className="stack" style={{ gap: 10 }}>
                      {summary.holdings.map((holding) => (
                        <article
                          className="holding"
                          key={`${holding.schemeCode}-${holding.schemeName}`}
                          style={{ padding: 16 }}
                        >
                          <div className="row-between" style={{ alignItems: 'flex-start' }}>
                            <div style={{ minWidth: 0 }}>
                              <div className="holding-name">{holding.schemeName}</div>
                              <div className="holding-meta">
                                {holding.amfiCode > 0 ? `AMFI ${holding.amfiCode} · ` : ''}
                                {fmtUnits(holding.units)} u · avg{' '}
                                {holding.averageNav.toFixed(4)}
                              </div>
                              <div
                                className={`nav-status ${
                                  holding.navAvailable ? 'is-live' : 'is-estimate'
                                }`}
                              >
                                <span className="nav-status-dot" />
                                {holding.navAvailable
                                  ? `NAV ${holding.currentNav.toFixed(4)} · ${fmtDate(
                                      holding.navDate ?? null,
                                    )}`
                                  : 'Live NAV unavailable · cost estimate'}
                              </div>
                              {holding.amfiCode > 0 ? (
                                <Link
                                  className="link-arrow"
                                  to={`/schemes/${holding.amfiCode}`}
                                  style={{ marginTop: 8 }}
                                >
                                  Scheme details →
                                </Link>
                              ) : null}
                            </div>
                            <div className="holding-value">
                              <strong>{fmtCurrency(holding.currentValue)}</strong>
                              <span className={changeClass(holding.pnl)}>
                                {fmtSignedCurrency(holding.pnl)}
                              </span>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </Shell>
  );
}
