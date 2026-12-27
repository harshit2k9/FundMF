import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { Shell, adminNav } from '../../components/Shell';
import { EmptyState, Loading, StatusBadge } from '../../components/ui';
import {
  clientStatus,
  fetchAdminRows,
  totalsFor,
  type AdminClientRow,
} from '../../lib/admin';
import { updateProfile, watchAllProfiles, watchSyncLogs } from '../../lib/data';
import {
  changeClass,
  fmtCurrency,
  fmtDateTime,
  fmtDuration,
  fmtSignedCurrency,
  fmtSignedPercent,
  initials,
} from '../../lib/format';
import type { SyncLogEntry, UserProfile } from '../../lib/types';

/** Admin landing: book of business, approval queue, largest portfolios, sync health. */
export default function AdminOverviewPage() {
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [rows, setRows] = useState<AdminClientRow[]>([]);
  const [valuing, setValuing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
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
    const unsubscribe = watchSyncLogs(
      (next) => setLogs(next),
      () => {
        // Sync history is optional on this page.
      },
      5,
    );
    return unsubscribe;
  }, [reloadKey]);

  useEffect(() => {
    setValuing(true);
    const sorted = [...profiles].sort((a, b) =>
      (a.fullName || a.email).localeCompare(b.fullName || b.email),
    );
    const rows_ = sorted;
    if (rows_.length === 0) {
      setRows([]);
      setValuing(false);
      return;
    }
    let cancelled = false;
    void fetchAdminRows(rows_)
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

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const totals = useMemo(() => totalsFor(rows), [rows]);

  const pending = useMemo(
    () =>
      rows.filter(
        ({ profile }) =>
          clientStatus(profile) === 'pending' && !held.has(profile.email),
      ),
    [rows, held],
  );

  const largest = useMemo(
    () =>
      rows
        .filter(({ summary }) => summary.currentValue > 0)
        .sort((a, b) => b.summary.currentValue - a.summary.currentValue)
        .slice(0, 5),
    [rows],
  );

  const lastLog = logs[0] ?? null;

  async function approve(profile: UserProfile) {
    setBusyEmail(profile.email);
    setError(null);
    try {
      await updateProfile({ ...profile, isApproved: true });
    } catch (caught) {
      setError((caught as Error).message || 'Could not approve the client.');
    } finally {
      setBusyEmail(null);
    }
  }

  return (
    <Shell
      items={adminNav}
      title="Overview"
      subtitle={
        valuing && profiles.length > 0
          ? 'Valuing client portfolios…'
          : `${totals.clients} clients · ${totals.active} active · ${totals.pending} pending approval`
      }
      actions={
        <>
          <button type="button" className="btn btn-outline btn-sm" onClick={refresh}>
            ⟳ Refresh
          </button>
          <Link className="btn btn-primary btn-sm" to="/admin/sync">
            ⟳ Run sync
          </Link>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        {loading ? <Loading label="Loading overview…" /> : null}
        {error ? <div className="alert alert-error">{error}</div> : null}

        <div className="metrics">
          <div className="metric">
            <span className="metric-label">Assets managed</span>
            <span className="metric-value">{fmtCurrency(totals.aum)}</span>
            <span className="metric-hint">
              {valuing ? 'Valuing…' : `${totals.fundedClients} funded clients`}
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">Total invested</span>
            <span className="metric-value">{fmtCurrency(totals.invested)}</span>
            <span className="metric-hint">{totals.schemes} active scheme holdings</span>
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
          <div className="metric">
            <span className="metric-label">Clients</span>
            <span className="metric-value">{totals.clients}</span>
            <span className="metric-hint">
              {totals.active} active · {totals.pending} pending · {totals.unclaimed} unclaimed
            </span>
          </div>
        </div>

        <div className="two-col">
          <section className="card">
            <div className="card-head">
              <span className="section-title">Approval queue</span>
              <span className="tiny muted">
                {pending.length === 0
                  ? 'Nobody is waiting'
                  : `${pending.length} awaiting approval`}
              </span>
            </div>
            {pending.length === 0 ? (
              <EmptyState title="No pending approvals">
                Clients who sign up appear here until you approve them.
              </EmptyState>
            ) : (
              <div className="queue">
                {pending.map(({ profile }) => (
                  <div className="queue-row" key={profile.email}>
                    <div className="avatar" style={{ width: 36, height: 36, fontSize: 12.5 }}>
                      {initials(profile.fullName)}
                    </div>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{profile.fullName || '—'}</div>
                      <div className="tiny muted" style={{ wordBreak: 'break-word' }}>
                        {profile.email}
                      </div>
                      <div className="tiny faint">
                        Signed up {fmtDateTime(profile.linkedAt ?? profile.createdAt ?? null)}
                      </div>
                    </div>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyEmail === profile.email}
                        onClick={() => void approve(profile)}
                      >
                        {busyEmail === profile.email ? 'Approving…' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          setHeld((current) => new Set(current).add(profile.email))
                        }
                      >
                        Hold
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="tiny muted" style={{ marginTop: 12 }}>
              Held clients stay pending and are not approved. All clients are on
              the <Link className="link-arrow" to="/admin/clients">Clients</Link> page.
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <span className="section-title">Largest portfolios</span>
              <span className="tiny muted">Top 5 by current value</span>
            </div>
            {largest.length === 0 ? (
              <EmptyState title="No funded portfolios yet">
                Portfolios appear here after statements are synced.
              </EmptyState>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {largest.map(({ profile, summary }, index) => {
                  const ret =
                    summary.totalInvested > 0
                      ? (summary.absolutePnl / summary.totalInvested) * 100
                      : 0;
                  const width =
                    largest[0].summary.currentValue > 0
                      ? (summary.currentValue / largest[0].summary.currentValue) * 100
                      : 0;
                  return (
                    <Link
                      key={profile.email}
                      className="rank-row"
                      to={`/admin/clients/${encodeURIComponent(profile.email)}`}
                    >
                      <span className="rank-no">{index + 1}</span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="rank-name">
                          {profile.fullName || profile.email}
                        </span>
                        <span className="rank-track">
                          <span style={{ width: `${Math.max(4, width)}%` }} />
                        </span>
                        <span className="rank-sub">
                          {profile.clientId || '—'} · {summary.holdings.length} scheme(s)
                        </span>
                      </span>
                      <span className="rank-value">
                        <strong>{fmtCurrency(summary.currentValue)}</strong>
                        <span className={changeClass(summary.absolutePnl)}>
                          {fmtSignedPercent(ret)}
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <section className="card">
          <div className="card-head">
            <span className="section-title">Sync health</span>
            {lastLog ? <StatusBadge status={lastLog.status} /> : null}
          </div>
          {lastLog ? (
            <>
              <div className="sync-grid">
                <div>
                  <span>Last run</span>
                  <strong>{fmtDateTime(lastLog.startedAt ?? null)}</strong>
                </div>
                <div>
                  <span>Trigger</span>
                  <strong>
                    {lastLog.trigger || 'scheduled'}
                    {lastLog.source ? ` · ${lastLog.source.toUpperCase()}` : ''}
                  </strong>
                </div>
                <div>
                  <span>Emails</span>
                  <strong>{lastLog.messagesScanned}</strong>
                </div>
                <div>
                  <span>New rows</span>
                  <strong>{lastLog.transactionsCreated}</strong>
                </div>
                <div>
                  <span>Duplicates</span>
                  <strong>{lastLog.duplicatesSkipped}</strong>
                </div>
                <div>
                  <span>Duration</span>
                  <strong>{fmtDuration(lastLog.durationMs)}</strong>
                </div>
              </div>
              {lastLog.errors.length > 0 ? (
                <div className="alert alert-warning" style={{ marginTop: 12 }}>
                  {lastLog.errors.slice(0, 3).map((entry) => (
                    <div key={entry} style={{ marginBottom: 3 }}>
                      {entry}
                    </div>
                  ))}
                  {lastLog.errors.length > 3 ? (
                    <div>+{lastLog.errors.length - 3} more in the sync log.</div>
                  ) : null}
                </div>
              ) : null}
              {lastLog.errorMessage ? (
                <div className="alert alert-error" style={{ marginTop: 12 }}>
                  {lastLog.errorMessage}
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState title="No sync runs yet">
              Run the first statement sync to scan CAMS and KFintech emails.
            </EmptyState>
          )}
          <div className="row" style={{ marginTop: 14, gap: 10, flexWrap: 'wrap' }}>
            <Link className="btn btn-outline btn-sm" to="/admin/sync">
              Open statement sync →
            </Link>
            <Link className="btn btn-ghost btn-sm" to="/admin/reports">
              Reports &amp; exports →
            </Link>
          </div>
        </section>
      </div>
    </Shell>
  );
}
