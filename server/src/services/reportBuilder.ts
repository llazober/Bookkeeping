import { pool } from '../db.js';

export type GroupBy = 'total' | 'month' | 'quarter' | 'week';

export function parseGroupBy(raw: unknown): GroupBy {
  const s = String(raw || 'total').toLowerCase();
  if (s === 'month' || s === 'quarter' || s === 'week') return s;
  return 'total';
}

function formatPeriodLabel(groupBy: GroupBy, periodStartIso: string): string {
  const [yStr, mStr, dStr] = periodStartIso.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (groupBy === 'month') return `${monthNames[month - 1]} ${year}`;
  if (groupBy === 'quarter') return `Q${Math.floor((month - 1) / 3) + 1} ${year}`;
  if (groupBy === 'week') return `Wk ${monthNames[month - 1]} ${String(day).padStart(2, '0')}`;
  return 'Total';
}

function periodSqlExpr(groupBy: GroupBy): string {
  if (groupBy === 'month') return "TO_CHAR(DATE_TRUNC('month', bt.transaction_date), 'YYYY-MM-DD')";
  if (groupBy === 'quarter') return "TO_CHAR(DATE_TRUNC('quarter', bt.transaction_date), 'YYYY-MM-DD')";
  if (groupBy === 'week') return "TO_CHAR(DATE_TRUNC('week', bt.transaction_date), 'YYYY-MM-DD')";
  return "'total'";
}

function escapeCsv(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function fmtMoney(n: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n || 0);
}

export async function buildTrialBalance(clientId: number, from = '', to = '') {
  const params: unknown[] = [clientId];
  const dateConds: string[] = ["bt.status <> 'Void'"];
  if (from) {
    params.push(from);
    dateConds.push(`bt.transaction_date >= $${params.length}`);
  }
  if (to) {
    params.push(to);
    dateConds.push(`bt.transaction_date <= $${params.length}`);
  }

  const { rows: rawRows } = await pool.query(
    `SELECT
      ca.account_number,
      ca.account_name,
      ca.account_type,
      ca.sub_type,
      COUNT(bt.transaction_id)::int AS tx_count,
      COALESCE(SUM(COALESCE(bt.debit, 0)), 0)::numeric(18,2) AS raw_debit,
      COALESCE(SUM(COALESCE(bt.credit, 0)), 0)::numeric(18,2) AS raw_credit
    FROM client_accounts ca
    JOIN bank_transactions bt
      ON bt.client_id = ca.client_id
     AND bt.account = ca.account_number
     AND ${dateConds.join(' AND ')}
    WHERE ca.client_id = $1
    GROUP BY ca.account_number, ca.account_name, ca.account_type, ca.sub_type
    ORDER BY ca.account_number ASC`,
    params
  );

  // Convert single-entry bank register lines into balanced double-entry Trial Balance
  // Non-Cash row: raw_debit (bank inflow) -> DR 1000 Cash, CR Account; raw_credit (bank outflow) -> DR Account, CR 1000 Cash
  // Direct Cash (1000) row: DR/CR 1000 Cash with offsetting Uncategorized Cash Activity line so TB always balances
  let cashDr = 0;
  let cashCr = 0;
  let cashTxCount = 0;
  let cashName = 'Cash';
  let uncatDr = 0;
  let uncatCr = 0;
  let uncatTxCount = 0;

  const tbRows: Array<{
    account_number: string;
    account_name: string;
    account_type: string;
    sub_type: string | null;
    tx_count: number;
    total_debit: string;
    total_credit: string;
    net_balance: string;
  }> = [];

  for (const r of rawRows) {
    const rawDr = Number(r.raw_debit);
    const rawCr = Number(r.raw_credit);
    const cnt = Number(r.tx_count);

    if (r.account_number === '1000') {
      cashName = r.account_name || 'Cash';
      cashDr += rawDr;
      cashCr += rawCr;
      cashTxCount += cnt;
      // Offset directly-coded 1000 Cash lines to Uncategorized Cash Activity
      uncatCr += rawDr;
      uncatDr += rawCr;
      uncatTxCount += cnt;
    } else {
      // Bank inflow (rawDr) = DR Cash, CR Account
      // Bank outflow (rawCr) = DR Account, CR Cash
      const acctDr = rawCr;
      const acctCr = rawDr;
      cashDr += rawDr;
      cashCr += rawCr;
      cashTxCount += cnt;

      tbRows.push({
        account_number: r.account_number,
        account_name: r.account_name,
        account_type: r.account_type,
        sub_type: r.sub_type,
        tx_count: cnt,
        total_debit: acctDr.toFixed(2),
        total_credit: acctCr.toFixed(2),
        net_balance: (acctDr - acctCr).toFixed(2),
      });
    }
  }

  if (cashTxCount > 0) {
    tbRows.push({
      account_number: '1000',
      account_name: cashName,
      account_type: 'Current Asset',
      sub_type: 'Bank Account/Cash',
      tx_count: cashTxCount,
      total_debit: cashDr.toFixed(2),
      total_credit: cashCr.toFixed(2),
      net_balance: (cashDr - cashCr).toFixed(2),
    });
  }

  if (uncatTxCount > 0 && (uncatDr > 0 || uncatCr > 0)) {
    tbRows.push({
      account_number: '9999',
      account_name: 'Uncategorized Cash Activity (Offset)',
      account_type: 'Capital',
      sub_type: null,
      tx_count: uncatTxCount,
      total_debit: uncatDr.toFixed(2),
      total_credit: uncatCr.toFixed(2),
      net_balance: (uncatDr - uncatCr).toFixed(2),
    });
  }

  tbRows.sort((a, b) =>
    a.account_number.localeCompare(b.account_number, undefined, { numeric: true })
  );

  const totals = tbRows.reduce(
    (acc, r) => ({
      total_debit: Number((acc.total_debit + Number(r.total_debit)).toFixed(2)),
      total_credit: Number((acc.total_credit + Number(r.total_credit)).toFixed(2)),
      net_balance: Number((acc.net_balance + Number(r.net_balance)).toFixed(2)),
    }),
    { total_debit: 0, total_credit: 0, net_balance: 0 }
  );

  return { rows: tbRows, totals };
}

