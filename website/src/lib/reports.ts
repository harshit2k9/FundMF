import type { AdminClientRow } from './admin';
import { clientStatus } from './admin';
import {
  fmtAmount,
  fmtDateTime,
  fmtNav,
  fmtSignedPercent,
  fmtUnits,
} from './format';
import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PdfDocument,
  downloadBlob,
  fitText,
  textWidth,
  type PdfColor,
} from './pdf';
import type {
  FundTransaction,
  PortfolioSummary,
  SchemeHolding,
  TransactionKind,
  UserProfile,
} from './types';

/**
 * Client and admin report builders, mirroring the Flutter ReportExporter.
 * CSV files carry a metadata header; PDFs use the shared report layout below.
 */

const INK: PdfColor = [0.094, 0.129, 0.11];
const PINE: PdfColor = [0.078, 0.239, 0.188];
const TERRA: PdfColor = [0.749, 0.384, 0.216];
const MUTED: PdfColor = [0.42, 0.46, 0.44];
const LINE: PdfColor = [0.886, 0.87, 0.835];
const SOFT: PdfColor = [0.965, 0.945, 0.91];
const WHITE: PdfColor = [1, 1, 1];
const GAIN: PdfColor = [0.106, 0.435, 0.306];
const LOSS: PdfColor = [0.675, 0.267, 0.22];
const GAIN_LIGHT: PdfColor = [0.56, 0.86, 0.69];
const LOSS_LIGHT: PdfColor = [0.95, 0.62, 0.55];

const MARGIN = { left: 32, right: 32, top: 32, bottom: 46 };
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN.left - MARGIN.right;

// ------------------------------------------------------------------ utils ---

const pad2 = (value: number): string => String(value).padStart(2, '0');

export function fileStamp(date: Date = new Date()): string {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `-${pad2(date.getHours())}${pad2(date.getMinutes())}`
  );
}

/** `yyyy-mm-dd` in local time. */
export function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

const signedAmount = (value: number): string =>
  `${value > 0 ? '+' : value < 0 ? '-' : ''}${fmtAmount(Math.abs(value))}`;

const pnlColor = (value: number): PdfColor => (value >= 0 ? GAIN : LOSS);

const KIND_LABEL: Record<TransactionKind, string> = {
  Purchase: 'Purchase',
  SIP: 'SIP',
  Redemption: 'Redemption',
  'Switch-In': 'Switch in',
  'Switch-Out': 'Switch out',
  Other: 'Other',
};

export const kindLabel = (kind: TransactionKind): string =>
  KIND_LABEL[kind] ?? 'Other';

export const folioLabel = (holding: SchemeHolding): string =>
  holding.folios.length === 0 ? '-' : holding.folios.join(', ');

export function statusText(profile: UserProfile): string {
  const status = clientStatus(profile);
  if (status === 'active') return 'Active';
  if (status === 'pending') return 'Pending approval';
  return 'Unclaimed';
}

// -------------------------------------------------------------------- CSV ---

function csvCell(value: string): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(fileName: string, rows: string[][]): void {
  const body = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  downloadBlob(
    new Blob(['\uFEFF', `${body}\r\n`], { type: 'text/csv;charset=utf-8' }),
    fileName,
  );
}

export function downloadTransactionLedgerCsv(
  transactions: FundTransaction[],
  profile: UserProfile,
): void {
  const rows: string[][] = [
    ['FUNDMF - CAMS transaction ledger'],
    ['Client', profile.fullName],
    ['Client ID', profile.clientId],
    ['PAN', profile.pan],
    ['Email', profile.email],
    ['Phone', profile.phone],
    ['Generated', fmtDateTime(new Date())],
    ['Rows', String(transactions.length)],
    [],
    [
      'Date',
      'Scheme',
      'Folio',
      'Transaction ID',
      'Type',
      'Units',
      'NAV',
      'Amount (INR)',
    ],
    ...transactions.map((transaction) => [
      isoDate(transaction.transactionDate),
      transaction.schemeName,
      transaction.folioNumber,
      transaction.transactionId,
      kindLabel(transaction.kind),
      transaction.units.toFixed(3),
      transaction.purchaseNav.toFixed(4),
      transaction.amount.toFixed(2),
    ]),
  ];
  downloadCsv(`fundmf-transaction-ledger-${fileStamp()}.csv`, rows);
}

