import { useEffect, useState } from 'react';
import { AlertCircle, Plus, RefreshCw } from 'lucide-react';
import { api, clearAuthToken, getAuthToken, onUnauthorized } from './api/client';
import type { AuthUser, Client, PageKey } from './types';
import { Layout } from './components/Layout';
import { NewClientModal } from './components/NewClientModal';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { AccountsPage } from './pages/AccountsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { CorrectionsPage } from './pages/CorrectionsPage';
import { ReportsPage } from './pages/ReportsPage';
import { UploadDocumentsPage } from './pages/UploadDocumentsPage';
import { EmailReportsPage } from './pages/EmailReportsPage';
import { UsersPage } from './pages/UsersPage';
import { AuditLogPage } from './pages/AuditLogPage';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [clients, setClients] = useState<Client[]>([]);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  const [dbConnected, setDbConnected] = useState<boolean | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [newClientOpen, setNewClientOpen] = useState(false);

  useEffect(() => {
    onUnauthorized(() => {
      setUser(null);
      setClients([]);
      setSelectedClient(null);
      setActivePage('dashboard');
    });

    const token = getAuthToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }

    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        clearAuthToken();
        setUser(null);
      })
      .finally(() => setCheckingAuth(false));
  }, []);

  async function loadClients(preserveClientId?: string) {
    try {
      await api.health();
      setDbConnected(true);
      setBootError(null);
      const list = await api.getClients();
      setClients(list);
      if (list.length > 0) {
        const match = preserveClientId
          ? list.find((c) => c.client_id === preserveClientId)
          : list.find((c) => c.company_name === 'Datalazo LLC') || list[0];
        setSelectedClient(match || list[0]);
      } else {
        setSelectedClient(null);
      }
    } catch (err) {
      setDbConnected(false);
      setBootError(err instanceof Error ? err.message : 'Unable to connect to API / PostgreSQL');
    }
  }

  useEffect(() => {
    if (user) {
      setActivePage('dashboard');
      loadClients();
    }
  }, [user]);

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // Ignore logout network error
    }
    clearAuthToken();
    setUser(null);
    setClients([]);
    setSelectedClient(null);
    setActivePage('dashboard');
  }

  if (checkingAuth) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#18202c] text-xs text-slate-400">
        Loading VRT Services Bookkeeping...
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={(loggedInUser) => setUser(loggedInUser)} />;
  }

  const isAdmin = user.role === 'Administrator';
  const isClientOnly = user.role === 'Client' || user.role === 'Reviewer';

  function handleNavigate(page: PageKey) {
    if (isClientOnly && page !== 'dashboard' && page !== 'reports' && page !== 'upload') return;
    if (!isAdmin && (page === 'users' || page === 'audit')) return;
    setActivePage(page);
  }

  return (
    <Layout
      user={user}
      onLogout={handleLogout}
      clients={clients}
      selectedClient={selectedClient}
      onSelectClient={(c) => setSelectedClient(c)}
      onOpenNewClient={() => isAdmin && setNewClientOpen(true)}
      activePage={activePage}
      onNavigate={handleNavigate}
      dbConnected={dbConnected}
    >
      {isAdmin && activePage === 'users' ? (
        <UsersPage clients={clients} currentUserId={user.user_id} />
      ) : isAdmin && activePage === 'audit' ? (
        <AuditLogPage
          clientId={selectedClient?.client_id}
          clientName={selectedClient?.company_name}
        />
      ) : !isClientOnly && activePage === 'email-reports' ? (
        <EmailReportsPage />
      ) : bootError ? (
        <div className="mx-auto max-w-xl rounded-xl border border-rose-200 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
            <div className="space-y-2 text-sm">
              <h2 className="font-semibold text-slate-900">Database Connection Needed</h2>
              <p className="text-xs text-slate-600">{bootError}</p>
              <button
                onClick={() => loadClients(selectedClient?.client_id)}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Connection
              </button>
            </div>
          </div>
        </div>
      ) : !selectedClient ? (
        <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <h2 className="text-sm font-semibold text-slate-900">
            {isAdmin ? 'No Clients Yet' : 'No Company Assigned'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {isAdmin
              ? 'Create your first client to start managing its Chart of Accounts and GJ transactions.'
              : 'Your account does not have a company assigned yet. Please contact your administrator.'}
          </p>
          {isAdmin && (
            <button
              onClick={() => setNewClientOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Create Client
            </button>
          )}
        </div>
      ) : (
        <>
          {activePage === 'dashboard' && (
            <DashboardPage
              clientId={selectedClient.client_id}
              onNavigate={handleNavigate}
              canViewTransactions={!isClientOnly}
            />
          )}
          {!isClientOnly && activePage === 'accounts' && (
            <AccountsPage
              clientId={selectedClient.client_id}
              onDataChanged={() => loadClients(selectedClient.client_id)}
            />
          )}
          {!isClientOnly && activePage === 'transactions' && (
            <TransactionsPage
              clientId={selectedClient.client_id}
              clientName={selectedClient.company_name}
              onDataChanged={() => loadClients(selectedClient.client_id)}
            />
          )}
          {!isClientOnly && activePage === 'corrections' && (
            <CorrectionsPage
              clientId={selectedClient.client_id}
              clientName={selectedClient.company_name}
            />
          )}
          {activePage === 'reports' && (
            <ReportsPage
              clientId={selectedClient.client_id}
              clientName={selectedClient.company_name}
            />
          )}
          {activePage === 'upload' && (
            <UploadDocumentsPage
              client={selectedClient}
              isAdmin={isAdmin}
              onClientUpdated={() => loadClients(selectedClient.client_id)}
            />
          )}
        </>
      )}

      {isAdmin && newClientOpen && (
        <NewClientModal
          onClose={() => setNewClientOpen(false)}
          onCreated={(created) => {
            setNewClientOpen(false);
            loadClients(created.client_id);
          }}
        />
      )}
    </Layout>
  );
}
