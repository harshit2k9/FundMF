import { useState } from 'react';

import { Shell, adminNav } from '../../components/Shell';
import { StatusBadge } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { triggerManualSync } from '../../lib/data';
import { fmtDuration } from '../../lib/format';
import type { SyncResult } from '../../lib/types';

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

export default function AdminSyncPage() {
  const { user } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [running, setRunning] = useState(false);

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
          <div className="row-between" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={{ maxWidth: 560 }}>
              <span className="eyebrow">Manual run</span>
              <h2 className="serif" style={{ fontSize: 26, marginTop: 10, lineHeight: 1.2 }}>
                Sync statements now.
              </h2>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.65 }}>
                Runs the same pipeline as the daily 9:00 AM IST schedule. Scans
                unread statement emails, maps folios and writes new transactions
                to Firestore. Runs are rate-limited to ten per minute.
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

          <div className="l-steps" style={{ marginTop: 24 }}>
            {STEPS.map((step, index) => (
              <div className="l-step" key={step.title} style={{ padding: 18 }}>
                <div className="l-feature-no" style={{ fontFamily: 'var(--serif)' }}>
                  0{index + 1}
                </div>
                <h3 className="serif" style={{ fontSize: 17, marginTop: 6 }}>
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
              <StatusBadge status={result.status} />
            </div>
            <div className="metrics" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
              <div className="metric">
                <span className="metric-label">Emails</span>
                <span className="metric-value">{result.messagesScanned}</span>
              </div>
              <div className="metric">
                <span className="metric-label">Folios mapped</span>
                <span className="metric-value">{result.foliosMapped}</span>
              </div>
              <div className="metric">
                <span className="metric-label">New rows</span>
                <span className="metric-value">{result.transactionsCreated}</span>
              </div>
              <div className="metric">
                <span className="metric-label">Duplicates</span>
                <span className="metric-value">{result.duplicatesSkipped}</span>
              </div>
              <div className="metric">
                <span className="metric-label">Duration</span>
                <span className="metric-value">{fmtDuration(result.durationMs)}</span>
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
      </div>
    </Shell>
  );
}