export function downloadHoldingsCsv(
  summary: PortfolioSummary,
  profile: UserProfile,
): void {
  const rows: string[][] = [
    ['FUNDMF - Holdings schedule'],
    ['Client', profile.fullName],
    ['Client ID', profile.clientId],
    ['PAN', profile.pan],
    ['Email', profile.email],
    ['Generated', fmtDateTime(new Date())],
    [],
    [
      'Scheme',
      'AMFI code',
      'Folio',
      'Units',
      'Average NAV',
      'Current NAV',
      'Invested (INR)',
      'Current value (INR)',
      'P&L (INR)',
      'P&L %',
      'Allocation %',
      'CAGR %',
    ],
    ...summary.holdings.map((holding) => [
      holding.schemeName,
      holding.amfiCode > 0 ? String(holding.amfiCode) : '',
      folioLabel(holding),
      holding.units.toFixed(3),
      holding.averageNav.toFixed(4),
      holding.currentNav.toFixed(4),
      holding.investedAmount.toFixed(2),
      holding.currentValue.toFixed(2),
      holding.pnl.toFixed(2),
      holding.pnlPercent.toFixed(2),
      holding.allocationPercent.toFixed(2),
      holding.cagrPercent.toFixed(2),
    ]),
    [],
    [
      'Total',
      '',
      '',
      summary.totalUnits.toFixed(3),
      '',
      '',
      summary.totalInvested.toFixed(2),
      summary.currentValue.toFixed(2),
      summary.absolutePnl.toFixed(2),
      summary.returnPercent.toFixed(2),
      '100.00',
      summary.cagrPercent.toFixed(2),
    ],
  ];
  downloadCsv(`fundmf-holdings-${fileStamp()}.csv`, rows);
}

export function downloadClientDirectoryCsv(rows: AdminClientRow[]): void {
  const csvRows: string[][] = [
    ['FUNDMF - Client directory'],
    ['Generated', fmtDateTime(new Date())],
    ['Clients', String(rows.length)],
    [],
    [
      'Client ID',
      'Name',
      'Email',
      'PAN',
      'Phone',
      'Status',
      'Schemes',
      'Invested (INR)',
      'Current value (INR)',
      'P&L (INR)',
      'Return %',
    ],
    ...rows.map(({ profile, summary }) => [
      profile.clientId || '-',
      profile.fullName,
      profile.email,
      profile.pan,
      profile.phone,
      statusText(profile),
      String(summary.holdings.length),
      summary.totalInvested.toFixed(2),
      summary.currentValue.toFixed(2),
      summary.absolutePnl.toFixed(2),
      (summary.totalInvested > 0
        ? (summary.absolutePnl / summary.totalInvested) * 100
        : 0
      ).toFixed(2),
    ]),
  ];
  downloadCsv(`fundmf-client-directory-${fileStamp()}.csv`, csvRows);
}

// ------------------------------------------------------------- PDF layout ---

class ReportLayout {
  readonly doc = new PdfDocument();
  private page = 1;
  y = MARGIN.top;

  constructor(private readonly footerLabel: string) {}

  private drawFooter(): void {
    const y = PAGE_HEIGHT - 26;
    this.doc.line(MARGIN.left, y - 7, PAGE_WIDTH - MARGIN.right, y - 7, {
      color: LINE,
      width: 0.5,
    });
    this.doc.text(`Fundmf  ·  ${this.footerLabel}`, MARGIN.left, y, {
      size: 7,
      color: MUTED,
    });
    this.doc.text(`Page ${this.page}`, PAGE_WIDTH - MARGIN.right, y, {
      size: 7,
      color: MUTED,
      align: 'right',
    });
  }

  newPage(): void {
    this.drawFooter();
    this.doc.newPage();
    this.page += 1;
    this.y = MARGIN.top;
  }

  ensure(height: number): void {
    if (this.y + height > PAGE_HEIGHT - MARGIN.bottom) this.newPage();
  }

