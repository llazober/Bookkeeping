import React, { useState } from 'react';
import {
  LayoutDashboard,
  BookOpen,
  ArrowLeftRight,
  FileBarChart2,
  Building2,
  ChevronDown,
  Plus,
  Check,
  Database,
  Sparkles,
  LogOut,
  ShieldCheck,
  Users,
  Mail,
  UploadCloud,
} from 'lucide-react';
import type { AuthUser, Client, PageKey } from '../types';

interface LayoutProps {
  user: AuthUser;
  onLogout: () => void;
  clients: Client[];
  selectedClient: Client | null;
  onSelectClient: (client: Client) => void;
  onOpenNewClient: () => void;
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  dbConnected: boolean | null;
  children: React.ReactNode;
}

const ALL_NAV_ITEMS: Array<{
  key: PageKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  clientAllowed?: boolean;
}> = [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, clientAllowed: true },
    { key: 'accounts', label: 'Chart of Accounts', icon: BookOpen },
    { key: 'transactions', label: 'GJ Transactions', icon: ArrowLeftRight },
    { key: 'corrections', label: 'OCR Auto-Fix Rules', icon: Sparkles },
    { key: 'reports', label: 'Financial Reports', icon: FileBarChart2, clientAllowed: true },
    { key: 'upload', label: 'Upload Documents', icon: UploadCloud, clientAllowed: true },
    { key: 'email-reports', label: 'Email Reports', icon: Mail },
  ];

const ADMIN_NAV_ITEMS: Array<{ key: PageKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'users', label: 'Users & Access', icon: Users },
  { key: 'audit', label: 'Audit Log', icon: ShieldCheck },
];

const PAGE_TITLES: Record<PageKey, string> = {
  dashboard: 'Dashboard',
  accounts: 'Chart of Accounts',
  transactions: 'General Journal & Bank Transactions',
  corrections: 'OCR Auto-Fix Rules',
  reports: 'Financial Reports',
  upload: 'Upload Documents',
  'email-reports': 'Monthly Report Emails',
  users: 'Users & Company Access',
  audit: 'Audit Log & Access Tracking',
};

export function Layout({
  user,
  onLogout,
  clients,
  selectedClient,
  onSelectClient,
  onOpenNewClient,
  activePage,
  onNavigate,
  dbConnected,
  children,
}: LayoutProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const isAdmin = user.role === 'Administrator';
  const isClientOnly = user.role === 'Client' || user.role === 'Reviewer';
  const canSwitchClients = isAdmin || clients.length > 1;

  const visibleNavItems = isClientOnly
    ? ALL_NAV_ITEMS.filter((item) => item.clientAllowed)
    : ALL_NAV_ITEMS;

  return (
    <div className="print-container flex h-screen overflow-hidden bg-[#f4f6f9]">
      {/* Bigcapital-inspired dark sidebar */}
      <aside className="no-print flex w-60 shrink-0 flex-col bg-[#18202c] text-slate-200 select-none">
        {/* Brand */}
        <div className="flex h-14 items-center gap-2.5 border-b border-white/10 px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white shadow-sm">
            VRT
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold text-white tracking-tight">VRT Services</div>
            <div className="text-[11px] text-slate-400">Bookkeeping</div>
          </div>
        </div>

        {/* Client Switcher */}
        <div className="relative border-b border-white/10 p-3">
          {canSwitchClients ? (
            <button
              type="button"
              onClick={() => setSwitcherOpen((o) => !o)}
              className="flex w-full items-center justify-between rounded-md bg-white/5 px-2.5 py-2 text-left text-xs transition hover:bg-white/10"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Building2 className="h-4 w-4 shrink-0 text-blue-400" />
                <div className="min-w-0">
                  <div className="truncate font-medium text-white">
                    {selectedClient ? selectedClient.company_name : 'Select Client'}
                  </div>
                  {selectedClient && (
                    <div className="text-[10px] text-slate-400">
                      {selectedClient.accounting_method || 'Cash'} · {selectedClient.currency_code || 'USD'}
                    </div>
                  )}
                </div>
              </div>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>
          ) : (
            <div className="flex w-full items-center gap-2 rounded-md bg-white/5 px-2.5 py-2 text-left text-xs">
              <Building2 className="h-4 w-4 shrink-0 text-blue-400" />
              <div className="min-w-0">
                <div className="truncate font-medium text-white">
                  {selectedClient ? selectedClient.company_name : 'No Company Assigned'}
                </div>
                {selectedClient && (
                  <div className="text-[10px] text-slate-400">
                    {selectedClient.accounting_method || 'Cash'} · {selectedClient.currency_code || 'USD'}
                  </div>
                )}
              </div>
            </div>
          )}

          {switcherOpen && canSwitchClients && (
            <div className="absolute left-3 right-3 top-[66px] z-40 rounded-lg border border-slate-700 bg-[#1f2937] py-1 shadow-xl">
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Clients ({clients.length})
              </div>
              <div className="max-h-52 overflow-y-auto">
                {clients.map((c) => {
                  const isSelected = selectedClient?.client_id === c.client_id;
                  return (
                    <button
                      key={c.client_id}
                      type="button"
                      onClick={() => {
                        onSelectClient(c);
                        setSwitcherOpen(false);
                      }}
                      className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-white/10"
                    >
                      <span className="truncate">{c.company_name}</span>
                      {isSelected && <Check className="h-3.5 w-3.5 text-blue-400" />}
                    </button>
                  );
                })}
              </div>
              {isAdmin && (
                <div className="mt-1 border-t border-slate-700 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      onOpenNewClient();
                    }}
                    className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-400 hover:bg-white/10"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Client
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 px-2.5 py-3">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Accounting
          </div>
          {visibleNavItems.map(({ key, label, icon: Icon }) => {
            const active = activePage === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(key)}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition ${active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}

          {isAdmin && (
            <>
              <div className="px-2 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Security
              </div>
              {ADMIN_NAV_ITEMS.map(({ key, label, icon: Icon }) => {
                const active = activePage === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onNavigate(key)}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition ${active
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </>
          )}
        </nav>

        {/* Footer User & DB status */}
        <div className="space-y-2 border-t border-white/10 px-3 py-3 text-[11px] text-slate-400">
          <div className="flex items-center justify-between gap-2 rounded-md bg-white/5 px-2.5 py-2">
            <div className="min-w-0">
              <div className="truncate font-medium text-slate-200">{user.full_name}</div>
              <div className="truncate text-[10px] text-slate-400">
                {user.role} · {user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              title="Sign Out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2 px-1">
            <Database className="h-3.5 w-3.5" />
            <span>PostgreSQL</span>
            <span
              className={`ml-auto inline-block h-2 w-2 rounded-full ${dbConnected === true
                  ? 'bg-emerald-400'
                  : dbConnected === false
                    ? 'bg-rose-500'
                    : 'bg-amber-400'
                }`}
              title={dbConnected ? 'Connected' : 'Disconnected'}
            />
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="print-container flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="no-print flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-semibold text-slate-900">{PAGE_TITLES[activePage]}</h1>
            {selectedClient && activePage !== 'users' && activePage !== 'audit' && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {selectedClient.company_name}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            {selectedClient && !isClientOnly && (
              <>
                <span>{selectedClient.account_count} accounts</span>
                <span>·</span>
                <span>{selectedClient.transaction_count} transactions</span>
              </>
            )}
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="print-main flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
}
