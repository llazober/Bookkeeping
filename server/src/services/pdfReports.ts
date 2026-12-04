import PDFDocument from 'pdfkit';
import type {
  buildBalanceSheet,
  buildProfitLoss,
  buildProfitLossDetail,
  buildTrialBalance,
} from './reportBuilder.js';

type PlData = Awaited<ReturnType<typeof buildProfitLoss>>;
type BsData = Awaited<ReturnType<typeof buildBalanceSheet>>;
type PlDetailData = Awaited<ReturnType<typeof buildProfitLossDetail>>;
type TbData = Awaited<ReturnType<typeof buildTrialBalance>>;

function fmtMoney(n: number | string | null | undefined): string {
  const num = Number(n || 0);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

function createPdfBuffer(
  options: { landscape?: boolean },
  render: (doc: PDFKit.PDFDocument) => void
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      layout: options.landscape ? 'landscape' : 'portrait',
      margin: 36,
      bufferPages: true,
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      render(doc);

      // Stamp page numbers on every page
      const range = doc.bufferedPageRange();
      const generated = new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        const pageWidth = doc.page.width;
        const pageHeight = doc.page.height;
        doc
          .font('Helvetica')
          .fontSize(7.5)
          .fillColor('#94a3b8')
          .text(
            `VRT Services Bookkeeping · Generated ${generated}`,
            36,
            pageHeight - 26,
            { width: (pageWidth - 72) / 2, align: 'left', lineBreak: false }
          )
          .text(
            `Page ${i + 1} of ${range.count}`,
            36 + (pageWidth - 72) / 2,
            pageHeight - 26,
            { width: (pageWidth - 72) / 2, align: 'right', lineBreak: false }
          );
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function drawReportHeader(
  doc: PDFKit.PDFDocument,
  companyName: string,
  title: string,
  subtitle: string
): number {
  const left = 36;
  const width = doc.page.width - 72;

  doc
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor('#64748b')
    .text(companyName.toUpperCase(), left, 32, { width, align: 'center' });

  doc
    .font('Helvetica-Bold')
    .fontSize(15)
    .fillColor('#0f172a')
    .text(title, left, 45, { width, align: 'center' });

  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#64748b')
    .text(subtitle, left, 64, { width, align: 'center' });

  doc
    .moveTo(left, 80)
    .lineTo(left + width, 80)
    .strokeColor('#cbd5e1')
    .lineWidth(1)
    .stroke();

  return 88;
}

interface ColSpec {
  label: string;
  width: number;
  align: 'left' | 'right';
}

function drawTableHeader(doc: PDFKit.PDFDocument, y: number, cols: ColSpec[]): number {
  const left = 36;
  const totalWidth = cols.reduce((s, c) => s + c.width, 0);

  doc.rect(left, y, totalWidth, 20).fill('#f1f5f9');
  doc
    .moveTo(left, y + 20)
    .lineTo(left + totalWidth, y + 20)
    .strokeColor('#cbd5e1')
    .lineWidth(0.75)
    .stroke();

  let x = left;
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#475569');
  for (const col of cols) {
    doc.text(col.label.toUpperCase(), x + 4, y + 6, {
      width: col.width - 8,
      align: col.align,
      ellipsis: true,
      lineBreak: false,
    });
    x += col.width;
  }

  return y + 22;
}

function ensureSpace(
  doc: PDFKit.PDFDocument,
  y: number,
  needed: number,
  cols: ColSpec[]
): number {
  const bottomLimit = doc.page.height - 42;
  if (y + needed <= bottomLimit) return y;
  doc.addPage();
  return drawTableHeader(doc, 36, cols);
}

function drawRow(
  doc: PDFKit.PDFDocument,
  y: number,
  cols: ColSpec[],
  cells: string[],
  opts?: {
    bg?: string;
    bold?: boolean;
    textColor?: string;
    topBorder?: boolean;
    bottomBorder?: boolean;
    fontSize?: number;
    rowHeight?: number;
    indentFirst?: number;
  }
): number {
  const left = 36;
  const totalWidth = cols.reduce((s, c) => s + c.width, 0);
  const rowHeight = opts?.rowHeight ?? 17;
  const fontSize = opts?.fontSize ?? 8;

  y = ensureSpace(doc, y, rowHeight, cols);

  if (opts?.bg) {
    doc.rect(left, y, totalWidth, rowHeight).fill(opts.bg);
  }
  if (opts?.topBorder) {
    doc
      .moveTo(left, y)
      .lineTo(left + totalWidth, y)
      .strokeColor('#cbd5e1')
      .lineWidth(0.75)
      .stroke();
  }
  if (opts?.bottomBorder) {
    doc
      .moveTo(left, y + rowHeight)
      .lineTo(left + totalWidth, y + rowHeight)
      .strokeColor('#94a3b8')
      .lineWidth(1)
      .stroke();
  } else {
    doc
      .moveTo(left, y + rowHeight)
      .lineTo(left + totalWidth, y + rowHeight)
      .strokeColor('#f1f5f9')
      .lineWidth(0.5)
      .stroke();
  }

  let x = left;
  doc
    .font(opts?.bold ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(fontSize)
    .fillColor(opts?.textColor || '#1e293b');

  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    const indent = i === 0 && opts?.indentFirst ? opts.indentFirst : 0;
    doc.text(cells[i] ?? '', x + 4 + indent, y + (rowHeight - fontSize) / 2 - 1, {
      width: Math.max(col.width - 8 - indent, 10),
      align: col.align,
      ellipsis: true,
      lineBreak: false,
    });
    x += col.width;
  }

  return y + rowHeight;
}

function drawSectionBanner(
  doc: PDFKit.PDFDocument,
  y: number,
  cols: ColSpec[],
  title: string,
  color: string
): number {
  const left = 36;
  const totalWidth = cols.reduce((s, c) => s + c.width, 0);
  y = ensureSpace(doc, y, 22, cols);

  doc.rect(left, y, totalWidth, 18).fill('#f8fafc');
  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor(color)
    .text(title.toUpperCase(), left + 4, y + 5, {
      width: totalWidth - 8,
      lineBreak: false,
    });

  return y + 18;
}

function buildPeriodColumns(
  doc: PDFKit.PDFDocument,
  periods: Array<{ key: string; label: string }>,
  totalLabel = 'Total'
): ColSpec[] {
  const totalWidth = doc.page.width - 72;
  const numCols = periods.length + 1;
  const numWidth = Math.min(82, Math.max(54, Math.floor((totalWidth * 0.65) / numCols)));
  const accountWidth = totalWidth - numWidth * numCols;
  return [
    { label: 'Account', width: accountWidth, align: 'left' },
    ...periods.map((p) => ({ label: p.label, width: numWidth, align: 'right' as const })),
    { label: totalLabel, width: numWidth, align: 'right' },
  ];
}

// ============================================================
// 1. PROFIT & LOSS PDF (Single Column, Month, Quarter, Week)
// ============================================================
export function generateProfitLossPdf(
  companyName: string,
  rangeLabel: string,
  data: PlData
): Promise<Buffer> {
  const landscape = data.periods.length > 2;
  const groupLabels: Record<string, string> = {
    total: 'Total Only',
    month: 'By Month',
    quarter: 'By Quarter',
    week: 'By Week',
  };

  return createPdfBuffer({ landscape }, (doc) => {
    let y = drawReportHeader(
      doc,
      companyName,
      'Profit & Loss Statement',
      `${rangeLabel} · ${groupLabels[data.groupBy] || 'Total Only'}`
    );
    const cols = buildPeriodColumns(doc, data.periods, 'Total');
    y = drawTableHeader(doc, y, cols);

    const renderGroup = (
      title: string,
      color: string,
      rows: PlData['sections']['income'],
      subtotalLabel: string,
      subByPeriod: Record<string, number>,
      subTotal: number
    ) => {
      y = drawSectionBanner(doc, y, cols, title, color);
      if (rows.length === 0) {
        y = drawRow(doc, y, cols, ['No activity in this period', ...data.periods.map(() => ''), ''], {
          textColor: '#94a3b8',
          indentFirst: 8,
        });
      } else {
        for (const r of rows) {
          y = drawRow(doc, y, cols, [
            `${r.account_number}  ${r.account_name}`,
            ...data.periods.map((p) => (r.values[p.key] ? fmtMoney(r.values[p.key]) : '—')),
            fmtMoney(r.total),
          ], { indentFirst: 6 });
        }
      }
      y = drawRow(
        doc,
        y,
        cols,
        [
          subtotalLabel,
          ...data.periods.map((p) => fmtMoney(subByPeriod[p.key] || 0)),
          fmtMoney(subTotal),
        ],
        { bg: '#f8fafc', bold: true, topBorder: true }
      );
    };

    renderGroup(
      'Income',
      '#047857',
      data.sections.income,
      'Total Income',
      data.summary.byPeriod.income,
      data.summary.totalIncome
    );
    renderGroup(
      'Cost of Goods Sold',
      '#c2410c',
      data.sections.cogs,
      'Total Cost of Goods',
      data.summary.byPeriod.cogs,
      data.summary.totalCogs
    );
    y = drawRow(
      doc,
      y,
      cols,
      [
        'Gross Profit',
        ...data.periods.map((p) => fmtMoney(data.summary.byPeriod.grossProfit[p.key] || 0)),
        fmtMoney(data.summary.grossProfit),
      ],
      { bg: '#f1f5f9', bold: true, topBorder: true, rowHeight: 19 }
    );
    renderGroup(
      'Operating Expenses',
      '#be123c',
      data.sections.expenses,
      'Total Expenses',
      data.summary.byPeriod.expenses,
      data.summary.totalExpenses
    );

    y = drawRow(
      doc,
      y + 3,
      cols,
      [
        'NET INCOME',
        ...data.periods.map((p) => fmtMoney(data.summary.byPeriod.netIncome[p.key] || 0)),
        fmtMoney(data.summary.netIncome),
      ],
      {
        bg: '#eff6ff',
        bold: true,
        textColor: data.summary.netIncome >= 0 ? '#047857' : '#be123c',
        topBorder: true,
        bottomBorder: true,
        fontSize: 9,
        rowHeight: 22,
      }
    );
  });
}

// ============================================================
// 2. BALANCE SHEET PDF (Single Column, Month, Quarter, Week)
// ============================================================
export function generateBalanceSheetPdf(
  companyName: string,
  rangeLabel: string,
  data: BsData
): Promise<Buffer> {
  const landscape = data.periods.length > 2;
  const groupLabels: Record<string, string> = {
    total: 'Total Only',
    month: 'By Month',
    quarter: 'By Quarter',
    week: 'By Week',
  };

  return createPdfBuffer({ landscape }, (doc) => {
    let y = drawReportHeader(
      doc,
      companyName,
      'Balance Sheet',
      `${rangeLabel} · ${groupLabels[data.groupBy] || 'Total Only'}`
    );
    const cols = buildPeriodColumns(doc, data.periods, data.periods.length > 0 ? 'As Of End' : 'Total');
    y = drawTableHeader(doc, y, cols);

    const sumByPeriod = (list: BsData['sections']['currentAssets']) => {
      const m: Record<string, number> = {};
      for (const p of data.periods) {
        m[p.key] = list.reduce((s, r) => s + (r.values[p.key] || 0), 0);
      }
      return m;
    };
    const sumTotal = (list: BsData['sections']['currentAssets']) => list.reduce((s, r) => s + r.total, 0);

    const renderGroup = (
      title: string,
      color: string,
      rows: BsData['sections']['currentAssets'],
      subtotalLabel: string
    ) => {
      y = drawSectionBanner(doc, y, cols, title, color);
      if (rows.length === 0) {
        y = drawRow(doc, y, cols, ['No balances', ...data.periods.map(() => ''), ''], {
          textColor: '#94a3b8',
          indentFirst: 8,
        });
      } else {
        for (const r of rows) {
          y = drawRow(
            doc,
            y,
            cols,
            [
              `${r.account_number}  ${r.account_name}`,
              ...data.periods.map((p) => (r.values[p.key] ? fmtMoney(r.values[p.key]) : '—')),
              fmtMoney(r.total),
            ],
            { indentFirst: 6 }
          );
        }
      }
      const subP = sumByPeriod(rows);
      y = drawRow(
        doc,
        y,
        cols,
        [subtotalLabel, ...data.periods.map((p) => fmtMoney(subP[p.key] || 0)), fmtMoney(sumTotal(rows))],
        { bg: '#f8fafc', bold: true, topBorder: true }
      );
    };

    renderGroup('Current Assets', '#0369a1', data.sections.currentAssets, 'Total Current Assets');
    if (data.sections.fixedAssets.length > 0) {
      renderGroup('Fixed Assets', '#0369a1', data.sections.fixedAssets, 'Total Fixed Assets');
    }
    if (data.sections.otherAssets.length > 0) {
      renderGroup('Other Assets', '#0369a1', data.sections.otherAssets, 'Total Other Assets');
    }

    y = drawRow(
      doc,
      y + 2,
      cols,
      [
        'TOTAL ASSETS',
        ...data.periods.map((p) => fmtMoney(data.summary.byPeriod.assets[p.key] || 0)),
        fmtMoney(data.summary.totalAssets),
      ],
      { bg: '#e0f2fe', bold: true, topBorder: true, bottomBorder: true, fontSize: 8.5, rowHeight: 20 }
    );

    renderGroup('Current Liabilities', '#7e22ce', data.sections.currentLiabilities, 'Total Current Liabilities');
    if (data.sections.longTermLiabilities.length > 0) {
      renderGroup('Long-Term Liabilities', '#7e22ce', data.sections.longTermLiabilities, 'Total Long-Term Liabilities');
    }

    y = drawRow(
      doc,
      y,
      cols,
      [
        'Total Liabilities',
        ...data.periods.map((p) => fmtMoney(data.summary.byPeriod.liabilities[p.key] || 0)),
        fmtMoney(data.summary.totalLiabilities),
      ],
      { bg: '#f1f5f9', bold: true, topBorder: true, rowHeight: 19 }
    );

    const equityRows = [...data.sections.capital, data.netIncomeRow];
    renderGroup('Equity & Capital', '#4338ca', equityRows, 'Total Equity');

    y = drawRow(
      doc,
      y + 3,
      cols,
      [
        'TOTAL LIABILITIES & EQUITY',
        ...data.periods.map((p) => fmtMoney(data.summary.byPeriod.liabilitiesAndEquity[p.key] || 0)),
        fmtMoney(data.summary.totalLiabilitiesAndEquity),
      ],
      { bg: '#eff6ff', bold: true, topBorder: true, bottomBorder: true, fontSize: 9, rowHeight: 22 }
    );
  });
}

// ============================================================
// 3. PROFIT & LOSS DETAIL PDF
// ============================================================
export function generateProfitLossDetailPdf(
  companyName: string,
  rangeLabel: string,
  data: PlDetailData
): Promise<Buffer> {
  return createPdfBuffer({ landscape: true }, (doc) => {
    let y = drawReportHeader(doc, companyName, 'Profit & Loss Detail', rangeLabel);
    const totalWidth = doc.page.width - 72; // 720pt on letter landscape
    const cols: ColSpec[] = [
      { label: 'Date', width: 68, align: 'left' },
      { label: 'Type', width: 34, align: 'left' },
      { label: 'Ref', width: 72, align: 'left' },
      { label: 'Description', width: totalWidth - 68 - 34 - 72 - 78 - 78 - 84, align: 'left' },
      { label: 'Debit', width: 78, align: 'right' },
      { label: 'Credit', width: 78, align: 'right' },
      { label: 'Balance', width: 84, align: 'right' },
    ];
    y = drawTableHeader(doc, y, cols);

    const renderSection = (
      title: string,
      color: string,
      accounts: PlDetailData['sections']['income'],
      totalLabel: string,
      sectionTotal: number
    ) => {
      y = drawSectionBanner(doc, y, cols, title, color);
      if (accounts.length === 0) {
        y = drawRow(doc, y, cols, ['No transactions in this section', '', '', '', '', '', ''], {
          textColor: '#94a3b8',
          indentFirst: 8,
        });
      } else {
        for (const acc of accounts) {
          y = drawRow(
            doc,
            y,
            cols,
            [`${acc.account_number}  ${acc.account_name} (${acc.transactions.length})`, '', '', '', '', '', fmtMoney(acc.total)],
            { bg: '#f8fafc', bold: true, topBorder: true }
          );
          for (const tx of acc.transactions) {
            y = drawRow(
              doc,
              y,
              cols,
              [
                tx.transaction_date,
                tx.transaction_type,
                tx.reference || '—',
                tx.description || '—',
                tx.debit ? fmtMoney(tx.debit) : '—',
                tx.credit ? fmtMoney(tx.credit) : '—',
                fmtMoney(tx.running_balance),
              ],
              { fontSize: 7.5, rowHeight: 15, indentFirst: 10 }
            );
          }
        }
      }
      y = drawRow(doc, y, cols, [totalLabel, '', '', '', '', '', fmtMoney(sectionTotal)], {
        bg: '#f1f5f9',
        bold: true,
        topBorder: true,
      });
    };

    renderSection('Income', '#047857', data.sections.income, 'Total Income', data.summary.totalIncome);
    renderSection('Cost of Goods Sold', '#c2410c', data.sections.cogs, 'Total Cost of Goods', data.summary.totalCogs);
    renderSection('Operating Expenses', '#be123c', data.sections.expenses, 'Total Expenses', data.summary.totalExpenses);

    y = drawRow(doc, y + 3, cols, ['NET INCOME', '', '', '', '', '', fmtMoney(data.summary.netIncome)], {
      bg: '#eff6ff',
      bold: true,
      textColor: data.summary.netIncome >= 0 ? '#047857' : '#be123c',
      topBorder: true,
      bottomBorder: true,
      fontSize: 9,
      rowHeight: 22,
    });
  });
}

// ============================================================
// 4. TRIAL BALANCE PDF
// ============================================================
export function generateTrialBalancePdf(
  companyName: string,
  rangeLabel: string,
  data: TbData
): Promise<Buffer> {
  return createPdfBuffer({ landscape: false }, (doc) => {
    let y = drawReportHeader(doc, companyName, 'Trial Balance', rangeLabel);
    const totalWidth = doc.page.width - 72; // 540pt on letter portrait
    const cols: ColSpec[] = [
      { label: 'Account', width: totalWidth - 95 - 38 - 82 - 82 - 86, align: 'left' },
      { label: 'Type', width: 95, align: 'left' },
      { label: 'Txns', width: 38, align: 'right' },
      { label: 'Total Debit', width: 82, align: 'right' },
      { label: 'Total Credit', width: 82, align: 'right' },
      { label: 'Net Balance', width: 86, align: 'right' },
    ];
    y = drawTableHeader(doc, y, cols);

    if (data.rows.length === 0) {
      y = drawRow(doc, y, cols, ['No transactions for this period', '', '', '', '', ''], {
        textColor: '#94a3b8',
      });
    } else {
      for (const r of data.rows) {
        y = drawRow(doc, y, cols, [
          `${r.account_number}  ${r.account_name}`,
          r.account_type,
          String(r.tx_count),
          fmtMoney(r.total_debit),
          fmtMoney(r.total_credit),
          fmtMoney(r.net_balance),
        ]);
      }
    }

    y = drawRow(
      doc,
      y + 2,
      cols,
      [
        'TOTAL',
        '',
        '',
        fmtMoney(data.totals.total_debit),
        fmtMoney(data.totals.total_credit),
        fmtMoney(data.totals.net_balance),
      ],
      { bg: '#eff6ff', bold: true, topBorder: true, bottomBorder: true, fontSize: 8.5, rowHeight: 21 }
    );
  });
}

