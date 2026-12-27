import { logger } from "../logger";
import { loadAmfiCatalogue, type AmfiScheme } from "./amfi-catalogue";
import { derivePlanOption, matchesSchemeName, pickBestScheme } from "./scheme-matcher";

/**
 * Scheme resolution and details.
 *
 * - Latest NAV, plan, option, fund house, category and ISIN come from the
 *   official AMFI NAV file (see amfi-catalogue.ts).
 * - The longer NAV history used by the scheme detail page comes from
 *   api.mfapi.in, cached per scheme. If mfapi is unavailable the details still
 *   return with the single latest AMFI NAV.
 * - A CAMS/RTA scheme code is converted to the AMFI code: when the code is
 *   not in the AMFI file, or the statement's scheme name belongs to a
 *   different AMFI scheme, the code is resolved from the scheme name.
 */
const MFAPI_BASE = "https://api.mfapi.in/mf";
const MFAPI_TIMEOUT_MS = 12_000;
const DETAILS_TTL_MS = 6 * 60 * 60 * 1000;
const FALLBACK_TTL_MS = 2 * 60 * 1000;
const HISTORY_DAYS = 5 * 365.25;
const MAX_CACHED_DETAILS = 400;

export interface SchemeResolveInput {
  code?: number;
  name?: string;
}

