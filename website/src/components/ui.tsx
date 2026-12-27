import type { ReactNode } from 'react';

export function StatusBadge({ status }: { status: string }) {
  const value = (status ?? '').toLowerCase();
  const variant =
    value === 'success'
      ? 'success'
      : value === 'partial'
        ? 'partial'
        : value === 'failed' || value === 'error'
          ? 'failed'
          : 'neutral';
  return <span className={`badge ${variant}`}>{value || 'unknown'}</span>;
}

export function AccountBadge({
  approved,
  linked,
}: {
  approved: boolean;
  linked: boolean;
}) {
  const label = !linked ? 'unclaimed' : approved ? 'active' : 'pending';
  const variant = !linked ? 'neutral' : approved ? 'success' : 'partial';
  return <span className={`badge ${variant}`}>{label}</span>;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading-block">
      <span className="spinner" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children ? <div className="small">{children}</div> : null}
    </div>
  );
}

export function Field({
  label,
  children,
  error,
}: {
  label: string;
  children: ReactNode;
  error?: string | null;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {error ? <span className="input-error">{error}</span> : null}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  ariaLabel,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 className="modal-title">{title}</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
