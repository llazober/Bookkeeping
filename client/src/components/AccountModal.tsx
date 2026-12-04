import React, { useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../api/client';
import type { ClientAccount } from '../types';

const ACCOUNT_TYPES = [
  'Current Asset',
  'Fixed Asset',
  'Other Asset',
  'Current Liability',
  'Long Term Liability',
  'Capital',
  'Income',
  'Cost of Goods',
  'Expense',
];

interface AccountModalProps {
  clientId: string;
  accounts: ClientAccount[];
  editing?: ClientAccount | null;
  onClose: () => void;
  onSaved: () => void;
}

export function AccountModal({ clientId, accounts, editing, onClose, onSaved }: AccountModalProps) {
  const [accountNumber, setAccountNumber] = useState(editing?.account_number || '');
  const [accountName, setAccountName] = useState(editing?.account_name || '');
  const [accountType, setAccountType] = useState(editing?.account_type || 'Expense');
  const [subType, setSubType] = useState(editing?.sub_type || '');
  const [parentId, setParentId] = useState(editing?.parent_account_id || '');
  const [isActive, setIsActive] = useState(editing?.is_active ?? true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (editing) {
        await api.updateAccount(editing.client_account_id, {
          account_name: accountName.trim(),
          account_type: accountType,
          sub_type: subType.trim() || null,
          is_active: isActive,
        });
      } else {
        await api.createAccount({
          client_id: clientId,
          parent_account_id: parentId || null,
          account_number: accountNumber.trim(),
          account_name: accountName.trim(),
          account_type: accountType,
          sub_type: subType.trim() || null,
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save account');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            {editing ? `Edit Account ${editing.account_number}` : 'New Account'}
          </h2>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-600/20">
              {error}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Number *</label>
              <input
                type="text"
                required
                disabled={Boolean(editing)}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="e.g. 745"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono-num disabled:bg-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Account Name *</label>
              <input
                type="text"
                required
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="e.g. Software Subscriptions"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Account Type *</label>
              <select
                value={accountType}
                onChange={(e) => setAccountType(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Sub-Type</label>
              <input
                type="text"
                value={subType}
                onChange={(e) => setSubType(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {!editing && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Parent Account (optional)</label>
              <select
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                <option value="">None (Top-level account)</option>
                {accounts.map((a) => (
                  <option key={a.client_account_id} value={a.client_account_id}>
                    {a.account_number} — {a.account_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {editing && (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Active account
            </label>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : editing ? 'Save Changes' : 'Create Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

