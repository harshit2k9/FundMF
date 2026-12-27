import { Fragment, useEffect, useMemo, useState } from 'react';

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
import {
  downloadTransactionLedgerCsv,
  downloadTransactionLedgerPdf,
  isoDate,
  kindLabel,
} from '../lib/reports';
import type { FundTransaction, TransactionKind } from '../lib/types';

type Group = 'all' | 'in' | 'out';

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

const isOutflow = (kind: TransactionKind): boolean =>
  kind === 'Redemption' || kind === 'Switch-Out';

const monthLabel = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
});
const monthShort = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: 'numeric',
});

interface MonthGroup {
  key: string;
  label: string;
  rows: FundTransaction[];
  invested: number;
  redeemed: number;
}

export default function TransactionsPage() {
  const { profile } = useAuth();
  const pan = profile?.pan ?? '';
  const isMobile = useIsMobile();

  const [transactions, setTransactions] = useState<FundTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<Group>('all');
  const [kind, setKind] = useState<TransactionKind | 'All'>('All');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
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
        setTransactions(
          [...rows].sort(
            (a, b) =>
              b.transactionDate.getTime() - a.transactionDate.getTime(),
          ),
        );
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
      if (group === 'in' && !isInflow(transaction.kind)) return false;
      if (group === 'out' && !isOutflow(transaction.kind)) return false;
      if (kind !== 'All' && transaction.kind !== kind) return false;
      const day = isoDate(transaction.transactionDate);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
      if (!needle) return true;
      return (
        transaction.schemeName.toLowerCase().includes(needle) ||
        transaction.folioNumber.toLowerCase().includes(needle) ||
        transaction.rawType.toLowerCase().includes(needle) ||
        transaction.kind.toLowerCase().includes(needle) ||
        kindLabel(transaction.kind).toLowerCase().includes(needle) ||
        transaction.transactionId.toLowerCase().includes(needle)
      );
    });
  }, [transactions, search, group, kind, fromDate, toDate]);

  const totals = useMemo(() => {
    let purchases = 0;
    let redemptions = 0;
    for (const transaction of filtered) {
      if (isInflow(transaction.kind)) purchases += Math.abs(transaction.amount);
      else if (isOutflow(transaction.kind)) {
        redemptions += Math.abs(transaction.amount);
      }
    }
    return {
      entries: filtered.length,
      purchases,
      redemptions,
      net: purchases - redemptions,
    };
  }, [filtered]);

  const groups = useMemo(() => {
    const map = new Map<string, MonthGroup>();
    for (const transaction of filtered) {
      const date = transaction.transactionDate;
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      const entry =
        map.get(key) ??
        ({
          key,
          label: monthLabel.format(date),
          rows: [],
          invested: 0,
          redeemed: 0,
        } satisfies MonthGroup);
      entry.rows.push(transaction);
      if (isInflow(transaction.kind)) entry.invested += Math.abs(transaction.amount);
      else if (isOutflow(transaction.kind)) entry.redeemed += Math.abs(transaction.amount);
      map.set(key, entry);
    }
    return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
  }, [filtered]);

  const hasProfile = !!profile;

  return (
    <Shell
      items={investorNav}
      title="Transactions"
      subtitle={`${filtered.length} of ${transactions.length} statement rows`}
      actions={
        <>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              if (profile) downloadTransactionLedgerPdf(filtered, profile);
            }}
            disabled={!hasProfile || filtered.length === 0}
          >
            ↓ PDF
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              if (profile) downloadTransactionLedgerCsv(filtered, profile);
            }}
            disabled={!hasProfile || filtered.length === 0}
          >
            ↓ CSV
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <div className="metrics">
          <div className="metric">
            <span className="metric-label">Entries</span>
            <span className="metric-value">{totals.entries}</span>
            <span className="metric-hint">of {transactions.length} total</span>
          </div>
          <div className="metric">
            <span className="metric-label">Purchases</span>
            <span className="metric-value gain">{fmtCurrency(totals.purchases)}</span>
            <span className="metric-hint">Purchases, SIPs and switch-ins</span>
          </div>
          <div className="metric">
            <span className="metric-label">Redemptions</span>
            <span className="metric-value loss">{fmtCurrency(totals.redemptions)}</span>
            <span className="metric-hint">Redemptions and switch-outs</span>
          </div>
          <div className="metric">
            <span className="metric-label">Net</span>
            <span className={`metric-value ${changeClass(totals.net)}`}>
              {changeClass(totals.net) === 'gain' ? '+' : totals.net < 0 ? '−' : ''}
              {fmtCurrency(Math.abs(totals.net))}
            </span>
            <span className="metric-hint">Purchases minus redemptions</span>
          </div>
        </div>

        <div className="toolbar">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`seg-btn${group === 'all' ? ' on' : ''}`}
              onClick={() => setGroup('all')}
            >
              All
            </button>
            <button
              type="button"
              className={`seg-btn${group === 'in' ? ' on' : ''}`}
              onClick={() => setGroup('in')}
            >
              Purchases &amp; SIP
            </button>
            <button
              type="button"
              className={`seg-btn${group === 'out' ? ' on' : ''}`}
              onClick={() => setGroup('out')}
            >
              Redemptions
            </button>
          </div>
          <input
            className="input grow"
            style={{ minWidth: 180, flex: '2 1 220px' }}
            placeholder="Search scheme, folio, type or transaction ID…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search transactions"
          />
          <select
            className="select"
            style={{ maxWidth: 170, flex: '1 1 140px' }}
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
          <div className="date-range">
            <label>
              <span>From</span>
              <input
                className="input"
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(event) => setFromDate(event.target.value)}
              />
            </label>
            <label>
              <span>To</span>
              <input
                className="input"
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(event) => setToDate(event.target.value)}
              />
            </label>
            {fromDate || toDate ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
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
          <div className="stack" style={{ gap: 10 }}>
            {groups.map((month) => (
              <div key={month.key}>
                <div className="month-head">
                  <span>{monthShort.format(month.rows[0].transactionDate)}</span>
                  <span className="tiny muted">
                    {month.rows.length} entr{month.rows.length === 1 ? 'y' : 'ies'} ·{' '}
                    <span className="gain">{fmtCurrency(month.invested)}</span>
                    {month.redeemed > 0 ? (
                      <>
                        {' '}
                        · <span className="loss">{fmtCurrency(month.redeemed)}</span>
                      </>
                    ) : null}
                  </span>
                </div>
                <div className="tx-list">
                  {month.rows.map((transaction) => (
                    <button
                      key={transaction.id}
                      type="button"
                      className="tx-item"
                      onClick={() => setSelected(transaction)}
                    >
                      <span
                        className={`tx-icon ${isInflow(transaction.kind) ? 'in' : 'out'}`}
                      >
                        {isInflow(transaction.kind) ? '↓' : '↑'}
                      </span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="tx-title">{transaction.schemeName}</span>
                        <span className="tx-sub">
                          {fmtDate(transaction.transactionDate)} ·{' '}
                          {kindLabel(transaction.kind)} · {fmtUnits(transaction.units)} u
                        </span>
                      </span>
                      <span
                        className={`tx-amount ${isInflow(transaction.kind) ? 'gain' : 'loss'}`}
                      >
                        {isInflow(transaction.kind) ? '+' : '−'}
                        {fmtCurrency(transaction.amount)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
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
                {groups.map((month) => (
                  <Fragment key={month.key}>
                    <tr className="month-row">
                      <td colSpan={8}>
                        <div className="month-row-inner">
                          <span>
                            {month.label} · {month.rows.length} entr
                            {month.rows.length === 1 ? 'y' : 'ies'}
                          </span>
                          <span className="tiny muted">
                            In <span className="gain">{fmtCurrency(month.invested)}</span>
                            {' · '}Out{' '}
                            <span className="loss">{fmtCurrency(month.redeemed)}</span>
                          </span>
                        </div>
                      </td>
                    </tr>
                    {month.rows.map((transaction) => (
                      <tr key={transaction.id}>
                        <td className="nowrap">{fmtDate(transaction.transactionDate)}</td>
                        <td style={{ maxWidth: 320 }}>
                          <div style={{ fontWeight: 600 }}>{transaction.schemeName}</div>
                          <div className="tiny faint">{transaction.transactionId}</div>
                        </td>
                        <td className="muted small">{transaction.folioNumber || '—'}</td>
                        <td>
                          <span
                            className={`badge ${
                              isInflow(transaction.kind) ? 'success' : 'neutral'
                            }`}
                          >
                            {kindLabel(transaction.kind)}
                          </span>
                        </td>
                        <td
                          className={`num ${isInflow(transaction.kind) ? 'gain' : 'loss'}`}
                        >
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
                  </Fragment>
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
              <strong>{selected.rawType || kindLabel(selected.kind)}</strong>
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
