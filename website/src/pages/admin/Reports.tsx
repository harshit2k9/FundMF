import { useEffect, useMemo, useState } from 'react';

import { Shell, adminNav } from '../../components/Shell';
import { Loading } from '../../components/ui';
import { fetchAdminRows, totalsFor, type AdminClientRow } from '../../lib/admin';
import { watchAllProfiles } from '../../lib/data';
import {
  changeClass,
  fmtCurrency,
  fmtDate,
  fmtSignedCurrency,
  fmtSignedPercent,
} from '../../lib/format';
import {
  downloadClientDirectoryCsv,
  downloadClientDirectoryPdf,
  downloadClientStatementPdf,
  statusText,
} from '../../lib/reports';
import type { UserProfile } from '../../lib/types';

/** Admin reports: book totals, client directory exports and statements. */
export default function AdminReportsPage() {
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [rows, setRows] = useState<AdminClientRow[]>([]);
  const [valuing, setValuing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEmail, setSelectedEmail] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const unsubscribe = watchAllProfiles(
      (next) => {
        setProfiles(next);
        setLoading(false);
      },
      (caught) => {
        setError(caught.message || 'Could not load clients.');
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [reloadKey]);

  useEffect(() => {
    setValuing(true);
    if (profiles.length === 0) {
      setRows([]);
      setValuing(false);
      return;
    }
    let cancelled = false;
    void fetchAdminRows(profiles)
      .then((next) => {
        if (cancelled) return;
        setRows(next);
        setValuing(false);
      })
      .catch((caught: Error) => {
        if (cancelled) return;
        setError(caught.message || 'Could not value client portfolios.');
        setValuing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profiles, reloadKey]);

  const totals = useMemo(() => totalsFor(rows), [rows]);

  const sortedRows = useMemo(
    () =>
      [...rows].sort((a, b) =>
        (a.profile.fullName || a.profile.email).localeCompare(
          b.profile.fullName || b.profile.email,
        ),
      ),
    [rows],
  );

  const selected = useMemo(
    () => sortedRows.find(({ profile }) => profile.email === selectedEmail) ?? null,
    [sortedRows, selectedEmail],
  );

  return (
    <Shell
      items={adminNav}
      title="Reports"
      subtitle="Book totals, client directory exports and statements"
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
        {loading ? <Loading label="Loading reports…" /> : null}
        {error ? <div className="alert alert-error">{error}</div> : null}

        <div className="metrics">
          <div className="metric">
            <span className="metric-label">Clients</span>
            <span className="metric-value">{totals.clients}</span>
            <span className="metric-hint">
              {totals.active} active · {totals.pending} pending · {totals.unclaimed} unclaimed
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">Assets managed</span>
            <span className="metric-value">{fmtCurrency(totals.aum)}</span>
            <span className="metric-hint">
              {valuing ? 'Valuing…' : `${totals.fundedClients} funded clients · ${totals.schemes} schemes`}
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">Total invested</span>
            <span className="metric-value">{fmtCurrency(totals.invested)}</span>
            <span className="metric-hint">Across all synced portfolios</span>
          </div>
          <div className="metric">
            <span className="metric-label">Unrealised P&amp;L</span>
            <span className={`metric-value ${changeClass(totals.pnl)}`}>
              {fmtSignedCurrency(totals.pnl)}
            </span>
            <span className="metric-hint">
              {fmtSignedPercent(totals.returnPercent)} on invested
            </span>
          </div>
        </div>

        <div className="section-head" style={{ marginBottom: 0 }}>
          <span className="section-title">Exports</span>
          <span className="tiny muted">
            {valuing ? 'Valuing portfolios…' : `Generated from ${rows.length} client profiles`}
          </span>
        </div>

        <div className="report-grid even">
          <article className="report-tile">
            <div className="report-tile-head">
              <span className="doc-tag csv">CSV</span>
              <span className="tiny muted">Spreadsheet</span>
            </div>
            <h3 className="serif report-tile-title">Client directory (CSV)</h3>
            <p className="small muted report-tile-body">
              One row per client with client ID, name, email, PAN, phone, status,
              schemes, invested, current value, P&amp;L and return %.
            </p>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={rows.length === 0 || valuing}
              onClick={() => downloadClientDirectoryCsv(rows)}
            >
              ↓ Download directory CSV
            </button>
          </article>

          <article className="report-tile">
            <div className="report-tile-head">
              <span className="doc-tag pdf">PDF</span>
              <span className="tiny muted">A4 report</span>
            </div>
            <h3 className="serif report-tile-title">Client directory (PDF)</h3>
            <p className="small muted report-tile-body">
              The full directory as a printable report with book totals: clients,
              assets managed, total invested and unrealised P&amp;L.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={rows.length === 0 || valuing}
              onClick={() => downloadClientDirectoryPdf(rows)}
            >
              ↓ Download directory PDF
            </button>
          </article>
        </div>

        <section className="card">
          <div className="card-head">
            <span className="section-title">Client statement</span>
            <span className="tiny muted">Portfolio statement PDF</span>
          </div>
          <p className="small muted" style={{ marginBottom: 14, lineHeight: 1.6 }}>
            Pick a client to generate the same portfolio statement the investor
            can download: valuation, unrealised gain or loss, scheme-wise
            holdings and valuation notes.
          </p>

          <div className="toolbar" style={{ padding: 0, border: 0, background: 'transparent' }}>
            <select
              className="select grow"
              style={{ maxWidth: 420 }}
              value={selectedEmail}
              onChange={(event) => setSelectedEmail(event.target.value)}
              aria-label="Select client"
            >
              <option value="">Select a client…</option>
              {sortedRows.map(({ profile }) => (
                <option key={profile.email} value={profile.email}>
                  {profile.fullName || profile.email} · {profile.clientId || profile.email}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!selected || valuing}
              onClick={() => {
                if (selected) downloadClientStatementPdf(selected.profile, selected.summary);
              }}
            >
              ↓ Download statement PDF
            </button>
          </div>

          {selected ? (
            <div className="selected-client">
              <div className="grow" style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{selected.profile.fullName || '—'}</div>
                <div className="tiny muted" style={{ wordBreak: 'break-word' }}>
                  {selected.profile.email} · PAN {selected.profile.pan || '—'} ·{' '}
                  {statusText(selected.profile)}
                </div>
                <div className="tiny faint">
                  Client ID {selected.profile.clientId || '—'} · provisioned{' '}
                  {fmtDate(selected.profile.createdAt ?? null)}
                </div>
              </div>
              <div className="selected-stats">
                <div>
                  <span>Value</span>
                  <strong>{fmtCurrency(selected.summary.currentValue)}</strong>
                </div>
                <div>
                  <span>Invested</span>
                  <strong>{fmtCurrency(selected.summary.totalInvested)}</strong>
                </div>
                <div>
                  <span>P&amp;L</span>
                  <strong className={changeClass(selected.summary.absolutePnl)}>
                    {fmtSignedCurrency(selected.summary.absolutePnl)}
                  </strong>
                </div>
                <div>
                  <span>Schemes</span>
                  <strong>{selected.summary.holdings.length}</strong>
                </div>
              </div>
            </div>
          ) : null}
        </section>

        <section className="card card-quiet">
          <div className="section-title" style={{ marginBottom: 8 }}>
            Notes
          </div>
          <p className="small muted" style={{ lineHeight: 1.65 }}>
            Clients without imported CAMS/KFintech transactions show zero
            balances. Valuations use the latest official AMFI NAV available at
            generation time ({fmtDate(new Date())}). Directory exports reflect
            the current list of provisioned profiles; use the Clients page for
            search, filters and edits.
          </p>
        </section>
      </div>
    </Shell>
  );
}
