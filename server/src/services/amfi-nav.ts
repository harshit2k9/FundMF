import { logger } from "../logger";

const AMFI_URLS = [
  "https://www.amfiindia.com/spages/NAVAll.txt",
  "https://portal.amfiindia.com/spages/NAVAll.txt",
] as const;
const CACHE_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20_000;

export interface AmfiNavQuote {
  schemeCode: number;
  schemeName: string;
  nav: number;
  date: string;
}

interface CatalogueCache {
  fetchedAt: number;
  quotes: Map<number, AmfiNavQuote>;
}

let catalogueCache: CatalogueCache | null = null;
let pendingFetch: Promise<Map<number, AmfiNavQuote>> | null = null;

function parseAmfiDate(value: string): string | null {
  const match = /^(\\d{1,2})-([A-Za-z]{3})-(\\d{4})$/.exec(value.trim());
  if (!match) return null;
  const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  const month = months.indexOf(match[2].toLowerCase());
  const day = Number(match[1]);
  const year = Number(match[3]);
  if (month < 0 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date.toISOString();
}

function parseCatalogue(text: string): Map<number, AmfiNavQuote> {
  const result = new Map<number, AmfiNavQuote>();
  for (const line of text.replace(/^\\uFEFF/, "").split(/\\r?\\n/)) {
    const fields = line.split(";");
    if (fields.length < 6) continue;
    const schemeCode = Number(fields[0].trim());
    const schemeName = fields[3].trim();
    const nav = Number(fields[4].trim().replace(/,/g, ""));
    const date = parseAmfiDate(fields[5]);
    if (!Number.isSafeInteger(schemeCode) || schemeCode <= 0 ||
        !schemeName || !Number.isFinite(nav) || nav <= 0 || !date) continue;
    result.set(schemeCode, { schemeCode, schemeName, nav, date });
  }
  return result;
}

async function downloadCatalogue(): Promise<Map<number, AmfiNavQuote>> {
  let lastError: unknown;
  for (const url of AMFI_URLS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "text/plain", "User-Agent": "FundMF/1.0 NAV reader" },
      });
      if (!response.ok) throw new Error(`AMFI returned HTTP ${response.status}`);
      const text = await response.text();
      const quotes = parseCatalogue(text);
      if (quotes.size < 100) throw new Error("AMFI NAV file parsed fewer than 100 valid schemes");
      logger.info("Loaded official AMFI NAV catalogue", { schemes: quotes.size, source: url });
      return quotes;
    } catch (error) {
      lastError = error;
      logger.warn("AMFI NAV source unavailable", { source: url, error });
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AMFI NAV sources unavailable");
}

async function loadCatalogue(): Promise<Map<number, AmfiNavQuote>> {
  if (catalogueCache && Date.now() - catalogueCache.fetchedAt < CACHE_TTL_MS) {
    return catalogueCache.quotes;
  }
  if (!pendingFetch) {
    pendingFetch = downloadCatalogue().then((quotes) => {
      catalogueCache = { fetchedAt: Date.now(), quotes };
      return quotes;
    }).finally(() => {
      pendingFetch = null;
    });
  }
  return pendingFetch;
}

/** Returns the latest official AMFI NAV rows for the requested AMFI codes. */
export async function getLatestAmfiNavs(codes: number[]): Promise<AmfiNavQuote[]> {
  const catalogue = await loadCatalogue();
  return [...new Set(codes)]
    .map((code) => catalogue.get(code))
    .filter((quote): quote is AmfiNavQuote => quote !== undefined);
}
