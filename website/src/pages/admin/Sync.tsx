import { useEffect, useState } from 'react';

import { Shell, adminNav } from '../../components/Shell';
import { StatusBadge } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { triggerManualSync, watchSyncLogs } from '../../lib/data';
import { fmtDateTime, fmtDuration } from '../../lib/format';
import type { SyncLogEntry, SyncResult } from '../../lib/types';

const STEPS = [
  {
    title: 'Scan unread statements',
    body: 'Looks for unread CAMS and KFintech emails with CSV or password-protected zip attachments.',
  },
  {
    title: 'Map folios to clients',
    body: 'Reads the investor master and matches every folio to the provisioned client PAN.',
  },
  {
    title: 'Resolve AMFI scheme codes',
    body: 'Converts registrar scheme codes to AMFI codes by name and stores them on each transaction.',
  },
  {
    title: 'Write to Firestore',
    body: 'New rows are added once; duplicates are skipped. Every run is recorded in the sync log.',
  },
];

const GMAIL_QUERY = [
  'CAMS: from:donotreply@camsonline.com has:attachment (filename:zip OR filename:csv) is:unread',
  'KFintech: from:distributorcare@kfintech.com is:unread',
].join('\n');

export default function AdminSyncPage() {
  const { user } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [logsError, setLogsError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = watchSyncLogs(
      (next) => {
        setLogs(next);
        setLogsError(null);
      },
      (caught) => setLogsError(caught.message || 'Could not load the sync history.'),
      25,
    );
    return unsubscribe;
  }, []);

  async function runSync() {
    if (!user) return;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const token = await user.getIdToken();
      setResult(await triggerManualSync(token));
    } catch (caught) {
      setError((caught as Error).message || 'The sync failed.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <Shell
      items={adminNav}
      title="Statement sync"
      subtitle="Gmail → CAMS / KFintech statements → Firestore"
    >
      <div className="stack" style={{ gap: 16 }}>
        <section className="card">
          <div className="row-between" style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 }}>
            <div style={{ maxWidth: 560 }}>
              <span className="eyebrow">Manual run</span>
              <h2 className="serif" style={{ fontSize: 26, marginTop: 10, lineHeight: 1.2 }}>
                Sync statements now.
              </h2>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.65 }}>
                Runs the same pipeline as the daily 9:00 AM IST schedule. Scans
                unread CAMS and KFintech statement emails, maps folios and writes
                new transactions to Firestore. Runs are rate-limited to ten per
                minute.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => void runSync()}
              disabled={running}
            >
              {running ? <span className="spinner on-dark" /> : <span aria-hidden="true">⟳</span>}
              {running ? 'Scanning inbox…' : 'Run sync now'}
            </button>
          </div>

          <div className="query-wrap">
            <div className="metric-label">Gmail query</div>
            <pre className="query-block">{GMAIL_QUERY}</pre>
          </div>

          <div className="l-steps" style={{ marginTop: 20 }}>
            {STEPS.map((step, index) => (
              <div className="l-step" key={step.title} style={{ padding: 16 }}>
                <div className="l-feature-no" style={{ fontFamily: 'var(--serif)' }}>
                  0{index + 1}
                </div>
                <h3 className="serif" style={{ fontSize: 16, marginTop: 6 }}>
                  {step.title}
                </h3>
                <p className="small muted" style={{ marginTop: 6, lineHeight: 1.6 }}>
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {error ? <div className="alert alert-error">{error}</div> : null}

        {result ? (
          <section className="card">
            <div className="card-head">
              <span className="section-title">Latest run</span>
              <div className="row" style={{ gap: 8 }}>
                {result.source ? (
                  <span className="chip">{result.source.toUpperCase()}</span>
                ) : null}
                <span className="chip">{result.trigger || 'manual'}</span>
                <StatusBadge status={result.status} />
              </div>
            </div>
            <div
              className="metrics"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}
            >
              <div className="metric" style={{ padding: '12px 14px' }}>
                <span className="metric-label">Emails</span>
                <span className="metric-value" style={{ fontSize: 20 }}>
                  {result.messagesScanned}
                </span>
              </div>
              <div className="metric" style={{ padding: '12px 14px' }}>
                <span className="metric-label">Attachments</span>
                <span className="metric-value" style={{ fontSize: 20 }}>
                  {result.attachmentsParsed}
                </span>
              </div>
              <div className="metric" style={{ padding: '12px 14px' }}>
                <span className="metric-label">Folios mapped</span>
                <span className="metric-value" style={{ fontSize: 20 }}>
                  {result.foliosMapped}
                </span>
              </div>
              <div className="metric" style={{ padding: '12px 14px' }}>
                <span className="metric-label">Unmapped rows</span>
                <span className="metric-value" style={{ fontSize: 20 }}>
                  {result.unmappedRows}
                </span>
              </div>
              <div className="metric" style={{ padding: '12px 14px' }}>
                <span className="metric-label">New rows</span>
                <span className="metric-value gain" style={{ fontSize: 20 }}>
                  {result.transactionsCreated}
                </span>
              </div>
              <div className="metric" style={{ padding: '12px 14px' }}>
                <span className="metric-label">Duplicates</span>
                <span className="metric-value" style={{ fontSize: 20 }}>
                  {result.duplicatesSkipped}
                </span>
              </div>
              <div className="metric" style={{ padding: '12px 14px' }}>
                <span className="metric-label">Duration</span>
                <span className="metric-value" style={{ fontSize: 20 }}>
                  {fmtDuration(result.durationMs)}
                </span>
              </div>
              <div className="metric" style={{ padding: '12px 14px' }}>
                <span className="metric-label">Errors</span>
                <span className={`metric-value ${result.errors.length > 0 ? 'loss' : ''}`} style={{ fontSize: 20 }}>
                  {result.errors.length}
                </span>
              </div>
            </div>
            {result.errors.length > 0 ? (
              <div className="alert alert-error" style={{ marginTop: 14 }}>
                {result.errors.map((entry) => (
                  <div key={entry} style={{ marginBottom: 4 }}>
                    {entry}
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="card">
          <div className="card-head">
            <span className="section-title">Run history</span>
            <span className="tiny muted">Latest {logs.length} sync log entries</span>
          </div>
          {logsError ? <div className="alert alert-error">{logsError}</div> : null}
          {logs.length === 0 && !logsError ? (
            <div className="empty">
              <div className="empty-title">No sync runs recorded yet</div>
              <div className="small">
                Run a manual sync above, or wait for the 9:00 AM IST schedule.
              </div>
            </div>
          ) : null}
          {logs.length > 0 ? (
            <div className="sync-log-list">
              {logs.map((log) => (
                <article className="sync-log" key={log.id}>
                  <div className="sync-log-head">
                    <StatusBadge status={log.status} />
                    <span className="chip">{log.trigger || 'scheduled'}</span>
                    {log.source ? (
                      <span className="chip chip-terra">{log.source.toUpperCase()}</span>
                    ) : null}
                    <span className="tiny muted" style={{ marginLeft: 'auto' }}>
                      {fmtDateTime(log.startedAt ?? null)}
                    </span>
                  </div>
                  <div className="sync-log-counts">
                    <span>
                      Emails <strong>{log.messagesScanned}</strong>
                    </span>
                    {log.attachmentsParsed > 0 ? (
                      <span>
                        Attachments <strong>{log.attachmentsParsed}</strong>
                      </span>
                    ) : null}
                    <span>
                      Folios <strong>{log.foliosMapped}</strong>
                    </span>
                    <span>
                      Unmapped <strong>{log.unmappedRows}</strong>
                    </span>
                    <span>
                      New rows <strong className="gain">{log.transactionsCreated}</strong>
                    </span>
                    <span>
                      Duplicates <strong>{log.duplicatesSkipped}</strong>
                    </span>
                    <span>
                      Duration <strong>{fmtDuration(log.durationMs)}</strong>
                    </span>
                    {log.actor ? (
                      <span>
                        By <strong>{log.actor}</strong>
                      </span>
                    ) : null}
                  </div>
                  {log.errorMessage ? (
                    <div className="sync-log-error">{log.errorMessage}</div>
                  ) : null}
                  {log.errors.length > 0 ? (
                    <div className="sync-log-error">
                      {log.errors.slice(0, 3).map((entry) => (
                        <div key={entry}>{entry}</div>
                      ))}
                      {log.errors.length > 3 ? (
                        <div>+{log.errors.length - 3} more error(s)</div>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </Shell>
  );
}
