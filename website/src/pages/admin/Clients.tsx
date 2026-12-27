import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { Shell, adminNav } from '../../components/Shell';
import { AccountBadge, EmptyState, Field, Loading, Modal } from '../../components/ui';
import { useIsMobile } from '../../hooks/useMediaQuery';
import {
  clientStatus,
  fetchAdminRows,
  totalsFor,
  type AdminClientRow,
  type ClientStatusFilter,
} from '../../lib/admin';
import {
  createProfile,
  deleteProfile,
  updateProfile,
  watchAllProfiles,
} from '../../lib/data';
import {
  changeClass,
  fmtCurrency,
  fmtDate,
  fmtSignedCurrency,
  fmtSignedPercent,
  initials,
  maskPan,
} from '../../lib/format';
import { normalizeEmail } from '../../lib/validators';
import {
  validateEmail,
  validatePan,
  validatePhone,
  validateRequired,
} from '../../lib/validators';
import { emptySummary } from '../../lib/portfolio';
import type { PortfolioSummary, UserProfile } from '../../lib/types';

interface Draft {
  email: string;
  fullName: string;
  pan: string;
  phone: string;
  clientId: string;
  isApproved: boolean;
}

type ClientSort = 'name' | 'value' | 'return';

const emptyDraft: Draft = {
  email: '',
  fullName: '',
  pan: '',
  phone: '',
  clientId: '',
  isApproved: true,
};

const returnPercentOf = (summary: PortfolioSummary): number =>
  summary.totalInvested > 0
    ? (summary.absolutePnl / summary.totalInvested) * 100
    : 0;

