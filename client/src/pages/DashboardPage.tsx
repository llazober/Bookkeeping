import { useEffect, useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Scale,
  Clock,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { api } from '../api/client';
import type { DashboardData, PageKey } from '../types';
import { formatCurrency, formatMoneyOrZero, statusBadgeClass } from '../utils/format';

interface DashboardPageProps {
  clientId: string;
  onNavigate: (page: PageKey) => void;
  canViewTransactions?: boolean;
}

export function DashboardPage({ clientId, onNavigate, canViewTransactions = true }: DashboardPageProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard(clientId);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [clientId]);

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        Loading financial overview...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const totalDebits = Number(data.kpis.total_debits);
  const totalCredits = Number(data.kpis.total_credits);
  const netActivity = totalDebits - totalCredits;

  const dailyChart = data.daily.map((d) => ({
    date: d.date.slice(5),
    Debits: Number(d.debits),
    Credits: Number(d.credits),
  }));

  const maxExpense = Math.max(
    ...data.topExpenses.map((e) => Math.abs(Number(e.net_outflow))),
    1
  );

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Debits (Inflows)</span>
            <div className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono-num">
            {formatMoneyOrZero(totalDebits)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {data.kpis.total_transactions} total GJ entries
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Credits (Outflows)</span>
            <div className="rounded-lg bg-rose-50 p-1.5 text-rose-600">
              <TrendingDown className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono-num">
            {formatMoneyOrZero(totalCredits)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Across {data.kpis.active_accounts} active accounts
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Net Activity (Dr − Cr)</span>
            <div className="rounded-lg bg-blue-50 p-1.5 text-blue-600">
              <Scale className="h-4 w-4" />
            </div>
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono-num ${
              netActivity >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatMoneyOrZero(netActivity)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Excluding voided entries
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Pending Review</span>
            <div className="rounded-lg bg-amber-50 p-1.5 text-amber-600">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono-num">
            {data.kpis.pending_count}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {data.kpis.approved_count} approved · {data.kpis.posted_count} posted
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Daily Activity Chart */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Daily Cashflow Activity</h2>
              <p className="text-xs text-slate-500">Debits vs. Credits by transaction date</p>
            </div>
            <button
              onClick={load}
              className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-700"
              title="Refresh"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          {dailyChart.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-slate-400">
              No transactions yet. Import a GJ CSV to see activity.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChart} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`}
                  />
                  <Tooltip
                    formatter={(value: number) => formatMoneyOrZero(value)}
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="Debits" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Credits" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Top Expense Accounts */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Top Expense & COGS</h2>
              <p className="text-xs text-slate-500">By net account activity</p>
            </div>
          </div>
          {data.topExpenses.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-slate-400">
              No expense entries yet.
            </div>
          ) : (
            <div className="space-y-3">
              {data.topExpenses.map((item) => {
                const amt = Math.abs(Number(item.net_outflow));
                const pct = Math.max((amt / maxExpense) * 100, 3);
                return (
                  <div key={item.account}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="truncate pr-2 font-medium text-slate-700">
                        <span className="mr-1.5 font-mono-num text-slate-400">{item.account}</span>
                        {item.account_name}
                      </span>
                      <span className="shrink-0 font-mono-num font-medium text-slate-900">
                        {formatMoneyOrZero(amt)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-600"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Transactions */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Recent GJ Transactions</h2>
          {canViewTransactions && (
            <button
              onClick={() => onNavigate('transactions')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Account</th>
                <th className="px-4 py-2.5">Description</th>
                <th className="px-4 py-2.5">Ref</th>
                <th className="px-4 py-2.5 text-right">Debit</th>
                <th className="px-4 py-2.5 text-right">Credit</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.recentTransactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No transactions found.
                  </td>
                </tr>
              ) : (
                data.recentTransactions.map((tx) => (
                  <tr key={tx.transaction_id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono-num text-slate-600">
                      {tx.transaction_date}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className="font-mono-num font-medium text-slate-800">{tx.account}</span>
                      {tx.account_name && (
                        <span className="ml-1.5 text-slate-500">{tx.account_name}</span>
                      )}
                    </td>
                    <td className="max-w-xs truncate px-4 py-2.5 text-slate-700">
                      {tx.description || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                      {tx.reference || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-num text-emerald-700">
                      {formatCurrency(tx.debit)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-num text-slate-800">
                      {formatCurrency(tx.credit)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(tx.status)}`}>
                        {tx.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

