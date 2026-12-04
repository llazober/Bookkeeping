import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, ChevronDown, ChevronRight, Printer, FileDown } from 'lucide-react';
import { api } from '../api/client';
import type {
  BalanceSheetResponse,
  PeriodAccountRow,
  ProfitLossDetailAccount,
  ProfitLossDetailResponse,
  ProfitLossResponse,
  ReportGroupBy,
  ReportPeriod,
  TrialBalanceRow,
} from '../types';
import { accountTypeBadgeClass, formatMoneyOrZero } from '../utils/format';

type ReportTab = 'trial-balance' | 'profit-loss' | 'profit-loss-detail' | 'balance-sheet';

const REPORT_TABS: Array<{ key: ReportTab; label: string }> = [
  { key: 'trial-balance', label: 'Trial Balance' },
  { key: 'profit-loss', label: 'Profit & Loss' },
  { key: 'profit-loss-detail', label: 'P&L Detail' },
  { key: 'balance-sheet', label: 'Balance Sheet' },
];

const GROUP_BY_OPTIONS: Array<{ key: ReportGroupBy; label: string }> = [
  { key: 'total', label: 'Total Only' },
  { key: 'month', label: 'By Month' },
  { key: 'quarter', label: 'By Quarter' },
  { key: 'week', label: 'By Week' },
];

const REPORT_TITLES: Record<ReportTab, string> = {
  'trial-balance': 'Trial Balance',
  'profit-loss': 'Profit & Loss Statement',
  'profit-loss-detail': 'Profit & Loss Detail',
  'balance-sheet': 'Balance Sheet',
};

interface ReportsPageProps {
  clientId: string;
  clientName: string;
}

