import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

type GroupBy = 'total' | 'month' | 'quarter' | 'week';

function parseGroupBy(raw: unknown): GroupBy {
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
  if (groupBy === 'month') {
    return `${monthNames[month - 1]} ${year}`;
  }
  if (groupBy === 'quarter') {
    const q = Math.floor((month - 1) / 3) + 1;
    return `Q${q} ${year}`;
  }
  if (groupBy === 'week') {
    return `Wk ${monthNames[month - 1]} ${String(day).padStart(2, '0')}`;
  }
  return 'Total';
}

function periodSqlExpr(groupBy: GroupBy): string {
  if (groupBy === 'month') return "TO_CHAR(DATE_TRUNC('month', bt.transaction_date), 'YYYY-MM-DD')";
  if (groupBy === 'quarter') return "TO_CHAR(DATE_TRUNC('quarter', bt.transaction_date), 'YYYY-MM-DD')";
  if (groupBy === 'week') return "TO_CHAR(DATE_TRUNC('week', bt.transaction_date), 'YYYY-MM-DD')";
  return "'total'";
}

// ============================================================
// 1. TRIAL BALANCE
// GET /api/reports/trial-balance?clientId=1&from=&to=
// ============================================================
router.get('/trial-balance', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }

    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';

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
        ca.account_number,
        ca.account_name,
        ca.account_type,
        ca.sub_type,
        COUNT(bt.transaction_id)::int AS tx_count,
        COALESCE(SUM(COALESCE(bt.debit, 0)), 0)::numeric(18,2) AS total_debit,
        COALESCE(SUM(COALESCE(bt.credit, 0)), 0)::numeric(18,2) AS total_credit,
        (COALESCE(SUM(COALESCE(bt.debit, 0)), 0) - COALESCE(SUM(COALESCE(bt.credit, 0)), 0))::numeric(18,2) AS net_balance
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

    const totals = rows.reduce(
      (acc, r) => ({
        total_debit: acc.total_debit + Number(r.total_debit),
        total_credit: acc.total_credit + Number(r.total_credit),
        net_balance: acc.net_balance + Number(r.net_balance),
      }),
      { total_debit: 0, total_credit: 0, net_balance: 0 }
    );

    res.json({ rows, totals });
  } catch (err) {
    next(err);
  }
});

// ============================================================
// 2. PROFIT & LOSS (supports groupBy=total|month|quarter|week)
// GET /api/reports/profit-loss?clientId=1&from=&to=&groupBy=total
// ============================================================
router.get('/profit-loss', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }

    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    const groupBy = parseGroupBy(req.query.groupBy);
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
        (COALESCE(SUM(COALESCE(bt.credit, 0)), 0) - COALESCE(SUM(COALESCE(bt.debit, 0)), 0))::numeric(18,2) AS credit_minus_debit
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

      const amt = Number(r.credit_minus_debit);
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

    res.json({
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
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================
// 3. PROFIT & LOSS DETAIL
// GET /api/reports/profit-loss-detail?clientId=1&from=&to=
// ============================================================
router.get('/profit-loss-detail', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }

    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';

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
        (COALESCE(bt.credit, 0) - COALESCE(bt.debit, 0))::numeric(18,2) AS amount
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

    res.json({
      sections: { income, cogs, expenses },
      summary: { totalIncome, totalCogs, grossProfit, totalExpenses, netIncome },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================
// 4. BALANCE SHEET (supports groupBy=total|month|quarter|week)
// GET /api/reports/balance-sheet?clientId=1&from=&to=&groupBy=total
// ============================================================
router.get('/balance-sheet', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }

    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    const groupBy = parseGroupBy(req.query.groupBy);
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
    const liabilityTypes = new Set(['Current Liability', 'Long Term Liability']);
    const equityTypes = new Set(['Capital']);
    const plTypes = new Set(['Income', 'Cost of Goods', 'Expense']);

    type BsAccount = {
      account_number: string;
      account_name: string;
      account_type: string;
      sub_type: string | null;
      periodActivity: Record<string, number>;
      values: Record<string, number>;
      total: number;
    };

    const accMap = new Map<string, BsAccount>();
    const netIncomeActivity: Record<string, number> = {};
    let totalNetIncome = 0;

    for (const r of rows) {
      const pKey = String(r.period_key);
      const debit = Number(r.total_debit);
      const credit = Number(r.total_credit);

      if (plTypes.has(r.account_type)) {
        // Compute Net Income contribution for Equity section
        const amt = credit - debit;
        const signed = r.account_type === 'Income' ? amt : -amt;
        netIncomeActivity[pKey] = (netIncomeActivity[pKey] || 0) + signed;
        totalNetIncome += signed;
        continue;
      }

      // Assets are Debit-normal (debit - credit); Liabilities & Equity are Credit-normal (credit - debit)
      const signed = assetTypes.has(r.account_type) ? debit - credit : credit - debit;

      let acc = accMap.get(r.account_number);
      if (!acc) {
        acc = {
          account_number: r.account_number,
          account_name: r.account_name,
          account_type: r.account_type,
          sub_type: r.sub_type,
          periodActivity: {},
          values: {},
          total: 0,
        };
        accMap.set(r.account_number, acc);
      }
      acc.periodActivity[pKey] = (acc.periodActivity[pKey] || 0) + signed;
      acc.total += signed;
    }

    // For Balance Sheet multi-period columns, compute cumulative running balance as of each period end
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

    // Cumulative Net Income per period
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

    res.json({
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
    });
  } catch (err) {
    next(err);
  }
});

export default router;