export async function buildProfitLoss(clientId: number, from = '', to = '', groupBy: GroupBy = 'total') {
  const pExpr = periodSqlExpr(groupBy);
  const params: unknown[] = [clientId];
  const dateConds: string[] = ["bt.status <> 'Void'"];
  if (from) {
    params.push(from);
    dateConds.push(`bt.transaction_date >= $${params.length}`);
  }
  if (to) {
    params.push(to);
    dateConds.push(`bt.transaction_date <= $${params.length}`);
  }

  const { rows } = await pool.query(
    `SELECT
      ${pExpr} AS period_key,
      ca.account_number,
      ca.account_name,
      ca.account_type,
      ca.sub_type,
      COUNT(bt.transaction_id)::int AS tx_count,
      COALESCE(SUM(COALESCE(bt.debit, 0)), 0)::numeric(18,2) AS total_debit,
      COALESCE(SUM(COALESCE(bt.credit, 0)), 0)::numeric(18,2) AS total_credit,
      CASE
        WHEN ca.account_type = 'Income'
          THEN (COALESCE(SUM(COALESCE(bt.debit, 0)), 0) - COALESCE(SUM(COALESCE(bt.credit, 0)), 0))
        ELSE (COALESCE(SUM(COALESCE(bt.credit, 0)), 0) - COALESCE(SUM(COALESCE(bt.debit, 0)), 0))
      END::numeric(18,2) AS signed_amount
    FROM client_accounts ca
    JOIN bank_transactions bt
      ON bt.client_id = ca.client_id
     AND bt.account = ca.account_number
     AND ${dateConds.join(' AND ')}
    WHERE ca.client_id = $1
      AND ca.account_type IN ('Income', 'Cost of Goods', 'Expense')
    GROUP BY period_key, ca.account_number, ca.account_name, ca.account_type, ca.sub_type
    ORDER BY period_key ASC, ca.account_number ASC`,
    params
  );

  const periodKeysSet = new Set<string>();
  const accountMap = new Map<
    string,
    {
      account_number: string;
      account_name: string;
      account_type: string;
      sub_type: string | null;
      tx_count: number;
      total_debit: number;
      total_credit: number;
      values: Record<string, number>;
      total: number;
    }
  >();

  for (const r of rows) {
    const pKey = String(r.period_key);
    if (groupBy !== 'total') periodKeysSet.add(pKey);

    const amt = Number(r.signed_amount);
    let acc = accountMap.get(r.account_number);
    if (!acc) {
      acc = {
        account_number: r.account_number,
        account_name: r.account_name,
        account_type: r.account_type,
        sub_type: r.sub_type,
        tx_count: 0,
        total_debit: 0,
        total_credit: 0,
        values: {},
        total: 0,
      };
      accountMap.set(r.account_number, acc);
    }
    acc.tx_count += Number(r.tx_count);
    acc.total_debit += Number(r.total_debit);
    acc.total_credit += Number(r.total_credit);
    acc.values[pKey] = (acc.values[pKey] || 0) + amt;
    acc.total += amt;
  }

  const periods =
    groupBy === 'total'
      ? []
      : Array.from(periodKeysSet)
          .sort()
          .map((key) => ({ key, label: formatPeriodLabel(groupBy, key) }));

  const allAccounts = Array.from(accountMap.values()).sort((a, b) =>
    a.account_number.localeCompare(b.account_number, undefined, { numeric: true })
  );

  const income = allAccounts.filter((a) => a.account_type === 'Income');
  const cogs = allAccounts.filter((a) => a.account_type === 'Cost of Goods');
  const expenses = allAccounts.filter((a) => a.account_type === 'Expense');

  const sumTotal = (list: typeof allAccounts) => list.reduce((s, a) => s + a.total, 0);
  const sumByPeriod = (list: typeof allAccounts) => {
    const map: Record<string, number> = {};
    for (const p of periods) {
      map[p.key] = list.reduce((s, a) => s + (a.values[p.key] || 0), 0);
    }
    return map;
  };

  const incomeByPeriod = sumByPeriod(income);
  const cogsByPeriod = sumByPeriod(cogs);
  const expensesByPeriod = sumByPeriod(expenses);
  const grossProfitByPeriod: Record<string, number> = {};
  const netIncomeByPeriod: Record<string, number> = {};
  for (const p of periods) {
    grossProfitByPeriod[p.key] = (incomeByPeriod[p.key] || 0) - (cogsByPeriod[p.key] || 0);
    netIncomeByPeriod[p.key] = grossProfitByPeriod[p.key] - (expensesByPeriod[p.key] || 0);
  }

  const totalIncome = sumTotal(income);
  const totalCogs = sumTotal(cogs);
  const grossProfit = totalIncome - totalCogs;
  const totalExpenses = sumTotal(expenses);
  const netIncome = grossProfit - totalExpenses;

  return {
    groupBy,
    periods,
    sections: { income, cogs, expenses },
    summary: {
      totalIncome,
      totalCogs,
      grossProfit,
      totalExpenses,
      netIncome,
      byPeriod: {
        income: incomeByPeriod,
        cogs: cogsByPeriod,
        grossProfit: grossProfitByPeriod,
        expenses: expensesByPeriod,
        netIncome: netIncomeByPeriod,
      },
    },
  };
}

