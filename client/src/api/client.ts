import type {
  AuthUser,
  Client,
  ClientAccount,
  BankTransaction,
  DashboardData,
  TrialBalanceRow,
  ReportGroupBy,
  ProfitLossResponse,
  ProfitLossDetailResponse,
  BalanceSheetResponse,
  DescriptionCorrection,
  CsvPreviewResponse,
  AuditLogResponse,
  ManagedUser,
  ClientReportEmailSetting,
  SendReportEmailResult,
} from '../types';

const TOKEN_KEY = 'datalazo_auth_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearAuthToken() {
  localStorage.removeItem(TOKEN_KEY);
}

let unauthorizedHandler: (() => void) | null = null;
export function onUnauthorized(handler: () => void) {
  unauthorizedHandler = handler;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const isFormData = options?.body instanceof FormData;
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const mergedHeaders = { ...headers, ...(options?.headers as Record<string, string> | undefined) };

  const res = await fetch(url, {
    ...options,
    headers: mergedHeaders,
  });
  const rawText = await res.text().catch(() => '');
  let data: Record<string, unknown> = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = {};
  }
  if (res.status === 401 && !url.includes('/api/auth/')) {
    clearAuthToken();
    unauthorizedHandler?.();
  }
  if (!res.ok) {
    const cleanText = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    const errMsg =
      (typeof data.error === 'string' && data.error) ||
      (cleanText ? `Request failed (${res.status}): ${cleanText}` : `Request failed (${res.status})`);
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  health: () => request<{ ok: boolean; database: string; now: string }>('/api/health'),

  // Auth
  login: (email: string, password: string) =>
    request<{
      requires_2fa?: boolean;
      challenge_token?: string;
      masked_email?: string;
      token?: string;
      user?: AuthUser;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  verify2fa: (challenge_token: string, code: string) =>
    request<{ token: string; user: AuthUser }>('/api/auth/verify-2fa', {
      method: 'POST',
      body: JSON.stringify({ challenge_token, code }),
    }),
  resend2fa: (challenge_token: string) =>
    request<{ ok: boolean; challenge_token: string; masked_email: string }>('/api/auth/resend-2fa', {
      method: 'POST',
      body: JSON.stringify({ challenge_token }),
    }),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (email: string, code: string, new_password: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, code, new_password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ user: AuthUser }>('/api/auth/me'),

  // Clients
  getClients: () => request<Client[]>('/api/clients'),
  createClient: (body: {
    company_name: string;
    legal_name?: string;
    cust_id?: string;
    ein?: string;
    email?: string;
    accounting_method?: string;
    seed_coa?: boolean;
  }) => request<Client>('/api/clients', { method: 'POST', body: JSON.stringify(body) }),
  updateClient: (id: string, body: { cust_id?: string | null; company_name?: string; email?: string }) =>
    request<Client>(`/api/clients/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  // Document Upload (CRM Portal Proxy)
  uploadDocument: (clientId: string, file: File) => {
    const form = new FormData();
    form.append('clientId', clientId);
    form.append('file', file);
    return request<{ ok: boolean; file_name: string; customer_id: string }>('/api/documents/upload', {
      method: 'POST',
      body: form,
    });
  },

  // Accounts
  getAccounts: (clientId: string, params?: { search?: string; type?: string; activeOnly?: boolean }) => {
    const q = new URLSearchParams({ clientId });
    if (params?.search) q.set('search', params.search);
    if (params?.type) q.set('type', params.type);
    if (params?.activeOnly) q.set('activeOnly', 'true');
    return request<ClientAccount[]>(`/api/accounts?${q.toString()}`);
  },
  createAccount: (body: {
    client_id: string;
    parent_account_id?: string | null;
    account_number: string;
    account_name: string;
    account_type: string;
    sub_type?: string | null;
  }) => request<ClientAccount>('/api/accounts', { method: 'POST', body: JSON.stringify(body) }),
  updateAccount: (id: string, body: Partial<ClientAccount>) =>
    request<ClientAccount>(`/api/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  // Transactions
  getTransactions: (
    clientId: string,
    params?: { search?: string; account?: string; status?: string; from?: string; to?: string; limit?: number; offset?: number }
  ) => {
    const q = new URLSearchParams({ clientId });
    if (params?.search) q.set('search', params.search);
    if (params?.account) q.set('account', params.account);
    if (params?.status) q.set('status', params.status);
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.offset) q.set('offset', String(params.offset));
    return request<{
      rows: BankTransaction[];
      summary: { total_count: number; total_debit: string; total_credit: string };
    }>(`/api/transactions?${q.toString()}`);
  },
  createTransaction: (body: {
    client_id: string;
    transaction_date: string;
    account: string;
    debit?: number | null;
    credit?: number | null;
    description?: string;
    reference?: string;
    status?: string;
  }) => request<BankTransaction>('/api/transactions', { method: 'POST', body: JSON.stringify(body) }),
  updateTransaction: (
    id: string,
    body: Partial<BankTransaction> & {
      learn?: boolean;
      learn_account?: boolean;
      apply_to_existing?: boolean;
    }
  ) =>
    request<BankTransaction & { learned_rule?: DescriptionCorrection | null; also_updated?: number }>(
      `/api/transactions/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) }
    ),
  bulkUpdateStatus: (transaction_ids: string[], status: string) =>
    request<{ updated: number }>('/api/transactions/bulk-status', {
      method: 'POST',
      body: JSON.stringify({ transaction_ids, status }),
    }),
  previewCsv: (clientId: string, file: File) => {
    const form = new FormData();
    form.append('clientId', clientId);
    form.append('file', file);
    return request<CsvPreviewResponse>('/api/transactions/import-csv?preview=true', {
      method: 'POST',
      body: form,
    });
  },
  importCsv: (
    clientId: string,
    file: File,
    options?: {
      acceptedSuggestions?: Record<string, { description: string; account?: string | null }>;
      rejectedAutoFixes?: number[];
    }
  ) => {
    const form = new FormData();
    form.append('clientId', clientId);
    form.append('file', file);
    if (options?.acceptedSuggestions) {
      form.append('acceptedSuggestions', JSON.stringify(options.acceptedSuggestions));
    }
    if (options?.rejectedAutoFixes) {
      form.append('rejectedAutoFixes', JSON.stringify(options.rejectedAutoFixes));
    }
    return request<{
      imported: number;
      auto_fixed: number;
      batch: { import_batch_id: string; file_name: string };
    }>('/api/transactions/import-csv', { method: 'POST', body: form });
  },
  deleteAllTransactions: (clientId: string) =>
    request<{ deleted_transactions: number; deleted_batches: number }>(
      `/api/transactions/client/${clientId}`,
      { method: 'DELETE' }
    ),

  // OCR Corrections
  getCorrections: (clientId: string, search?: string) => {
    const q = new URLSearchParams({ clientId });
    if (search) q.set('search', search);
    return request<DescriptionCorrection[]>(`/api/corrections?${q.toString()}`);
  },
  createCorrection: (body: {
    client_id: string;
    raw_pattern: string;
    corrected_description: string;
    corrected_account?: string | null;
  }) =>
    request<DescriptionCorrection>('/api/corrections', { method: 'POST', body: JSON.stringify(body) }),
  updateCorrection: (
    id: string,
    body: { corrected_description?: string; corrected_account?: string | null; is_active?: boolean }
  ) =>
    request<DescriptionCorrection>(`/api/corrections/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteCorrection: (id: string) =>
    request<{ deleted: boolean }>(`/api/corrections/${id}`, { method: 'DELETE' }),
  applyExistingCorrections: (clientId: string) =>
    request<{ updated: number }>('/api/corrections/apply-existing', {
      method: 'POST',
      body: JSON.stringify({ client_id: clientId }),
    }),

  // Dashboard
  getDashboard: (clientId: string) => request<DashboardData>(`/api/dashboard?clientId=${clientId}`),

  // Reports
  getTrialBalance: (clientId: string, params?: { from?: string; to?: string }) => {
    const q = new URLSearchParams({ clientId });
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    return request<{
      rows: TrialBalanceRow[];
      totals: { total_debit: number; total_credit: number; net_balance: number };
    }>(`/api/reports/trial-balance?${q.toString()}`);
  },
  getProfitLoss: (clientId: string, params?: { from?: string; to?: string; groupBy?: ReportGroupBy }) => {
    const q = new URLSearchParams({ clientId });
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.groupBy) q.set('groupBy', params.groupBy);
    return request<ProfitLossResponse>(`/api/reports/profit-loss?${q.toString()}`);
  },
  getProfitLossDetail: (clientId: string, params?: { from?: string; to?: string }) => {
    const q = new URLSearchParams({ clientId });
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    return request<ProfitLossDetailResponse>(`/api/reports/profit-loss-detail?${q.toString()}`);
  },
  getBalanceSheet: (clientId: string, params?: { from?: string; to?: string; groupBy?: ReportGroupBy }) => {
    const q = new URLSearchParams({ clientId });
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.groupBy) q.set('groupBy', params.groupBy);
    return request<BalanceSheetResponse>(`/api/reports/balance-sheet?${q.toString()}`);
  },
  downloadReportPdf: async (
    clientId: string,
    report: 'trial-balance' | 'profit-loss' | 'profit-loss-detail' | 'balance-sheet',
    params?: { from?: string; to?: string; groupBy?: ReportGroupBy }
  ) => {
    const q = new URLSearchParams({ clientId, report });
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.groupBy) q.set('groupBy', params.groupBy);
    const token = getAuthToken();
    const res = await fetch(`/api/reports/pdf?${q.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to generate PDF (${res.status})`);
    }
    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : `${report}.pdf`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },

  // Audit Log
  getAuditLog: (params?: {
    scope?: 'all' | 'auth' | 'client';
    clientId?: string;
    action?: string;
    search?: string;
    from?: string;
    to?: string;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.scope) q.set('scope', params.scope);
    if (params?.clientId) q.set('clientId', params.clientId);
    if (params?.action) q.set('action', params.action);
    if (params?.search) q.set('search', params.search);
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.limit) q.set('limit', String(params.limit));
    return request<AuditLogResponse>(`/api/audit?${q.toString()}`);
  },

  // Users & Access (Administrator only)
  getUsers: () => request<ManagedUser[]>('/api/users'),
  createUser: (body: {
    full_name: string;
    email: string;
    password: string;
    role: string;
    client_ids: string[];
  }) => request<ManagedUser>('/api/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (
    id: string,
    body: {
      full_name?: string;
      role?: string;
      is_active?: boolean;
      password?: string;
      client_ids?: string[];
    }
  ) => request<ManagedUser>(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteUser: (id: string) => request<{ deleted: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),

  // Monthly Report Emails
  getReportEmailClients: () => request<ClientReportEmailSetting[]>('/api/report-emails/clients'),
  saveReportEmailSettings: (body: {
    clients: Array<{ client_id: string; is_enabled: boolean; recipient_emails: string }>;
    include_pl: boolean;
    include_bs: boolean;
    include_pl_detail: boolean;
    include_tb: boolean;
    group_by: ReportGroupBy;
  }) => request<{ saved: number }>('/api/report-emails/settings', { method: 'PUT', body: JSON.stringify(body) }),
  sendReportEmails: (body: {
    clients: Array<{ client_id: string; is_enabled: boolean; recipient_emails: string }>;
    include_pl: boolean;
    include_bs: boolean;
    group_by: ReportGroupBy;
    pl_from: string;
    pl_to: string;
    include_pl_detail: boolean;
    include_tb: boolean;
    other_from: string;
    other_to: string;
    subject?: string;
    note?: string;
  }) => request<{ results: SendReportEmailResult[] }>('/api/report-emails/send', { method: 'POST', body: JSON.stringify(body) }),
};

