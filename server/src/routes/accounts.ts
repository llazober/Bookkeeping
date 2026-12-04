import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

// GET /api/accounts?clientId=1&search=&type=&activeOnly=true
router.get('/', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }

    const search = req.query.search ? String(req.query.search).trim() : '';
    const type = req.query.type ? String(req.query.type).trim() : '';
    const activeOnly = req.query.activeOnly === 'true';

    const params: unknown[] = [clientId];
    const conditions: string[] = ['ca.client_id = $1'];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(ca.account_number ILIKE $${params.length} OR ca.account_name ILIKE $${params.length} OR COALESCE(ca.sub_type, '') ILIKE $${params.length})`);
    }
    if (type) {
      params.push(type);
      conditions.push(`ca.account_type = $${params.length}`);
    }
    if (activeOnly) {
      conditions.push('ca.is_active = TRUE');
    }

    const { rows } = await pool.query(
      `SELECT
        ca.client_account_id,
        ca.client_id,
        ca.parent_account_id,
        p.account_number AS parent_account_number,
        p.account_name AS parent_account_name,
        ca.account_number,
        ca.account_name,
        ca.account_type,
        ca.sub_type,
        ca.account_level,
        ca.is_active,
        ca.is_custom,
        ca.created_at,
        COALESCE(tx.tx_count, 0)::int AS transaction_count,
        COALESCE(tx.total_debit, 0)::numeric(18,2) AS total_debit,
        COALESCE(tx.total_credit, 0)::numeric(18,2) AS total_credit,
        (COALESCE(tx.total_debit, 0) - COALESCE(tx.total_credit, 0))::numeric(18,2) AS net_balance
      FROM client_accounts ca
      LEFT JOIN client_accounts p
        ON p.client_id = ca.client_id AND p.client_account_id = ca.parent_account_id
      LEFT JOIN (
        SELECT
          account,
          COUNT(*) AS tx_count,
          SUM(COALESCE(debit, 0)) AS total_debit,
          SUM(COALESCE(credit, 0)) AS total_credit
        FROM bank_transactions
        WHERE client_id = $1 AND status <> 'Void'
        GROUP BY account
      ) tx ON tx.account = ca.account_number
      WHERE ${conditions.join(' AND ')}
      ORDER BY ca.account_number ASC`,
      params
    );

    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/accounts - Create a custom account for a client
router.post('/', async (req, res, next) => {
  try {
    const {
      client_id,
      parent_account_id = null,
      account_number,
      account_name,
      account_type,
      sub_type = null,
      is_active = true,
    } = req.body;

    if (!client_id || !account_number || !account_name || !account_type) {
      return res.status(400).json({ error: 'client_id, account_number, account_name, and account_type are required' });
    }

    let accountLevel = 0;
    const parentId = parent_account_id ? Number(parent_account_id) : null;

    if (parentId) {
      const { rows: [parent] } = await pool.query(
        'SELECT account_level FROM client_accounts WHERE client_id = $1 AND client_account_id = $2',
        [Number(client_id), parentId]
      );
      if (!parent) {
        return res.status(400).json({ error: 'Selected parent account not found for this client' });
      }
      accountLevel = Number(parent.account_level) + 1;
    }

    const { rows: [created] } = await pool.query(
      `INSERT INTO client_accounts (
         client_id, parent_account_id, account_number, account_name,
         account_type, sub_type, account_level, is_active, is_custom
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)
       RETURNING *`,
      [
        Number(client_id),
        parentId,
        String(account_number).trim(),
        String(account_name).trim(),
        String(account_type).trim(),
        sub_type ? String(sub_type).trim() : null,
        accountLevel,
        Boolean(is_active),
      ]
    );

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/accounts/:id - Update account name, type, sub_type, active status
router.patch('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { account_name, account_type, sub_type, is_active } = req.body;

    const { rows: [updated] } = await pool.query(
      `UPDATE client_accounts
       SET
         account_name = COALESCE($2, account_name),
         account_type = COALESCE($3, account_type),
         sub_type = $4,
         is_active = COALESCE($5, is_active),
         updated_at = CURRENT_TIMESTAMP
       WHERE client_account_id = $1
       RETURNING *`,
      [
        id,
        account_name !== undefined ? String(account_name).trim() : null,
        account_type !== undefined ? String(account_type).trim() : null,
        sub_type !== undefined ? (sub_type ? String(sub_type).trim() : null) : null,
        is_active !== undefined ? Boolean(is_active) : null,
      ]
    );

    if (!updated) {
      return res.status(404).json({ error: 'Account not found' });
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;

