/** Mirrors the Flutter app domain models so both clients agree. */

export type AccountStatus = 'unclaimed' | 'pendingApproval' | 'active';

export interface UserProfile {
  /** Lower-cased email; also the Firestore document id. */
  email: string;
  fullName: string;
  pan: string;
  phone: string;
  uid: string;
  isApproved: boolean;
  clientId: string;
  createdAt?: Date | null;
  linkedAt?: Date | null;
  lastLoginAt?: Date | null;
}

/** Latest official AMFI NAV quote, resolved to its AMFI scheme code. */
export interface NavQuote {
  /** AMFI scheme code (converted from an RTA code when needed). */
  schemeCode: number;
  schemeName: string;
  fundHouse: string;
  category: string;
  schemeType: string;
  plan: string;
  option: string;
  isinGrowth: string;
  isinReinvest: string;
  nav: number;
  date: Date;
}

export interface NavPoint {
  /** ISO date yyyy-mm-dd. */
  date: string;
  nav: number;
}

export interface SchemeReturns {
  oneYear: number | null;
  threeYear: number | null;
  fiveYear: number | null;
  sinceInception: number | null;
}

/** GET /api/schemes/:code — scheme details, NAV history and returns. */
export interface SchemeDetails {
  schemeCode: number;
  schemeName: string;
  baseName: string;
  fundHouse: string;
  category: string;
  schemeType: string;
  plan: string;
  option: string;
  isinGrowth: string;
  isinReinvest: string;
  nav: number;
  /** ISO date yyyy-mm-dd of the latest NAV. */
  date: string;
  history: NavPoint[];
  returns: SchemeReturns;
  source: string;
}

export type TransactionKind =
  | 'Purchase'
  | 'SIP'
  | 'Redemption'
  | 'Switch-In'
  | 'Switch-Out'
  | 'Other';

export interface FundTransaction {
  id: string;
  transactionId: string;
  pan: string;
  uid: string;
  folioNumber: string;
  schemeName: string;
  schemeCode: number;
  transactionDate: Date;
  kind: TransactionKind;
  rawType: string;
  amount: number;
  units: number;
  purchaseNav: number;
  sourceMessageId: string;
  processedAt?: Date | null;
}

export interface SchemeHolding {
  /** Scheme code stored on the transaction (may be an RTA code or 0). */
  schemeCode: number;
  /** AMFI scheme code resolved by the backend; 0 when no match was found. */
  amfiCode: number;
  schemeName: string;
  fundHouse: string;
  category: string;
  schemeType: string;
  plan: string;
  option: string;
  isin: string;
  folios: string[];
  units: number;
  investedAmount: number;
  averageNav: number;
  currentNav: number;
  currentValue: number;
  pnl: number;
  pnlPercent: number;
  allocationPercent: number;
  cagrPercent: number;
  navAvailable: boolean;
  navDate?: Date | null;
}

export interface PortfolioSummary {
  totalInvested: number;
  currentValue: number;
  absolutePnl: number;
  returnPercent: number;
  cagrPercent: number;
  totalUnits: number;
  holdings: SchemeHolding[];
  closedSchemes: number;
  hasLiveNav: boolean;
  asOf: Date;
}

export interface SyncResult {
  status: string;
  messagesScanned: number;
  attachmentsParsed: number;
  transactionsCreated: number;
  duplicatesSkipped: number;
  errors: string[];
  durationMs: number;
  trigger: string;
  foliosMapped: number;
  unmappedRows: number;
  source: string;
}

export interface SyncLogEntry {
  id: string;
  status: string;
  trigger: string;
  source: string;
  attachmentsParsed: number;
  startedAt?: Date | null;
  finishedAt?: Date | null;
  messagesScanned: number;
  transactionsCreated: number;
  duplicatesSkipped: number;
  errors: string[];
  actor: string;
  errorMessage: string;
  durationMs: number;
  foliosMapped: number;
  unmappedRows: number;
}

export type SessionStatus =
  | 'loading'
  | 'signedOut'
  | 'unprovisioned'
  | 'pendingApproval'
  | 'active'
  | 'admin';
