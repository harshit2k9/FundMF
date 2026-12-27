import { fetchTransactionsForPan } from './data';
import { emptySummary, summaryForTransactions } from './portfolio';
import type { PortfolioSummary, UserProfile } from './types';

/** A client profile joined with the live valuation of their portfolio. */
export interface AdminClientRow {
  profile: UserProfile;
  summary: PortfolioSummary;
}

export interface AdminTotals {
  clients: number;
  active: number;
  pending: number;
  unclaimed: number;
  aum: number;
  invested: number;
  pnl: number;
  schemes: number;
  fundedClients: number;
  returnPercent: number;
}

export type ClientStatusFilter = 'all' | 'active' | 'pending' | 'unclaimed';

export function clientStatus(profile: UserProfile): Exclude<ClientStatusFilter, 'all'> {
  if (!profile.uid) return 'unclaimed';
  return profile.isApproved ? 'active' : 'pending';
}

/**
 * Values every client portfolio the same way the app's admin directory does.
 * A failing client never breaks the list: their summary stays empty.
 */
export async function fetchAdminRows(
  profiles: UserProfile[],
): Promise<AdminClientRow[]> {
  const rows: AdminClientRow[] = [];
  for (const profile of profiles) {
    let summary = emptySummary();
    if (profile.pan.trim()) {
      try {
        const transactions = await fetchTransactionsForPan(profile.pan);
        summary = await summaryForTransactions(transactions);
      } catch {
        // Offline or a NAV failure: keep the directory usable.
      }
    }
    rows.push({ profile, summary });
  }
  return rows;
}

export function totalsFor(rows: AdminClientRow[]): AdminTotals {
  let active = 0;
  let pending = 0;
  let unclaimed = 0;
  let aum = 0;
  let invested = 0;
  let pnl = 0;
  let schemes = 0;
  let fundedClients = 0;

  for (const row of rows) {
    const status = clientStatus(row.profile);
    if (status === 'active') active += 1;
    else if (status === 'pending') pending += 1;
    else unclaimed += 1;

    if (row.summary.holdings.length > 0) {
      fundedClients += 1;
      aum += row.summary.currentValue;
      invested += row.summary.totalInvested;
      pnl += row.summary.absolutePnl;
      schemes += row.summary.holdings.length;
    }
  }

  return {
    clients: rows.length,
    active,
    pending,
    unclaimed,
    aum,
    invested,
    pnl,
    schemes,
    fundedClients,
    returnPercent: invested > 0 ? (pnl / invested) * 100 : 0,
  };
}
