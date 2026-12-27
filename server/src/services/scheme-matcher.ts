/**
 * Scheme-name matching shared by the AMFI catalogue, the live NAV resolver and
 * the CAMS/KFintech sync.
 *
 * CAMS statements print the RTA's own scheme name ("Aditya Birla SL Front End
 * Equity Plan - Growth") while AMFI publishes the current name ("Aditya Birla
 * Sun Life ... - Regular Plan - Growth Option"). These helpers reduce both
 * names to significant tokens and never cross plan (Direct/Regular) or option
 * (Growth/IDCW) boundaries.
 */

export interface SchemeLike {
  schemeCode: number;
  schemeName: string;
}

const STOP_WORDS = new Set<string>([
  "fund",
  "funds",
  "plan",
  "scheme",
  "option",
  "mutual",
  "regular",
  "direct",
  "growth",
  "idcw",
  "dividend",
  "payout",
  "reinvestment",
  "the",
  "and",
  "of",
  "to",
  "formerly",
  "known",
  "as",
  "amc",
  "mfs",
]);

/** RTA short forms that AMFI spells out in full. */
const ABBREVIATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bbirla\s+sun\s+life\b/g, " aditya birla sun life "],
  [/\baditya\s+birla\s+sl\b/g, " aditya birla sun life "],
  [/\babs l\b/g, " aditya birla sun life "],
  [/\bsl\b/g, " sun life "],
  [/\bicici\s+pru\b/g, " icici prudential "],
  [/\bpru\b/g, " prudential "],
  [/\breliance\b/g, " nippon india "],
  [/\bfranklin\s+temp\b/g, " franklin templeton "],
  [/\bmirae\b/g, " mirae asset "],
  [/\bppfas\b/g, " parag parikh "],
  [/\bl\s*&\s*t\b/g, " l and t "],
];

/** SEBI's recategorisation renamed several funds; align old names with AMFI. */
const CATEGORY_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\btop\s*\d+\b/g, " large cap "],
  [/\bblue\s*-?\s*chip\b/g, " large cap "],
  [/\btax\s*(saver|saving|shield|plan)\b/g, " elss "],
  [/\blong\s*term\s*equity\b/g, " elss "],
];

/** Qualifiers that make a candidate a different product. */
const QUALIFIERS = new Set<string>([
  "us",
  "usa",
  "global",
  "overseas",
  "international",
  "fof",
  "feeder",
  "segregated",
  "unclaimed",
  "bonus",
  "institutional",
  "shariah",
  "esg",
]);

/** Extra words that make the candidate a different fund. */
const VETO_EXTRAS = new Set<string>([
  "savings",
  "arbitrage",
  "liquid",
  "overnight",
  "gilt",
  "bond",
  "bonds",
  "debt",
  "hybrid",
  "balanced",
  "banking",
  "pharma",
  "auto",
  "consumption",
  "infrastructure",
  "index",
  "etf",
  "elss",
  "tax",
  "children",
  "childrens",
  "retirement",
  "pension",
  "credit",
  "duration",
  "money",
  "gold",
  "silver",
]);

/** Lower-cased name with abbreviations and legacy fund names rewritten. */
export function normalizeSchemeName(schemeName: string): string {
  let cleaned = schemeName.toLowerCase();
  const formerly = cleaned.indexOf("(formerly");
  if (formerly > 0) cleaned = cleaned.slice(0, formerly);
  cleaned = cleaned.replace(/&/g, " and ");
  for (const [pattern, value] of ABBREVIATIONS) cleaned = cleaned.replace(pattern, value);
  for (const [pattern, value] of CATEGORY_ALIASES) cleaned = cleaned.replace(pattern, value);
  return cleaned;
}

/** Significant, de-duplicated words of a scheme name, in order. */
export function schemeTokens(schemeName: string): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const word of normalizeSchemeName(schemeName).split(/[^a-z0-9]+/)) {
    if (word.length < 2 || STOP_WORDS.has(word)) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    tokens.push(word);
  }
  return tokens;
}

const hasDirect = (lower: string): boolean => /\bdirect\b/.test(lower);
const hasIdcw = (lower: string): boolean => /idcw|dividend|payout|reinvest/.test(lower);

/**
 * Direct/Regular and Growth/IDCW are different schemes with different NAVs.
 * A statement that names a plan must never resolve to the other plan.
 */
export function planOptionCompatible(expectedName: string, candidateName: string): boolean {
  const expected = normalizeSchemeName(expectedName);
  const candidate = normalizeSchemeName(candidateName);

  if (hasDirect(expected) !== hasDirect(candidate)) return false;

  const expectedIdcw = hasIdcw(expected);
  const candidateIdcw = hasIdcw(candidate);
  if (expectedIdcw && !candidateIdcw) return false;
  if (!expectedIdcw && candidateIdcw) return false;
  return true;
}

/**
 * True when [candidateName] is plausibly the same scheme as [expectedName].
 * Used to reject a numeric-code hit that belongs to a different scheme.
 */
export function matchesSchemeName(expectedName: string, candidateName: string): boolean {
  if (!planOptionCompatible(expectedName, candidateName)) return false;
  const target = new Set(schemeTokens(expectedName));
  const candidate = new Set(schemeTokens(candidateName));
  if (target.size === 0 || candidate.size === 0) return false;

  let overlap = 0;
  for (const token of target) if (candidate.has(token)) overlap += 1;
  return overlap >= Math.min(2, target.size);
}