export default function AdminClientsPage() {
  const isMobile = useIsMobile();
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [rows, setRows] = useState<AdminClientRow[]>([]);
  const [valuing, setValuing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ClientStatusFilter>('all');
  const [sortBy, setSortBy] = useState<ClientSort>('name');
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string | null>>({});
  const [saving, setSaving] = useState(false);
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

  const counts = useMemo(() => {
    const base = { all: profiles.length, active: 0, pending: 0, unclaimed: 0 };
    for (const profile of profiles) {
      const status = clientStatus(profile);
      base[status] += 1;
    }
    return base;
  }, [profiles]);

  const visibleRows = useMemo<AdminClientRow[]>(() => {
    const source: AdminClientRow[] =
      rows.length > 0 || !valuing
        ? rows
        : profiles.map((profile) => ({ profile, summary: emptySummary() }));
    const needle = search.trim().toLowerCase();
    const filtered = source.filter(({ profile }) => {
      if (statusFilter !== 'all' && clientStatus(profile) !== statusFilter) return false;
      if (!needle) return true;
      return (
        profile.fullName.toLowerCase().includes(needle) ||
        profile.email.toLowerCase().includes(needle) ||
        profile.pan.toLowerCase().includes(needle) ||
        profile.phone.toLowerCase().includes(needle) ||
        profile.clientId.toLowerCase().includes(needle)
      );
    });
    return filtered.sort((a, b) => {
      if (sortBy === 'value') {
        return b.summary.currentValue - a.summary.currentValue;
      }
      if (sortBy === 'return') {
        const aReturn =
          a.summary.totalInvested > 0 ? returnPercentOf(a.summary) : -Infinity;
        const bReturn =
          b.summary.totalInvested > 0 ? returnPercentOf(b.summary) : -Infinity;
        return bReturn - aReturn;
      }
      return (a.profile.fullName || a.profile.email).localeCompare(
        b.profile.fullName || b.profile.email,
      );
    });
  }, [rows, valuing, profiles, search, statusFilter, sortBy]);

  function openCreate() {
    setEditing(null);
    setDraft({ ...emptyDraft });
    setFormErrors({});
  }

  function openEdit(profile: UserProfile) {
    setEditing(profile);
    setDraft({
      email: profile.email,
      fullName: profile.fullName,
      pan: profile.pan,
      phone: profile.phone,
      clientId: profile.clientId,
      isApproved: profile.isApproved,
    });
    setFormErrors({});
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft) return;

    const nextErrors = {
      email: editing ? null : validateEmail(draft.email),
      fullName: validateRequired(draft.fullName, 'Full name'),
      pan: validatePan(draft.pan),
      phone: validatePhone(draft.phone),
    };
    setFormErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await updateProfile({ ...editing, ...draft });
      } else {
        await createProfile({
          email: normalizeEmail(draft.email),
          fullName: draft.fullName,
          pan: draft.pan,
          phone: draft.phone,
          clientId: draft.clientId,
          isApproved: draft.isApproved,
          uid: '',
        });
      }
      setDraft(null);
      setEditing(null);
    } catch (caught) {
      setError((caught as Error).message || 'Could not save the client.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleApproval(profile: UserProfile) {
    setError(null);
    try {
      await updateProfile({ ...profile, isApproved: !profile.isApproved });
    } catch (caught) {
      setError((caught as Error).message || 'Could not update approval.');
    }
  }

  async function remove(profile: UserProfile) {
    const confirmed = window.confirm(
      `Delete ${profile.fullName || profile.email}? Their transactions stay in Firestore, but the login loses access.`,
    );
    if (!confirmed) return;
    setError(null);
    try {
      await deleteProfile(profile.email);
    } catch (caught) {
      setError((caught as Error).message || 'Could not delete the client.');
    }
  }

  const statusChips: Array<{ id: ClientStatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'active', label: 'Active', count: counts.active },
    { id: 'pending', label: 'Pending approval', count: counts.pending },
    { id: 'unclaimed', label: 'Unclaimed', count: counts.unclaimed },
  ];

  return (
    <Shell
      items={adminNav}
      title="Clients"
      subtitle={`${profiles.length} provisioned · ${counts.active} active · ${counts.pending} pending · admin directory`}
      actions={
        <>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            ⟳ Refresh
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            + New client
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <div className="metrics">
          <div className="metric">
            <span className="metric-label">Clients</span>
            <span className="metric-value">{totals.clients}</span>
            <span className="metric-hint">
              {totals.active} active · {totals.pending} pending · {totals.unclaimed} unclaimed
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">Total invested</span>
            <span className="metric-value">{fmtCurrency(totals.invested)}</span>
            <span className="metric-hint">
              {valuing ? 'Valuing…' : `${totals.fundedClients} funded clients`}
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">Assets managed</span>
            <span className="metric-value">{fmtCurrency(totals.aum)}</span>
            <span className="metric-hint">
              {valuing ? 'Valuing…' : `${totals.schemes} active scheme holdings`}
            </span>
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

        <div className="toolbar">
          <input
            className="input grow"
            placeholder="Search by name, email, PAN, phone or client ID…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select
            className="select"
            style={{ maxWidth: 190 }}
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value as ClientSort)}
            aria-label="Sort clients"
          >
            <option value="name">Sort: Name</option>
            <option value="value">Sort: Portfolio value</option>
            <option value="return">Sort: Return %</option>
          </select>
        </div>

        <div className="row wrap" style={{ gap: 6 }}>
          {statusChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`seg-btn${statusFilter === chip.id ? ' on' : ''}`}
              aria-pressed={statusFilter === chip.id}
              onClick={() => setStatusFilter(chip.id)}
            >
              {chip.label} <span className="seg-count">{chip.count}</span>
            </button>
          ))}
        </div>

        {loading ? <Loading label="Loading clients…" /> : null}
        {error ? <div className="alert alert-error">{error}</div> : null}

        {!loading && visibleRows.length === 0 ? (
          <div className="card">
            <EmptyState title="No clients found">
              {profiles.length === 0
                ? 'Provision a client with their email, PAN and phone so statements can be mapped to their portfolio.'
                : 'No client matches this search or status filter.'}
            </EmptyState>
          </div>
        ) : null}

        {!loading && visibleRows.length > 0 && isMobile ? (
          <div className="stack" style={{ gap: 10 }}>
            {visibleRows.map(({ profile, summary }) => {
              const status = clientStatus(profile);
              const funded = summary.holdings.length > 0;
              return (
                <div className="card" key={profile.email} style={{ padding: 16 }}>
                  <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                    <div className="avatar" style={{ width: 40, height: 40, fontSize: 14 }}>
                      {initials(profile.fullName)}
                    </div>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>
                        {profile.fullName || '—'}
                      </div>
                      <div className="tiny muted" style={{ wordBreak: 'break-word' }}>
                        {profile.email}
                      </div>
                      <div className="tiny muted" style={{ marginTop: 2 }}>
                        {profile.clientId || '—'} · {maskPan(profile.pan)}
                      </div>
                    </div>
                    <AccountBadge approved={profile.isApproved} linked={!!profile.uid} />
                  </div>

                  <div className="client-figures">
                    <div>
                      <span>Value</span>
                      <strong>{fmtCurrency(summary.currentValue)}</strong>
                    </div>
                    <div>
                      <span>Invested</span>
                      <strong>{fmtCurrency(summary.totalInvested)}</strong>
                    </div>
                    <div>
                      <span>Return</span>
                      <strong className={changeClass(summary.absolutePnl)}>
                        {funded ? fmtSignedPercent(returnPercentOf(summary)) : '—'}
                      </strong>
                    </div>
                  </div>

                  <div className="row wrap" style={{ marginTop: 12, gap: 6 }}>
                    <Link
                      className="btn btn-outline btn-sm"
                      to={`/admin/clients/${encodeURIComponent(profile.email)}`}
                    >
                      Portfolio
                    </Link>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => openEdit(profile)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${status === 'pending' ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => void toggleApproval(profile)}
                    >
                      {profile.isApproved ? 'Revoke' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void remove(profile)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {!loading && visibleRows.length > 0 && !isMobile ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Client ID</th>
                  <th>Status</th>
                  <th className="num">Current value</th>
                  <th className="num">Return</th>
                  <th className="num" />
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(({ profile, summary }) => {
                  const status = clientStatus(profile);
                  const funded = summary.holdings.length > 0;
                  return (
                    <tr key={profile.email}>
                      <td>
                        <div className="row" style={{ gap: 10 }}>
                          <div
                            className="avatar"
                            style={{ width: 32, height: 32, fontSize: 11.5 }}
                          >
                            {initials(profile.fullName)}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600 }}>
                              {profile.fullName || '—'}
                            </div>
                            <div className="tiny muted">{profile.email}</div>
                            <div className="tiny faint">
                              {maskPan(profile.pan)}
                              {profile.phone ? ` · ${profile.phone}` : ''} · since{' '}
                              {fmtDate(profile.createdAt ?? null)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="small nowrap">{profile.clientId || '—'}</td>
                      <td>
                        <AccountBadge approved={profile.isApproved} linked={!!profile.uid} />
                      </td>
                      <td className="num">
                        <strong>{fmtCurrency(summary.currentValue)}</strong>
                        <div className="tiny muted">
                          {funded
                            ? `${summary.holdings.length} scheme(s)`
                            : valuing
                              ? 'Valuing…'
                              : 'No holdings'}
                        </div>
                      </td>
                      <td className="num">
                        <span
                          className={`badge ${funded ? (summary.absolutePnl >= 0 ? 'success' : 'failed') : 'neutral'}`}
                        >
                          {funded ? fmtSignedPercent(returnPercentOf(summary)) : '—'}
                        </span>
                      </td>
                      <td className="num">
                        <div
                          className="row"
                          style={{ justifyContent: 'flex-end', gap: 4 }}
                        >
                          <Link
                            className="btn btn-outline btn-sm"
                            to={`/admin/clients/${encodeURIComponent(profile.email)}`}
                          >
                            Portfolio
                          </Link>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => openEdit(profile)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${status === 'pending' ? 'btn-primary' : 'btn-ghost'}`}
                            onClick={() => void toggleApproval(profile)}
                          >
                            {profile.isApproved ? 'Revoke' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => void remove(profile)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {draft ? (
        <Modal
          title={editing ? 'Edit client' : 'New client'}
          ariaLabel={editing ? 'Edit client' : 'New client'}
          onClose={() => setDraft(null)}
        >
          <form className="stack" onSubmit={save} noValidate>
            <Field label="Email" error={formErrors.email}>
              <input
                className="input"
                type="email"
                value={draft.email}
                disabled={!!editing}
                onChange={(event) => setDraft({ ...draft, email: event.target.value })}
              />
            </Field>
            <Field label="Full name" error={formErrors.fullName}>
              <input
                className="input"
                value={draft.fullName}
                onChange={(event) => setDraft({ ...draft, fullName: event.target.value })}
              />
            </Field>
            <Field label="PAN" error={formErrors.pan}>
              <input
                className="input"
                value={draft.pan}
                placeholder="ABCDE1234F"
                onChange={(event) =>
                  setDraft({ ...draft, pan: event.target.value.toUpperCase() })
                }
              />
            </Field>
            <Field label="Phone" error={formErrors.phone}>
              <input
                className="input"
                value={draft.phone}
                placeholder="9876543210"
                onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
              />
            </Field>
            <Field label="Client ID (optional)">
              <input
                className="input"
                value={draft.clientId}
                placeholder="Generated automatically"
                onChange={(event) =>
                  setDraft({ ...draft, clientId: event.target.value })
                }
              />
            </Field>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={draft.isApproved}
                onChange={(event) =>
                  setDraft({ ...draft, isApproved: event.target.checked })
                }
              />
              Approved to view the dashboard
            </label>

            <button className="btn btn-primary btn-block" type="submit" disabled={saving}>
              {saving ? <span className="spinner on-dark" /> : null}
              {editing ? 'Save changes' : 'Create client'}
            </button>
          </form>
        </Modal>
      ) : null}
    </Shell>
  );
}
