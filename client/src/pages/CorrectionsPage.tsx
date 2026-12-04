import React, { useEffect, useState } from 'react';
import { Sparkles, Plus, Trash2, Search, RefreshCw, ArrowRight } from 'lucide-react';
import { api } from '../api/client';
import type { ClientAccount, DescriptionCorrection } from '../types';

interface CorrectionsPageProps {
  clientId: string;
  clientName: string;
}

export function CorrectionsPage({ clientId, clientName }: CorrectionsPageProps) {
  const [rules, setRules] = useState<DescriptionCorrection[]>([]);
  const [accounts, setAccounts] = useState<ClientAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Quick-add form
  const [rawPattern, setRawPattern] = useState('');
  const [cleanDesc, setCleanDesc] = useState('');
  const [targetAccount, setTargetAccount] = useState('');
  const [saving, setSaving] = useState(false);
  const [applying, setApplying] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const data = await api.getCorrections(clientId, search || undefined);
      setRules(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    api.getAccounts(clientId, { activeOnly: true }).then(setAccounts).catch(() => {});
  }, [clientId]);

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [clientId, search]);

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    if (!rawPattern.trim() || !cleanDesc.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await api.createCorrection({
        client_id: clientId,
        raw_pattern: rawPattern.trim(),
        corrected_description: cleanDesc.trim(),
        corrected_account: targetAccount || null,
      });
      setRawPattern('');
      setCleanDesc('');
      setTargetAccount('');
      setToast('Rule saved! Future imports for this client will auto-fix matching description and account.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save rule');
    } finally {
      setSaving(false);
    }
  }

  async function handleAccountChange(rule: DescriptionCorrection, newAccount: string) {
    await api.updateCorrection(rule.correction_id, {
      corrected_account: newAccount || null,
    });
    load();
  }

  async function handleToggle(rule: DescriptionCorrection) {
    await api.updateCorrection(rule.correction_id, { is_active: !rule.is_active });
    load();
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Delete this OCR correction rule?')) return;
    await api.deleteCorrection(id);
    load();
  }

  async function handleApplyExisting() {
    setApplying(true);
    setToast(null);
    try {
      const res = await api.applyExistingCorrections(clientId);
      setToast(`Applied active rules to ${res.updated} existing transaction(s) for ${clientName}.`);
      load();
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Info + Add Rule Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-indigo-50 p-1.5 text-indigo-600">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Learned OCR Description &amp; Account Rules — {clientName}
              </h2>
              <p className="text-xs text-slate-500">
                Matches OCR descriptions (exact + trigram fuzzy ML) and optionally auto-fixes the Account number too.
              </p>
            </div>
          </div>

          <button
            onClick={handleApplyExisting}
            disabled={applying || rules.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${applying ? 'animate-spin' : ''}`} />
            {applying ? 'Applying...' : 'Apply Rules to Existing Ledger'}
          </button>
        </div>

        {toast && (
          <div className="mb-3 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-600/20">
            {toast}
          </div>
        )}
        {error && (
          <div className="mb-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-600/20">
            {error}
          </div>
        )}

        <form onSubmit={handleAddRule} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              OCR Text (misspelled)
            </label>
            <input
              type="text"
              required
              value={rawPattern}
              onChange={(e) => setRawPattern(e.target.value)}
              placeholder="e.g. Allis Quan"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Clean Description
            </label>
            <input
              type="text"
              required
              value={cleanDesc}
              onChange={(e) => setCleanDesc(e.target.value)}
              placeholder="e.g. Abbis Cuan"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Target Account (optional)
            </label>
            <select
              value={targetAccount}
              onChange={(e) => setTargetAccount(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            >
              <option value="">Keep imported account</option>
              {accounts.map((a) => (
                <option key={a.client_account_id} value={a.account_number}>
                  {a.account_number} · {a.account_name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Add Rule'}
            </button>
          </div>
        </form>
      </div>

      {/* Rules Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search learned rules..."
              className="w-64 rounded-md border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <span className="text-xs text-slate-500">{rules.length} rule(s)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Normalized OCR Pattern</th>
                <th className="w-8 px-1 py-2.5"></th>
                <th className="px-4 py-2.5">Corrected Description</th>
                <th className="px-4 py-2.5">Auto-Fix Account</th>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5 text-right">Applied</th>
                <th className="px-4 py-2.5 text-center">Active</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Loading OCR rules...
                  </td>
                </tr>
              ) : rules.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    No rules learned yet. Edit any description in <strong>GJ Transactions</strong> or add one above.
                  </td>
                </tr>
              ) : (
                rules.map((rule) => (
                  <tr key={rule.correction_id} className={`hover:bg-slate-50/70 ${!rule.is_active ? 'opacity-50' : ''}`}>
                    <td className="px-4 py-2.5 font-mono-num text-rose-700">{rule.raw_pattern}</td>
                    <td className="px-1 py-2.5 text-slate-400">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </td>
                    <td className="px-4 py-2.5 font-medium text-emerald-800">
                      {rule.corrected_description}
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        value={rule.corrected_account || ''}
                        onChange={(e) => handleAccountChange(rule, e.target.value)}
                        className="max-w-[210px] truncate rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:border-slate-300 focus:border-blue-500 focus:outline-none"
                      >
                        <option value="">— No change —</option>
                        {accounts.map((a) => (
                          <option key={a.client_account_id} value={a.account_number}>
                            {a.account_number} · {a.account_name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-600">
                        {rule.match_source}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-slate-600">
                      {rule.times_applied}×
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={rule.is_active}
                        onChange={() => handleToggle(rule)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => handleDelete(rule.correction_id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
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