  finish(): Blob {
    this.drawFooter();
    return this.doc.toBlob();
  }
}

function masthead(layout: ReportLayout, kicker: string, title: string): void {
  const { doc } = layout;
  doc.text('FUNDMF', MARGIN.left, layout.y, { size: 11, bold: true, color: PINE });
  doc.text(`Generated ${fmtDateTime(new Date())}`, PAGE_WIDTH - MARGIN.right, layout.y + 2, {
    size: 7.5,
    color: MUTED,
    align: 'right',
  });
  layout.y += 20;
  doc.text(kicker.toUpperCase(), MARGIN.left, layout.y, {
    size: 7.5,
    bold: true,
    color: TERRA,
  });
  layout.y += 11;
  doc.text(title, MARGIN.left, layout.y, { size: 19, bold: true, color: INK });
  layout.y += 27;
  doc.line(MARGIN.left, layout.y, PAGE_WIDTH - MARGIN.right, layout.y, {
    color: INK,
    width: 1.2,
  });
  layout.y += 14;
}

function clientBlock(layout: ReportLayout, profile: UserProfile): void {
  const { doc } = layout;
  doc.text(profile.fullName || 'Investor', MARGIN.left, layout.y, {
    size: 12,
    bold: true,
    color: INK,
  });
  layout.y += 15;
  const contact = [profile.email, profile.phone].filter(Boolean).join('  ·  ');
  if (contact) {
    doc.text(contact, MARGIN.left, layout.y, { size: 8, color: MUTED });
    layout.y += 11;
  }
  const ids = [
    `PAN ${profile.pan || '-'}`,
    `Client ID ${profile.clientId || '-'}`,
    statusText(profile),
  ].join('  ·  ');
  doc.text(ids, MARGIN.left, layout.y, { size: 8, color: MUTED });
  layout.y += 16;
}

interface Metric {
  label: string;
  value: string;
  color?: PdfColor;
}

function metricStrip(layout: ReportLayout, metrics: Metric[]): void {
  layout.ensure(58);
  const height = 44;
  const { doc } = layout;
  doc.rect(MARGIN.left, layout.y, CONTENT_WIDTH, height, { fill: SOFT });
  const cellWidth = CONTENT_WIDTH / metrics.length;
  metrics.forEach((metric, index) => {
    const left = MARGIN.left + cellWidth * index + 10;
    const maxWidth = cellWidth - 16;
    doc.text(metric.label.toUpperCase(), left, layout.y + 9, {
      size: 6.3,
      bold: true,
      color: MUTED,
    });
    doc.text(fitText(metric.value, maxWidth, 10.5, true), left, layout.y + 21, {
      size: 10.5,
      bold: true,
      color: metric.color ?? INK,
    });
  });
  layout.y += height + 16;
}

function sectionTitle(layout: ReportLayout, text: string): void {
  layout.ensure(34);
  const { doc } = layout;
  doc.text(text.toUpperCase(), MARGIN.left, layout.y, {
    size: 8,
    bold: true,
    color: PINE,
  });
  layout.y += 12;
  doc.line(MARGIN.left, layout.y, PAGE_WIDTH - MARGIN.right, layout.y, {
    color: LINE,
    width: 0.7,
  });
  layout.y += 8;
}

function paragraph(
  layout: ReportLayout,
  text: string,
  options: { size?: number; color?: PdfColor; gap?: number } = {},
): void {
  const size = options.size ?? 7.5;
  const color = options.color ?? MUTED;
  const lineHeight = size * 1.45;
  const words = text.split(/\s+/).filter(Boolean);
  let line = '';
  const flush = (): void => {
    if (!line) return;
    layout.ensure(lineHeight + 2);
    layout.doc.text(line, MARGIN.left, layout.y, { size, color });
    layout.y += lineHeight;
    line = '';
  };
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size) > CONTENT_WIDTH && line) {
      flush();
      line = word;
    } else {
      line = next;
    }
  }
  flush();
  layout.y += options.gap ?? 8;
}

interface Column {
  label: string;
  flex: number;
  align?: 'left' | 'right';
}

interface TableRow {
  cells: string[];
  bold?: boolean;
  color?: PdfColor;
}

