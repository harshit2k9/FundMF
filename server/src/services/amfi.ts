import { FieldValue } from "firebase-admin/firestore";

import { firestore } from "../firebase";
import { logger } from "../logger";
import type { ParsedTransaction } from "../types";
import { loadAmfiCatalogue } from "./amfi-catalogue";
import { pickBestScheme, schemeTokens, type SchemeLike } from "./scheme-matcher";

/**
 * The CAMS/KFintech feeds carry the RTA scheme code, not an AMFI code. This
 * module resolves the AMFI code from the scheme name against the official AMFI
 * NAV catalogue (with mfapi as fallback) and keeps the answers in Firestore so
 * a name is looked up only once. The same matcher is used at read time by
 * /api/schemes/resolve, so rows imported earlier are still priced correctly.
 */
const CACHE_DOCUMENT = "settings/amfi_codes";
// Bump when scheme matching rules change so old, potentially incorrect codes
// are not trusted indefinitely after a CAMS re-sync.
const AMFI_CACHE_VERSION = 3;
const MFAPI_BASE = "https://api.mfapi.in/mf";
const CATALOGUE_TIMEOUT_MS = 60_000;
const SEARCH_TIMEOUT_MS = 8000;
/** Firestore documents are capped at 1 MiB; stay well below it. */
const MAX_CACHED_CODES = 4000;
/** A single run must not spend minutes on name lookups. */
const MAX_LOOKUPS_PER_RUN = 80;

export { schemeTokens };

/** Lower-case key used to store one scheme name. */
function cacheKey(schemeName: string): string {
  return schemeName.trim().toLowerCase().replace(/\s+/g, " ");
}

let mfapiCatalogue: SchemeLike[] | null = null;

/** Fallback catalogue from api.mfapi.in when the AMFI file is unreachable. */
async function loadMfapiCatalogue(): Promise<SchemeLike[]> {
  if (mfapiCatalogue) return mfapiCatalogue;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CATALOGUE_TIMEOUT_MS);
  try {
    const response = await fetch(MFAPI_BASE, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return [];
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return [];
    const entries: SchemeLike[] = [];
    for (const item of body) {
      if (typeof item !== "object" || item === null) continue;
      const entry = item as { schemeCode?: unknown; schemeName?: unknown };
      if (typeof entry.schemeCode !== "number" || typeof entry.schemeName !== "string") continue;
      entries.push({ schemeCode: entry.schemeCode, schemeName: entry.schemeName });
    }
    if (entries.length > 0) mfapiCatalogue = entries;
    return entries;
  } catch (error) {
    logger.warn("Could not load the MFAPI scheme catalogue", error);
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

/** The AMFI scheme code for a statement scheme name, or 0 when unknown. */
export async function lookupAmfiCode(schemeName: string): Promise<number> {
  try {
    const catalogue = await loadAmfiCatalogue();
    const match = pickBestScheme(schemeName, catalogue.list);
    if (match) return match.schemeCode;
  } catch (error) {
    logger.warn("AMFI catalogue unavailable; trying MFAPI for scheme code", error);
  }

  const fallback = await loadMfapiCatalogue();
  if (fallback.length > 0) {
    const match = pickBestScheme(schemeName, fallback);
    if (match) return match.schemeCode;
  }

  // Last resort: mfapi's substring search (small result set).
  const words = schemeTokens(schemeName);
  if (words.length === 0) return 0;
  for (const query of [...new Set([words.slice(0, 8).join(" "), words.slice(0, 5).join(" ")])]) {
    if (!query) continue;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
    try {
      const url = new URL(`${MFAPI_BASE}/search`);
      url.searchParams.set("q", query);
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) continue;
      const body: unknown = await response.json();
      if (!Array.isArray(body)) continue;
      const entries: SchemeLike[] = [];
      for (const item of body) {
        if (typeof item !== "object" || item === null) continue;
        const entry = item as { schemeCode?: unknown; schemeName?: unknown };
        if (typeof entry.schemeCode !== "number" || typeof entry.schemeName !== "string") continue;
        entries.push({ schemeCode: entry.schemeCode, schemeName: entry.schemeName });
      }
      const match = pickBestScheme(schemeName, entries);
      if (match) return match.schemeCode;
    } catch {
      return 0;
    } finally {
      clearTimeout(timeout);
    }
  }
  return 0;
}

/** Resolves scheme names to AMFI codes and remembers the answers. */
export class AmfiCodeResolver {
  private codes = new Map<string, number>();
  private lookups = 0;
  private dirty = false;

  static async load(): Promise<AmfiCodeResolver> {
    const resolver = new AmfiCodeResolver();
    try {
      const snapshot = await firestore().doc(CACHE_DOCUMENT).get();
      const data = snapshot.data();
      const stored = data?.codes;
      // A cached mapping is only reusable under the exact matcher version
      // that created it. Otherwise CAMS re-sync must rebuild mappings against
      // the current full AMFI catalogue.
      if (data?.cacheVersion === AMFI_CACHE_VERSION &&
          stored && typeof stored === "object") {
        for (const [name, code] of Object.entries(stored as Record<string, unknown>)) {
          const parsed = Number(code);
          if (Number.isFinite(parsed) && parsed > 0) {
            resolver.codes.set(cacheKey(name), parsed);
          }
        }
      }
    } catch (error) {
      logger.warn("Could not read the AMFI scheme code cache", error);
    }
    return resolver;
  }

  /** The known AMFI code for a scheme name, or 0. */
  code(schemeName: string): number {
    return this.codes.get(cacheKey(schemeName)) ?? 0;
  }

  /** Looks up every unknown name (bounded per run). */
  async resolveAll(schemeNames: Iterable<string>): Promise<void> {
    const missing = [
      ...new Set(
        [...schemeNames]
          .map(cacheKey)
          .filter((key) => key.length > 0 && !this.codes.has(key)),
      ),
    ];

    for (const key of missing) {
      if (this.lookups >= MAX_LOOKUPS_PER_RUN) break;
      this.lookups += 1;
      const code = await lookupAmfiCode(key);
      if (code > 0) {
        this.codes.set(key, code);
        this.dirty = true;
      }
    }
  }

  async save(): Promise<void> {
    if (!this.dirty) return;

    const entries = [...this.codes.entries()].slice(-MAX_CACHED_CODES);
    const codes: Record<string, number> = {};
    for (const [name, code] of entries) codes[name] = code;

    try {
      await firestore()
        .doc(CACHE_DOCUMENT)
        .set(
          {
            cacheVersion: AMFI_CACHE_VERSION,
            codes,
            count: entries.length,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      this.dirty = false;
    } catch (error) {
      logger.warn("Could not store the AMFI scheme code cache", error);
    }
  }

  get size(): number {
    return this.codes.size;
  }
}

/**
 * Fills `schemeCode` on every row whose statement carried only the RTA code,
 * so the app can fetch a NAV for all funds without a name search. A stored
 * code that is not an AMFI code is also replaced by the name-resolved code.
 */
export async function applyAmfiCodes(
  resolver: AmfiCodeResolver,
  transactions: ParsedTransaction[],
): Promise<void> {
  const missing = transactions.filter(
    (transaction) => transaction.schemeCode <= 0 && transaction.schemeName.trim().length > 0,
  );
  if (missing.length === 0) return;

  await resolver.resolveAll(missing.map((transaction) => transaction.schemeName));

  for (const transaction of missing) {
    const code = resolver.code(transaction.schemeName);
    if (code > 0) transaction.schemeCode = code;
  }
}