export async function buildProfitLossDetail(clientId: number, from = '', to = '') {
  const params: unknown[] = [clientId];
  const dateConds: string[] = ["bt.status <> 'Void'"];
  if (from) {
    params.push(from);
    dateConds.push(`bt.transaction_date >= $${params.length}`);
  }
  if (to) {
    params.push(to);
    dateConds.push(`bt.transaction_date <= $${params.length}`);
  }

  const { rows } = await pool.query(
    `SELECT
      bt.transaction_id,
      TO_CHAR(bt.transaction_date, 'YYYY-MM-DD') AS transaction_date,
      bt.transaction_type,
      bt.reference,
      bt.description,
      bt.status,
      ca.account_number,
      ca.account_name,
      ca.account_type,
      COALESCE(bt.debit, 0)::numeric(18,2) AS debit,
      COALESCE(bt.credit, 0)::numeric(18,2) AS credit,
      CASE
        WHEN ca.account_type = 'Income'
          THEN (COALESCE(bt.debit, 0) - COALESCE(bt.credit, 0))
        ELSE (COALESCE(bt.credit, 0) - COALESCE(bt.debit, 0))
      END::numeric(18,2) AS amount
    FROM bank_transactions bt
    JOIN client_accounts ca
      ON ca.client_id = bt.client_id
     AND ca.account_number = bt.account
    WHERE bt.client_id = $1
      AND ${dateConds.join(' AND ')}
      AND ca.account_type IN ('Income', 'Cost of Goods', 'Expense')
    ORDER BY ca.account_number ASC, bt.transaction_date ASC, bt.transaction_id ASC`,
    params
  );

  type DetailAccount = {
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
  };

  const accMap = new Map<string, DetailAccount>();
  for (const r of rows) {
    let acc = accMap.get(r.account_number);
    if (!acc) {
      acc = {
        account_number: r.account_number,
        account_name: r.account_name,
        account_type: r.account_type,
        total: 0,
        transactions: [],
      };
      accMap.set(r.account_number, acc);
    }
    const amt = Number(r.amount);
    acc.total += amt;
    acc.transactions.push({
      transaction_id: r.transaction_id,
      transaction_date: r.transaction_date,
      transaction_type: r.transaction_type,
      reference: r.reference,
      description: r.description,
      status: r.status,
      debit: Number(r.debit),
      credit: Number(r.credit),
      amount: amt,
      running_balance: acc.total,
    });
  }

  const all = Array.from(accMap.values()).sort((a, b) =>
    a.account_number.localeCompare(b.account_number, undefined, { numeric: true })
  );
  const income = all.filter((a) => a.account_type === 'Income');
  const cogs = all.filter((a) => a.account_type === 'Cost of Goods');
  const expenses = all.filter((a) => a.account_type === 'Expense');

  const totalIncome = income.reduce((s, a) => s + a.total, 0);
  const totalCogs = cogs.reduce((s, a) => s + a.total, 0);
  const grossProfit = totalIncome - totalCogs;
  const totalExpenses = expenses.reduce((s, a) => s + a.total, 0);
  const netIncome = grossProfit - totalExpenses;

  return {
    sections: { income, cogs, expenses },
    summary: { totalIncome, totalCogs, grossProfit, totalExpenses, netIncome },
  };
}

