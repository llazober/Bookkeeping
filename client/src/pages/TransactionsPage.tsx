import { useEffect, useState } from 'react';
import { Plus, Upload, Download, Search, CheckCheck, X, Trash2, Sparkles, Check } from 'lucide-react';
import { api } from '../api/client';
import type { BankTransaction, ClientAccount } from '../types';
import { formatCurrency, formatMoneyOrZero, statusBadgeClass } from '../utils/format';
import { TransactionModal } from '../components/TransactionModal';
import { ImportCsvModal } from '../components/ImportCsvModal';

interface TransactionsPageProps {
  clientId: string;
  clientName: string;
  onDataChanged: () => void;
}

export function TransactionsPage({ clientId, clientName, onDataChanged }: TransactionsPageProps) {
  const [rows, setRows] = useState<BankTransaction[]>([]);
  const [summary, setSummary] = useState({ total_count: 0, total_debit: '0', total_credit: '0' });
  const [accounts, setAccounts] = useState<ClientAccount[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [newTxOpen, setNewTxOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  // Inline description editing + OCR learning
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editingDesc, setEditingDesc] = useState('');
  const [learnFix, setLearnFix] = useState(true);
  const [learnAccount, setLearnAccount] = useState(true);
  const [applyToExisting, setApplyToExisting] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  async function loadAccounts() {
    const accs = await api.getAccounts(clientId, { activeOnly: true });
    setAccounts(accs);
  }

  async function loadTransactions() {
    setLoading(true);
    try {
      const res = await api.getTransactions(clientId, {
        search: search || undefined,
        account: accountFilter || undefined,
        status: statusFilter || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        limit: 500,
      });
      setRows(res.rows);
      setSummary(res.summary);
      setSelectedIds(new Set());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAccounts();
  }, [clientId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadTransactions();
    }, 150);
    return () => clearTimeout(timer);
  }, [clientId, search, accountFilter, statusFilter, fromDate, toDate]);

  async function handleInlineAccount(txId: string, newAccount: string) {
    await api.updateTransaction(txId, { account: newAccount });
    loadTransactions();
    onDataChanged();
  }

  async function handleInlineStatus(txId: string, newStatus: BankTransaction['status']) {
    await api.updateTransaction(txId, { status: newStatus });
    loadTransactions();
    onDataChanged();
  }

  function startEditDescription(tx: BankTransaction) {
    setEditingTxId(tx.transaction_id);
    setEditingDesc(tx.description || '');
    setLearnFix(true);
    setLearnAccount(true);
    setApplyToExisting(true);
  }

  async function saveEditDescription(tx: BankTransaction) {
    const trimmed = editingDesc.trim();
    if (!trimmed) {
      setEditingTxId(null);
      return;
    }
    const res = await api.updateTransaction(tx.transaction_id, {
      description: trimmed,
      learn: learnFix,
      learn_account: learnFix && learnAccount,
      apply_to_existing: learnFix && applyToExisting,
    });
    setEditingTxId(null);
    if (res.learned_rule) {
      const acctNote = res.learned_rule.corrected_account
        ? ` (Acct ${res.learned_rule.corrected_account})`
        : '';
      const extra = res.also_updated ? ` and updated ${res.also_updated} other matching row(s)` : '';
      setToast(
        `Learned OCR rule: "${res.learned_rule.raw_pattern}" → "${res.learned_rule.corrected_description}"${acctNote}${extra}`
      );
      setTimeout(() => setToast(null), 5000);
    }
    loadTransactions();
  }

  async function handleBulkStatus(status: string) {
    if (selectedIds.size === 0) return;
    await api.bulkUpdateStatus(Array.from(selectedIds), status);
    loadTransactions();
    onDataChanged();
  }

  function handleExportCsv() {
    if (rows.length === 0) return;

    const escapeCsv = (val: string | number | null | undefined): string => {
      if (val === null || val === undefined) return '';
      const s = String(val);
      if (/[",\r\n]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const formatCsvDate = (iso: string): string => {
      const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return iso;
      return `${Number(m[2])}/${Number(m[3])}/${m[1]}`;
    };

    const header = 'Type,Date,Entity Code,Account,Debit,Credit,Description,Reference';
    const lines = rows.map((tx) =>
      [
        escapeCsv(tx.transaction_type || 'GJ'),
        escapeCsv(formatCsvDate(tx.transaction_date)),
        escapeCsv(tx.entity_code),
        escapeCsv(tx.account),
        escapeCsv(tx.debit),
        escapeCsv(tx.credit),
        escapeCsv(tx.description),
        escapeCsv(tx.reference),
      ].join(',')
    );

    const csv = [header, ...lines].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = clientName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const today = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `${safeName}_gj_${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleDeleteAllForClient() {
    const confirmed = window.confirm(
      `Delete ALL ${summary.total_count} GJ transactions (and import batches) for "${clientName}"?\n\nThis cannot be undone.`
    );
    if (!confirmed) return;
    setDeletingAll(true);
    try {
      await api.deleteAllTransactions(clientId);
      await loadTransactions();
      onDataChanged();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to delete transactions');
    } finally {
      setDeletingAll(false);
    }
  }

  function toggleAll() {
    if (selectedIds.size === rows.length && rows.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(rows.map((r) => r.transaction_id)));
    }
  }

  function toggleRow(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const hasFilters = Boolean(search || accountFilter || statusFilter || fromDate || toDate);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description, ref, account..."
              className="w-56 rounded-md border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="max-w-[200px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
          >
            <option value="">All Accounts</option>
            {accounts.map((a) => (
              <option key={a.client_account_id} value={a.account_number}>
                {a.account_number} — {a.account_name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Posted">Posted</option>
            <option value="Void">Void</option>
          </select>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            title="From Date"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            title="To Date"
          />

          {hasFilters && (
            <button
              onClick={() => {
                setSearch('');
                setAccountFilter('');
                setStatusFilter('');
                setFromDate('');
                setToDate('');
              }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleDeleteAllForClient}
            disabled={deletingAll || summary.total_count === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-40"
            title="Temporary button: delete all GJ transactions for this client"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {deletingAll ? 'Deleting...' : 'Delete All GJ'}
          </button>
          <button
            onClick={handleExportCsv}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            title="Download GJ transactions as CSV (import-compatible format)"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Import CSV
          </button>
          <button
            onClick={() => setNewTxOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            New Transaction
          </button>
        </div>
      </div>

      {/* Learned OCR Rule Toast */}
      {toast && (
        <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs text-indigo-900">
          <div className="flex items-center gap-2 font-medium">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            {toast}
          </div>
          <button onClick={() => setToast(null)} className="text-indigo-500 hover:text-indigo-700">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs text-blue-900">
          <div className="flex items-center gap-2 font-medium">
            <CheckCheck className="h-4 w-4 text-blue-600" />
            {selectedIds.size} selected
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleBulkStatus('Approved')}
              className="rounded bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-700"
            >
              Mark Approved
            </button>
            <button
              onClick={() => handleBulkStatus('Posted')}
              className="rounded bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-700"
            >
              Mark Posted
            </button>
            <button
              onClick={() => handleBulkStatus('Void')}
              className="rounded bg-rose-600 px-2.5 py-1 font-medium text-white hover:bg-rose-700"
            >
              Void
            </button>
          </div>
        </div>
      )}

      {/* Ledger Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="w-9 px-3 py-3">
                  <input
                    type="checkbox"
                    checked={rows.length > 0 && selectedIds.size === rows.length}
                    onChange={toggleAll}
                    className="rounded border-slate-300 text-blue-600"
                  />
                </th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Type</th>
                <th className="px-3 py-3">Account</th>
                <th className="px-3 py-3">Description</th>
                <th className="px-3 py-3">Reference</th>
                <th className="px-3 py-3 text-right">Debit</th>
                <th className="px-3 py-3 text-right">Credit</th>
                <th className="px-3 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    Loading transactions...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    No GJ transactions found. Click "Import CSV" or "New Transaction" to get started.
                  </td>
                </tr>
              ) : (
                rows.map((tx) => (
                  <tr
                    key={tx.transaction_id}
                    className={`hover:bg-slate-50/80 ${tx.status === 'Void' ? 'opacity-50' : ''}`}
                  >
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(tx.transaction_id)}
                        onChange={() => toggleRow(tx.transaction_id)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono-num text-slate-700">
                      {tx.transaction_date}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono-num text-[11px] text-slate-400">
                      {tx.transaction_type}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={tx.account}
                        onChange={(e) => handleInlineAccount(tx.transaction_id, e.target.value)}
                        className="max-w-[210px] truncate rounded border border-transparent bg-transparent py-0.5 pr-1 text-xs font-medium text-slate-800 hover:border-slate-300 hover:bg-white focus:border-blue-500 focus:bg-white focus:outline-none"
                      >
                        {accounts.map((a) => (
                          <option key={a.client_account_id} value={a.account_number}>
                            {a.account_number} · {a.account_name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="max-w-md px-3 py-2 text-slate-700">
                      {editingTxId === tx.transaction_id ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              autoFocus
                              value={editingDesc}
                              onChange={(e) => setEditingDesc(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveEditDescription(tx);
                                if (e.key === 'Escape') setEditingTxId(null);
                              }}
                              className="w-full rounded border border-blue-400 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                            <button
                              type="button"
                              onClick={() => saveEditDescription(tx)}
                              className="rounded bg-blue-600 p-1 text-white hover:bg-blue-700"
                              title="Save"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTxId(null)}
                              className="rounded border border-slate-300 bg-white p-1 text-slate-500 hover:bg-slate-50"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                            <label className="flex cursor-pointer items-center gap-1">
                              <input
                                type="checkbox"
                                checked={learnFix}
                                onChange={(e) => setLearnFix(e.target.checked)}
                                className="rounded border-slate-300 text-indigo-600"
                              />
                              Remember OCR fix
                            </label>
                            {learnFix && (
                              <>
                                <label className="flex cursor-pointer items-center gap-1">
                                  <input
                                    type="checkbox"
                                    checked={learnAccount}
                                    onChange={(e) => setLearnAccount(e.target.checked)}
                                    className="rounded border-slate-300 text-indigo-600"
                                  />
                                  Remember Acct ({tx.account})
                                </label>
                                <label className="flex cursor-pointer items-center gap-1">
                                  <input
                                    type="checkbox"
                                    checked={applyToExisting}
                                    onChange={(e) => setApplyToExisting(e.target.checked)}
                                    className="rounded border-slate-300 text-indigo-600"
                                  />
                                  Fix matching rows
                                </label>
                              </>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          onClick={() => startEditDescription(tx)}
                          className="group flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 hover:bg-slate-100"
                          title={
                            tx.auto_corrected && tx.raw_description
                              ? `Auto-fixed from OCR: "${tx.raw_description}"${tx.raw_account && tx.raw_account !== tx.account
                                ? ` · Original Acct: ${tx.raw_account}`
                                : ''
                              } (click to edit)`
                              : `${tx.description || ''} (click to edit description)`
                          }
                        >
                          <span className="truncate">{tx.description || '—'}</span>
                          {tx.auto_corrected && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 ring-1 ring-indigo-600/20">
                              <Sparkles className="h-2.5 w-2.5" />
                              Auto
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">
                      {tx.reference || '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono-num font-medium text-emerald-700">
                      {formatCurrency(tx.debit)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono-num font-medium text-slate-900">
                      {formatCurrency(tx.credit)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <select
                        value={tx.status}
                        onChange={(e) =>
                          handleInlineStatus(
                            tx.transaction_id,
                            e.target.value as BankTransaction['status']
                          )
                        }
                        className={`cursor-pointer rounded-full border-0 px-2 py-0.5 text-[11px] font-medium focus:outline-none ${statusBadgeClass(
                          tx.status
                        )}`}
                      >
                        <option value="Pending">Pending</option>
                        <option value="Approved">Approved</option>
                        <option value="Posted">Posted</option>
                        <option value="Void">Void</option>
                      </select>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Summary Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
          <span className="text-slate-600">
            Showing <strong>{rows.length}</strong> of <strong>{summary.total_count}</strong> transactions
          </span>
          <div className="flex items-center gap-6 font-mono-num">
            <span>
              Total Debit:{' '}
              <strong className="text-emerald-700">{formatMoneyOrZero(summary.total_debit)}</strong>
            </span>
            <span>
              Total Credit:{' '}
              <strong className="text-slate-900">{formatMoneyOrZero(summary.total_credit)}</strong>
            </span>
          </div>
        </div>
      </div>

      {newTxOpen && (
        <TransactionModal
          clientId={clientId}
          accounts={accounts}
          onClose={() => setNewTxOpen(false)}
          onSaved={() => {
            setNewTxOpen(false);
            loadTransactions();
            onDataChanged();
          }}
        />
      )}

      {importOpen && (
        <ImportCsvModal
          clientId={clientId}
          clientName={clientName}
          onClose={() => setImportOpen(false)}
          onImported={() => {
            setImportOpen(false);
            loadTransactions();
            onDataChanged();
          }}
        />
      )}
    </div>
  );
}

