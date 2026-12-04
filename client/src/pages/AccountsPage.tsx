import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Pencil, CornerDownRight } from 'lucide-react';
import { api } from '../api/client';
import type { ClientAccount } from '../types';
import { accountTypeBadgeClass, formatMoneyOrZero } from '../utils/format';
import { AccountModal } from '../components/AccountModal';

const TYPE_GROUPS = [
  { key: 'ALL', label: 'All Accounts' },
  { key: 'Current Asset', label: 'Current Asset' },
  { key: 'Fixed Asset', label: 'Fixed Asset' },
  { key: 'Current Liability', label: 'Current Liability' },
  { key: 'Long Term Liability', label: 'Long Term Liability' },
  { key: 'Capital', label: 'Capital' },
  { key: 'Income', label: 'Income' },
  { key: 'Cost of Goods', label: 'Cost of Goods' },
  { key: 'Expense', label: 'Expense' },
];

interface AccountsPageProps {
  clientId: string;
  onDataChanged: () => void;
}

export function AccountsPage({ clientId, onDataChanged }: AccountsPageProps) {
  const [accounts, setAccounts] = useState<ClientAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedType, setSelectedType] = useState('ALL');
  const [onlyWithActivity, setOnlyWithActivity] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClientAccount | null>(null);

  async function load() {
    setLoading(true);
    try {
      const rows = await api.getAccounts(clientId);
      setAccounts(rows);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [clientId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (selectedType !== 'ALL' && a.account_type !== selectedType) return false;
      if (onlyWithActivity && a.transaction_count === 0) return false;
      if (q) {
        return (
          a.account_number.toLowerCase().includes(q) ||
          a.account_name.toLowerCase().includes(q) ||
          (a.sub_type || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [accounts, search, selectedType, onlyWithActivity]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search account # or name..."
              className="w-64 rounded-md border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
          >
            {TYPE_GROUPS.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={onlyWithActivity}
              onChange={(e) => setOnlyWithActivity(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            With activity only
          </label>
        </div>

        <button
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-blue-700"
        >
          <Plus className="h-3.5 w-3.5" />
          New Account
        </button>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Account Name</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Sub-Type</th>
                <th className="px-4 py-3 text-right">Txns</th>
                <th className="px-4 py-3 text-right">Total Debit</th>
                <th className="px-4 py-3 text-right">Total Credit</th>
                <th className="px-4 py-3 text-right">Net Balance</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                    Loading Chart of Accounts...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                    No accounts match your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((acc) => {
                  const net = Number(acc.net_balance);
                  return (
                    <tr
                      key={acc.client_account_id}
                      className={`hover:bg-slate-50/80 ${!acc.is_active ? 'opacity-50' : ''}`}
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono-num font-semibold text-slate-800">
                        {acc.account_number}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        <div
                          className="flex items-center gap-1.5"
                          style={{ paddingLeft: `${acc.account_level * 18}px` }}
                        >
                          {acc.account_level > 0 && (
                            <CornerDownRight className="h-3 w-3 shrink-0 text-slate-400" />
                          )}
                          <span>{acc.account_name}</span>
                          {acc.is_custom && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500">
                              Custom
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${accountTypeBadgeClass(
                            acc.account_type
                          )}`}
                        >
                          {acc.account_type}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                        {acc.sub_type || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-num text-slate-500">
                        {acc.transaction_count}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-num text-slate-700">
                        {Number(acc.total_debit) !== 0 ? formatMoneyOrZero(acc.total_debit) : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-num text-slate-700">
                        {Number(acc.total_credit) !== 0 ? formatMoneyOrZero(acc.total_credit) : '—'}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-2.5 text-right font-mono-num font-medium ${
                          net > 0 ? 'text-emerald-700' : net < 0 ? 'text-slate-900' : 'text-slate-400'
                        }`}
                      >
                        {net !== 0 ? formatMoneyOrZero(net) : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-center">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            acc.is_active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {acc.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <button
                          onClick={() => {
                            setEditing(acc);
                            setModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-700">{filtered.length}</strong> of {accounts.length} accounts
          </span>
        </div>
      </div>

      {modalOpen && (
        <AccountModal
          clientId={clientId}
          accounts={accounts}
          editing={editing}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false);
            load();
            onDataChanged();
          }}
        />
      )}
    </div>
  );
}

