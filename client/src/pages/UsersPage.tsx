import React, { useEffect, useState } from 'react';
import { Users, Plus, Pencil, Trash2, X, Building2, Shield } from 'lucide-react';
import { api } from '../api/client';
import type { Client, ManagedUser } from '../types';

const ROLE_OPTIONS: Array<{ value: ManagedUser['role']; label: string; hint: string }> = [
  { value: 'Client', label: 'Client (Dashboard & Reports only)', hint: 'Read-only access to assigned company Dashboard & Financial Reports' },
  { value: 'Bookkeeper', label: 'Bookkeeper (Assigned Companies)', hint: 'Full accounting access for assigned companies' },
  { value: 'Administrator', label: 'Administrator (Full Access)', hint: 'Unrestricted access to all companies, users, and audit logs' },
];

function roleBadgeClass(role: string): string {
  switch (role) {
    case 'Administrator':
      return 'bg-purple-50 text-purple-700 ring-1 ring-purple-600/20';
    case 'Bookkeeper':
      return 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/20';
    default:
      return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20';
  }
}

interface UsersPageProps {
  clients: Client[];
  currentUserId: string;
}

export function UsersPage({ clients, currentUserId }: UsersPageProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);

  // Form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<ManagedUser['role']>('Client');
  const [isActive, setIsActive] = useState(true);
  const [selectedClientIds, setSelectedClientIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const list = await api.getUsers();
      setUsers(list);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openCreate() {
    setEditing(null);
    setFullName('');
    setEmail('');
    setPassword('');
    setRole('Client');
    setIsActive(true);
    setSelectedClientIds(new Set());
    setError(null);
    setModalOpen(true);
  }

  function openEdit(u: ManagedUser) {
    setEditing(u);
    setFullName(u.full_name);
    setEmail(u.email);
    setPassword('');
    setRole(u.role);
    setIsActive(u.is_active);
    setSelectedClientIds(new Set(u.clients.map((c) => String(c.client_id))));
    setError(null);
    setModalOpen(true);
  }

  function toggleClientId(cid: string) {
    setSelectedClientIds((prev) => {
      const next = new Set(prev);
      if (next.has(cid)) next.delete(cid);
      else next.add(cid);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (role !== 'Administrator' && selectedClientIds.size === 0) {
      setError('Select at least one company for this user.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const clientIdsArr = role === 'Administrator' ? [] : Array.from(selectedClientIds);
      if (editing) {
        await api.updateUser(editing.user_id, {
          full_name: fullName.trim(),
          role,
          is_active: isActive,
          password: password.trim() || undefined,
          client_ids: clientIdsArr,
        });
      } else {
        await api.createUser({
          full_name: fullName.trim(),
          email: email.trim(),
          password,
          role,
          client_ids: clientIdsArr,
        });
      }
      setModalOpen(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save user');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(u: ManagedUser) {
    if (!window.confirm(`Delete user "${u.full_name}" (${u.email})?`)) return;
    try {
      await api.deleteUser(u.user_id);
      load();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to delete user');
    }
  }

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="rounded-lg bg-blue-50 p-2 text-blue-600">
            <Users className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Users &amp; Company Access</h2>
            <p className="text-xs text-slate-500">
              Assign Client users to their company (Dashboard &amp; Financial Reports only). All users use email 2FA.
            </p>
          </div>
        </div>

        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:bg-blue-700"
        >
          <Plus className="h-3.5 w-3.5" />
          New User
        </button>
      </div>

      {/* Users Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Company Access</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    Loading users...
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = String(u.user_id) === String(currentUserId);
                  return (
                    <tr key={u.user_id} className={`hover:bg-slate-50/70 ${!u.is_active ? 'opacity-50' : ''}`}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {u.full_name}
                          {isSelf && (
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${roleBadgeClass(u.role)}`}>
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {u.role === 'Administrator' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700">
                            <Shield className="h-3 w-3" />
                            All Companies (Full Access)
                          </span>
                        ) : u.clients.length === 0 ? (
                          <span className="text-slate-400 italic">No companies assigned</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {u.clients.map((c) => (
                              <span
                                key={c.client_id}
                                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                              >
                                <Building2 className="h-3 w-3 text-slate-400" />
                                {c.company_name}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {u.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openEdit(u)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          {!isSelf && (
                            <button
                              onClick={() => handleDelete(u)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Delete user"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit User Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-slate-900">
                {editing ? `Edit User — ${editing.email}` : 'Create New User'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              {error && (
                <div className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-600/20">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Toirak Manager"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              {!editing && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Email Address * <span className="font-normal text-slate-400">(receives 2FA codes)</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@company.com"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {editing ? 'New Password (leave blank to keep current)' : 'Initial Password *'}
                </label>
                <input
                  type="password"
                  required={!editing}
                  minLength={editing && !password ? undefined : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Role *</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as ManagedUser['role'])}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  {ROLE_OPTIONS.find((o) => o.value === role)?.hint}
                </p>
              </div>

              {role !== 'Administrator' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Assigned Companies *
                  </label>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                    {clients.map((c) => {
                      const cid = String(c.client_id);
                      return (
                        <label
                          key={cid}
                          className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-slate-700 hover:bg-white"
                        >
                          <input
                            type="checkbox"
                            checked={selectedClientIds.has(cid)}
                            onChange={() => toggleClientId(cid)}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span className="font-medium">{c.company_name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {editing && String(editing.user_id) !== String(currentUserId) && (
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Active account
                </label>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

