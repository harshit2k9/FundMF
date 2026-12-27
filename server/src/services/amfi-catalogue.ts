import { logger } from "../logger";
import { derivePlanOption } from "./scheme-matcher";

/**
 * Official AMFI daily NAV file (NAVAll.txt).
 *
 * Current format (8 columns):
 *   Scheme Code;ISIN Payout/Growth;ISIN Reinvestment;Scheme Name;Plan;Option;NAV;Date
 * Older files used 6 columns without Plan/Option. Both are parsed.
 *
 * The file is grouped by scheme category ("Open Ended Schemes(...)") and fund
 * house, so each row inherits its type, category and fund house from the
 * header lines above it. One cached download serves scheme resolution, latest
 * NAVs and scheme details.
 */
const AMFI_URLS = [
  "https://portal.amfiindia.com/spages/NAVAll.txt",
  "https://www.amfiindia.com/spages/NAVAll.txt",
] as const;
const CACHE_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 25_000;
/** Last good catalogue, used when AMFI is briefly unreachable. */
const STALE_LIMIT_MS = 6 * 60 * 60 * 1000;

export interface AmfiScheme {
  schemeCode: number;
  /** Full display name: base name + plan + option. */
  schemeName: string;
  /** Scheme Name column, without the plan/option suffix. */
  baseName: string;
  /** "Direct Plan", "Regular Plan", or "" when the file does not say. */
  plan: string;
  /** "Growth Option", "IDCW Option", or "" when the file does not say. */
  option: string;
  isinGrowth: string;
  isinReinvest: string;
  nav: number | null;
  /** ISO date yyyy-mm-dd of [nav], or null. */
  date: string | null;
  fundHouse: string;
  /** "Open Ended" | "Close Ended" | "Interval" | "". */
  schemeType: string;
  /** e.g. "Equity Scheme - Large Cap Fund". */
  category: string;
}

export interface AmfiCatalogue {
  fetchedAt: number;
  byCode: Map<number, AmfiScheme>;
  list: AmfiScheme[];
}

let cached: AmfiCatalogue | null = null;
let pending: Promise<AmfiCatalogue> | null = null;

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

/** "24-Dec-2026" -> "2026-12-24". */
export function parseAmfiDate(value: string): string | null {
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const month = MONTHS.indexOf(match[2].toLowerCase());
  const day = Number(match[1]);
  const year = Number(match[3]);
  if (month < 0 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function schemeTypeLabel(header: string): string {
  const lower = header.toLowerCase();
  if (lower.startsWith("open ended")) return "Open Ended";
  if (lower.startsWith("close ended")) return "Close Ended";
  if (lower.startsWith("interval")) return "Interval";
  return header.trim();
}

function headerCategory(header: string): string {
  const open = header.indexOf("(");
  const close = header.lastIndexOf(")");
  if (open < 0 || close <= open) return "";
  return header.slice(open + 1, close).trim();
}

const toNumber = (value: string): number | null => {
  const cleaned = value.trim().replace(/,/g, "");
  if (!cleaned || /^(n\.?a\.?|-)$/i.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Parses NAVAll.txt into a code-indexed catalogue. */
export function parseAmfiCatalogue(text: string): AmfiCatalogue {
  const byCode = new Map<number, AmfiScheme>();
  const list: AmfiScheme[] = [];

  let schemeType = "";
  let category = "";
  let fundHouse = "";

  for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^scheme code\b/i.test(line)) continue;

    if (!line.includes(";")) {
      if (/schemes\s*\(/i.test(line) || /schemes$/i.test(line)) {
        schemeType = schemeTypeLabel(line);
        category = headerCategory(line);
      } else {
        // AMC heading above a scheme block, e.g. "Axis Mutual Fund".
        fundHouse = line;
      }
      continue;
    }

    const fields = line.split(";").map((field) => field.trim());
    if (fields.length < 6) continue;

    const schemeCode = Number(fields[0]);
    if (!Number.isSafeInteger(schemeCode) || schemeCode <= 0) continue;

    const isinGrowth = fields[1] && fields[1] !== "-" ? fields[1] : "";
    const isinReinvest = fields[2] && fields[2] !== "-" ? fields[2] : "";

    let baseName: string;
    let plan: string;
    let option: string;
    let navRaw: string;
    let dateRaw: string;

    if (fields.length >= 8) {
      baseName = fields[3];
      plan = fields[4] === "-" ? "" : fields[4];
      option = fields[5] === "-" ? "" : fields[5];
      navRaw = fields[6];
      dateRaw = fields[7];
    } else {
      // Legacy 6-column layout: the plan and option are part of the name.
      baseName = fields[3];
      const derived = derivePlanOption(baseName);
      plan = derived.plan;
      option = derived.option;
      navRaw = fields[4];
      dateRaw = fields[5];
    }

    if (!baseName) continue;

    const nav = toNumber(navRaw);
    const date = parseAmfiDate(dateRaw);
    const fullName =
      fields.length >= 8 && plan && option
        ? `${baseName} - ${plan} - ${option}`
        : baseName;

    const scheme: AmfiScheme = {
      schemeCode,
      schemeName: fullName,
      baseName,
      plan,
      option,
      isinGrowth,
      isinReinvest,
      nav,
      date,
      fundHouse,
      schemeType,
      category,
    };
    byCode.set(schemeCode, scheme);
    list.push(scheme);
  }

  return { fetchedAt: Date.now(), byCode, list };
}

async function downloadCatalogue(): Promise<AmfiCatalogue> {
  let lastError: unknown;
  for (const url of AMFI_URLS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        redirect: "follow",
        headers: {
          Accept: "text/plain",
          "User-Agent": "FundMF/1.0 NAV reader",
        },
      });
      if (!response.ok) throw new Error(`AMFI returned HTTP ${response.status}`);
      const text = await response.text();
      const catalogue = parseAmfiCatalogue(text);
      if (catalogue.list.length < 100) {
        throw new Error("AMFI NAV file parsed fewer than 100 valid schemes");
      }
      logger.info("Loaded official AMFI NAV catalogue", {
        schemes: catalogue.list.length,
        source: url,
      });
      return catalogue;
    } catch (error) {
      lastError = error;
      logger.warn("AMFI NAV source unavailable", { source: url, error });
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AMFI NAV sources unavailable");
}

/** Returns the cached AMFI catalogue, refreshing it every 15 minutes. */
export async function loadAmfiCatalogue(): Promise<AmfiCatalogue> {
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached;
  if (!pending) {
    pending = downloadCatalogue()
      .then((catalogue) => {
        cached = catalogue;
        return catalogue;
      })
      .catch((error: unknown) => {
        // Keep serving the last good file for a short while during an AMFI outage.
        if (cached && Date.now() - cached.fetchedAt < STALE_LIMIT_MS) {
          logger.warn("Using the previous AMFI NAV catalogue after a failed refresh", error);
          return cached;
        }
        throw error;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}
