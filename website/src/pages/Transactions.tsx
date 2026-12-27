import { useEffect, useMemo, useState } from 'react';

import { Shell, investorNav } from '../components/Shell';
import { EmptyState, Loading, Modal } from '../components/ui';
import { useIsMobile } from '../hooks/useMediaQuery';
import { useAuth } from '../lib/auth';
import { watchTransactionsForPan } from '../lib/data';
import {
  changeClass,
  fmtCurrency,
  fmtDate,
  fmtNav,
  fmtUnits,
} from '../lib/format';
import type { FundTransaction, TransactionKind } from '../lib/types';

const KINDS: Array<TransactionKind | 'All'> = [
  'All',
  'Purchase',
  'SIP',
  'Redemption',
  'Switch-In',
  'Switch-Out',
  'Other',
];

const isInflow = (kind: TransactionKind): boolean =>
  kind === 'Purchase' || kind === 'SIP' || kind === 'Switch-In';

const csvCell = (value: string | number): string => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export default function TransactionsPage() {
  const { profile } = useAuth();
  const pan = profile?.pan ?? '';
  const isMobile = useIsMobile();

  const [transactions, setTransactions] = useState<FundTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<TransactionKind | 'All'>('All');
  const [selected, setSelected] = useState<FundTransaction | null>(null);

  useEffect(() => {
    if (!pan) {
      setTransactions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsubscribe = watchTransactionsForPan(
      pan,
      (rows) => {
        setTransactions(rows);
        setLoading(false);
      },
      (caught) => {
        setError(caught.message || 'Could not load transactions.');
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [pan]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return transactions.filter((transaction) => {
      if (kind !== 'All' && transaction.kind !== kind) return false;
      if (!needle) return true;
      return (
        transaction.schemeName.toLowerCase().includes(needle) ||
        transaction.folioNumber.toLowerCase().includes(needle) ||
        transaction.rawType.toLowerCase().includes(needle)
      );
    });
  }, [transactions, search, kind]);

  const totals = useMemo(() => {
    let invested = 0;
    let redeemed = 0;
    for (const transaction of filtered) {
      if (isInflow(transaction.kind)) invested += Math.abs(transaction.amount);
      else if (transaction.kind === 'Redemption' || transaction.kind === 'Switch-Out') {
        redeemed += Math.abs(transaction.amount);
      }
    }
    return { invested, redeemed };
  }, [filtered]);

  function exportCsv() {
    const header = [
      'Date',
      'Scheme',
      'Folio',
      'Type',
      'Amount',
      'Units',
      'NAV',
      'PAN',
      'Transaction ID',
    ];
    const rows = filtered.map((transaction) => [
      fmtDate(transaction.transactionDate),
      transaction.schemeName,
      transaction.folioNumber,
      transaction.rawType || transaction.kind,
      transaction.amount.toFixed(2),
      transaction.units.toFixed(3),
      transaction.purchaseNav.toFixed(4),
      transaction.pan,
      transaction.transactionId,
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fundmf-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Shell
      items={investorNav}
      title="Transactions"
      subtitle={`${filtered.length} of ${transactions.length} statement rows`}
      actions={
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={exportCsv}
          disabled={filtered.length === 0}
        >
          ↓ Export CSV
        </button>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <div className="metrics">
          <div className="metric">
            <span className="metric-label">Money in</span>
            <span className="metric-value gain">{fmtCurrency(totals.invested)}</span>
            <span className="metric-hint">Purchases, SIPs and switch-ins</span>
          </div>
          <div className="metric">
            <span className="metric-label">Money out</span>
            <span className="metric-value loss">{fmtCurrency(totals.redeemed)}</span>
            <span className="metric-hint">Redemptions and switch-outs</span>
          </div>
          <div className="metric">
            <span className="metric-label">Rows shown</span>
            <span className="metric-value">{filtered.length}</span>
            <span className="metric-hint">of {transactions.length} total</span>
          </div>
          <div className="metric">
            <span className="metric-label">Statement rows</span>
            <span className="metric-value">{transactions.length}</span>
            <span className="metric-hint">CAMS and KFintech</span>
          </div>
        </div>

        <div className="toolbar">
          <input
            className="input grow"
            style={{ minWidth: 180, flex: '2 1 240px' }}
            placeholder="Search scheme, folio or type…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select
            className="select"
            style={{ maxWidth: 210, flex: '1 1 160px' }}
            value={kind}
            onChange={(event) => setKind(event.target.value as TransactionKind | 'All')}
            aria-label="Transaction type"
          >
            {KINDS.map((option) => (
              <option key={option} value={option}>
                {option === 'All' ? 'All transaction types' : option}
              </option>
            ))}
          </select>
        </div>

        {loading ? <Loading label="Loading statements…" /> : null}
        {error ? <div className="alert alert-error">{error}</div> : null}

        {!loading && filtered.length === 0 ? (
          <div className="card">
            <EmptyState title="Nothing here yet">
              No transactions match this filter. Statements appear after the
              admin runs a CAMS or KFintech sync.
            </EmptyState>
          </div>
        ) : null}

        {!loading && filtered.length > 0 && isMobile ? (
          <div className="tx-list">
            {filtered.map((transaction) => (
              <button
                key={transaction.id}
                type="button"
                className="tx-item"
                onClick={() => setSelected(transaction)}
              >
                <span className={`tx-icon ${isInflow(transaction.kind) ? 'in' : 'out'}`}>
                  {isInflow(transaction.kind) ? '↓' : '↑'}
                </span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="tx-title">{transaction.schemeName}</span>
                  <span className="tx-sub">
                    {fmtDate(transaction.transactionDate)} · {transaction.kind} ·{' '}
                    {fmtUnits(transaction.units)} u
                  </span>
                </span>
                <span className={`tx-amount ${isInflow(transaction.kind) ? 'gain' : 'loss'}`}>
                  {isInflow(transaction.kind) ? '+' : '−'}
                  {fmtCurrency(transaction.amount)}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {!loading && filtered.length > 0 && !isMobile ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Scheme</th>
                  <th>Folio</th>
                  <th>Type</th>
                  <th className="num">Amount</th>
                  <th className="num">Units</th>
                  <th className="num">NAV</th>
                  <th className="num" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((transaction) => (
                  <tr key={transaction.id}>
                    <td className="nowrap">{fmtDate(transaction.transactionDate)}</td>
                    <td style={{ maxWidth: 320 }}>
                      <div style={{ fontWeight: 600 }}>{transaction.schemeName}</div>
                    </td>
                    <td className="muted small">{transaction.folioNumber || '—'}</td>
                    <td>
                      <span
                        className={`badge ${isInflow(transaction.kind) ? 'success' : 'neutral'}`}
                      >
                        {transaction.kind}
                      </span>
                    </td>
                    <td className={`num ${isInflow(transaction.kind) ? 'gain' : 'loss'}`}>
                      <strong>
                        {isInflow(transaction.kind) ? '+' : '−'}
                        {fmtCurrency(transaction.amount)}
                      </strong>
                    </td>
                    <td className="num">{fmtUnits(transaction.units)}</td>
                    <td className="num">{fmtNav(transaction.purchaseNav)}</td>
                    <td className="num">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setSelected(transaction)}
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {selected ? (
        <Modal title="Transaction detail" onClose={() => setSelected(null)}>
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontWeight: 600, lineHeight: 1.4 }}>{selected.schemeName}</div>
            <div className="tiny muted">
              {selected.schemeCode > 0
                ? `Stored scheme code ${selected.schemeCode}`
                : 'No scheme code stored'}
            </div>
          </div>

          <div className="info-list" style={{ padding: '2px 14px' }}>
            <div className="info-row">
              <span>Type</span>
              <strong>{selected.rawType || selected.kind}</strong>
            </div>
            <div className="info-row">
              <span>Date</span>
              <strong>{fmtDate(selected.transactionDate)}</strong>
            </div>
            <div className="info-row">
              <span>Amount</span>
              <strong className={changeClass(isInflow(selected.kind) ? 1 : -1)}>
                {isInflow(selected.kind) ? '+' : '−'}
                {fmtCurrency(selected.amount)}
              </strong>
            </div>
            <div className="info-row">
              <span>Units</span>
              <strong>{fmtUnits(selected.units)}</strong>
            </div>
            <div className="info-row">
              <span>NAV</span>
              <strong>{fmtNav(selected.purchaseNav)}</strong>
            </div>
            <div className="info-row">
              <span>Folio</span>
              <strong>{selected.folioNumber || '—'}</strong>
            </div>
            <div className="info-row">
              <span>PAN</span>
              <strong>{selected.pan}</strong>
            </div>
            <div className="info-row">
              <span>Transaction ID</span>
              <strong className="small">{selected.transactionId}</strong>
            </div>
            <div className="info-row">
              <span>Net units</span>
              <strong className={changeClass(isInflow(selected.kind) ? 1 : -1)}>
                {isInflow(selected.kind) ? '+' : '−'}
                {fmtUnits(selected.units)}
              </strong>
            </div>
          </div>
        </Modal>
      ) : null}
    </Shell>
  );
}