export async function buildBalanceSheet(clientId: number, from = '', to = '', groupBy: GroupBy = 'total') {
  const pExpr = periodSqlExpr(groupBy);
  const params: unknown[] = [clientId];
  const dateConds: string[] = ["bt.status <> 'Void'"];
  if (from) {
    params.push(from);
    dateConds.push(`bt.transaction_date >= $${params.length}`);
  }
  if (to) {
    params.push(to);
    dateConds.push(`bt.transaction_date <= $${params.length}`);
  }

  const { rows } = await pool.query(
    `SELECT
      ${pExpr} AS period_key,
      ca.account_number,
      ca.account_name,
      ca.account_type,
      ca.sub_type,
      COALESCE(SUM(COALESCE(bt.debit, 0)), 0)::numeric(18,2) AS total_debit,
      COALESCE(SUM(COALESCE(bt.credit, 0)), 0)::numeric(18,2) AS total_credit
    FROM client_accounts ca
    JOIN bank_transactions bt
      ON bt.client_id = ca.client_id
     AND bt.account = ca.account_number
     AND ${dateConds.join(' AND ')}
    WHERE ca.client_id = $1
    GROUP BY period_key, ca.account_number, ca.account_name, ca.account_type, ca.sub_type
    ORDER BY period_key ASC, ca.account_number ASC`,
    params
  );

  const periodKeysSet = new Set<string>();
  for (const r of rows) {
    if (groupBy !== 'total') periodKeysSet.add(String(r.period_key));
  }

  const periods =
    groupBy === 'total'
      ? []
      : Array.from(periodKeysSet)
          .sort()
          .map((key) => ({ key, label: formatPeriodLabel(groupBy, key) }));

  const assetTypes = new Set(['Current Asset', 'Fixed Asset', 'Other Asset']);
  const equityTypes = new Set(['Capital']);
  const plTypes = new Set(['Income', 'Cost of Goods', 'Expense']);

  type BsAcc = {
    account_number: string;
    account_name: string;
    account_type: string;
    sub_type: string | null;
    periodActivity: Record<string, number>;
    total: number;
  };

  const accMap = new Map<string, BsAcc>();
  const netIncomeActivity: Record<string, number> = {};
  let totalNetIncome = 0;

  const addToBsAccount = (
    account_number: string,
    account_name: string,
    account_type: string,
    sub_type: string | null,
    pKey: string,
    delta: number
  ) => {
    let acc = accMap.get(account_number);
    if (!acc) {
      acc = {
        account_number,
        account_name,
        account_type,
        sub_type,
        periodActivity: {},
        total: 0,
      };
      accMap.set(account_number, acc);
    }
    acc.periodActivity[pKey] = (acc.periodActivity[pKey] || 0) + delta;
    acc.total += delta;
  };

  for (const r of rows) {
    const pKey = String(r.period_key);
    const rawDr = Number(r.total_debit); // bank deposit / inflow
    const rawCr = Number(r.total_credit); // bank withdrawal / outflow

    // Every single-entry bank GJ line affects 1000 Cash by (rawDr - rawCr)
    addToBsAccount('1000', 'Cash', 'Current Asset', 'Bank Account/Cash', pKey, rawDr - rawCr);

    if (r.account_number === '1000') {
      // Directly coded to 1000 Cash -> offset in Equity as Uncategorized Cash Activity
      addToBsAccount(
        '9999',
        'Uncategorized Cash Activity (Offset)',
        'Capital',
        null,
        pKey,
        rawDr - rawCr
      );
      continue;
    }

    if (plTypes.has(r.account_type)) {
      // Income: bank inflow (rawDr) increases Net Income; COGS/Expense: bank outflow (rawCr) reduces Net Income
      const signed = r.account_type === 'Income' ? rawDr - rawCr : -(rawCr - rawDr);
      netIncomeActivity[pKey] = (netIncomeActivity[pKey] || 0) + signed;
      totalNetIncome += signed;
      continue;
    }

    // Double-entry conversion for non-Cash Balance Sheet accounts:
    // rawCr (bank outflow) = DR target account; rawDr (bank inflow) = CR target account
    // Assets (debit-normal): DR - CR = rawCr - rawDr (e.g. buying a vehicle increases Fixed Assets!)
    // Liabilities & Equity (credit-normal): CR - DR = rawDr - rawCr (e.g. paying AP reduces Liabilities!)
    const signed = assetTypes.has(r.account_type) ? rawCr - rawDr : rawDr - rawCr;
    addToBsAccount(r.account_number, r.account_name, r.account_type, r.sub_type, pKey, signed);
  }

  const allBsAccounts = Array.from(accMap.values())
    .sort((a, b) => a.account_number.localeCompare(b.account_number, undefined, { numeric: true }))
    .map((acc) => {
      const cumulative: Record<string, number> = {};
      let running = 0;
      for (const p of periods) {
        running += acc.periodActivity[p.key] || 0;
        cumulative[p.key] = running;
      }
      return {
        account_number: acc.account_number,
        account_name: acc.account_name,
        account_type: acc.account_type,
        sub_type: acc.sub_type,
        values: cumulative,
        total: acc.total,
      };
    });

  const netIncomeByPeriod: Record<string, number> = {};
  let runningNi = 0;
  for (const p of periods) {
    runningNi += netIncomeActivity[p.key] || 0;
    netIncomeByPeriod[p.key] = runningNi;
  }

  const currentAssets = allBsAccounts.filter((a) => a.account_type === 'Current Asset');
  const fixedAssets = allBsAccounts.filter((a) => a.account_type === 'Fixed Asset');
  const otherAssets = allBsAccounts.filter((a) => a.account_type === 'Other Asset');
  const currentLiabilities = allBsAccounts.filter((a) => a.account_type === 'Current Liability');
  const longTermLiabilities = allBsAccounts.filter((a) => a.account_type === 'Long Term Liability');
  const capital = allBsAccounts.filter((a) => equityTypes.has(a.account_type));

  const assetsAll = [...currentAssets, ...fixedAssets, ...otherAssets];
  const liabilitiesAll = [...currentLiabilities, ...longTermLiabilities];

  const sumTotal = (list: typeof allBsAccounts) => list.reduce((s, a) => s + a.total, 0);
  const sumByPeriod = (list: typeof allBsAccounts) => {
    const map: Record<string, number> = {};
    for (const p of periods) {
      map[p.key] = list.reduce((s, a) => s + (a.values[p.key] || 0), 0);
    }
    return map;
  };

  const totalAssets = sumTotal(assetsAll);
  const totalLiabilities = sumTotal(liabilitiesAll);
  const totalCapital = sumTotal(capital);
  const totalEquity = totalCapital + totalNetIncome;
  const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;

  const assetsByPeriod = sumByPeriod(assetsAll);
  const liabilitiesByPeriod = sumByPeriod(liabilitiesAll);
  const capitalByPeriod = sumByPeriod(capital);
  const equityByPeriod: Record<string, number> = {};
  const liabAndEquityByPeriod: Record<string, number> = {};
  for (const p of periods) {
    equityByPeriod[p.key] = (capitalByPeriod[p.key] || 0) + (netIncomeByPeriod[p.key] || 0);
    liabAndEquityByPeriod[p.key] = (liabilitiesByPeriod[p.key] || 0) + equityByPeriod[p.key];
  }

  return {
    groupBy,
    periods,
    sections: {
      currentAssets,
      fixedAssets,
      otherAssets,
      currentLiabilities,
      longTermLiabilities,
      capital,
    },
    netIncomeRow: {
      account_number: '—',
      account_name: 'Net Income (Current Period)',
      account_type: 'Capital',
      sub_type: null,
      values: netIncomeByPeriod,
      total: totalNetIncome,
    },
    summary: {
      totalAssets,
      totalLiabilities,
      totalEquity,
      totalLiabilitiesAndEquity,
      byPeriod: {
        assets: assetsByPeriod,
        liabilities: liabilitiesByPeriod,
        equity: equityByPeriod,
        liabilitiesAndEquity: liabAndEquityByPeriod,
      },
    },
  };
}

