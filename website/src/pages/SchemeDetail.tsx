import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { NavChart } from '../components/NavChart';
import { Shell, adminNav, investorNav } from '../components/Shell';
import { Loading } from '../components/ui';
import { useAuth } from '../lib/auth';
import { fetchSchemeDetails } from '../lib/nav';
import { fmtNav, fmtSignedPercent } from '../lib/format';
import type { SchemeDetails } from '../lib/types';

type Period = '1Y' | '3Y' | '5Y' | 'All';
const PERIODS: Period[] = ['1Y', '3Y', '5Y', 'All'];
const PERIOD_DAYS: Record<Exclude<Period, 'All'>, number> = {
  '1Y': 365,
  '3Y': 365 * 3,
  '5Y': 365 * 5,
};

function fmtIsoDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-row">
      <span>{label}</span>
      <strong>{value || '—'}</strong>
    </div>
  );
}

function ReturnTile({ label, value }: { label: string; value: number | null }) {
  const tone = value == null ? 'flat' : value > 0 ? 'gain' : value < 0 ? 'loss' : 'flat';
  return (
    <div className="return-tile">
      <span>{label}</span>
      <strong className={tone}>{value == null ? '—' : fmtSignedPercent(value)}</strong>
    </div>
  );
}

/** Scheme detail page: identity, AMFI NAV, returns and NAV history chart. */
export default function SchemeDetailPage() {
  const { code = '' } = useParams();
  const { status } = useAuth();
  const numericCode = Number(code);
  const [details, setDetails] = useState<SchemeDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [period, setPeriod] = useState<Period>('1Y');

  const isAdmin = status === 'admin';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetails(null);

    void fetchSchemeDetails(numericCode)
      .then((next) => {
        if (cancelled) return;
        setDetails(next);
        setLoading(false);
      })
      .catch((caught: Error) => {
        if (cancelled) return;
        setError(caught.message || 'Could not load this scheme.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [numericCode, reloadKey]);

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const chartPoints = useMemo(() => {
    if (!details || details.history.length === 0) return [];
    if (period === 'All') return details.history;
    const newest = new Date(details.history[details.history.length - 1].date).getTime();
    const cutoff = newest - PERIOD_DAYS[period] * 86_400_000;
    return details.history.filter((point) => new Date(point.date).getTime() >= cutoff);
  }, [details, period]);

  const chartPositive = chartPoints.length >= 2
    ? chartPoints[chartPoints.length - 1].nav >= chartPoints[0].nav
    : true;

  return (
    <Shell
      items={isAdmin ? adminNav : investorNav}
      title="Scheme details"
      subtitle={details ? `AMFI ${details.schemeCode}` : `Scheme ${code}`}
      actions={
        <Link className="btn btn-ghost btn-sm" to={isAdmin ? '/admin/clients' : '/dashboard'}>
          ← Back
        </Link>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        {loading ? <Loading label="Loading scheme details…" /> : null}

        {error ? (
          <div className="alert alert-error">
            {error}{' '}
            <button type="button" className="btn btn-ghost btn-sm" onClick={refresh}>
              Retry
            </button>
          </div>
        ) : null}

        {!loading && details ? (
          <>
            <section className="card detail-head">
              <div className="detail-chips">
                {details.plan ? <span className="chip">{details.plan}</span> : null}
                {details.option ? <span className="chip">{details.option}</span> : null}
                {details.schemeType ? <span className="chip">{details.schemeType}</span> : null}
                <span className="chip chip-strong">AMFI {details.schemeCode}</span>
              </div>
              <h1 className="detail-title">{details.schemeName}</h1>
              <div className="detail-sub">
                {[details.fundHouse, details.category].filter(Boolean).join(' · ') || '—'}
              </div>

              <div className="detail-nav-row">
                <div>
                  <span className="detail-label">Latest NAV</span>
                  <div className="detail-nav-value">{fmtNav(details.nav)}</div>
                  <div className="small muted">As of {fmtIsoDate(details.date)}</div>
                </div>
                <div className="return-grid">
                  <ReturnTile label="1 year" value={details.returns.oneYear} />
                  <ReturnTile label="3 years" value={details.returns.threeYear} />
                  <ReturnTile label="5 years" value={details.returns.fiveYear} />
                  <ReturnTile label="Since inception" value={details.returns.sinceInception} />
                </div>
              </div>
              <div className="tiny muted" style={{ marginTop: 10 }}>
                1Y, 3Y and 5Y returns are annualised (CAGR) from NAV history.
              </div>
            </section>

            <div className="detail-columns">
              <section className="card">
                <div className="section-title" style={{ marginBottom: 12 }}>
                  Scheme information
                </div>
                <div className="detail-rows">
                  <DetailRow label="AMFI scheme code" value={String(details.schemeCode)} />
                  <DetailRow label="Fund house" value={details.fundHouse} />
                  <DetailRow label="Category" value={details.category} />
                  <DetailRow label="Type" value={details.schemeType} />
                  <DetailRow label="Plan" value={details.plan} />
                  <DetailRow label="Option" value={details.option} />
                  <DetailRow label="ISIN (Growth / Payout)" value={details.isinGrowth} />
                  <DetailRow label="ISIN (Reinvestment)" value={details.isinReinvest} />
                  <DetailRow label="Base scheme name" value={details.baseName} />
                </div>
              </section>

              <section className="card">
                <div className="row-between" style={{ marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
                  <div className="section-title">NAV history</div>
                  <div className="period-tabs" role="tablist" aria-label="Chart period">
                    {PERIODS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        role="tab"
                        aria-selected={period === item}
                        className={`period-tab${period === item ? ' active' : ''}`}
                        onClick={() => setPeriod(item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                <NavChart points={chartPoints} positive={chartPositive} />
                <div className="tiny muted" style={{ marginTop: 10 }}>
                  Source: {details.source}. End-of-day NAV; history may lag the latest AMFI file.
                </div>
              </section>
            </div>
          </>
        ) : null}
      </div>
    </Shell>
  );
}
