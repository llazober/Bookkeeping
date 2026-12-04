import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

// GET /api/dashboard?clientId=1
router.get('/', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }

    const [kpisRes, dailyRes, topExpensesRes, byTypeRes, recentRes] = await Promise.all([
      pool.query(
        `SELECT
          COUNT(*)::int AS total_transactions,
          COUNT(*) FILTER (WHERE status = 'Pending')::int AS pending_count,
          COUNT(*) FILTER (WHERE status = 'Approved')::int AS approved_count,
          COUNT(*) FILTER (WHERE status = 'Posted')::int AS posted_count,
          COALESCE(SUM(CASE WHEN status <> 'Void' THEN COALESCE(debit, 0) ELSE 0 END), 0)::numeric(18,2) AS total_debits,
          COALESCE(SUM(CASE WHEN status <> 'Void' THEN COALESCE(credit, 0) ELSE 0 END), 0)::numeric(18,2) AS total_credits,
          (SELECT COUNT(*)::int FROM client_accounts WHERE client_id = $1 AND is_active = TRUE) AS active_accounts
        FROM bank_transactions
        WHERE client_id = $1`,
        [clientId]
      ),
      pool.query(
        `SELECT
          TO_CHAR(transaction_date, 'YYYY-MM-DD') AS date,
          COALESCE(SUM(COALESCE(debit, 0)), 0)::numeric(18,2) AS debits,
          COALESCE(SUM(COALESCE(credit, 0)), 0)::numeric(18,2) AS credits
        FROM bank_transactions
        WHERE client_id = $1 AND status <> 'Void'
        GROUP BY transaction_date
        ORDER BY transaction_date ASC`,
        [clientId]
      ),
      pool.query(
        `SELECT
          bt.account,
          ca.account_name,
          ca.account_type,
          COUNT(*)::int AS tx_count,
          COALESCE(SUM(COALESCE(bt.credit, 0) - COALESCE(bt.debit, 0)), 0)::numeric(18,2) AS net_outflow
        FROM bank_transactions bt
        JOIN client_accounts ca
          ON ca.client_id = bt.client_id AND ca.account_number = bt.account
        WHERE bt.client_id = $1
          AND bt.status <> 'Void'
          AND ca.account_type IN ('Expense', 'Cost of Goods')
        GROUP BY bt.account, ca.account_name, ca.account_type
        ORDER BY ABS(SUM(COALESCE(bt.credit, 0) - COALESCE(bt.debit, 0))) DESC
        LIMIT 8`,
        [clientId]
      ),
      pool.query(
        `SELECT
          ca.account_type,
          COUNT(*)::int AS tx_count,
          COALESCE(SUM(COALESCE(bt.debit, 0)), 0)::numeric(18,2) AS total_debit,
          COALESCE(SUM(COALESCE(bt.credit, 0)), 0)::numeric(18,2) AS total_credit
        FROM bank_transactions bt
        JOIN client_accounts ca
          ON ca.client_id = bt.client_id AND ca.account_number = bt.account
        WHERE bt.client_id = $1 AND bt.status <> 'Void'
        GROUP BY ca.account_type
        ORDER BY ca.account_type ASC`,
        [clientId]
      ),
      pool.query(
        `SELECT
          bt.transaction_id,
          TO_CHAR(bt.transaction_date, 'YYYY-MM-DD') AS transaction_date,
          bt.account,
          ca.account_name,
          bt.debit,
          bt.credit,
          bt.description,
          bt.reference,
          bt.status
        FROM bank_transactions bt
        LEFT JOIN client_accounts ca
          ON ca.client_id = bt.client_id AND ca.account_number = bt.account
        WHERE bt.client_id = $1
        ORDER BY bt.transaction_date DESC, bt.transaction_id DESC
        LIMIT 8`,
        [clientId]
      ),
    ]);

    res.json({
      kpis: kpisRes.rows[0],
      daily: dailyRes.rows,
      topExpenses: topExpensesRes.rows,
      byType: byTypeRes.rows,
      recentTransactions: recentRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

export default router;