export function ReportsPage({ clientId, clientName }: ReportsPageProps) {
  const [tab, setTab] = useState<ReportTab>('profit-loss');
  const [groupBy, setGroupBy] = useState<ReportGroupBy>('total');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);

  const [tbRows, setTbRows] = useState<TrialBalanceRow[]>([]);
  const [tbTotals, setTbTotals] = useState({ total_debit: 0, total_credit: 0, net_balance: 0 });
  const [plData, setPlData] = useState<ProfitLossResponse | null>(null);
  const [plDetail, setPlDetail] = useState<ProfitLossDetailResponse | null>(null);
  const [bsData, setBsData] = useState<BalanceSheetResponse | null>(null);
  const [collapsedAccounts, setCollapsedAccounts] = useState<Set<string>>(new Set());
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const supportsPeriods = tab === 'profit-loss' || tab === 'balance-sheet';

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const params = { from: from || undefined, to: to || undefined };
        if (tab === 'trial-balance') {
          const res = await api.getTrialBalance(clientId, params);
          if (active) {
            setTbRows(res.rows);
            setTbTotals(res.totals);
          }
        } else if (tab === 'profit-loss') {
          const res = await api.getProfitLoss(clientId, { ...params, groupBy });
          if (active) setPlData(res);
        } else if (tab === 'profit-loss-detail') {
          const res = await api.getProfitLossDetail(clientId, params);
          if (active) {
            setPlDetail(res);
            setCollapsedAccounts(new Set());
          }
        } else if (tab === 'balance-sheet') {
          const res = await api.getBalanceSheet(clientId, { ...params, groupBy });
          if (active) setBsData(res);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [clientId, tab, groupBy, from, to]);

  function toggleAccountCollapse(accNum: string) {
    setCollapsedAccounts((prev) => {
      const next = new Set(prev);
      if (next.has(accNum)) next.delete(accNum);
      else next.add(accNum);
      return next;
    });
  }

  function escapeCsv(val: string | number | null | undefined): string {
    if (val === null || val === undefined) return '';
    const s = String(val);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCsv() {
    let csv = '';
    if (tab === 'trial-balance') {
      csv = 'Account Number,Account Name,Account Type,Transactions,Total Debit,Total Credit,Net Balance\n';
      csv += tbRows
        .map((r) =>
          [
            escapeCsv(r.account_number),
            escapeCsv(r.account_name),
            escapeCsv(r.account_type),
            r.tx_count,
            r.total_debit,
            r.total_credit,
            r.net_balance,
          ].join(',')
        )
        .join('\n');
    } else if (tab === 'profit-loss' && plData) {
      const periods = plData.periods;
      const headers = ['Section', 'Account Number', 'Account Name', ...periods.map((p) => p.label), 'Total'];
      const rowsToExport: Array<{ sec: string; row: PeriodAccountRow }> = [
        ...plData.sections.income.map((row) => ({ sec: 'Income', row })),
        ...plData.sections.cogs.map((row) => ({ sec: 'Cost of Goods', row })),
        ...plData.sections.expenses.map((row) => ({ sec: 'Expense', row })),
      ];
      csv = headers.map(escapeCsv).join(',') + '\n';
      csv += rowsToExport
        .map(({ sec, row }) =>
          [
            escapeCsv(sec),
            escapeCsv(row.account_number),
            escapeCsv(row.account_name),
            ...periods.map((p) => (row.values[p.key] || 0).toFixed(2)),
            row.total.toFixed(2),
          ].join(',')
        )
        .join('\n');
    } else if (tab === 'profit-loss-detail' && plDetail) {
      csv = 'Section,Account Number,Account Name,Date,Type,Reference,Description,Debit,Credit,Amount,Running Balance\n';
      const lines: string[] = [];
      const addSection = (label: string, accs: ProfitLossDetailAccount[]) => {
        for (const acc of accs) {
          for (const tx of acc.transactions) {
            lines.push(
              [
                escapeCsv(label),
                escapeCsv(acc.account_number),
                escapeCsv(acc.account_name),
                escapeCsv(tx.transaction_date),
                escapeCsv(tx.transaction_type),
                escapeCsv(tx.reference),
                escapeCsv(tx.description),
                tx.debit.toFixed(2),
                tx.credit.toFixed(2),
                tx.amount.toFixed(2),
                tx.running_balance.toFixed(2),
              ].join(',')
            );
          }
        }
      };
      addSection('Income', plDetail.sections.income);
      addSection('Cost of Goods', plDetail.sections.cogs);
      addSection('Expense', plDetail.sections.expenses);
      csv += lines.join('\n');
    } else if (tab === 'balance-sheet' && bsData) {
      const periods = bsData.periods;
      const headers = ['Section', 'Account Number', 'Account Name', ...periods.map((p) => p.label), 'Total'];
      const rowsToExport: Array<{ sec: string; row: PeriodAccountRow }> = [
        ...bsData.sections.currentAssets.map((row) => ({ sec: 'Current Assets', row })),
        ...bsData.sections.fixedAssets.map((row) => ({ sec: 'Fixed Assets', row })),
        ...bsData.sections.otherAssets.map((row) => ({ sec: 'Other Assets', row })),
        ...bsData.sections.currentLiabilities.map((row) => ({ sec: 'Current Liabilities', row })),
        ...bsData.sections.longTermLiabilities.map((row) => ({ sec: 'Long Term Liabilities', row })),
        ...bsData.sections.capital.map((row) => ({ sec: 'Equity', row })),
        { sec: 'Equity', row: bsData.netIncomeRow },
      ];
      csv = headers.map(escapeCsv).join(',') + '\n';
      csv += rowsToExport
        .map(({ sec, row }) =>
          [
            escapeCsv(sec),
            escapeCsv(row.account_number),
            escapeCsv(row.account_name),
            ...periods.map((p) => (row.values[p.key] || 0).toFixed(2)),
            row.total.toFixed(2),
          ].join(',')
        )
        .join('\n');
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = clientName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const suffix = supportsPeriods && groupBy !== 'total' ? `_${groupBy}` : '';
    a.href = url;
    a.download = `${safeName}_${tab}${suffix}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handlePrint() {
    window.print();
  }

  async function handleSavePdf() {
    setDownloadingPdf(true);
    try {
      await api.downloadReportPdf(clientId, tab, {
        from: from || undefined,
        to: to || undefined,
        groupBy: supportsPeriods ? groupBy : undefined,
      });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to save PDF');
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Report Controls */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {REPORT_TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                tab === t.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {supportsPeriods && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Columns:</span>
              <select
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as ReportGroupBy)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                {GROUP_BY_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            title="From Date"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            title="To Date"
          />
          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            title="Print the displayed report"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
          <button
            onClick={handleSavePdf}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
            title="Save the displayed report as a PDF"
          >
            <FileDown className="h-3.5 w-3.5" />
            {downloadingPdf ? 'Saving...' : 'Save PDF'}
          </button>
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Report Sheet */}
      <div className="print-sheet overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-slate-50/70 px-6 py-4 text-center">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
            {clientName}
          </div>
          <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
            {REPORT_TITLES[tab]}
            {supportsPeriods && groupBy !== 'total' && (
              <span className="ml-2 text-sm font-normal text-slate-500">
                ({GROUP_BY_OPTIONS.find((o) => o.key === groupBy)?.label})
              </span>
            )}
          </h2>
          <div className="mt-0.5 text-xs text-slate-500">
            {from || to ? `${from || 'Start'} — ${to || 'Present'}` : 'All Dates'}
          </div>
        </div>

        {loading ? (
          <div className="flex h-48 items-center justify-center text-sm text-slate-400">
            Generating report...
          </div>
        ) : tab === 'trial-balance' ? (
          <TrialBalanceView rows={tbRows} totals={tbTotals} />
        ) : tab === 'profit-loss' && plData ? (
          <ProfitLossView data={plData} />
        ) : tab === 'profit-loss-detail' && plDetail ? (
          <ProfitLossDetailView
            data={plDetail}
            collapsed={collapsedAccounts}
            onToggle={toggleAccountCollapse}
          />
        ) : tab === 'balance-sheet' && bsData ? (
          <BalanceSheetView data={bsData} />
        ) : null}
      </div>
    </div>
  );
}

/* ============================================================
   TRIAL BALANCE VIEW
   ============================================================ */
function TrialBalanceView({
  rows,
  totals,
}: {
  rows: TrialBalanceRow[];
  totals: { total_debit: number; total_credit: number; net_balance: number };
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-5 py-3">Account</th>
            <th className="px-5 py-3">Type</th>
            <th className="px-5 py-3 text-right">Txns</th>
            <th className="px-5 py-3 text-right">Total Debit</th>
            <th className="px-5 py-3 text-right">Total Credit</th>
            <th className="px-5 py-3 text-right">Net Balance</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-5 py-10 text-center text-slate-400">
                <FileSpreadsheet className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                No transactions for this period.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.account_number} className="hover:bg-slate-50/70">
                <td className="px-5 py-2.5">
                  <span className="font-mono-num font-semibold text-slate-800">{row.account_number}</span>
                  <span className="ml-2 text-slate-700">{row.account_name}</span>
                </td>
                <td className="px-5 py-2.5">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${accountTypeBadgeClass(
                      row.account_type
                    )}`}
                  >
                    {row.account_type}
                  </span>
                </td>
                <td className="px-5 py-2.5 text-right font-mono-num text-slate-500">{row.tx_count}</td>
                <td className="px-5 py-2.5 text-right font-mono-num text-emerald-700">
                  {formatMoneyOrZero(row.total_debit)}
                </td>
                <td className="px-5 py-2.5 text-right font-mono-num text-slate-800">
                  {formatMoneyOrZero(row.total_credit)}
                </td>
                <td className="px-5 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                  {formatMoneyOrZero(row.net_balance)}
                </td>
              </tr>
            ))
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-900">
            <tr>
              <td colSpan={3} className="px-5 py-3 text-xs uppercase tracking-wider">
                Total
              </td>
              <td className="px-5 py-3 text-right font-mono-num text-emerald-700">
                {formatMoneyOrZero(totals.total_debit)}
              </td>
              <td className="px-5 py-3 text-right font-mono-num">
                {formatMoneyOrZero(totals.total_credit)}
              </td>
              <td className="px-5 py-3 text-right font-mono-num">
                {formatMoneyOrZero(totals.net_balance)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/* ============================================================
   MULTI-COLUMN SECTION HELPER (used by P&L and Balance Sheet)
   ============================================================ */
function PeriodSectionRows({
  title,
  colorClass,
  rows,
  periods,
  emptyText,
  subtotalLabel,
  subtotalByPeriod,
  subtotalTotal,
}: {
  title: string;
  colorClass: string;
  rows: PeriodAccountRow[];
  periods: ReportPeriod[];
  emptyText: string;
  subtotalLabel: string;
  subtotalByPeriod: Record<string, number>;
  subtotalTotal: number;
}) {
  const colSpan = periods.length + 2;
  return (
    <>
      <tr className="bg-slate-50/60">
        <td colSpan={colSpan} className={`px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider ${colorClass}`}>
          {title}
        </td>
      </tr>
      {rows.length === 0 ? (
        <tr>
          <td colSpan={colSpan} className="px-5 py-2.5 text-slate-400 italic">
            {emptyText}
          </td>
        </tr>
      ) : (
        rows.map((r) => (
          <tr key={`${title}-${r.account_number}-${r.account_name}`} className="hover:bg-slate-50/70">
            <td className="sticky left-0 bg-white px-5 py-2 whitespace-nowrap">
              <span className="mr-2 font-mono-num text-slate-400">{r.account_number}</span>
              <span className="text-slate-800">{r.account_name}</span>
            </td>
            {periods.map((p) => (
              <td key={p.key} className="px-4 py-2 text-right font-mono-num text-slate-700 whitespace-nowrap">
                {r.values[p.key] ? formatMoneyOrZero(r.values[p.key]) : '—'}
              </td>
            ))}
            <td className="px-5 py-2 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
              {formatMoneyOrZero(r.total)}
            </td>
          </tr>
        ))
      )}
      <tr className="border-t border-slate-200 bg-slate-50/40 font-semibold text-slate-900">
        <td className="sticky left-0 bg-slate-50/90 px-5 py-2">{subtotalLabel}</td>
        {periods.map((p) => (
          <td key={p.key} className="px-4 py-2 text-right font-mono-num whitespace-nowrap">
            {formatMoneyOrZero(subtotalByPeriod[p.key] || 0)}
          </td>
        ))}
        <td className="px-5 py-2 text-right font-mono-num whitespace-nowrap">
          {formatMoneyOrZero(subtotalTotal)}
        </td>
      </tr>
    </>
  );
}

/* ============================================================
   PROFIT & LOSS VIEW (Single Column, Month, Quarter, Week)
   ============================================================ */
function ProfitLossView({ data }: { data: ProfitLossResponse }) {
  const { periods, sections, summary } = data;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="sticky left-0 bg-slate-50 px-5 py-3 min-w-[240px]">Account</th>
            {periods.map((p) => (
              <th key={p.key} className="px-4 py-3 text-right whitespace-nowrap">
                {p.label}
              </th>
            ))}
            <th className="px-5 py-3 text-right whitespace-nowrap">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          <PeriodSectionRows
            title="Income"
            colorClass="text-emerald-700"
            rows={sections.income}
            periods={periods}
            emptyText="No income activity in this period."
            subtotalLabel="Total Income"
            subtotalByPeriod={summary.byPeriod.income}
            subtotalTotal={summary.totalIncome}
          />
          <PeriodSectionRows
            title="Cost of Goods Sold"
            colorClass="text-orange-700"
            rows={sections.cogs}
            periods={periods}
            emptyText="No cost of goods activity in this period."
            subtotalLabel="Total Cost of Goods"
            subtotalByPeriod={summary.byPeriod.cogs}
            subtotalTotal={summary.totalCogs}
          />
          <tr className="border-t border-slate-300 bg-slate-100/70 font-semibold text-slate-900">
            <td className="sticky left-0 bg-slate-100 px-5 py-2.5">Gross Profit</td>
            {periods.map((p) => (
              <td key={p.key} className="px-4 py-2.5 text-right font-mono-num whitespace-nowrap">
                {formatMoneyOrZero(summary.byPeriod.grossProfit[p.key] || 0)}
              </td>
            ))}
            <td className="px-5 py-2.5 text-right font-mono-num whitespace-nowrap">
              {formatMoneyOrZero(summary.grossProfit)}
            </td>
          </tr>
          <PeriodSectionRows
            title="Operating Expenses"
            colorClass="text-rose-700"
            rows={sections.expenses}
            periods={periods}
            emptyText="No operating expense activity in this period."
            subtotalLabel="Total Expenses"
            subtotalByPeriod={summary.byPeriod.expenses}
            subtotalTotal={summary.totalExpenses}
          />
        </tbody>
        <tfoot className="border-t-2 border-slate-300 bg-slate-50 text-sm font-bold text-slate-900">
          <tr>
            <td className="sticky left-0 bg-slate-50 px-5 py-3.5">Net Income</td>
            {periods.map((p) => {
              const val = summary.byPeriod.netIncome[p.key] || 0;
              return (
                <td
                  key={p.key}
                  className={`px-4 py-3.5 text-right font-mono-num whitespace-nowrap ${
                    val >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatMoneyOrZero(val)}
                </td>
              );
            })}
            <td
              className={`px-5 py-3.5 text-right font-mono-num whitespace-nowrap ${
                summary.netIncome >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatMoneyOrZero(summary.netIncome)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ============================================================
   PROFIT & LOSS DETAIL VIEW
   ============================================================ */
function ProfitLossDetailView({
  data,
  collapsed,
  onToggle,
}: {
  data: ProfitLossDetailResponse;
  collapsed: Set<string>;
  onToggle: (accNum: string) => void;
}) {
  const renderSection = (
    title: string,
    colorClass: string,
    accounts: ProfitLossDetailAccount[],
    sectionTotalLabel: string,
    sectionTotal: number
  ) => (
    <>
      <tr className="bg-slate-100/80">
        <td colSpan={7} className={`px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider ${colorClass}`}>
          {title}
        </td>
      </tr>
      {accounts.length === 0 ? (
        <tr>
          <td colSpan={7} className="px-5 py-3 text-slate-400 italic">
            No transactions in this section.
          </td>
        </tr>
      ) : (
        accounts.map((acc) => {
          const isCollapsed = collapsed.has(acc.account_number);
          return (
            <React.Fragment key={acc.account_number}>
              <tr
                onClick={() => onToggle(acc.account_number)}
                className="cursor-pointer bg-slate-50/70 font-semibold text-slate-800 hover:bg-slate-100/70"
              >
                <td colSpan={6} className="px-5 py-2">
                  <div className="flex items-center gap-1.5">
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span className="font-mono-num text-slate-500">{acc.account_number}</span>
                    <span>{acc.account_name}</span>
                    <span className="ml-1 text-[11px] font-normal text-slate-400">
                      ({acc.transactions.length})
                    </span>
                  </div>
                </td>
                <td className="px-5 py-2 text-right font-mono-num text-slate-900">
                  {formatMoneyOrZero(acc.total)}
                </td>
              </tr>
              {!isCollapsed &&
                acc.transactions.map((tx) => (
                  <tr key={tx.transaction_id} className="hover:bg-slate-50/50">
                    <td className="whitespace-nowrap pl-10 pr-3 py-1.5 font-mono-num text-slate-500">
                      {tx.transaction_date}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono-num text-[11px] text-slate-400">
                      {tx.transaction_type}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-slate-500">
                      {tx.reference || '—'}
                    </td>
                    <td className="max-w-md truncate px-3 py-1.5 text-slate-700" title={tx.description || ''}>
                      {tx.description || '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono-num text-emerald-700">
                      {tx.debit ? formatMoneyOrZero(tx.debit) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono-num text-slate-700">
                      {tx.credit ? formatMoneyOrZero(tx.credit) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-5 py-1.5 text-right font-mono-num text-slate-900">
                      {formatMoneyOrZero(tx.running_balance)}
                    </td>
                  </tr>
                ))}
            </React.Fragment>
          );
        })
      )}
      <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
        <td colSpan={6} className="px-5 py-2.5">
          {sectionTotalLabel}
        </td>
        <td className="px-5 py-2.5 text-right font-mono-num">{formatMoneyOrZero(sectionTotal)}</td>
      </tr>
    </>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-5 py-3">Date / Account</th>
            <th className="px-3 py-3">Type</th>
            <th className="px-3 py-3">Reference</th>
            <th className="px-3 py-3">Description</th>
            <th className="px-3 py-3 text-right">Debit</th>
            <th className="px-3 py-3 text-right">Credit</th>
            <th className="px-5 py-3 text-right">Balance</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {renderSection('Income', 'text-emerald-700', data.sections.income, 'Total Income', data.summary.totalIncome)}
          {renderSection('Cost of Goods Sold', 'text-orange-700', data.sections.cogs, 'Total Cost of Goods', data.summary.totalCogs)}
          {renderSection('Operating Expenses', 'text-rose-700', data.sections.expenses, 'Total Expenses', data.summary.totalExpenses)}
        </tbody>
        <tfoot className="border-t-2 border-slate-300 bg-slate-50 text-sm font-bold text-slate-900">
          <tr>
            <td colSpan={6} className="px-5 py-3.5">
              Net Income
            </td>
            <td
              className={`px-5 py-3.5 text-right font-mono-num ${
                data.summary.netIncome >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatMoneyOrZero(data.summary.netIncome)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ============================================================
   BALANCE SHEET VIEW (Single Column, Month, Quarter, Week)
   ============================================================ */
function BalanceSheetView({ data }: { data: BalanceSheetResponse }) {
  const { periods, sections, netIncomeRow, summary } = data;

  const sumGroupByPeriod = (list: PeriodAccountRow[]) => {
    const map: Record<string, number> = {};
    for (const p of periods) {
      map[p.key] = list.reduce((s, r) => s + (r.values[p.key] || 0), 0);
    }
    return map;
  };
  const sumGroupTotal = (list: PeriodAccountRow[]) => list.reduce((s, r) => s + r.total, 0);

  const equityRows = [...sections.capital, netIncomeRow];

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="sticky left-0 bg-slate-50 px-5 py-3 min-w-[240px]">Account</th>
            {periods.map((p) => (
              <th key={p.key} className="px-4 py-3 text-right whitespace-nowrap">
                {p.label}
              </th>
            ))}
            <th className="px-5 py-3 text-right whitespace-nowrap">
              {periods.length > 0 ? 'As Of End' : 'Total'}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {/* ASSETS */}
          <PeriodSectionRows
            title="Current Assets"
            colorClass="text-sky-700"
            rows={sections.currentAssets}
            periods={periods}
            emptyText="No current asset balances."
            subtotalLabel="Total Current Assets"
            subtotalByPeriod={sumGroupByPeriod(sections.currentAssets)}
            subtotalTotal={sumGroupTotal(sections.currentAssets)}
          />
          {sections.fixedAssets.length > 0 && (
            <PeriodSectionRows
              title="Fixed Assets"
              colorClass="text-sky-700"
              rows={sections.fixedAssets}
              periods={periods}
              emptyText="No fixed asset balances."
              subtotalLabel="Total Fixed Assets"
              subtotalByPeriod={sumGroupByPeriod(sections.fixedAssets)}
              subtotalTotal={sumGroupTotal(sections.fixedAssets)}
            />
          )}
          {sections.otherAssets.length > 0 && (
            <PeriodSectionRows
              title="Other Assets"
              colorClass="text-sky-700"
              rows={sections.otherAssets}
              periods={periods}
              emptyText="No other asset balances."
              subtotalLabel="Total Other Assets"
              subtotalByPeriod={sumGroupByPeriod(sections.otherAssets)}
              subtotalTotal={sumGroupTotal(sections.otherAssets)}
            />
          )}
          <tr className="border-y-2 border-slate-300 bg-sky-50/50 text-xs font-bold text-slate-900">
            <td className="sticky left-0 bg-sky-50 px-5 py-3 uppercase tracking-wider">Total Assets</td>
            {periods.map((p) => (
              <td key={p.key} className="px-4 py-3 text-right font-mono-num whitespace-nowrap">
                {formatMoneyOrZero(summary.byPeriod.assets[p.key] || 0)}
              </td>
            ))}
            <td className="px-5 py-3 text-right font-mono-num whitespace-nowrap">
              {formatMoneyOrZero(summary.totalAssets)}
            </td>
          </tr>

          {/* LIABILITIES */}
          <PeriodSectionRows
            title="Current Liabilities"
            colorClass="text-purple-700"
            rows={sections.currentLiabilities}
            periods={periods}
            emptyText="No current liability balances."
            subtotalLabel="Total Current Liabilities"
            subtotalByPeriod={sumGroupByPeriod(sections.currentLiabilities)}
            subtotalTotal={sumGroupTotal(sections.currentLiabilities)}
          />
          {sections.longTermLiabilities.length > 0 && (
            <PeriodSectionRows
              title="Long-Term Liabilities"
              colorClass="text-purple-700"
              rows={sections.longTermLiabilities}
              periods={periods}
              emptyText="No long-term liability balances."
              subtotalLabel="Total Long-Term Liabilities"
              subtotalByPeriod={sumGroupByPeriod(sections.longTermLiabilities)}
              subtotalTotal={sumGroupTotal(sections.longTermLiabilities)}
            />
          )}
          <tr className="border-t border-slate-300 bg-slate-100/70 font-semibold text-slate-900">
            <td className="sticky left-0 bg-slate-100 px-5 py-2.5">Total Liabilities</td>
            {periods.map((p) => (
              <td key={p.key} className="px-4 py-2.5 text-right font-mono-num whitespace-nowrap">
                {formatMoneyOrZero(summary.byPeriod.liabilities[p.key] || 0)}
              </td>
            ))}
            <td className="px-5 py-2.5 text-right font-mono-num whitespace-nowrap">
              {formatMoneyOrZero(summary.totalLiabilities)}
            </td>
          </tr>

          {/* EQUITY */}
          <PeriodSectionRows
            title="Equity & Capital"
            colorClass="text-indigo-700"
            rows={equityRows}
            periods={periods}
            emptyText="No equity balances."
            subtotalLabel="Total Equity"
            subtotalByPeriod={summary.byPeriod.equity}
            subtotalTotal={summary.totalEquity}
          />
        </tbody>
        <tfoot className="border-t-2 border-slate-300 bg-slate-50 text-sm font-bold text-slate-900">
          <tr>
            <td className="sticky left-0 bg-slate-50 px-5 py-3.5 uppercase tracking-wider text-xs">
              Total Liabilities &amp; Equity
            </td>
            {periods.map((p) => (
              <td key={p.key} className="px-4 py-3.5 text-right font-mono-num whitespace-nowrap">
                {formatMoneyOrZero(summary.byPeriod.liabilitiesAndEquity[p.key] || 0)}
              </td>
            ))}
            <td className="px-5 py-3.5 text-right font-mono-num whitespace-nowrap">
              {formatMoneyOrZero(summary.totalLiabilitiesAndEquity)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
