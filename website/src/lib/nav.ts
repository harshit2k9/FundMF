import { API_BASE_URL } from './firebase';
import type { NavQuote, SchemeDetails } from './types';

/**
 * NAV and scheme data come from the Fundmf backend, which reads the official
 * AMFI NAV file and converts CAMS/RTA scheme codes to AMFI codes:
 *
 *   POST /api/schemes/resolve   { holdings: [{ code, name }] } -> AMFI quote
 *   GET  /api/schemes/:code     scheme details + NAV history + returns
 *
 * The clients never call AMFI or mfapi directly, so both the app and the
 * website get the same scheme code, name, NAV and details.
 *
 * When the backend is asleep or unreachable, the last synced NAV and scheme
 * details are kept: first the in-memory cache, then the copy saved in
 * localStorage while the backend was live. The next successful refresh replaces
 * the saved copy.
 */
const CACHE_TTL_MS = 30 * 60 * 1000;
const DETAILS_TTL_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20_000;
const RESOLVE_CHUNK = 100;
/** After a backend failure, use the saved NAVs before retrying. */
const BACKEND_COOLDOWN_MS = 30_000;
const QUOTES_STORAGE_KEY = 'fundmf.nav.quotes.v1';
const DETAILS_STORAGE_PREFIX = 'fundmf.scheme.details.v1.';
const MAX_STORED_QUOTES = 800;

interface ResolvedItem {
  index?: number;
  schemeCode?: number;
  schemeName?: string;
  fundHouse?: string;
  category?: string;
  schemeType?: string;
  plan?: string;
  option?: string;
  isinGrowth?: string;
  isinReinvest?: string;
  nav?: number;
  date?: string;
}

interface CachedQuote {
  quote: NavQuote | null;
  fetchedAt: number;
}

const resolveCache = new Map<string, CachedQuote>();
const detailsCache = new Map<number, { details: SchemeDetails; fetchedAt: number }>();
let backendDownUntil = 0;

const itemKey = (code: number, name: string): string =>
  `${Math.max(0, Math.floor(Number(code) || 0))}|${name.trim().toLowerCase()}`;

const toNullableString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

const localStore = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

const toQuote = (item: ResolvedItem): NavQuote | null => {
  const schemeCode = Number(item.schemeCode);
  const nav = Number(item.nav);
  const date = item.date ? new Date(item.date) : null;
  if (
    !Number.isSafeInteger(schemeCode) ||
    schemeCode <= 0 ||
    !Number.isFinite(nav) ||
    nav <= 0 ||
    !date ||
    Number.isNaN(date.getTime())
  ) {
    return null;
  }
  return {
    schemeCode,
    schemeName: toNullableString(item.schemeName),
    fundHouse: toNullableString(item.fundHouse),
    category: toNullableString(item.category),
    schemeType: toNullableString(item.schemeType),
    plan: toNullableString(item.plan),
    option: toNullableString(item.option),
    isinGrowth: toNullableString(item.isinGrowth),
    isinReinvest: toNullableString(item.isinReinvest),
    nav,
    date,
  };
};

const storedFromQuote = (quote: NavQuote): ResolvedItem => ({
  schemeCode: quote.schemeCode,
  schemeName: quote.schemeName,
  fundHouse: quote.fundHouse,
  category: quote.category,
  schemeType: quote.schemeType,
  plan: quote.plan,
  option: quote.option,
  isinGrowth: quote.isinGrowth,
  isinReinvest: quote.isinReinvest,
  nav: quote.nav,
  date: quote.date.toISOString(),
});

function readStoredQuotes(): Record<string, ResolvedItem> {
  const store = localStore();
  if (!store) return {};
  try {
    const raw = store.getItem(QUOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, ResolvedItem>)
      : {};
  } catch {
    return {};
  }
}

function rememberQuotes(fresh: Array<{ key: string; quote: NavQuote }>): void {
  const store = localStore();
  if (!store || fresh.length === 0) return;
  try {
    const entries = readStoredQuotes();
    for (const { key, quote } of fresh) {
      // Re-insert so pruning drops the oldest keys first.
      delete entries[key];
      entries[key] = storedFromQuote(quote);
    }
    const keys = Object.keys(entries);
    if (keys.length > MAX_STORED_QUOTES) {
      for (const key of keys.slice(0, keys.length - MAX_STORED_QUOTES)) {
        delete entries[key];
      }
    }
    store.setItem(QUOTES_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Local storage full or blocked: the in-memory cache still works.
  }
}

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body.message === 'string' && body.message.trim()) return body.message;
  } catch {
    // Not JSON: use the fallback message.
  }
  return fallback;
}

async function resolveChunk(
  chunk: Array<{ code: number; name: string }>,
): Promise<Array<NavQuote | null>> {
  if (Date.now() < backendDownUntil) {
    throw new Error('The NAV service is temporarily unreachable.');
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/schemes/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ holdings: chunk }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    backendDownUntil = Date.now() + BACKEND_COOLDOWN_MS;
    throw error;
  }
  if (!response.ok) {
    if (response.status >= 500 || response.status === 429) {
      backendDownUntil = Date.now() + BACKEND_COOLDOWN_MS;
    }
    throw new Error(
      await readError(response, `Could not reach the NAV service (HTTP ${response.status}).`),
    );
  }
  const body = (await response.json()) as { resolved?: unknown };
  const resolved = Array.isArray(body.resolved) ? (body.resolved as ResolvedItem[]) : [];
  const result: Array<NavQuote | null> = chunk.map(() => null);
  resolved.forEach((item, position) => {
    const index =
      typeof item.index === 'number' && item.index >= 0 && item.index < result.length
        ? item.index
        : position;
    result[index] = toQuote(item);
  });
  return result;
}