export interface ResolvedScheme {
  /** Position of the item in the request. */
  index: number;
  requestedCode: number;
  requestedName: string;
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
  /** ISO date yyyy-mm-dd. */
  date: string;
  /** "code" when the stored code was already the AMFI code, else "name". */
  matchedBy: "code" | "name";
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

export interface SchemeDetails extends Omit<ResolvedScheme, "index" | "requestedCode" | "requestedName" | "matchedBy"> {
  history: NavPoint[];
  returns: SchemeReturns;
  source: string;
}

interface MfApiPayload {
  meta?: {
    fund_house?: unknown;
    scheme_type?: unknown;
    scheme_category?: unknown;
    scheme_name?: unknown;
  };
  data?: Array<{ date?: unknown; nav?: unknown }>;
}

/** "24-12-2026" -> "2026-12-24". */
function isoFromMfApi(value: string): string | null {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function unifySchemeType(value: string): string {
  const lower = value.trim().toLowerCase();
  if (lower.startsWith("open")) return "Open Ended";
  if (lower.startsWith("close")) return "Close Ended";
  if (lower.startsWith("interval")) return "Interval";
  return value.trim();
}

/**
 * Resolves one statement holding (RTA/CAMS code and/or name) to an AMFI scheme.
 * A stored code that is already a valid AMFI code is kept. A code that is not
 * in the AMFI file, or that names a different plan/fund than the statement,
 * is converted to the AMFI code resolved from the scheme name.
 */
export function resolveSchemeEntry(
  code: number,
  name: string,
  catalogue: AmfiScheme[],
  byCode: Map<number, AmfiScheme>,
): { scheme: AmfiScheme; matchedBy: "code" | "name" } | null {
  const trimmedName = name.trim();
  const codeHit = Number.isSafeInteger(code) && code > 0 ? byCode.get(code) : undefined;

  if (!trimmedName) return codeHit ? { scheme: codeHit, matchedBy: "code" } : null;

  const nameHit = pickBestScheme(trimmedName, catalogue);
  if (!codeHit) return nameHit ? { scheme: nameHit, matchedBy: "name" } : null;

  if (!nameHit || nameHit.schemeCode === codeHit.schemeCode) {
    return { scheme: codeHit, matchedBy: "code" };
  }
  if (matchesSchemeName(trimmedName, codeHit.schemeName)) {
    return { scheme: codeHit, matchedBy: "code" };
  }
  // The stored code exists in AMFI but belongs to a different scheme (a
  // colliding RTA code or another plan). Trust the scheme name.
  return { scheme: nameHit, matchedBy: "name" };
}

const toResolved = (
  scheme: AmfiScheme,
  index: number,
  requestedCode: number,
  requestedName: string,
  matchedBy: "code" | "name",
): ResolvedScheme | null => {
  if (scheme.nav == null || scheme.nav <= 0 || !scheme.date) return null;
  return {
    index,
    requestedCode,
    requestedName,
    schemeCode: scheme.schemeCode,
    schemeName: scheme.schemeName,
    baseName: scheme.baseName,
    fundHouse: scheme.fundHouse,
    category: scheme.category,
    schemeType: scheme.schemeType,
    plan: scheme.plan,
    option: scheme.option,
    isinGrowth: scheme.isinGrowth,
    isinReinvest: scheme.isinReinvest,
    nav: scheme.nav,
    date: scheme.date,
    matchedBy,
  };
};

/** Resolves a batch of statement holdings. Unmatched items are left out. */
export async function resolveSchemes(items: SchemeResolveInput[]): Promise<{
  source: string;
  fetchedAt: string;
  resolved: ResolvedScheme[];
}> {
  const catalogue = await loadAmfiCatalogue();
  const resolved: ResolvedScheme[] = [];

  items.forEach((item, index) => {
    const code = Number.isFinite(item.code) ? Number(item.code) : 0;
    const name = typeof item.name === "string" ? item.name : "";
    const match = resolveSchemeEntry(code, name, catalogue.list, catalogue.byCode);
    if (!match) return;
    const result = toResolved(match.scheme, index, code, name, match.matchedBy);
    if (result) resolved.push(result);
  });

  return {
    source: "AMFI",
    fetchedAt: new Date(catalogue.fetchedAt).toISOString(),
    resolved,
  };
}

// ------------------------------------------------------------- details ----

interface DetailsCacheEntry {
  details: SchemeDetails;
  fetchedAt: number;
  ttl: number;
}
const detailsCache = new Map<number, DetailsCacheEntry>();
const detailsInFlight = new Map<number, Promise<SchemeDetails>>();

function cagrPercent(latestNav: number, latestDate: string, old: NavPoint, oldDate: string): number | null {
  if (old.nav <= 0 || oldDate >= latestDate) return null;
  const ms = Date.parse(latestDate) - Date.parse(oldDate);
  const years = ms / (365.25 * 86_400_000);
  if (years < 0.05) return ((latestNav / old.nav) - 1) * 100;
  return (Math.pow(latestNav / old.nav, 1 / years) - 1) * 100;
}

/** Index of the newest point at least [days] old, or null. */
function pointAtLeastDaysOld(history: NavPoint[], days: number): NavPoint | null {
  if (history.length === 0) return null;
  const newest = Date.parse(history[history.length - 1].date);
  const target = newest - days * 86_400_000;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (Date.parse(history[index].date) <= target) return history[index];
  }
  return null;
}

function computeReturns(history: NavPoint[]): SchemeReturns {
  if (history.length === 0) {
    return { oneYear: null, threeYear: null, fiveYear: null, sinceInception: null };
  }
  const latest = history[history.length - 1];
  const at = (days: number): number | null => {
    const point = pointAtLeastDaysOld(history, days);
    return point ? cagrPercent(latest.nav, latest.date, point, point.date) : null;
  };
  const first = history[0];
  return {
    oneYear: at(365),
    threeYear: at(365 * 3),
    fiveYear: at(365 * 5),
    sinceInception: cagrPercent(latest.nav, latest.date, first, first.date),
  };
}

async function fetchMfApi(code: number): Promise<MfApiPayload | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MFAPI_TIMEOUT_MS);
  try {
    const response = await fetch(`${MFAPI_BASE}/${code}`, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "FundMF/1.0" },
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    return body && typeof body === "object" ? (body as MfApiPayload) : null;
  } catch (error) {
    logger.warn("Could not load NAV history from MFAPI", { code, error });
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function parseHistory(payload: MfApiPayload): NavPoint[] {
  const points: NavPoint[] = [];
  if (!Array.isArray(payload.data)) return points;
  for (const row of payload.data) {
    if (!row || typeof row !== "object") continue;
    const date = isoFromMfApi(String(row.date ?? ""));
    const nav = Number(String(row.nav ?? "").replace(/,/g, "").trim());
    if (!date || !Number.isFinite(nav) || nav <= 0) continue;
    points.push({ date, nav });
  }
  // mfapi publishes newest first; charts and returns need oldest first.
  points.sort((a, b) => a.date.localeCompare(b.date));
  return points;
}

async function buildDetails(scheme: AmfiScheme): Promise<SchemeDetails> {
  const payload = await fetchMfApi(scheme.schemeCode);
  const history = payload ? parseHistory(payload) : [];

  if (history.length === 0) {
    const historyFallback: NavPoint[] =
      scheme.nav != null && scheme.date ? [{ date: scheme.date, nav: scheme.nav }] : [];
    const latest = historyFallback[historyFallback.length - 1];
    const resolved = toResolved(scheme, 0, scheme.schemeCode, scheme.schemeName, "code");
    return {
      ...(resolved ?? {
        schemeCode: scheme.schemeCode,
        schemeName: scheme.schemeName,
        baseName: scheme.baseName,
        fundHouse: scheme.fundHouse,
        category: scheme.category,
        schemeType: scheme.schemeType,
        plan: scheme.plan,
        option: scheme.option,
        isinGrowth: scheme.isinGrowth,
        isinReinvest: scheme.isinReinvest,
        nav: scheme.nav ?? 0,
        date: scheme.date ?? "",
      }),
      schemeName: String(payload?.meta?.scheme_name ?? scheme.schemeName) || scheme.schemeName,
      fundHouse: String(payload?.meta?.fund_house ?? scheme.fundHouse) || scheme.fundHouse,
      history: historyFallback,
      returns: computeReturns(historyFallback),
      source: latest ? "AMFI" : "AMFI (NAV unavailable)",
    };
  }

  const meta = payload?.meta ?? {};
  const newest = history[history.length - 1];
  const cutoff = Date.parse(newest.date) - HISTORY_DAYS * 86_400_000;
  let from = history.findIndex((point) => Date.parse(point.date) >= cutoff);
  if (from < 0) from = 0;
  // Include one point before the window so a 5-year chart has a left edge.
  const chartHistory = history.slice(Math.max(0, from - 1));

  const mfapiName = String(meta.scheme_name ?? "").trim();
  const mfapiPlan = derivePlanOption(mfapiName);
  const category = scheme.category || String(meta.scheme_category ?? "").trim();
  const schemeType =
    scheme.schemeType ||
    unifySchemeType(String(meta.scheme_type ?? "").trim());

  const navDate = scheme.date ?? newest.date;
  const nav = scheme.nav ?? newest.nav;

  return {
    schemeCode: scheme.schemeCode,
    schemeName: mfapiName || scheme.schemeName,
    baseName: scheme.baseName,
    fundHouse: String(meta.fund_house ?? "").trim() || scheme.fundHouse,
    category,
    schemeType,
    plan: scheme.plan || mfapiPlan.plan,
    option: scheme.option || mfapiPlan.option,
    isinGrowth: scheme.isinGrowth || "",
    isinReinvest: scheme.isinReinvest || "",
    nav,
    date: navDate,
    history: chartHistory,
    returns: computeReturns(history),
    source: "AMFI + MFAPI",
  };
}

/** Full details and NAV history for one AMFI scheme code. */
export async function getSchemeDetails(code: number): Promise<SchemeDetails | null> {
  if (!Number.isSafeInteger(code) || code <= 0) return null;

  const cachedEntry = detailsCache.get(code);
  if (cachedEntry && Date.now() - cachedEntry.fetchedAt < cachedEntry.ttl) {
    return cachedEntry.details;
  }

  const catalogue = await loadAmfiCatalogue();
  const scheme = catalogue.byCode.get(code);
  if (!scheme) return null;

  const pendingDetails = detailsInFlight.get(code);
  if (pendingDetails) return pendingDetails;

  const future = buildDetails(scheme)
    .then((details) => {
      if (detailsCache.size >= MAX_CACHED_DETAILS) {
        const oldest = detailsCache.keys().next().value;
        if (oldest !== undefined) detailsCache.delete(oldest);
      }
      detailsCache.set(code, {
        details,
        fetchedAt: Date.now(),
        ttl: details.source === "AMFI + MFAPI" ? DETAILS_TTL_MS : FALLBACK_TTL_MS,
      });
      return details;
    })
    .finally(() => {
      detailsInFlight.delete(code);
    });

  detailsInFlight.set(code, future);
  return future;
}
