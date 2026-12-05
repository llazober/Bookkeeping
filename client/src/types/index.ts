export interface AuthUser {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
}

export interface Client {
  client_id: string;
  company_name: string;
  legal_name: string | null;
  cust_id?: string | null;
  ein: string | null;
  city: string | null;
  state: string | null;
  email: string | null;
  phone: string | null;
  fiscal_year_start_month: number;
  is_active: boolean;
  accounting_method: string | null;
  currency_code: string | null;
  account_count: number;
  transaction_count: number;
}

export interface ClientAccount {
  client_account_id: string;
  client_id: string;
  parent_account_id: string | null;
  parent_account_number: string | null;
  parent_account_name: string | null;
  account_number: string;
  account_name: string;
  account_type: string;
  sub_type: string | null;
  account_level: number;
  is_active: boolean;
  is_custom: boolean;
  transaction_count: number;
  total_debit: string;
  total_credit: string;
  net_balance: string;
}

export interface BankTransaction {
  transaction_id: string;
  client_id: string;
  transaction_type: 'GJ';
  transaction_date: string;
  entity_code: string | null;
  account: string;
  raw_account?: string | null;
  account_name: string | null;
  account_type: string | null;
  debit: string | null;
  credit: string | null;
  description: string | null;
  raw_description?: string | null;
  auto_corrected?: boolean;
  reference: string | null;
  import_batch_id: string | null;
  status: 'Pending' | 'Approved' | 'Posted' | 'Void';
  created_at: string;
}

export interface DashboardData {
  kpis: {
    total_transactions: number;
    pending_count: number;
    approved_count: number;
    posted_count: number;
    total_debits: string;
    total_credits: string;
    active_accounts: number;
  };
  daily: Array<{ date: string; debits: string; credits: string }>;
  topExpenses: Array<{
    account: string;
    account_name: string;
    account_type: string;
    tx_count: number;
    net_outflow: string;
  }>;
  byType: Array<{
    account_type: string;
    tx_count: number;
    total_debit: string;
    total_credit: string;
  }>;
  recentTransactions: BankTransaction[];
}

export interface TrialBalanceRow {
  account_number: string;
  account_name: string;
  account_type: string;
  sub_type: string | null;
  tx_count: number;
  total_debit: string;
  total_credit: string;
  net_balance: string;
}

export type ReportGroupBy = 'total' | 'month' | 'quarter' | 'week';

export interface ReportPeriod {
  key: string;
  label: string;
}

export interface PeriodAccountRow {
  account_number: string;
  account_name: string;
  account_type: string;
  sub_type: string | null;
  tx_count?: number;
  total_debit?: number;
  total_credit?: number;
  values: Record<string, number>;
  total: number;
}

export interface ProfitLossResponse {
  groupBy: ReportGroupBy;
  periods: ReportPeriod[];
  sections: {
    income: PeriodAccountRow[];
    cogs: PeriodAccountRow[];
    expenses: PeriodAccountRow[];
  };
  summary: {
    totalIncome: number;
    totalCogs: number;
    grossProfit: number;
    totalExpenses: number;
    netIncome: number;
    byPeriod: {
      income: Record<string, number>;
      cogs: Record<string, number>;
      grossProfit: Record<string, number>;
      expenses: Record<string, number>;
      netIncome: Record<string, number>;
    };
  };
}

export interface ProfitLossDetailAccount {
  account_number: string;
  account_name: string;
  account_type: string;
  total: number;
  transactions: Array<{
    transaction_id: string;
    transaction_date: string;
    transaction_type: string;
    reference: string | null;
    description: string | null;
    status: string;
    debit: number;
    credit: number;
    amount: number;
    running_balance: number;
  }>;
}

export interface ProfitLossDetailResponse {
  sections: {
    income: ProfitLossDetailAccount[];
    cogs: ProfitLossDetailAccount[];
    expenses: ProfitLossDetailAccount[];
  };
  summary: {
    totalIncome: number;
    totalCogs: number;
    grossProfit: number;
    totalExpenses: number;
    netIncome: number;
  };
}

export interface BalanceSheetResponse {
  groupBy: ReportGroupBy;
  periods: ReportPeriod[];
  sections: {
    currentAssets: PeriodAccountRow[];
    fixedAssets: PeriodAccountRow[];
    otherAssets: PeriodAccountRow[];
    currentLiabilities: PeriodAccountRow[];
    longTermLiabilities: PeriodAccountRow[];
    capital: PeriodAccountRow[];
  };
  netIncomeRow: PeriodAccountRow;
  summary: {
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    totalLiabilitiesAndEquity: number;
    byPeriod: {
      assets: Record<string, number>;
      liabilities: Record<string, number>;
      equity: Record<string, number>;
      liabilitiesAndEquity: Record<string, number>;
    };
  };
}

export interface DescriptionCorrection {
  correction_id: string;
  client_id: string;
  raw_pattern: string;
  corrected_description: string;
  corrected_account: string | null;
  corrected_account_name?: string | null;
  match_source: 'manual' | 'fuzzy' | 'ai';
  confidence: string;
  times_applied: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CsvPreviewResponse {
  preview: true;
  file_name: string;
  total_rows: number;
  auto_fixes: Array<{
    rowIndex: number;
    date: string;
    account: string;
    corrected_account: string | null;
    raw_description: string;
    corrected_description: string;
    match_type: 'exact' | 'fuzzy_auto';
    similarity: number;
  }>;
  suggestions: Array<{
    rowIndex: number;
    date: string;
    account: string;
    suggested_account: string | null;
    raw_description: string;
    suggested_description: string;
    similarity: number;
  }>;
}

export interface AuditLogEntry {
  audit_log_id: string;
  client_id: string | null;
  client_name: string | null;
  user_id: string | null;
  user_name: string | null;
  user_email: string | null;
  table_name: string;
  record_id: string | null;
  action: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

export interface AuditLogResponse {
  rows: AuditLogEntry[];
  summary: {
    total_events: number;
    successful_logins: number;
    failed_logins: number;
    unique_ips: number;
  };
}

export interface ManagedUser {
  user_id: string;
  full_name: string;
  email: string;
  role: 'Administrator' | 'Bookkeeper' | 'Reviewer' | 'Client';
  is_active: boolean;
  created_at: string;
  clients: Array<{
    client_id: string;
    company_name: string;
    access_role: string;
  }>;
}

export interface ClientReportEmailSetting {
  client_id: string;
  company_name: string;
  client_email: string | null;
  is_enabled: boolean;
  recipient_emails: string;
  include_pl: boolean;
  include_bs: boolean;
  include_pl_detail: boolean;
  include_tb: boolean;
  group_by: ReportGroupBy;
  last_sent_at: string | null;
}

export interface SendReportEmailResult {
  client_id: string;
  company_name: string;
  recipients: string[];
  status: 'sent' | 'error';
  attachments: string[];
  error?: string;
}

export type PageKey =
  | 'dashboard'
  | 'accounts'
  | 'transactions'
  | 'corrections'
  | 'reports'
  | 'upload'
  | 'email-reports'
  | 'users'
  | 'audit';