/**
 * Resolves each holding to its AMFI scheme and latest NAV. The result keeps
 * the input order; unresolved or unreachable items fall back to the last synced
 * NAV saved on this device, then to null so the portfolio still renders with
 * the average-cost estimate.
 */
export async function resolveHoldings(
  holdings: Array<{ code: number; name: string }>,
): Promise<Array<NavQuote | null>> {
  const result: Array<NavQuote | null> = holdings.map(() => null);
  const now = Date.now();
  const pending: Array<{ index: number; key: string; code: number; name: string }> = [];

  holdings.forEach((holding, index) => {
    const code = Number.isFinite(holding.code) ? holding.code : 0;
    const name = holding.name ?? '';
    const key = itemKey(code, name);
    const cached = resolveCache.get(key);
    if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
      result[index] = cached.quote;
      return;
    }
    pending.push({ index, key, code, name });
  });

  // Collapse identical holdings within one call.
  const unique = new Map<string, { code: number; name: string }>();
  for (const item of pending) {
    if (!unique.has(item.key)) unique.set(item.key, { code: item.code, name: item.name });
  }
  const entries = [...unique.entries()];
  const fresh: Array<{ key: string; quote: NavQuote }> = [];

  for (let start = 0; start < entries.length; start += RESOLVE_CHUNK) {
    const chunkEntries = entries.slice(start, start + RESOLVE_CHUNK);
    let quotes: Array<NavQuote | null>;
    try {
      quotes = await resolveChunk(chunkEntries.map(([, value]) => value));
    } catch {
      // Keep the previous cached quote; the next refresh retries.
      continue;
    }
    chunkEntries.forEach(([key], position) => {
      const quote = quotes[position] ?? null;
      if (quote) {
        resolveCache.set(key, { quote, fetchedAt: Date.now() });
        fresh.push({ key, quote });
      }
      // No quote (unmatched or failed) keeps the previous cached quote.
    });
  }
  rememberQuotes(fresh);

  for (const item of pending) {
    const cached = resolveCache.get(item.key);
    if (cached?.quote) result[item.index] = cached.quote;
  }

  // Backend asleep or unreachable: keep the last synced NAV saved in
  // localStorage while the backend was live. fetchedAt 0 makes the next call
  // ask the backend again as soon as it is back.
  const missing = pending.filter((item) => !result[item.index]);
  if (missing.length > 0) {
    const stored = readStoredQuotes();
    for (const item of missing) {
      const entry = stored[item.key];
      const quote = entry ? toQuote(entry) : null;
      if (quote) {
        result[item.index] = quote;
        resolveCache.set(item.key, { quote, fetchedAt: 0 });
      }
    }
  }
  return result;
}

/** Scheme details, NAV history and returns for one AMFI scheme code. */
export async function fetchSchemeDetails(code: number): Promise<SchemeDetails> {
  if (!Number.isSafeInteger(code) || code <= 0) {
    throw new Error('Invalid scheme code.');
  }
  const cached = detailsCache.get(code);
  if (cached && Date.now() - cached.fetchedAt < DETAILS_TTL_MS) return cached.details;

  const savedDetails = (): SchemeDetails | null => {
    const memory = detailsCache.get(code);
    if (memory) return memory.details;
    const store = localStore();
    if (!store) return null;
    try {
      const raw = store.getItem(DETAILS_STORAGE_PREFIX + code);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { scheme?: SchemeDetails };
      if (parsed?.scheme && typeof parsed.scheme === 'object') {
        detailsCache.set(code, { details: parsed.scheme, fetchedAt: 0 });
        return parsed.scheme;
      }
    } catch {
      // Unreadable local storage: treat as no saved details.
    }
    return null;
  };

  if (Date.now() < backendDownUntil) {
    const stored = savedDetails();
    if (stored) return stored;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/schemes/${code}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    backendDownUntil = Date.now() + BACKEND_COOLDOWN_MS;
    const stored = savedDetails();
    if (stored) return stored;
    throw new Error('Could not reach the Fundmf NAV service. Check your connection and try again.');
  }

  if (!response.ok) {
    if (response.status >= 500 || response.status === 429) {
      backendDownUntil = Date.now() + BACKEND_COOLDOWN_MS;
    }
    const stored = savedDetails();
    if (stored) return stored;
    throw new Error(
      await readError(response, `Could not load scheme details (HTTP ${response.status}).`),
    );
  }

  const body = (await response.json()) as { scheme?: SchemeDetails };
  if (!body.scheme || typeof body.scheme !== 'object') {
    const stored = savedDetails();
    if (stored) return stored;
    throw new Error('The NAV service returned an unexpected response.');
  }
  detailsCache.set(code, { details: body.scheme, fetchedAt: Date.now() });
  const store = localStore();
  if (store) {
    try {
      store.setItem(
        DETAILS_STORAGE_PREFIX + code,
        JSON.stringify({ scheme: body.scheme }),
      );
    } catch {
      // Local storage full or blocked: the memory cache still works.
    }
  }
  return body.scheme;
}