// ============================================================
// CSV & HTML FORMATTERS FOR MONTHLY REPORT EMAILS
// ============================================================

export function profitLossToCsv(data: Awaited<ReturnType<typeof buildProfitLoss>>): string {
  const headers = ['Section', 'Account Number', 'Account Name', ...data.periods.map((p) => p.label), 'Total'];
  const all = [
    ...data.sections.income.map((r) => ({ sec: 'Income', r })),
    ...data.sections.cogs.map((r) => ({ sec: 'Cost of Goods', r })),
    ...data.sections.expenses.map((r) => ({ sec: 'Expense', r })),
  ];
  const lines = [
    headers.map(escapeCsv).join(','),
    ...all.map(({ sec, r }) =>
      [
        escapeCsv(sec),
        escapeCsv(r.account_number),
        escapeCsv(r.account_name),
        ...data.periods.map((p) => (r.values[p.key] || 0).toFixed(2)),
        r.total.toFixed(2),
      ].join(',')
    ),
    [
      'Summary',
      '',
      'Net Income',
      ...data.periods.map((p) => (data.summary.byPeriod.netIncome[p.key] || 0).toFixed(2)),
      data.summary.netIncome.toFixed(2),
    ].join(','),
  ];
  return lines.join('\r\n');
}

export function balanceSheetToCsv(data: Awaited<ReturnType<typeof buildBalanceSheet>>): string {
  const headers = ['Section', 'Account Number', 'Account Name', ...data.periods.map((p) => p.label), 'Total'];
  const all = [
    ...data.sections.currentAssets.map((r) => ({ sec: 'Current Assets', r })),
    ...data.sections.fixedAssets.map((r) => ({ sec: 'Fixed Assets', r })),
    ...data.sections.otherAssets.map((r) => ({ sec: 'Other Assets', r })),
    ...data.sections.currentLiabilities.map((r) => ({ sec: 'Current Liabilities', r })),
    ...data.sections.longTermLiabilities.map((r) => ({ sec: 'Long Term Liabilities', r })),
    ...data.sections.capital.map((r) => ({ sec: 'Equity', r })),
    { sec: 'Equity', r: data.netIncomeRow },
  ];
  const lines = [
    headers.map(escapeCsv).join(','),
    ...all.map(({ sec, r }) =>
      [
        escapeCsv(sec),
        escapeCsv(r.account_number),
        escapeCsv(r.account_name),
        ...data.periods.map((p) => (r.values[p.key] || 0).toFixed(2)),
        r.total.toFixed(2),
      ].join(',')
    ),
  ];
  return lines.join('\r\n');
}