function table(
  layout: ReportLayout,
  columns: Column[],
  rows: TableRow[],
  options: { fontSize?: number; rowHeight?: number } = {},
): void {
  const fontSize = options.fontSize ?? 7.5;
  const rowHeight = options.rowHeight ?? Math.max(14, fontSize + 7);
  const totalFlex = columns.reduce((sum, column) => sum + column.flex, 0);
  const widths = columns.map((column) => (column.flex / totalFlex) * CONTENT_WIDTH);
  const lefts: number[] = [];
  let cursor = MARGIN.left;
  for (const width of widths) {
    lefts.push(cursor);
    cursor += width;
  }
  const { doc } = layout;

  const drawHeader = (): void => {
    doc.rect(MARGIN.left, layout.y, CONTENT_WIDTH, rowHeight + 1, { fill: SOFT });
    columns.forEach((column, index) => {
      const right = column.align === 'right';
      const x = right ? lefts[index] + widths[index] - 4 : lefts[index] + 4;
      doc.text(fitText(column.label.toUpperCase(), widths[index] - 8, 6.2, true), x, layout.y + 4, {
        size: 6.2,
        bold: true,
        color: MUTED,
        align: right ? 'right' : 'left',
      });
    });
    layout.y += rowHeight + 1;
  };

  layout.ensure(rowHeight * 3);
  drawHeader();

  for (const row of rows) {
    if (layout.y + rowHeight > PAGE_HEIGHT - MARGIN.bottom) {
      layout.newPage();
      drawHeader();
    }
    const bold = row.bold ?? false;
    columns.forEach((column, index) => {
      const right = column.align === 'right';
      const x = right ? lefts[index] + widths[index] - 4 : lefts[index] + 4;
      const value = fitText(row.cells[index] ?? '', widths[index] - 8, fontSize, bold);
      doc.text(value, x, layout.y + 4, {
        size: fontSize,
        bold,
        color: row.color ?? INK,
        align: right ? 'right' : 'left',
      });
    });
    layout.y += rowHeight;
    doc.line(MARGIN.left, layout.y, PAGE_WIDTH - MARGIN.right, layout.y, {
      color: LINE,
      width: 0.4,
    });
  }
  layout.y += 8;
}

// ------------------------------------------------------------------ PDFs ---

