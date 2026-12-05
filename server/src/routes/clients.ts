import { Router } from 'express';
import { pool } from '../db.js';
import { logAudit } from '../services/audit.js';
import { requireAdmin } from '../middleware/authorize.js';

const router = Router();

// GET /api/clients - Administrators see all clients; other users see only assigned clients
router.get('/', async (req, res, next) => {
  try {
    const isAdmin = req.user?.role === 'Administrator';
    const userId = req.user?.user_id ? Number(req.user.user_id) : 0;

    const { rows } = isAdmin
      ? await pool.query(`
          SELECT
            c.client_id,
            c.company_name,
            c.legal_name,
            c.cust_id,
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
        `)
      : await pool.query(
          `SELECT
            c.client_id,
            c.company_name,
            c.legal_name,
            c.cust_id,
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
            uca.access_role,
            (SELECT COUNT(*)::int FROM client_accounts ca WHERE ca.client_id = c.client_id) AS account_count,
            (SELECT COUNT(*)::int FROM bank_transactions bt WHERE bt.client_id = c.client_id) AS transaction_count
          FROM clients c
          JOIN user_client_access uca
            ON uca.client_id = c.client_id AND uca.user_id = $1
          LEFT JOIN client_settings cs ON cs.client_id = c.client_id
          WHERE c.is_active = TRUE
          ORDER BY c.company_name ASC`,
          [userId]
        );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/clients - Create client (Administrator only)
router.post('/', requireAdmin, async (req, res, next) => {
  const {
    company_name,
    legal_name,
    cust_id,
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
      `INSERT INTO clients (company_name, legal_name, cust_id, ein, email, phone, fiscal_year_start_month, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING *`,
      [
        String(company_name).trim(),
        legal_name ? String(legal_name).trim() : String(company_name).trim(),
        cust_id ? String(cust_id).trim() : null,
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

// PATCH /api/clients/:id - Update client metadata (e.g. cust_id) - Administrator only
router.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { cust_id, company_name, email } = req.body;
    const hasCustId = Object.prototype.hasOwnProperty.call(req.body, 'cust_id');

    const { rows: [updated] } = await pool.query(
      `UPDATE clients
       SET
         cust_id = CASE WHEN $2::boolean THEN $3 ELSE cust_id END,
         company_name = COALESCE($4, company_name),
         email = COALESCE($5, email),
         updated_at = CURRENT_TIMESTAMP
       WHERE client_id = $1
       RETURNING *`,
      [
        id,
        hasCustId,
        hasCustId && cust_id ? String(cust_id).trim() : null,
        company_name !== undefined ? String(company_name).trim() : null,
        email !== undefined ? String(email).trim() : null,
      ]
    );

    if (!updated) return res.status(404).json({ error: 'Client not found' });

    await logAudit(req, {
      clientId: id,
      tableName: 'clients',
      recordId: id,
      action: 'UPDATE',
      newValues: { cust_id: updated.cust_id, company_name: updated.company_name },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;