export function profitLossDetailToCsv(data: Awaited<ReturnType<typeof buildProfitLossDetail>>): string {
  const lines = ['Section,Account Number,Account Name,Date,Type,Reference,Description,Debit,Credit,Amount,Running Balance'];
  const add = (label: string, accs: typeof data.sections.income) => {
    for (const acc of accs) {
      for (const tx of acc.transactions) {
        lines.push(
          [
            escapeCsv(label),
            escapeCsv(acc.account_number),
            escapeCsv(acc.account_name),
            escapeCsv(tx.transaction_date),
            escapeCsv(tx.transaction_type),
            escapeCsv(tx.reference),
            escapeCsv(tx.description),
            tx.debit.toFixed(2),
            tx.credit.toFixed(2),
            tx.amount.toFixed(2),
            tx.running_balance.toFixed(2),
          ].join(',')
        );
      }
    }
  };
  add('Income', data.sections.income);
  add('Cost of Goods', data.sections.cogs);
  add('Expense', data.sections.expenses);
  return lines.join('\r\n');
}

export function trialBalanceToCsv(data: Awaited<ReturnType<typeof buildTrialBalance>>): string {
  const lines = [
    'Account Number,Account Name,Account Type,Transactions,Total Debit,Total Credit,Net Balance',
    ...data.rows.map((r) =>
      [
        escapeCsv(r.account_number),
        escapeCsv(r.account_name),
        escapeCsv(r.account_type),
        r.tx_count,
        r.total_debit,
        r.total_credit,
        r.net_balance,
      ].join(',')
    ),
  ];
  return lines.join('\r\n');
}