function statementPdf(summary: PortfolioSummary, profile: UserProfile): Blob {
  const layout = new ReportLayout('Portfolio statement');
  const { doc } = layout;
  masthead(layout, 'Investor statement', 'Portfolio statement');
  clientBlock(layout, profile);

  // Dark hero band with the headline valuation.
  layout.ensure(76);
  const bandHeight = 58;
  doc.rect(MARGIN.left, layout.y, CONTENT_WIDTH, bandHeight, { fill: INK });
  doc.text('CURRENT PORTFOLIO VALUE', MARGIN.left + 14, layout.y + 10, {
    size: 6.5,
    bold: true,
    color: [0.78, 0.82, 0.78],
  });
  doc.text(`INR ${fmtAmount(summary.currentValue)}`, MARGIN.left + 14, layout.y + 23, {
    size: 17,
    bold: true,
    color: WHITE,
  });
  const gain = summary.absolutePnl >= 0;
  doc.text(gain ? 'UNREALISED GAIN' : 'UNREALISED LOSS', PAGE_WIDTH - MARGIN.right - 14, layout.y + 10, {
    size: 6.5,
    bold: true,
    color: [0.78, 0.82, 0.78],
    align: 'right',
  });
  doc.text(
    `${gain ? '+' : '-'}INR ${fmtAmount(Math.abs(summary.absolutePnl))}  (${fmtSignedPercent(summary.returnPercent)})`,
    PAGE_WIDTH - MARGIN.right - 14,
    layout.y + 25,
    {
      size: 11.5,
      bold: true,
      color: gain ? GAIN_LIGHT : LOSS_LIGHT,
      align: 'right',
    },
  );
  layout.y += bandHeight + 16;

  metricStrip(layout, [
    { label: 'Total invested', value: fmtAmount(summary.totalInvested) },
    { label: 'Schemes held', value: String(summary.holdings.length) },
    { label: 'Units', value: fmtUnits(summary.totalUnits) },
    {
      label: 'CAGR',
      value: fmtSignedPercent(summary.cagrPercent),
      color: pnlColor(summary.cagrPercent),
    },
  ]);

  sectionTitle(layout, 'Scheme-wise holdings');
  if (summary.holdings.length === 0) {
    paragraph(layout, 'No active holdings were found for this PAN.');
  } else {
    table(
      layout,
      [
        { label: 'Scheme', flex: 3.4 },
        { label: 'Folio', flex: 1.2 },
        { label: 'Units', flex: 1.0, align: 'right' },
        { label: 'Avg NAV', flex: 0.9, align: 'right' },
        { label: 'NAV', flex: 0.9, align: 'right' },
        { label: 'Invested', flex: 1.3, align: 'right' },
        { label: 'Value', flex: 1.3, align: 'right' },
        { label: 'P&L', flex: 1.3, align: 'right' },
        { label: 'Alloc', flex: 0.7, align: 'right' },
      ],
      [
        ...summary.holdings.map((holding) => ({
          cells: [
            holding.schemeName,
            folioLabel(holding),
            fmtUnits(holding.units),
            fmtNav(holding.averageNav),
            fmtNav(holding.currentNav),
            fmtAmount(holding.investedAmount),
            fmtAmount(holding.currentValue),
            fmtAmount(holding.pnl),
            holding.allocationPercent.toFixed(1),
          ],
        })),
        {
          cells: [
            'Total',
            '',
            fmtUnits(summary.totalUnits),
            '',
            '',
            fmtAmount(summary.totalInvested),
            fmtAmount(summary.currentValue),
            fmtAmount(summary.absolutePnl),
            '100.0',
          ],
          bold: true,
        },
      ],
      { fontSize: 6.8, rowHeight: 14.5 },
    );
  }

  sectionTitle(layout, 'Valuation notes');
  paragraph(
    layout,
    'Holdings are valued at the latest AMFI NAV published by the scheme. ' +
      'Cost basis follows the average-cost method: every redemption removes ' +
      'units at the running average NAV. ' +
      (summary.hasLiveNav
        ? 'Live NAVs were available for this statement.'
        : 'Where a live NAV was unavailable, the average cost NAV is used.') +
      (summary.closedSchemes > 0
        ? ` ${summary.closedSchemes} fully redeemed scheme(s) are excluded from the holdings above.`
        : ''),
  );
  paragraph(
    layout,
    'This statement is generated from consolidated CAMS/KFintech account ' +
      'statements for informational purposes only. It is not a tax document ' +
      'and not investment advice. Mutual fund investments are subject to ' +
      'market risk. All amounts are in Indian Rupees (INR).',
    { size: 7 },
  );
  return layout.finish();
}

function ledgerPdf(transactions: FundTransaction[], profile: UserProfile): Blob {
  const layout = new ReportLayout('Transaction ledger');
  masthead(layout, 'Investor statement', 'Transaction ledger');
  clientBlock(layout, profile);

  let inflow = 0;
  let outflow = 0;
  for (const transaction of transactions) {
    if (transaction.kind === 'Purchase' || transaction.kind === 'SIP' || transaction.kind === 'Switch-In') {
      inflow += transaction.amount;
    } else if (transaction.kind === 'Redemption' || transaction.kind === 'Switch-Out') {
      outflow += transaction.amount;
    }
  }

  metricStrip(layout, [
    { label: 'Transactions', value: String(transactions.length) },
    { label: 'Purchases', value: fmtAmount(inflow), color: GAIN },
    { label: 'Redemptions', value: fmtAmount(outflow), color: LOSS },
    { label: 'Net invested', value: fmtAmount(inflow - outflow) },
  ]);

  sectionTitle(layout, 'Ledger');
  if (transactions.length === 0) {
    paragraph(layout, 'No transactions are recorded for this account.');
  } else {
    table(
      layout,
      [
        { label: 'Date', flex: 1.1 },
        { label: 'Scheme', flex: 3.4 },
        { label: 'Folio', flex: 1.3 },
        { label: 'Type', flex: 1.2 },
        { label: 'Units', flex: 1.1, align: 'right' },
        { label: 'NAV', flex: 1.0, align: 'right' },
        { label: 'Amount (INR)', flex: 1.4, align: 'right' },
      ],
      transactions.map((transaction) => ({
        cells: [
          isoDate(transaction.transactionDate),
          transaction.schemeName,
          transaction.folioNumber || '-',
          kindLabel(transaction.kind),
          transaction.units.toFixed(3),
          transaction.purchaseNav.toFixed(4),
          fmtAmount(transaction.amount),
        ],
      })),
      { fontSize: 6.9, rowHeight: 14.5 },
    );
  }

  paragraph(
    layout,
    'All amounts are in Indian Rupees. Source: CAMS / KFintech consolidated ' +
      `account statements. Generated ${fmtDateTime(new Date())}.`,
    { size: 7 },
  );
  return layout.finish();
}

