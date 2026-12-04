import { useEffect, useState } from 'react';
import {
  Mail,
  Send,
  Save,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Building2,
  Paperclip,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  ClientReportEmailSetting,
  ReportGroupBy,
  SendReportEmailResult,
} from '../types';

function monthBoundsFromIso(iso: string): { start: string; end: string } {
  const m = iso.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (!m) return { start: '', end: '' };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${year}-${String(month).padStart(2, '0')}-01`,
    end: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

function defaultDates() {
  const now = new Date();
  const year = now.getFullYear();
  const prevMonthEnd = new Date(year, now.getMonth(), 0); // last day of previous month
  const plEnd = prevMonthEnd.toISOString().slice(0, 10);
  const plStart = `${prevMonthEnd.getFullYear()}-01-01`;
  const other = monthBoundsFromIso(plEnd);
  return { plStart, plEnd, otherStart: other.start, otherEnd: other.end };
}

export function EmailReportsPage() {
  const init = defaultDates();

  const [clients, setClients] = useState<ClientReportEmailSetting[]>([]);
  const [loading, setLoading] = useState(true);

  // Primary Reports (P&L + Balance Sheet)
  const [includePl, setIncludePl] = useState(true);
  const [includeBs, setIncludeBs] = useState(true);
  const [groupBy, setGroupBy] = useState<ReportGroupBy>('month');
  const [plFrom, setPlFrom] = useState(init.plStart);
  const [plTo, setPlTo] = useState(init.plEnd);

  // Other Reports (P&L Detail + Trial Balance) - default to month of P&L End Date
  const [includePlDetail, setIncludePlDetail] = useState(true);
  const [includeTb, setIncludeTb] = useState(true);
  const [otherFrom, setOtherFrom] = useState(init.otherStart);
  const [otherTo, setOtherTo] = useState(init.otherEnd);

  // Optional email customization
  const [subject, setSubject] = useState('');
  const [note, setNote] = useState('');

  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SendReportEmailResult[] | null>(null);

  async function load() {
    setLoading(true);
    try {
      const list = await api.getReportEmailClients();
      setClients(list);
      // Hydrate saved report preferences from the first configured client if any
      const firstConfigured = list.find((c) => c.is_enabled) || list[0];
      if (firstConfigured) {
        setIncludePl(firstConfigured.include_pl);
        setIncludeBs(firstConfigured.include_bs);
        setIncludePlDetail(firstConfigured.include_pl_detail);
        setIncludeTb(firstConfigured.include_tb);
        setGroupBy(firstConfigured.group_by || 'month');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load client email settings');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  // Automatically default Other Reports dates to the month of P&L End Date whenever plTo changes
  function handlePlToChange(nextPlTo: string) {
    setPlTo(nextPlTo);
    const bounds = monthBoundsFromIso(nextPlTo);
    if (bounds.start && bounds.end) {
      setOtherFrom(bounds.start);
      setOtherTo(bounds.end);
    }
  }

  function toggleClient(clientId: string) {
    setClients((prev) =>
      prev.map((c) => (c.client_id === clientId ? { ...c, is_enabled: !c.is_enabled } : c))
    );
  }

  function updateRecipients(clientId: string, recipient_emails: string) {
    setClients((prev) =>
      prev.map((c) => (c.client_id === clientId ? { ...c, recipient_emails } : c))
    );
  }

  const selectedCount = clients.filter((c) => c.is_enabled).length;

  async function handleSaveSettings() {
    setSaving(true);
    setError(null);
    setToast(null);
    try {
      await api.saveReportEmailSettings({
        clients: clients.map((c) => ({
          client_id: c.client_id,
          is_enabled: c.is_enabled,
          recipient_emails: c.recipient_emails,
        })),
        include_pl: includePl,
        include_bs: includeBs,
        include_pl_detail: includePlDetail,
        include_tb: includeTb,
        group_by: groupBy,
      });
      setToast('Client selection and report preferences saved.');
      setTimeout(() => setToast(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendNow() {
    if (selectedCount === 0) {
      setError('Select at least one client to email.');
      return;
    }
    if (!includePl && !includeBs && !includePlDetail && !includeTb) {
      setError('Select at least one report to include.');
      return;
    }
    setSending(true);
    setError(null);
    setToast(null);
    setResults(null);
    try {
      // Save settings first so selection is always persisted
      await api.saveReportEmailSettings({
        clients: clients.map((c) => ({
          client_id: c.client_id,
          is_enabled: c.is_enabled,
          recipient_emails: c.recipient_emails,
        })),
        include_pl: includePl,
        include_bs: includeBs,
        include_pl_detail: includePlDetail,
        include_tb: includeTb,
        group_by: groupBy,
      });

      const res = await api.sendReportEmails({
        clients: clients.map((c) => ({
          client_id: c.client_id,
          is_enabled: c.is_enabled,
          recipient_emails: c.recipient_emails,
        })),
        include_pl: includePl,
        include_bs: includeBs,
        group_by: groupBy,
        pl_from: plFrom,
        pl_to: plTo,
        include_pl_detail: includePlDetail,
        include_tb: includeTb,
        other_from: otherFrom,
        other_to: otherTo,
        subject: subject.trim() || undefined,
        note: note.trim() || undefined,
      });
      setResults(res.results);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send monthly reports');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Alerts */}
      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-rose-600/20">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <span>{error}</span>
        </div>
      )}
      {toast && (
        <div className="flex items-start gap-2 rounded-lg bg-emerald-50 px-4 py-3 text-xs text-emerald-800 ring-1 ring-emerald-600/20">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{toast}</span>
        </div>
      )}

      {/* Report Configuration Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Card 1: Profit & Loss + Balance Sheet */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2">
            <div className="rounded-lg bg-blue-50 p-1.5 text-blue-600">
              <Calendar className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Primary Financial Statements</h2>
              <p className="text-xs text-slate-500">Profit &amp; Loss and Balance Sheet</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={includePl}
                  onChange={(e) => setIncludePl(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Profit &amp; Loss
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={includeBs}
                  onChange={(e) => setIncludeBs(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Balance Sheet
              </label>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Display Columns</label>
              <select
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as ReportGroupBy)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="total">Total Only (Single Column)</option>
                <option value="month">By Month</option>
                <option value="quarter">By Quarter</option>
                <option value="week">By Week</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Start Date</label>
                <input
                  type="date"
                  value={plFrom}
                  onChange={(e) => setPlFrom(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">End Date</label>
                <input
                  type="date"
                  value={plTo}
                  onChange={(e) => handlePlToChange(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Other Reports (P&L Detail + Trial Balance) */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="rounded-lg bg-indigo-50 p-1.5 text-indigo-600">
                <Paperclip className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Other Reports</h2>
                <p className="text-xs text-slate-500">P&amp;L Detail and Trial Balance</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handlePlToChange(plTo)}
              className="text-[11px] font-medium text-blue-600 hover:text-blue-700"
              title="Reset to the month of P&L End Date"
            >
              Sync to P&amp;L End Month
            </button>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={includePlDetail}
                  onChange={(e) => setIncludePlDetail(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                P&amp;L Detail
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={includeTb}
                  onChange={(e) => setIncludeTb(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Trial Balance
              </label>
            </div>

            <div className="rounded-md bg-slate-50 px-3 py-2 text-[11px] text-slate-600 ring-1 ring-slate-200/80">
              Defaults automatically to the full calendar month of the <strong>Profit &amp; Loss End Date</strong> ({otherFrom} to {otherTo}).
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Start Date</label>
                <input
                  type="date"
                  value={otherFrom}
                  onChange={(e) => setOtherFrom(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">End Date</label>
                <input
                  type="date"
                  value={otherTo}
                  onChange={(e) => setOtherTo(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Clients to Email (Saved Selection) */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-blue-600" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Clients to Email ({selectedCount} selected)
              </h2>
              <p className="text-xs text-slate-500">
                Check the clients you want to email and enter one or more recipient emails (comma-separated). Save and change anytime.
              </p>
            </div>
          </div>

          <button
            onClick={handleSaveSettings}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Selection'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="w-12 px-4 py-2.5 text-center">Email</th>
                <th className="px-4 py-2.5">Client</th>
                <th className="px-4 py-2.5">Recipient Email(s)</th>
                <th className="px-4 py-2.5">Last Sent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    Loading clients...
                  </td>
                </tr>
              ) : clients.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    No active clients found.
                  </td>
                </tr>
              ) : (
                clients.map((c) => (
                  <tr key={c.client_id} className={`hover:bg-slate-50/70 ${c.is_enabled ? 'bg-blue-50/20' : ''}`}>
                    <td className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={c.is_enabled}
                        onChange={() => toggleClient(c.client_id)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">
                      <div className="flex items-center gap-2">
                        <Building2 className="h-3.5 w-3.5 text-slate-400" />
                        {c.company_name}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="text"
                        value={c.recipient_emails}
                        onChange={(e) => updateRecipients(c.client_id, e.target.value)}
                        placeholder="client@company.com, owner@company.com"
                        className="w-full max-w-md rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                      />
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-500 font-mono-num text-[11px]">
                      {c.last_sent_at ? new Date(c.last_sent_at).toLocaleString() : 'Never'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Optional Email Subject/Note + Send Action */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Email Subject <span className="font-normal text-slate-400">(optional override)</span>
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Defaults to: Monthly Financial Reports — [Company Name]"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Message Note <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Please find attached your monthly financial statements."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="text-xs text-slate-500">
            Emails are sent from <span className="font-mono-num text-slate-700">no-reply@datalazo.net</span> with executive HTML summaries and formatted PDF report attachments.
          </div>
          <button
            onClick={handleSendNow}
            disabled={sending || selectedCount === 0}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sending
              ? 'Sending Reports...'
              : `Send Monthly Reports to ${selectedCount} Client${selectedCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>

      {/* Delivery Results */}
      {results && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">Delivery Results</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {results.map((r) => (
              <div key={r.client_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <span className="font-semibold text-slate-900">{r.company_name}</span>
                  {r.recipients.length > 0 && (
                    <span className="ml-2 text-slate-500">→ {r.recipients.join(', ')}</span>
                  )}
                  {r.attachments.length > 0 && (
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      Attached: {r.attachments.join(', ')}
                    </div>
                  )}
                  {r.error && <div className="mt-0.5 text-[11px] text-rose-600">{r.error}</div>}
                </div>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    r.status === 'sent'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                      : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20'
                  }`}
                >
                  {r.status === 'sent' ? 'Sent' : 'Failed'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

