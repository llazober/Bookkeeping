import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Activity,
  Globe,
  Search,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api/client';
import type { AuditLogEntry } from '../types';

const ACTION_OPTIONS = [
  'LOGIN',
  'LOGIN_FAILED',
  'LOGIN_2FA_SENT',
  'LOGOUT',
  'PASSWORD_RESET',
  'IMPORT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'POST',
  'EXPORT',
];

function actionBadgeClass(action: string): string {
  switch (action) {
    case 'LOGIN':
      return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20';
    case 'LOGIN_FAILED':
      return 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20';
    case 'LOGIN_2FA_SENT':
    case 'PASSWORD_RESET':
      return 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/20';
    case 'LOGOUT':
      return 'bg-slate-100 text-slate-700 ring-1 ring-slate-500/20';
    case 'IMPORT':
    case 'INSERT':
      return 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/20';
    case 'UPDATE':
      return 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/20';
    case 'DELETE':
      return 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20';
    default:
      return 'bg-slate-100 text-slate-700 ring-1 ring-slate-500/20';
  }
}

function formatDetails(row: AuditLogEntry): string {
  const vals = row.new_values;
  if (!vals) return '—';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(vals)) {
    if (v === null || v === undefined || v === '') continue;
    if (k === 'user_agent') continue;
    parts.push(`${k}: ${String(v)}`);
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}

interface AuditLogPageProps {
  clientId?: string;
  clientName?: string;
}

export function AuditLogPage({ clientId, clientName }: AuditLogPageProps) {
  const [scope, setScope] = useState<'all' | 'auth' | 'client'>('all');
  const [action, setAction] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [rows, setRows] = useState<AuditLogEntry[]>([]);
  const [summary, setSummary] = useState({
    total_events: 0,
    successful_logins: 0,
    failed_logins: 0,
    unique_ips: 0,
  });
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await api.getAuditLog({
        scope,
        clientId: scope === 'client' ? clientId : undefined,
        action: action || undefined,
        search: search || undefined,
        from: from || undefined,
        to: to || undefined,
        limit: 250,
      });
      setRows(res.rows);
      setSummary(res.summary);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [scope, clientId, action, search, from, to]);

  return (
    <div className="space-y-4">
      {/* KPI Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Events</span>
            <div className="rounded-lg bg-slate-100 p-1.5 text-slate-600">
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono-num">
            {summary.total_events}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Successful Logins</span>
            <div className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-semibold text-emerald-700 font-mono-num">
            {summary.successful_logins}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Failed Login Attempts</span>
            <div className="rounded-lg bg-rose-50 p-1.5 text-rose-600">
              <ShieldAlert className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-semibold text-rose-700 font-mono-num">
            {summary.failed_logins}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Unique IP Addresses</span>
            <div className="rounded-lg bg-blue-50 p-1.5 text-blue-600">
              <Globe className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono-num">
            {summary.unique_ips}
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              onClick={() => setScope('all')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                scope === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Activity
            </button>
            <button
              onClick={() => setScope('auth')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                scope === 'auth' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Access &amp; Logins
            </button>
            {clientId && (
              <button
                onClick={() => setScope('client')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  scope === 'client' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {clientName || 'Current Client'}
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user, IP, details..."
              className="w-52 rounded-md border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>

          <select
            value={action}
            onChange={(e) => setAction(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
          >
            <option value="">All Actions</option>
            {ACTION_OPTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            title="From Date"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            title="To Date"
          />
        </div>

        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Audit Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Client</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Loading audit log...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    No audit events recorded yet. Sign-ins, imports, and edits will appear here automatically.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const ua = row.new_values?.user_agent ? String(row.new_values.user_agent) : '';
                  return (
                    <tr key={row.audit_log_id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono-num text-slate-600">
                        {new Date(row.created_at).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {row.user_email ? (
                          <div>
                            <div className="font-medium text-slate-800">{row.user_name || row.user_email}</div>
                            <div className="text-[11px] text-slate-400">{row.user_email}</div>
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            {row.new_values?.email ? String(row.new_values.email) : 'Anonymous'}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${actionBadgeClass(
                            row.action
                          )}`}
                        >
                          {row.action}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                        {row.client_name || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono-num text-slate-600">
                        {row.table_name}
                        {row.record_id ? ` #${row.record_id}` : ''}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono-num text-slate-700" title={ua}>
                        {row.ip_address || '—'}
                      </td>
                      <td
                        className="max-w-md truncate px-4 py-2.5 text-slate-600"
                        title={ua ? `${formatDetails(row)}\nBrowser: ${ua}` : formatDetails(row)}
                      >
                        {formatDetails(row)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

