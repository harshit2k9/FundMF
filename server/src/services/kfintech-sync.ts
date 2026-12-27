import { FieldValue, Timestamp } from "firebase-admin/firestore";

import { config, kfintechGmailQuery } from "../config";
import { firestore } from "../firebase";
import { HttpError } from "../http-error";
import { logger } from "../logger";
import type { ParsedTransaction, SyncSummary, SyncTrigger } from "../types";
import {
  FolioDirectory,
  extractRows,
  headerTokens,
  isFolioMasterCsv,
  mapTransactionRow,
  parseFolioMaster,
} from "./cams-csv";
import { applyAmfiCodes, AmfiCodeResolver } from "./amfi";
import {
  collectStatementParts,
  createGmailClient,
  downloadAttachmentBuffer,
  downloadUrl,
  ensureProcessedLabel,
  markProcessed,
} from "./gmail";
import { extractStatementFiles, type StatementFile } from "./zip";

const FOLIO_DOCUMENT = "settings/folio_directory";
const MAX_STORED_FOLIOS = 5000;
/**
 * Hard wall-clock budget for one KFintech run. Statement links can be slow or
 * stream very large pages; without a deadline one run could hang for minutes,
 * hit the Render health check and restart the service before it writes a log.
 * Leftover unread emails are picked up by the next sync.
 */
const SYNC_BUDGET_MS = 60_000;
const MAX_LINKS_PER_MESSAGE = 3;
const MAX_NESTED_LINKS = 2;
const KFIN_DOWNLOAD_TIMEOUT_MS = 12_000;
const KFIN_MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024;

const remainingMs = (deadline: number): number => deadline - Date.now();
/** True when too little time is left to start another download. */
const budgetReached = (deadline: number): boolean => remainingMs(deadline) < 1500;
const downloadOptions = (deadline: number) => ({
  timeoutMs: Math.max(1000, Math.min(KFIN_DOWNLOAD_TIMEOUT_MS, remainingMs(deadline))),
  maxBytes: KFIN_MAX_DOWNLOAD_BYTES,
});

let inProgress = false;

export function isKfintechSyncRunning(): boolean {
  return inProgress;
}