export function downloadPortfolioStatementPdf(
  summary: PortfolioSummary,
  profile: UserProfile,
): void {
  downloadBlob(statementPdf(summary, profile), `fundmf-portfolio-statement-${fileStamp()}.pdf`);
}

export function downloadTransactionLedgerPdf(
  transactions: FundTransaction[],
  profile: UserProfile,
): void {
  downloadBlob(ledgerPdf(transactions, profile), `fundmf-transaction-ledger-${fileStamp()}.pdf`);
}

export function downloadClientStatementPdf(
  profile: UserProfile,
  summary: PortfolioSummary,
): void {
  downloadBlob(statementPdf(summary, profile), `fundmf-portfolio-statement-${fileStamp()}.pdf`);
}

export function downloadClientDirectoryPdf(rows: AdminClientRow[]): void {
  const layout = new ReportLayout('Client directory');
  masthead(layout, 'Admin export', 'Client directory');

  let invested = 0;
  let current = 0;
  for (const row of rows) {
    invested += row.summary.totalInvested;
    current += row.summary.currentValue;
  }
  const pnl = current - invested;

  metricStrip(layout, [
    { label: 'Clients', value: String(rows.length) },
    { label: 'Assets managed', value: fmtAmount(current) },
    { label: 'Total invested', value: fmtAmount(invested) },
    { label: 'Unrealised P&L', value: signedAmount(pnl), color: pnlColor(pnl) },
  ]);

  sectionTitle(layout, 'Clients');
  if (rows.length === 0) {
    paragraph(layout, 'No clients are provisioned yet.');
  } else {
    table(
      layout,
      [
        { label: 'Client ID', flex: 1.3 },
        { label: 'Name', flex: 2.2 },
        { label: 'Email', flex: 2.8 },
        { label: 'PAN', flex: 1.2 },
        { label: 'Status', flex: 1.2 },
        { label: 'Schemes', flex: 0.8, align: 'right' },
        { label: 'Invested', flex: 1.3, align: 'right' },
        { label: 'Current value', flex: 1.4, align: 'right' },
        { label: 'P&L', flex: 1.3, align: 'right' },
        { label: 'Return', flex: 0.9, align: 'right' },
      ],
      rows.map(({ profile, summary }) => {
        const ret =
          summary.totalInvested > 0
            ? (summary.absolutePnl / summary.totalInvested) * 100
            : 0;
        return {
          cells: [
            profile.clientId || '-',
            profile.fullName,
            profile.email,
            profile.pan,
            statusText(profile),
            String(summary.holdings.length),
            fmtAmount(summary.totalInvested),
            fmtAmount(summary.currentValue),
            fmtAmount(summary.absolutePnl),
            fmtSignedPercent(ret),
          ],
        };
      }),
      { fontSize: 6.4, rowHeight: 14 },
    );
  }

  paragraph(
    layout,
    'Clients without imported CAMS transactions are shown with zero balances. ' +
      `Valuations use the latest AMFI NAV available at the time of generation (${fmtDateTime(new Date())}). ` +
      'All amounts are in Indian Rupees (INR).',
    { size: 7 },
  );
  downloadBlob(layout.finish(), `fundmf-client-directory-${fileStamp()}.pdf`);
}
