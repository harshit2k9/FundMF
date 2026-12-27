import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { DownloadApkButton } from '../components/DownloadApk';
import { Shell, investorNav } from '../components/Shell';
import { Field } from '../components/ui';
import { authErrorMessage, useAuth } from '../lib/auth';
import { watchTransactionsForPan } from '../lib/data';
import { SUPPORT_EMAIL } from '../lib/firebase';
import {
  changeClass,
  fmtCurrency,
  fmtDate,
  fmtDateTime,
  fmtSignedCurrency,
  fmtSignedPercent,
  initials,
  maskPan,
} from '../lib/format';
import { summaryForTransactions } from '../lib/portfolio';
import type { PortfolioSummary } from '../lib/types';
import { validateConfirmPassword, validatePassword } from '../lib/validators';

export default function ProfilePage() {
  const { profile, user, changePassword, signOut } = useAuth();
  const navigate = useNavigate();

  const [showPan, setShowPan] = useState(false);
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pan = profile?.pan ?? '';

  useEffect(() => {
    if (!pan) {
      setSummary(null);
      setSnapshotLoading(false);
      return;
    }
    let cancelled = false;
    let recompute = 0;
    setSnapshotLoading(true);
    const unsubscribe = watchTransactionsForPan(
      pan,
      (rows) => {
        const run = ++recompute;
        void summaryForTransactions(rows)
          .then((next) => {
            if (cancelled || run !== recompute) return;
            setSummary(next);
            setSnapshotLoading(false);
          })
          .catch(() => {
            if (cancelled) return;
            setSummary(null);
            setSnapshotLoading(false);
          });
      },
      () => {
        if (cancelled) return;
        setSnapshotLoading(false);
      },
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [pan]);

  async function handlePasswordChange(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const nextErrors = {
      current: currentPassword ? null : 'Enter your current password',
      next: validatePassword(newPassword),
      confirm: validateConfirmPassword(confirmPassword, newPassword),
    };
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setNotice('Password updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  const status = !profile?.uid
    ? 'Unclaimed'
    : profile?.isApproved
      ? 'Active'
      : 'Pending approval';

  const updateSubject = `Profile update request - ${profile?.fullName ?? ''}`.trim();
  const updateBody = [
    'Hello Fundmf team,',
    '',
    'Please update my profile details.',
    '',
    `Name: ${profile?.fullName ?? ''}`,
    `Client ID: ${profile?.clientId ?? ''}`,
    `PAN: ${profile?.pan ?? ''}`,
    `Phone: ${profile?.phone ?? ''}`,
    `Email: ${profile?.email ?? user?.email ?? ''}`,
    '',
    'Changes needed:',
    '',
  ].join('\n');
  const updateHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    updateSubject,
  )}&body=${encodeURIComponent(updateBody)}`;

  return (
    <Shell items={investorNav} title="Profile" subtitle={user?.email ?? ''}>
      <div className="profile-grid">
        <div className="stack" style={{ gap: 16 }}>
          <section className="card">
            <div className="row" style={{ gap: 14 }}>
              <div className="avatar" style={{ width: 54, height: 54, fontSize: 19 }}>
                {initials(profile?.fullName ?? '')}
              </div>
              <div className="grow">
                <div className="serif" style={{ fontSize: 21, lineHeight: 1.2 }}>
                  {profile?.fullName || 'Investor'}
                </div>
                <div
                  className="small muted"
                  style={{ marginTop: 3, wordBreak: 'break-word' }}
                >
                  {user?.email ?? '—'}
                </div>
              </div>
              <span className={`badge ${profile?.isApproved ? 'success' : 'partial'}`}>
                {status}
              </span>
            </div>

            <div className="info-list" style={{ marginTop: 18 }}>
              <div className="info-row">
                <span>Client ID</span>
                <strong>{profile?.clientId || '—'}</strong>
              </div>
              <div className="info-row">
                <span>PAN</span>
                <strong className="pan-cell">
                  <span className="mono">
                    {profile?.pan ? (showPan ? profile.pan : maskPan(profile.pan)) : '—'}
                  </span>
                  {profile?.pan ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={showPan ? 'Hide PAN' : 'Show PAN'}
                      onClick={() => setShowPan((value) => !value)}
                    >
                      {showPan ? 'Hide' : 'Show'}
                    </button>
                  ) : null}
                </strong>
              </div>
              <div className="info-row">
                <span>Phone</span>
                <strong>{profile?.phone || '—'}</strong>
              </div>
              <div className="info-row">
                <span>Status</span>
                <strong>{status}</strong>
              </div>
              <div className="info-row">
                <span>Linked on</span>
                <strong>
                  {profile?.uid ? fmtDate(profile.linkedAt ?? null) : 'Not yet'}
                </strong>
              </div>
              <div className="info-row">
                <span>Member since</span>
                <strong>{fmtDate(profile?.createdAt ?? null)}</strong>
              </div>
              <div className="info-row">
                <span>Last sign-in</span>
                <strong>{fmtDateTime(profile?.lastLoginAt ?? null)}</strong>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <span className="section-title">Portfolio snapshot</span>
              <Link className="link-arrow" to="/dashboard">
                Open overview →
              </Link>
            </div>
            {snapshotLoading ? (
              <div className="small muted">Valuing your portfolio…</div>
            ) : summary && summary.holdings.length > 0 ? (
              <>
                <div className="snapshot-grid">
                  <div>
                    <span>Current value</span>
                    <strong>{fmtCurrency(summary.currentValue)}</strong>
                  </div>
                  <div>
                    <span>Invested</span>
                    <strong>{fmtCurrency(summary.totalInvested)}</strong>
                  </div>
                  <div>
                    <span>Unrealised P&amp;L</span>
                    <strong className={changeClass(summary.absolutePnl)}>
                      {fmtSignedCurrency(summary.absolutePnl)}
                    </strong>
                    <em className={changeClass(summary.absolutePnl)}>
                      {fmtSignedPercent(summary.returnPercent)}
                    </em>
                  </div>
                </div>
                <div className="tiny muted" style={{ marginTop: 12 }}>
                  {summary.holdings.length} active scheme(s) · valued as of{' '}
                  {fmtDate(summary.asOf)} at official AMFI NAVs.
                </div>
              </>
            ) : (
              <div className="small muted">
                No synced holdings yet. Your snapshot appears once statements are
                imported for PAN {profile?.pan ? maskPan(profile.pan) : '—'}.
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <span className="section-title">Profile details</span>
              <span className="tiny muted">Name, PAN, phone, email</span>
            </div>
            <p className="small muted" style={{ marginBottom: 14, lineHeight: 1.6 }}>
              Your name, PAN, phone and email are managed by the Fundmf team so
              statements always map to the right folios. Send a request and we
              will update your profile.
            </p>
            <a className="btn btn-outline btn-block" href={updateHref}>
              ✉ Request profile update
            </a>
            <div className="tiny muted" style={{ marginTop: 12 }}>
              Opens your mail app with a request to{' '}
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
            </div>
          </section>
        </div>

        <div className="stack" style={{ gap: 16 }}>
          <section className="card">
            <div className="card-head">
              <span className="section-title">Security</span>
              <span className="tiny muted">Change password</span>
            </div>
            <form className="stack" onSubmit={handlePasswordChange} noValidate>
              <Field label="Current password" error={errors.current}>
                <input
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
              </Field>
              <Field label="New password" error={errors.next}>
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                />
              </Field>
              <Field label="Confirm new password" error={errors.confirm}>
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
              </Field>

              {error ? <div className="alert alert-error">{error}</div> : null}
              {notice ? <div className="alert alert-success">{notice}</div> : null}

              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? <span className="spinner on-dark" /> : null}
                Update password
              </button>
            </form>
          </section>

          <section className="card">
            <div className="card-head">
              <span className="section-title">Android app</span>
              <span className="tiny muted">Same account, same ledger</span>
            </div>
            <p className="small muted" style={{ marginBottom: 14, lineHeight: 1.6 }}>
              Prefer the native app? Your portfolio, transactions and scheme
              details are available on Android too.
            </p>
            <DownloadApkButton className="btn btn-accent btn-block" label="Download APK" />
          </section>

          <section className="card">
            <div className="card-head">
              <span className="section-title">Session</span>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-block"
              onClick={() => {
                void signOut().then(() => navigate('/'));
              }}
            >
              Sign out
            </button>
          </section>

          <div className="alert alert-info">
            Questions about your folios or statements? Write to{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
          </div>
        </div>
      </div>
    </Shell>
  );
}