interface MessageBundle {
  messageId: string;
  files: StatementFile[];
  failures: number;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function decodeCsv(buffer: Buffer): string {
  return buffer.toString("utf8").replace(/^\uFEFF/, "");
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&#0*38;/g, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

/** Normalises a raw href: trim, decode entities, keep absolute http(s) only. */
function normaliseLink(link: string): string | null {
  const decoded = decodeHtmlEntities(link).trim();
  if (!/^https?:\/\//i.test(decoded)) return null;
  return decoded;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * KFintech mailback mails do not link to the archive directly: they wrap it in
 * `https://scdelivery.kfintech.com/c/?u=<destination>`, where every character
 * of the destination is shifted one code point forward — `iuuqt%3B00ett%2F...`
 * is `https://dss.kfintech.com/...`. Fetching the tracker itself only returns
 * an HTML landing page, which is what made every run end in "download returned
 * an HTML page, not a file". Decode the destination and fetch that instead.
 */
function decodeTrackerLink(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }

  const payload =
    url.searchParams.get("u") ??
    url.searchParams.get("url") ??
    url.searchParams.get("target");
  if (!payload || payload.length < 12) return null;

  const decoded = Array.from(payload)
    .map((char) => String.fromCharCode(char.charCodeAt(0) - 1))
    .join("");

  return /^https?:\/\/[^\s]+$/i.test(decoded) ? decoded : null;
}

function extractLinksFromText(text: string): string[] {
  const acc: string[] = [];
  for (const match of text.matchAll(/<a[^>]*href=["']([^"']+)["']/gi)) {
    const link = normaliseLink(match[1]);
    if (link) acc.push(link);
  }
  // Some mails print the URL as plain text, without an anchor.
  for (const match of text.matchAll(/https?:\/\/[^\s"'<>)]+/gi)) {
    const link = normaliseLink(match[0]);
    if (link) acc.push(link);
  }
  return acc;
}

/**
 * Mail footers carry links that are not statements: unsubscribe, preference
 * centres, delivery trackers and analytics pixels. Fetching them produced the
 * persistent "download returned an HTML page" errors, because
 * `bsdelivery3.kfintech.com/unsub?v=2&a=...` contains "kfintech" and passed the
 * old filter.
 */
const NON_DOWNLOAD_PATH =
  /\/(unsub|unsubscribe|unsubscribed|optout|opt-out|opt_out|preference|preferences|profile|remove|abuse|feedback|contact|privacy|terms|viewinbrowser|view-online|webview)(\/|\?|#|$)/i;
const NON_DOWNLOAD_QUERY = /[?&](unsub|unsubscribe|optout|opt-out|unsubid|emailunsub)\b/i;
const TRACKER_HOST =
  /(^|\.)(bsdelivery\d*|kfintracker|mailtrack|clickdimensions|sendgrid|list-manage|doubleclick|google-analytics)\./i;

function isDownloadLink(link: string): boolean {
  const lower = link.toLowerCase();
  if (lower.startsWith("mailto:") || lower.startsWith("tel:")) return false;
  if (/\.(png|jpg|jpeg|gif|bmp|svg|css|js)(\?|$)/.test(lower)) return false;
  if (/google-analytics|doubleclick|facebook\.com\/tr|analytics/i.test(lower)) {
    return false;
  }
  if (NON_DOWNLOAD_PATH.test(lower) || NON_DOWNLOAD_QUERY.test(lower)) return false;
  // Footer links to subscription settings and unsub pages are not statements,
  // even though their host carries the KFintech name.
  if (/(unsub|subscribe|optout)/i.test(lower)) return false;
  if (TRACKER_HOST.test(lower)) return false;
  // Prefer links that look like file downloads or KFintech portals.
  if (lower.includes("download") || lower.includes(".zip") || lower.includes(".csv") || lower.includes(".txt")) {
    return true;
  }
  if (lower.includes("kfintech") || lower.includes("karvy")) return true;
  return false;
}

/** Higher score means a better chance of a real statement file. */
function linkScore(link: string): number {
  const lower = link.toLowerCase();
  let score = 0;
  if (/\.(zip|csv|txt)(\?|$)/.test(lower)) score += 50;
  if (/dssdownload|reports\/generate|\/download/.test(lower)) score += 40;
  if (/(^|\.)dss\d*\.kfintech\.com/.test(lower)) score += 20;
  if (NON_DOWNLOAD_PATH.test(lower) || NON_DOWNLOAD_QUERY.test(lower)) score -= 100;
  if (TRACKER_HOST.test(lower)) score -= 50;
  if (/click|track|redirect|c\/\?u=/.test(lower)) score -= 10;
  return score;
}

function extractLinks(
  part: any,
  acc: string[] = [],
): string[] {
  if (!part) return acc;

  // Only scan human-readable parts. Scanning attachments (which can be large
  // zips/CSVs encoded as base64) produced thousands of bogus URLs and made the
  // sync hang for minutes.
  const mimeType = String(part.mimeType ?? "").toLowerCase();
  const hasFilename = Boolean(part.filename);
  const isText = mimeType.startsWith("text/") || mimeType === "";
  const data = part.body?.data;
  if (data && isText && !hasFilename) {
    try {
      const text = Buffer.from(data, "base64url").toString("utf8");
      // Only anchor hrefs: KFintech puts the real download link in an <a>.
      for (const match of text.matchAll(/<a[^>]*href=["']([^"']+)["']/gi)) {
        const link = normaliseLink(match[1]);
        if (link) acc.push(link);
      }
    } catch {
      // ignore undecodable parts
    }
  }
  for (const child of part.parts ?? []) extractLinks(child, acc);
  return acc;
}

function isZipBytes(data: Buffer): boolean {
  return (
    data.length >= 4 &&
    data[0] === 0x50 &&
    data[1] === 0x4b &&
    (data[2] === 0x03 || data[2] === 0x05 || data[2] === 0x07) &&
    (data[3] === 0x04 || data[3] === 0x06 || data[3] === 0x08)
  );
}

/**
 * KFintech mailback reports are sometimes delivered through an HTML "reports
 * console" page rather than a direct file. When a download returns HTML, pull
 * the download links out of it so we can fetch the actual archive behind it.
 */
function extractDownloadLinksFromHtml(html: string): string[] {
  const acc: string[] = [];
  for (const match of html.matchAll(/<a[^>]*href=["']([^"']+)["']/gi)) {
    acc.push(match[1]);
  }
  // A tracker/console page usually forwards with a meta refresh or a script
  // assignment instead of an anchor.
  for (const match of html.matchAll(
    /<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["'][^"']*?url=([^"'>\s]+)/gi,
  )) {
    acc.push(match[1]);
  }
  for (const match of html.matchAll(
    /(?:window\.|document\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/gi,
  )) {
    acc.push(match[1]);
  }
  for (const match of html.matchAll(
    /location\.replace\(\s*["']([^"']+)["'][^)]*\)/gi,
  )) {
    acc.push(match[1]);
  }
  const resolved: string[] = [];
  for (const raw of acc) {
    const link = normaliseLink(raw);
    if (!link) continue;
    resolved.push(decodeTrackerLink(raw) ?? link);
  }
  return [...new Set(resolved)].filter((link) => isDownloadLink(link));
}

function looksLikeHtml(data: Buffer): boolean {
  const head = data.slice(0, 256).toString("utf8").toLowerCase();
  return (
    head.includes("<!doctype html") ||
    head.includes("<html") ||
    head.includes("<head")
  );
}

/**
 * dss.kfintech.com builds the report on demand. The first request answers with
 * an HTML "please wait, report is being generated" page; the file is ready a
 * few seconds later on the same URL. Retrying is what turns those errors into
 * downloads.
 */
const REPORT_PENDING = /\b(report (is )?(being )?(generat|prepar)|generating|processing|please wait|try again|not ready|in progress)\b/i;

async function retryWhilePending(
  link: string,
  data: Buffer,
  deadline: number,
): Promise<Buffer> {
  if (!looksLikeHtml(data)) return data;
  if (!REPORT_PENDING.test(data.toString("utf8").slice(0, 4000))) return data;

  let latest = data;
  if (remainingMs(deadline) < 5000) return latest;
  await sleep(2500);
  try {
    const retry = await downloadUrl(link, downloadOptions(deadline));
    if (retry.length > 0) {
      latest = retry;
      if (!looksLikeHtml(retry)) return retry;
    }
  } catch (error) {
    logger.warn("KFintech report retry failed", {
      link,
      error,
    });
  }
  return latest;
}

async function processDownloaded(
  messageId: string,
  link: string,
  data: Buffer,
  errors: string[],
  files: StatementFile[],
  failuresRef: { value: number },
  visited: Set<string>,
  depth: number,
  deadline: number,
): Promise<void> {
  if (data.length === 0) {
    failuresRef.value += 1;
    errors.push(`Message ${messageId}/${link}: empty download`);
    return;
  }

  if (depth === 0) data = await retryWhilePending(link, data, deadline);

  const isHtml = looksLikeHtml(data);

  if (isHtml) {
    // One level of indirection: the page may carry the real download link.
    if (depth < 1) {
      const html = data.toString("utf8");
      const nestedLinks = extractDownloadLinksFromHtml(html);
      for (const nested of nestedLinks.slice(0, MAX_NESTED_LINKS)) {
        if (visited.has(nested)) continue;
        if (budgetReached(deadline)) break;
        visited.add(nested);
        try {
          const nestedData = await downloadUrl(nested, downloadOptions(deadline));
          await processDownloaded(
            messageId,
            nested,
            nestedData,
            errors,
            files,
            failuresRef,
            visited,
            depth + 1,
            deadline,
          );
        } catch (error) {
          failuresRef.value += 1;
          errors.push(
            `Message ${messageId}/${nested}: ${describeError(error)}`,
          );
        }
      }
      if (nestedLinks.length === 0) {
        failuresRef.value += 1;
        errors.push(
          `Message ${messageId}/${link}: download returned an HTML page, not a file`,
        );
      }
    } else {
      failuresRef.value += 1;
      errors.push(
        `Message ${messageId}/${link}: download returned an HTML page, not a file`,
      );
    }
    return;
  }

  const isZip = isZipBytes(data);
  const url = link.toLowerCase();

  if (isZip || url.endsWith(".zip")) {
    try {
      const extracted = await extractStatementFiles(
        data,
        config.kfintechZipPassword,
        "kfintech.zip",
      );
      files.push(...extracted);
    } catch (error) {
      failuresRef.value += 1;
      errors.push(
        `Message ${messageId}/${link}: ${describeError(error)}`,
      );
    }
    return;
  }

  if (url.endsWith(".csv") || url.endsWith(".txt")) {
    const text = decodeCsv(data);
    if (text.trim().length === 0) {
      failuresRef.value += 1;
      errors.push(`Message ${messageId}/${link}: empty statement`);
      return;
    }
    files.push({ filename: link.split("/").pop() || "statement.csv", text });
    return;
  }

  // Unknown content type: try zip first, then treat as CSV text.
  try {
    const extracted = await extractStatementFiles(
      data,
      config.kfintechZipPassword,
      "kfintech.zip",
    );
    files.push(...extracted);
  } catch {
    const text = decodeCsv(data);
    if (text.trim().length > 0 && text.includes(",")) {
      files.push({ filename: "statement.csv", text });
    } else {
      failuresRef.value += 1;
      errors.push(`Message ${messageId}/${link}: not a CSV or zip`);
    }
  }
}

async function readMessage(
  gmail: ReturnType<typeof createGmailClient>,
  messageId: string,
  errors: string[],
  deadline: number,
): Promise<MessageBundle> {
  const detail = await gmail.users.messages.get({
    userId: "me",
    id: messageId,
    format: "full",
  });

  // A KFintech mail sometimes carries the archive as an attachment instead of
  // a link. Reading it first avoids pointless downloads of the footer links.
  const attachmentFiles: StatementFile[] = [];
  for (const part of collectStatementParts(detail.data.payload)) {
    const filename = part.filename ?? "attachment";
    try {
      const buffer = await downloadAttachmentBuffer(gmail, messageId, part);
      if (buffer.length === 0) continue;

      if (filename.toLowerCase().endsWith(".zip")) {
        attachmentFiles.push(
          ...(await extractStatementFiles(
            buffer,
            config.kfintechZipPassword,
            filename,
          )),
        );
      } else {
        const text = decodeCsv(buffer);
        if (text.trim().length > 0) attachmentFiles.push({ filename, text });
      }
    } catch (error) {
      logger.warn("KFintech attachment failed", { messageId, filename, error });
    }
  }

  if (attachmentFiles.length > 0) {
    return { messageId, files: attachmentFiles, failures: 0 };
  }

  const rawLinks = [
    ...new Set([
      ...extractLinks(detail.data.payload),
      ...extractLinksFromText(detail.data.snippet ?? ""),
    ]),
  ];
  // Tracker links resolve to the archive itself; prefer those and keep the
  // original as a fallback.
  const decoded = rawLinks
    .map((link) => decodeTrackerLink(link))
    .filter((link): link is string => Boolean(link));
  // When a tracker link decodes to its real destination, keep only the
  // destination; fetching both doubled the requests and the time budget.
  const links = [
    ...new Set([
      ...decoded,
      ...rawLinks.filter((link) => decodeTrackerLink(link) === null),
    ]),
  ];
  // Drop obvious non-download links (images, unsubscribe, mailto) so we do not
  // waste minutes fetching them.
  const candidates = links.filter((link) => isDownloadLink(link));
  // The statement link is the one that scores highest (a real download URL),
  // not the first anchor in the footer.
  const ranked = [...(candidates.length > 0 ? candidates : links)].sort(
    (left, right) => linkScore(right) - linkScore(left),
  );
  const toFetch = ranked.slice(0, MAX_LINKS_PER_MESSAGE);
  if (toFetch.length === 0) {
    errors.push(`Message ${messageId}: no statement attachment or download link found`);
    return { messageId, files: [], failures: 1 };
  }

  const files: StatementFile[] = [];
  const failuresRef = { value: 0 };
  const visited = new Set<string>(toFetch);

  for (const link of toFetch) {
    if (budgetReached(deadline)) {
      failuresRef.value += 1;
      errors.push(`Message ${messageId}: KFintech time limit reached before downloading ${link}`);
      break;
    }
    try {
      const data = await downloadUrl(link, downloadOptions(deadline));
      await processDownloaded(
        messageId,
        link,
        data,
        errors,
        files,
        failuresRef,
        visited,
        0,
        deadline,
      );
    } catch (error) {
      failuresRef.value += 1;
      errors.push(`Message ${messageId}/${link}: ${describeError(error)}`);
      logger.error("KFintech download failed", { messageId, link, error });
    }
  }

  return { messageId, files, failures: failuresRef.value };
}

async function backfillFolioMaster(
  gmail: ReturnType<typeof createGmailClient>,
  directory: FolioDirectory,
  deadline: number,
): Promise<number> {
  const list = await gmail.users.messages.list({
    userId: "me",
    q: kfintechGmailQuery,
    maxResults: 5,
  });

  let rows = 0;
  for (const message of list.data.messages ?? []) {
    if (budgetReached(deadline)) break;
    const messageId = message.id;
    if (!messageId) continue;

    try {
      const bundle = await readMessage(gmail, messageId, [], deadline);
      for (const file of bundle.files) {
        if (!isFolioMasterCsv(file.text)) continue;
        rows += parseFolioMaster(file.text, directory);
      }
    } catch (error) {
      logger.warn("Could not read the KFintech investor master", {
        messageId,
        error,
      });
    }
  }

  return rows;
}

async function loadFolioDirectory(): Promise<FolioDirectory> {
  try {
    const snapshot = await firestore().doc(FOLIO_DOCUMENT).get();
    if (!snapshot.exists) return new FolioDirectory();
    return FolioDirectory.fromRecords(snapshot.data()?.accounts);
  } catch (error) {
    logger.warn("Could not read the stored folio directory", error);
    return new FolioDirectory();
  }
}

async function storeFolioDirectory(directory: FolioDirectory): Promise<void> {
  const records = directory.records();
  if (records.length === 0 || records.length > MAX_STORED_FOLIOS) return;

  try {
    await firestore()
      .doc(FOLIO_DOCUMENT)
      .set(
        {
          accounts: records,
          count: records.length,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
  } catch (error) {
    logger.warn("Could not store the folio directory", error);
  }
}

function createUidResolver(): (pan: string) => Promise<string> {
  const cache = new Map<string, string>();

  return async (pan: string): Promise<string> => {
    const cached = cache.get(pan);
    if (cached !== undefined) return cached;

    const snapshot = await firestore()
      .collection("users")
      .where("pan", "==", pan)
      .limit(1)
      .get();
    const uid = snapshot.empty ? "" : String(snapshot.docs[0].data().uid ?? "");
    cache.set(pan, uid);
    return uid;
  };
}

interface UpsertResult {
  created: number;
  updated: number;
  unchanged: number;
}

function sameTransaction(
  stored: Record<string, unknown>,
  transaction: ParsedTransaction,
): boolean {
  const number = (value: unknown): number =>
    typeof value === "number" ? value : Number(value ?? 0);

  return (
    String(stored.schemeName ?? "") === transaction.schemeName &&
    String(stored.transactionType ?? "") === transaction.transactionType &&
    String(stored.pan ?? "") === transaction.pan &&
    String(stored.folioNumber ?? "") === transaction.folioNumber &&
    number(stored.schemeCode) === transaction.schemeCode &&
    number(stored.amount) === transaction.amount &&
    number(stored.units) === transaction.units &&
    number(stored.purchaseNav) === transaction.purchaseNav
  );
}

async function upsertTransactions(
  transactions: ParsedTransaction[],
  messageId: string,
  resolveUid: (pan: string) => Promise<string>,
): Promise<UpsertResult> {
  const result: UpsertResult = { created: 0, updated: 0, unchanged: 0 };
  if (transactions.length === 0) return result;

  const unique = [...new Map(transactions.map((t) => [t.transactionId, t])).values()];
  const database = firestore();
  const collection = database.collection("transactions");

  for (let start = 0; start < unique.length; start += 100) {
    const chunk = unique.slice(start, start + 100);
    const refs = chunk.map((transaction) => collection.doc(transaction.transactionId));
    const snapshots = await database.getAll(...refs);
    const batch = database.batch();

    for (let index = 0; index < chunk.length; index += 1) {
      const transaction = chunk[index];
      const snapshot = snapshots[index];
      const stored = snapshot.data() ?? {};
      const uid = (await resolveUid(transaction.pan)) || String(stored.uid ?? "");

      const payload = {
        transactionId: transaction.transactionId,
        pan: transaction.pan,
        uid,
        folioNumber: transaction.folioNumber,
        schemeName: transaction.schemeName,
        schemeCode: transaction.schemeCode,
        transactionDate: Timestamp.fromDate(transaction.transactionDate),
        transactionType: transaction.transactionType,
        amount: transaction.amount,
        units: transaction.units,
        purchaseNav: transaction.purchaseNav,
        sourceMessageId: messageId,
        processedAt: FieldValue.serverTimestamp(),
      };

      if (!snapshot.exists) {
        batch.set(refs[index], payload);
        result.created += 1;
      } else if (sameTransaction(stored, transaction)) {
        result.unchanged += 1;
      } else {
        batch.set(refs[index], payload, { merge: true });
        result.updated += 1;
      }
    }

    await batch.commit();
  }

  return result;
}

export async function runKfintechSync(
  trigger: SyncTrigger,
  actor = "",
): Promise<SyncSummary> {
  if (inProgress) {
    throw HttpError.conflict(
      "A KFintech sync is already running. Try again in a minute.",
    );
  }

  inProgress = true;
  const startedAt = new Date();
  const deadline = startedAt.getTime() + SYNC_BUDGET_MS;
  const errors: string[] = [];

  let messagesScanned = 0;
  let attachmentsParsed = 0;
  let foliosMapped = 0;
  let unmappedRows = 0;
  let transactionsCreated = 0;
  let transactionsUpdated = 0;
  let duplicatesSkipped = 0;
  let fatalError = "";
  let timedOut = false;

  try {
    const gmail = createGmailClient();
    const labelId = await ensureProcessedLabel(
      gmail,
      config.kfintechProcessedLabel,
    );

    const list = await gmail.users.messages.list({
      userId: "me",
      q: kfintechGmailQuery,
      maxResults: config.maxMessages,
    });
    const messages = list.data.messages ?? [];
    messagesScanned = messages.length;

    // The folio master is shared with the CAMS sync and stored in Firestore.
    // Load it first so every email can be mapped and written in one pass,
    // instead of keeping all downloaded CSV text in memory until the end.
    const directory = await loadFolioDirectory();
    const resolveUid = createUidResolver();
    // KFintech prints only the RTA scheme code, so resolve the AMFI code from
    // the scheme name; otherwise the app cannot price those funds.
    const amfi = await AmfiCodeResolver.load();

    // No stored directory yet: look for the investor master in recent mail.
    if (directory.size === 0) {
      const rows = await backfillFolioMaster(gmail, directory, deadline);
      if (rows > 0) {
        await storeFolioDirectory(directory);
        logger.info("Loaded the KFintech investor master", { rows });
      }
    }
    foliosMapped = directory.size;

    for (const message of messages) {
      if (budgetReached(deadline)) {
        timedOut = true;
        break;
      }
      const messageId = message.id;
      if (!messageId) continue;

      let bundle: MessageBundle;
      try {
        bundle = await readMessage(gmail, messageId, errors, deadline);
      } catch (error) {
        errors.push(`Message ${messageId}: ${describeError(error)}`);
        logger.error("KFintech message download failed", { messageId, error });
        if (budgetReached(deadline)) {
          timedOut = true;
          break;
        }
        continue;
      }
      attachmentsParsed += bundle.files.length;

      let refreshedMaster = false;
      for (const file of bundle.files) {
        const rows = extractRows(file.text);
        if (rows.length === 0) {
          // Silently dropping an unrecognised layout is how the Karvy tape
          // (TD_ACNO / TD_PRDT / TD_AMT ...) went missing: log its columns.
          logger.warn("Ignored a KFintech CSV with no recognised header", {
            messageId,
            filename: file.filename,
            columns: headerTokens(file.text).slice(0, 24).join(", "),
          });
          continue;
        }

        if (isFolioMasterCsv(file.text)) {
          const parsed = parseFolioMaster(file.text, directory);
          if (parsed === 0) {
            errors.push(
              `Message ${messageId}/${file.filename}: no investor rows found`,
            );
          } else {
            refreshedMaster = true;
          }
          continue;
        }

        let fileRows = 0;
        const mappedRows: ParsedTransaction[] = [];
        for (const row of rows) {
          const mapped = mapTransactionRow(row, directory);
          if (mapped.unmapped) {
            unmappedRows += 1;
            continue;
          }
          if (!mapped.transaction) continue;

          fileRows += 1;
          mappedRows.push(mapped.transaction);
        }

        if (mappedRows.length > 0) {
          await applyAmfiCodes(amfi, mappedRows);
          const outcome = await upsertTransactions(
            mappedRows,
            messageId,
            resolveUid,
          );
          transactionsCreated += outcome.created;
          transactionsUpdated += outcome.updated;
          duplicatesSkipped += outcome.unchanged;
        }

        if (fileRows === 0 && directory.size === 0) {
          errors.push(
            `Message ${messageId}/${file.filename}: no investor master known yet`,
          );
        } else if (fileRows === 0) {
          const columns = headerTokens(file.text).slice(0, 24).join(", ");
          errors.push(
            `Message ${messageId}/${file.filename}: no rows could be mapped (columns: ${columns || "none detected"})`,
          );
        }
      }

      if (refreshedMaster) {
        await storeFolioDirectory(directory);
        foliosMapped = directory.size;
      }

      // Consume a message once it has yielded at least one statement, even if
      // a secondary link failed. Keeping it unread re-downloaded the same 25
      // emails on every run and took minutes each time.
      if (bundle.failures > 0 && bundle.files.length === 0) {
        if (budgetReached(deadline)) {
          timedOut = true;
          break;
        }
        continue;
      }

      await markProcessed(gmail, messageId, labelId);
      logger.info("Processed KFintech email", {
        messageId,
        files: bundle.files.length,
      });
    }

    if (timedOut) {
      errors.push(
        `KFintech sync stopped at the ${Math.round(SYNC_BUDGET_MS / 1000)} second limit. ` +
          "Unread KFintech emails left over are scanned on the next run.",
      );
    }

    if (unmappedRows > 0) {
      logger.info("Skipped KFintech rows without a client master folio", {
        unmappedRows,
      });
    }

    await amfi.save();
  } catch (error) {
    fatalError = describeError(error);
    errors.push(fatalError);
    logger.error("KFintech sync aborted", error);
  } finally {
    inProgress = false;
  }

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAt.getTime();
  const status: SyncSummary["status"] = fatalError
    ? "failed"
    : errors.length > 0
      ? "partial"
      : "success";

  const summary: SyncSummary = {
    status,
    trigger,
    messagesScanned,
    attachmentsParsed,
    foliosMapped,
    unmappedRows,
    transactionsCreated,
    transactionsUpdated,
    duplicatesSkipped,
    errors: errors.slice(0, 50),
    durationMs,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
  };

  try {
    await firestore()
      .collection("sync_logs")
      .add({
        ...summary,
        source: "kfintech",
        startedAt: Timestamp.fromDate(startedAt),
        finishedAt: Timestamp.fromDate(finishedAt),
        actor,
        errorMessage: fatalError,
      });
  } catch (error) {
    logger.error("Could not write sync log", error);
  }

  logger.info("KFintech sync finished", summary);
  return summary;
}
