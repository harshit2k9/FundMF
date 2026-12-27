/**
 * Small dependency-free PDF 1.4 writer for Fundmf statements.
 *
 * Uses the standard Helvetica and Helvetica-Bold fonts, so no font files are
 * shipped. Coordinates are top-down in points on an A4 page, matching how the
 * report layouts are written. Text is ASCII-only (the WinAnsi standard fonts
 * do not carry the rupee sign), so amounts in PDFs are printed as plain
 * numbers under an "(INR)" heading, like the Flutter exporter.
 */

export type PdfColor = [number, number, number];

export const PAGE_WIDTH = 595.28;
export const PAGE_HEIGHT = 841.89;

const SYMBOLS: Record<string, string> = {
  '₹': 'Rs. ',
  '—': '-',
  '–': '-',
  '’': "'",
  '‘': "'",
  '“': '"',
  '”': '"',
  '•': '-',
  '·': '-',
  '…': '...',
  '→': '->',
  '▲': '+',
  '▼': '-',
  '\u00a0': ' ',
};

function sanitize(value: string): string {
  let out = '';
  for (const ch of value) {
    const mapped = SYMBOLS[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    out += code >= 32 && code <= 126 ? ch : '?';
  }
  return out;
}

function escapeText(value: string): string {
  return sanitize(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

const NARROW = new Set("il.,:;|!'ijtfr ".split(''));
const WIDE = new Set('mwMW@'.split(''));

/** Approximate Helvetica advance width, good enough for table alignment. */
export function textWidth(text: string, size: number, bold = false): number {
  let units = 0;
  for (const ch of text) {
    if (ch === ' ') units += 0.28;
    else if (NARROW.has(ch)) units += 0.32;
    else if (WIDE.has(ch)) units += 0.86;
    else if (ch >= 'A' && ch <= 'Z') units += 0.69;
    else if (ch >= '0' && ch <= '9') units += 0.56;
    else units += 0.53;
  }
  return units * size * (bold ? 1.05 : 1);
}

export function fitText(
  text: string,
  maxWidth: number,
  size: number,
  bold = false,
): string {
  const clean = sanitize(text);
  if (textWidth(clean, size, bold) <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 1 && textWidth(`${cut}...`, size, bold) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}...`;
}

export interface TextOptions {
  size?: number;
  bold?: boolean;
  color?: PdfColor;
  align?: 'left' | 'right' | 'center';
}

export interface StrokeOptions {
  color?: PdfColor;
  width?: number;
}

export interface RectOptions extends StrokeOptions {
  fill?: PdfColor;
}

const round = (value: number): string => value.toFixed(2);

/** A single PDF document with one or more A4 pages. */
export class PdfDocument {
  private pages: string[][] = [[]];

  newPage(): void {
    this.pages.push([]);
  }

  get pageCount(): number {
    return this.pages.length;
  }

  private current(): string[] {
    return this.pages[this.pages.length - 1];
  }

  private setFill(color: PdfColor): string {
    return `${round(color[0])} ${round(color[1])} ${round(color[2])} rg`;
  }

  private setStroke(color: PdfColor): string {
    return `${round(color[0])} ${round(color[1])} ${round(color[2])} RG`;
  }

  /** Draws text with [x] as the left/right/centre edge and [y] the top. */
  text(text: string, x: number, y: number, options: TextOptions = {}): void {
    const value = sanitize(text);
    if (!value) return;
    const size = options.size ?? 9;
    const bold = options.bold ?? false;
    const color = options.color ?? [0.094, 0.129, 0.11];
    const width = textWidth(value, size, bold);
    let left = x;
    if (options.align === 'right') left = x - width;
    else if (options.align === 'center') left = x - width / 2;
    const baseline = PAGE_HEIGHT - (y + size * 0.82);
    this.current().push(
      `BT ${this.setFill(color)} /${bold ? 'F2' : 'F1'} ${round(size)} Tf ` +
        `${round(left)} ${round(baseline)} Td (${escapeText(value)}) Tj ET`,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, options: StrokeOptions = {}): void {
    const color = options.color ?? [0.89, 0.87, 0.83];
    const width = options.width ?? 0.5;
    this.current().push(
      `${this.setStroke(color)} ${round(width)} w ${round(x1)} ${round(PAGE_HEIGHT - y1)} m ` +
        `${round(x2)} ${round(PAGE_HEIGHT - y2)} l S`,
    );
  }

  rect(x: number, y: number, width: number, height: number, options: RectOptions = {}): void {
    const bottom = PAGE_HEIGHT - (y + height);
    const parts: string[] = [];
    if (options.fill) parts.push(this.setFill(options.fill));
    if (options.color) parts.push(this.setStroke(options.color));
    parts.push(`${round(options.width ?? 0.5)} w`);
    parts.push(`${round(x)} ${round(bottom)} ${round(width)} ${round(height)} re`);
    if (options.fill && options.color) parts.push('B');
    else if (options.fill) parts.push('f');
    else parts.push('S');
    this.current().push(parts.join(' '));
  }

  toBlob(): Blob {
    const enc = new TextEncoder();
    const pageCount = this.pages.length;
    const pageIds = this.pages.map((_, index) => 3 + index * 2);
    const contentIds = this.pages.map((_, index) => 4 + index * 2);
    const fontRegular = 3 + pageCount * 2;
    const fontBold = fontRegular + 1;

    const objects: string[] = [];
    objects.push('<< /Type /Catalog /Pages 2 0 R >>');
    objects.push(
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`,
    );

    this.pages.forEach((ops, index) => {
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${round(PAGE_WIDTH)} ${round(PAGE_HEIGHT)}] ` +
          `/Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> ` +
          `/Contents ${contentIds[index]} 0 R >>`,
      );
      const stream = ops.join('\n');
      objects.push(`<< /Length ${enc.encode(stream).length} >>\nstream\n${stream}\nendstream`);
    });

    objects.push(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    );
    objects.push(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    );

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [];
    objects.forEach((body, index) => {
      offsets.push(enc.encode(pdf).length);
      pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    });

    const xrefOffset = enc.encode(pdf).length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets) {
      pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
    }
    pdf +=
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`;

    return new Blob([pdf], { type: 'application/pdf' });
  }
}

/** Triggers a browser download for an in-memory file. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
