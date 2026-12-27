import { useEffect, useState } from 'react';

import { Shell, investorNav } from '../components/Shell';
import { Loading } from '../components/ui';
import { useAuth } from '../lib/auth';
import { watchTransactionsForPan } from '../lib/data';
import {
  changeClass,
  fmtCurrency,
  fmtDate,
  fmtSignedCurrency,
  fmtSignedPercent,
  initials,
  maskPan,
} from '../lib/format';
import { summaryForTransactions } from '../lib/portfolio';
import {
  downloadHoldingsCsv,
  downloadPortfolioStatementPdf,
  downloadTransactionLedgerCsv,
  downloadTransactionLedgerPdf,
} from '../lib/reports';
import type { FundTransaction, PortfolioSummary } from '../lib/types';

/** Investor reports: downloadable statements, holdings and ledger exports. */
export default function ReportsPage() {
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
      setTransactions([]);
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
            setError(caught.message || 'Could not value your portfolio.');
            setLoading(false);
          });
      },
      (caught) => {
        if (cancelled) return;
        setError(caught.message || 'Could not load your statements.');
        setLoading(false);
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [pan, reloadKey]);

  const hasProfile = !!profile;
  const hasTransactions = transactions.length > 0;
  const hasSummary = !!summary && summary.holdings.length > 0;

  return (
    <Shell
      items={investorNav}
      title="Reports"
      subtitle="Statements, ledger and holdings exports"
      actions={
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => setReloadKey((value) => value + 1)}
        >
          ⟳ Refresh
        </button>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        {profile ? (
          <section className="card">
            <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
              <div className="avatar" style={{ width: 50, height: 50, fontSize: 18 }}>
                {initials(profile.fullName)}
              </div>
              <div className="grow" style={{ minWidth: 180 }}>
                <div className="serif" style={{ fontSize: 22, lineHeight: 1.2 }}>
                  {profile.fullName || 'Investor'}
                </div>
                <div className="small muted" style={{ marginTop: 3, wordBreak: 'break-word' }}>
                  {profile.email}
                  {profile.phone ? ` · ${profile.phone}` : ''}
                </div>
                <div className="tiny muted" style={{ marginTop: 3 }}>
                  PAN {maskPan(profile.pan)} · Client ID {profile.clientId || '—'}
                </div>
              </div>
              <span className={`badge ${profile.isApproved ? 'success' : 'partial'}`}>
                {profile.isApproved ? 'Active' : 'Pending approval'}
              </span>
            </div>

            {summary ? (
              <div
                className="metrics"
                style={{ marginTop: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}
              >
                <div className="metric" style={{ padding: '12px 14px' }}>
                  <span className="metric-label">Portfolio value</span>
                  <span className="metric-value" style={{ fontSize: 20 }}>
                    {fmtCurrency(summary.currentValue)}
                  </span>
                </div>
                <div className="metric" style={{ padding: '12px 14px' }}>
                  <span className="metric-label">Invested</span>
                  <span className="metric-value" style={{ fontSize: 20 }}>
                    {fmtCurrency(summary.totalInvested)}
                  </span>
                </div>
                <div className="metric" style={{ padding: '12px 14px' }}>
                  <span className="metric-label">Unrealised P&amp;L</span>
                  <span className={`metric-value ${changeClass(summary.absolutePnl)}`} style={{ fontSize: 20 }}>
                    {fmtSignedCurrency(summary.absolutePnl)}
                  </span>
                  <span className="metric-hint">
                    {fmtSignedPercent(summary.returnPercent)} overall
                  </span>
                </div>
                <div className="metric" style={{ padding: '12px 14px' }}>
                  <span className="metric-label">Transactions</span>
                  <span className="metric-value" style={{ fontSize: 20 }}>
                    {transactions.length}
                  </span>
                  <span className="metric-hint">
                    {summary.holdings.length} active scheme(s)
                  </span>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {loading ? <Loading label="Preparing reports…" /> : null}
        {error ? (
          <div className="alert alert-error">
            {error}{' '}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setReloadKey((value) => value + 1)}
            >
              Retry
            </button>
          </div>
        ) : null}

        {!loading && !error ? (
          <>
            <div className="section-head" style={{ marginBottom: 0 }}>
              <span className="section-title">Portfolio documents</span>
              <span className="tiny muted">
                Valued as of {summary ? fmtDate(summary.asOf) : '—'}
              </span>
            </div>

            <div className="report-grid">
              <article className="report-tile">
                <div className="report-tile-head">
                  <span className="doc-tag pdf">PDF</span>
                  <span className="tiny muted">A4 statement</span>
                </div>
                <h3 className="serif report-tile-title">Portfolio statement</h3>
                <p className="small muted report-tile-body">
                  Current valuation, unrealised gain or loss, scheme-wise
                  holdings, allocation and valuation notes.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!hasProfile || !hasSummary}
                  onClick={() => {
                    if (profile && summary) downloadPortfolioStatementPdf(summary, profile);
                  }}
                >
                  ↓ Download statement PDF
                </button>
                {!hasSummary ? (
                  <span className="tiny faint">
                    Available after transactions are synced.
                  </span>
                ) : null}
              </article>

              <article className="report-tile">
                <div className="report-tile-head">
                  <span className="doc-tag csv">CSV</span>
                  <span className="tiny muted">Spreadsheet</span>
                </div>
                <h3 className="serif report-tile-title">Holdings schedule</h3>
                <p className="small muted report-tile-body">
                  Every active scheme with AMFI code, folio, units, average and
                  current NAV, invested, value, P&amp;L, allocation and CAGR.
                </p>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={!hasProfile || !hasSummary}
                  onClick={() => {
                    if (profile && summary) downloadHoldingsCsv(summary, profile);
                  }}
                >
                  ↓ Download holdings CSV
                </button>
                {!hasSummary ? (
                  <span className="tiny faint">
                    Available after transactions are synced.
                  </span>
                ) : null}
              </article>

              <article className="report-tile">
                <div className="report-tile-head">
                  <span className="doc-tag pdf">PDF</span>
                  <span className="tiny muted">A4 statement</span>
                </div>
                <h3 className="serif report-tile-title">Transaction ledger</h3>
                <p className="small muted report-tile-body">
                  Every purchase, SIP, redemption and switch with date, scheme,
                  folio, units, NAV and amount, plus purchase and redemption
                  totals.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!hasProfile || !hasTransactions}
                  onClick={() => {
                    if (profile) downloadTransactionLedgerPdf(transactions, profile);
                  }}
                >
                  ↓ Download ledger PDF
                </button>
                {!hasTransactions ? (
                  <span className="tiny faint">No transactions to export yet.</span>
                ) : null}
              </article>

              <article className="report-tile">
                <div className="report-tile-head">
                  <span className="doc-tag csv">CSV</span>
                  <span className="tiny muted">Spreadsheet</span>
                </div>
                <h3 className="serif report-tile-title">Transaction ledger (CSV)</h3>
                <p className="small muted report-tile-body">
                  The same ledger as a CAMS-style CSV with client details, ISO
                  dates, transaction IDs, type, units, NAV and amount.
                </p>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={!hasProfile || !hasTransactions}
                  onClick={() => {
                    if (profile) downloadTransactionLedgerCsv(transactions, profile);
                  }}
                >
                  ↓ Download ledger CSV
                </button>
                {!hasTransactions ? (
                  <span className="tiny faint">No transactions to export yet.</span>
                ) : null}
              </article>
            </div>
          </>
        ) : null}

        <section className="card card-quiet">
          <div className="section-title" style={{ marginBottom: 8 }}>
            Disclaimer
          </div>
          <p className="small muted" style={{ lineHeight: 1.65 }}>
            Reports are generated from consolidated CAMS/KFintech account
            statements for informational purposes only. They are not tax
            documents and not investment advice. Mutual fund investments are
            subject to market risk. Holdings are valued at the latest official
            AMFI NAV available when the report is generated; where a live NAV is
            unavailable, average purchase cost is used. All amounts are in
            Indian Rupees.
          </p>
        </section>
      </div>
    </Shell>
  );
}
