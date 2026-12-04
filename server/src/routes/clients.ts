import { Router } from 'express';
import { pool } from '../db.js';
import { logAudit } from '../services/audit.js';

const router = Router();

// GET /api/clients - List all clients with settings & counts
router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        c.client_id,
        c.company_name,
        c.legal_name,
        c.ein,
        c.city,
        c.state,
        c.email,
        c.phone,
        c.fiscal_year_start_month,
        c.is_active,
        c.created_at,
        cs.accounting_method,
        cs.currency_code,
        (SELECT COUNT(*)::int FROM client_accounts ca WHERE ca.client_id = c.client_id) AS account_count,
        (SELECT COUNT(*)::int FROM bank_transactions bt WHERE bt.client_id = c.client_id) AS transaction_count
      FROM clients c
      LEFT JOIN client_settings cs ON cs.client_id = c.client_id
      ORDER BY c.company_name ASC
    `);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/clients - Create client + default settings + copy COA template
router.post('/', async (req, res, next) => {
  const {
    company_name,
    legal_name,
    ein,
    email,
    phone,
    accounting_method = 'Cash',
    currency_code = 'USD',
    fiscal_year_start_month = 1,
    seed_coa = true,
  } = req.body;

  if (!company_name || !String(company_name).trim()) {
    return res.status(400).json({ error: 'company_name is required' });
  }

  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const { rows: [created] } = await dbClient.query(
      `INSERT INTO clients (company_name, legal_name, ein, email, phone, fiscal_year_start_month, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       RETURNING *`,
      [
        String(company_name).trim(),
        legal_name ? String(legal_name).trim() : String(company_name).trim(),
        ein || null,
        email || null,
        phone || null,
        Number(fiscal_year_start_month) || 1,
      ]
    );

    await dbClient.query(
      `INSERT INTO client_settings (client_id, accounting_method, currency_code, fiscal_year_start_month)
       VALUES ($1, $2, $3, $4)`,
      [created.client_id, accounting_method, currency_code, Number(fiscal_year_start_month) || 1]
    );

    if (seed_coa) {
      await dbClient.query(
        `INSERT INTO client_accounts (
           client_id, parent_account_id, account_number, account_name,
           account_type, sub_type, account_level, is_active, is_custom
         )
         SELECT $1, NULL, t.account_number, t.account_name,
                t.account_type, t.sub_type, 0, t.is_active, FALSE
         FROM coa_template t
         WHERE t.parent_account_number IS NULL
         ON CONFLICT (client_id, account_number) DO NOTHING`,
        [created.client_id]
      );

      await dbClient.query(
        `INSERT INTO client_accounts (
           client_id, parent_account_id, account_number, account_name,
           account_type, sub_type, account_level, is_active, is_custom
         )
         SELECT $1, p.client_account_id, t.account_number, t.account_name,
                t.account_type, t.sub_type, 1, t.is_active, FALSE
         FROM coa_template t
         JOIN client_accounts p
           ON p.client_id = $1 AND p.account_number = t.parent_account_number
         WHERE t.parent_account_number IS NOT NULL
         ON CONFLICT (client_id, account_number) DO NOTHING`,
        [created.client_id]
      );
    }

    await dbClient.query('COMMIT');
    await logAudit(req, {
      clientId: created.client_id,
      tableName: 'clients',
      recordId: created.client_id,
      action: 'INSERT',
      newValues: { company_name: created.company_name, accounting_method },
    });
    res.status(201).json(created);
  } catch (err) {
    await dbClient.query('ROLLBACK');
    next(err);
  } finally {
    dbClient.release();
  }
});

export default router;