export function buildMonthlyReportHtml(params: {
  companyName: string;
  customNote?: string;
  plRangeLabel: string;
  otherRangeLabel: string;
  groupByLabel: string;
  plData?: Awaited<ReturnType<typeof buildProfitLoss>> | null;
  bsData?: Awaited<ReturnType<typeof buildBalanceSheet>> | null;
  attachedFiles: string[];
}): string {
  const { companyName, customNote, plRangeLabel, otherRangeLabel, groupByLabel, plData, bsData, attachedFiles } = params;

  const kpiCards: string[] = [];
  if (plData) {
    kpiCards.push(
      `<td style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;width:33%;">
         <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Total Income</div>
         <div style="font-size:18px;font-weight:700;color:#0f172a;margin-top:4px;">${fmtMoney(plData.summary.totalIncome)}</div>
       </td>`,
      `<td style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;width:33%;">
         <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Total Expenses &amp; COGS</div>
         <div style="font-size:18px;font-weight:700;color:#0f172a;margin-top:4px;">${fmtMoney(plData.summary.totalCogs + plData.summary.totalExpenses)}</div>
       </td>`,
      `<td style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;width:33%;">
         <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Net Income</div>
         <div style="font-size:18px;font-weight:700;color:${plData.summary.netIncome >= 0 ? '#047857' : '#be123c'};margin-top:4px;">${fmtMoney(plData.summary.netIncome)}</div>
       </td>`
    );
  }

  let bsSummaryBlock = '';
  if (bsData) {
    bsSummaryBlock = `
      <h3 style="margin:24px 0 8px;font-size:14px;color:#0f172a;">Balance Sheet Summary (${plRangeLabel})</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <tr style="border-bottom:1px solid #e2e8f0;">
          <td style="padding:8px 0;color:#334155;">Total Assets</td>
          <td style="padding:8px 0;text-align:right;font-weight:600;color:#0f172a;">${fmtMoney(bsData.summary.totalAssets)}</td>
        </tr>
        <tr style="border-bottom:1px solid #e2e8f0;">
          <td style="padding:8px 0;color:#334155;">Total Liabilities</td>
          <td style="padding:8px 0;text-align:right;font-weight:600;color:#0f172a;">${fmtMoney(bsData.summary.totalLiabilities)}</td>
        </tr>
        <tr style="border-bottom:1px solid #e2e8f0;">
          <td style="padding:8px 0;color:#334155;">Total Equity</td>
          <td style="padding:8px 0;text-align:right;font-weight:600;color:#0f172a;">${fmtMoney(bsData.summary.totalEquity)}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;font-weight:700;color:#0f172a;">Total Liabilities &amp; Equity</td>
          <td style="padding:8px 0;text-align:right;font-weight:700;color:#0f172a;">${fmtMoney(bsData.summary.totalLiabilitiesAndEquity)}</td>
        </tr>
      </table>
    `;
  }

  const attachmentsList = attachedFiles
    .map((f) => `<li style="margin:4px 0;color:#334155;font-size:13px;">${f}</li>`)
    .join('');

  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:640px;margin:0 auto;padding:24px;color:#1e293b;">
      <div style="margin-bottom:20px;border-bottom:1px solid #e2e8f0;padding-bottom:14px;">
        <span style="display:inline-block;background:#2563eb;color:#ffffff;font-weight:700;padding:6px 10px;border-radius:8px;font-size:13px;">VRT</span>
        <span style="margin-left:8px;font-weight:600;font-size:16px;color:#0f172a;">VRT Services Bookkeeping</span>
      </div>

      <h2 style="margin:0 0 6px;font-size:19px;color:#0f172a;">Monthly Financial Reports — ${companyName}</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#64748b;">
        P&amp;L / Balance Sheet Period: <strong>${plRangeLabel}</strong> (${groupByLabel})<br/>
        Detail / Trial Balance Period: <strong>${otherRangeLabel}</strong>
      </p>

      ${customNote ? `<p style="margin:0 0 18px;padding:12px 14px;background:#eff6ff;border-left:3px solid #2563eb;font-size:13px;color:#1e3a8a;border-radius:4px;">${customNote.replace(/\n/g, '<br/>')}</p>` : ''}

      ${kpiCards.length > 0 ? `<table style="width:100%;border-spacing:8px 0;margin:0 -8px 16px;"><tr>${kpiCards.join('')}</tr></table>` : ''}

      ${bsSummaryBlock}

      <div style="margin-top:22px;padding:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
        <div style="font-size:12px;font-weight:600;color:#475569;text-transform:uppercase;margin-bottom:6px;">Attached PDF Reports (${attachedFiles.length})</div>
        <ul style="margin:0;padding-left:18px;">${attachmentsList}</ul>
      </div>

      <p style="margin-top:22px;font-size:11px;color:#94a3b8;">
        Sent by VRT Services Bookkeeping. Please reply to your bookkeeper if you have any questions about these statements.
      </p>
    </div>
  `;
}