interface Entry<T extends SchemeLike> {
  scheme: T;
  lower: string;
  tokens: string[];
  compact: string;
}

function toEntry<T extends SchemeLike>(scheme: T): Entry<T> {
  const tokens = schemeTokens(scheme.schemeName);
  return {
    scheme,
    lower: scheme.schemeName.toLowerCase(),
    tokens,
    compact: tokens.join(""),
  };
}

/** Strict pass: all statement words appear, in order, in the AMFI name. */
function pickStrict<T extends SchemeLike>(schemeName: string, entries: Entry<T>[]): T | null {
  const targetTokens = schemeTokens(schemeName);
  const targetCompact = targetTokens.join("");
  if (targetCompact.length < 6) return null;

  const lower = normalizeSchemeName(schemeName);
  const targetSet = new Set(targetTokens);
  const hasPlanB = /\bplan\s*b\b/.test(lower);
  let best: T | null = null;
  let bestScore = 0;
  let bestExtras = Number.MAX_SAFE_INTEGER;

  for (const entry of entries) {
    if (hasDirect(lower) !== hasDirect(entry.lower)) continue;
    if (hasIdcw(lower) !== hasIdcw(entry.lower)) continue;
    if (!hasPlanB && /\bplan\s*b\b/.test(entry.lower)) continue;
    if (!lower.includes("institutional") && entry.lower.includes("institutional")) continue;
    if (!entry.compact.includes(targetCompact)) continue;

    const extras = entry.tokens.filter((token) => !targetSet.has(token));
    if (extras.some((extra) => VETO_EXTRAS.has(extra))) continue;
    if (extras.length > 3) continue;

    let score = targetTokens.length * 100;
    if (entry.compact === targetCompact) score += 50;
    if (/\bregular\b/.test(entry.lower)) score += 15;
    if (/growth/.test(entry.lower)) score += 10;
    if (!hasPlanB && /\bplan\s*b\b/.test(entry.lower)) score -= 30;
    for (const extra of extras) score -= QUALIFIERS.has(extra) ? 25 : 8;

    if (score > bestScore || (score === bestScore && extras.length < bestExtras)) {
      bestScore = score;
      bestExtras = extras.length;
      best = entry.scheme;
    }
  }
  return best;
}

/**
 * Fuzzy pass for statement names that AMFI rewrote (renamed categories,
 * abbreviated fund-house names). Requires most statement words to match and
 * rejects candidates that add a different product word.
 */
function pickFuzzy<T extends SchemeLike>(schemeName: string, entries: Entry<T>[]): T | null {
  const targetTokens = schemeTokens(schemeName);
  const targetCompact = targetTokens.join("");
  if (targetTokens.length < 2 || targetCompact.length < 8) return null;

  const lower = normalizeSchemeName(schemeName);
  const targetSet = new Set(targetTokens);
  let best: T | null = null;
  let bestScore = 0;
  let bestExtras = Number.MAX_SAFE_INTEGER;

  for (const entry of entries) {
    if (hasDirect(lower) !== hasDirect(entry.lower)) continue;
    if (hasIdcw(lower) !== hasIdcw(entry.lower)) continue;

    let overlap = 0;
    for (const token of targetSet) if (entry.tokens.includes(token)) overlap += 1;
    const coverage = overlap / targetTokens.length;
    if (overlap < 2 || coverage < 0.75) continue;

    const extras = entry.tokens.filter((token) => !targetSet.has(token));
    if (extras.some((extra) => VETO_EXTRAS.has(extra))) continue;
    if (extras.length > 2) continue;
    // A long remaining tail ("Opp Fund - II - 1126D May 2017") is a closed
    // scheme, not the fund the statement names.
    if (entry.tokens.length - overlap > 3) continue;

    let score = Math.round(coverage * 100) + overlap * 10;
    if (entry.compact === targetCompact) score += 25;
    if (/\bregular\b/.test(entry.lower)) score += 10;
    if (/growth/.test(entry.lower)) score += 8;
    for (const extra of extras) score -= QUALIFIERS.has(extra) ? 25 : 6;

    if (score > bestScore || (score === bestScore && extras.length < bestExtras)) {
      bestScore = score;
      bestExtras = extras.length;
      best = entry.scheme;
    }
  }
  return best;
}

/** Picks the AMFI scheme that best matches a statement scheme name. */
export function pickBestScheme<T extends SchemeLike>(
  schemeName: string,
  catalogue: T[],
): T | null {
  if (!schemeName.trim() || catalogue.length === 0) return null;
  const entries = catalogue.map(toEntry);
  return pickStrict(schemeName, entries) ?? pickFuzzy(schemeName, entries);
}

/** Plan and option parsed from a scheme name when the source has no columns. */
export function derivePlanOption(schemeName: string): { plan: string; option: string } {
  const lower = schemeName.toLowerCase();
  const plan = /\bdirect\b/.test(lower)
    ? "Direct Plan"
    : /\bregular\b/.test(lower)
      ? "Regular Plan"
      : "";
  const option = hasIdcw(lower)
    ? "IDCW Option"
    : /growth/.test(lower)
      ? "Growth Option"
      : "";
  return { plan, option };
}
