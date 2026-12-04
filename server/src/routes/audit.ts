import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

// GET /api/audit?scope=all|auth|client&clientId=&action=&search=&from=&to=&limit=200
router.get('/', async (req, res, next) => {
  try {
    const scope = String(req.query.scope || 'all').toLowerCase();
    const clientId = req.query.clientId ? Number(req.query.clientId) : null;
    const action = req.query.action ? String(req.query.action).trim() : '';
    const search = req.query.search ? String(req.query.search).trim() : '';
    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    const limit = Math.min(Number(req.query.limit || 200), 1000);

    const params: unknown[] = [];
    const conds: string[] = [];

    if (scope === 'auth') {
      conds.push("al.action IN ('LOGIN', 'LOGIN_FAILED', 'LOGIN_2FA_SENT', 'LOGOUT', 'PASSWORD_RESET')");
    } else if (scope === 'client' && clientId) {
      params.push(clientId);
      conds.push(`al.client_id = $${params.length}`);
    }

    if (action) {
      params.push(action);
      conds.push(`al.action = $${params.length}`);
    }

    if (from) {
      params.push(from);
      conds.push(`al.created_at >= $${params.length}::date`);
    }
    if (to) {
      params.push(to);
      conds.push(`al.created_at < ($${params.length}::date + INTERVAL '1 day')`);
    }

    if (search) {
      params.push(`%${search}%`);
      const p = `$${params.length}`;
      conds.push(
        `(COALESCE(u.email, '') ILIKE ${p} OR COALESCE(u.full_name, '') ILIKE ${p} OR COALESCE(c.company_name, '') ILIKE ${p} OR al.table_name ILIKE ${p} OR COALESCE(HOST(al.ip_address), '') ILIKE ${p} OR COALESCE(al.new_values::text, '') ILIKE ${p})`
      );
    }

    const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';

    const summaryRes = await pool.query(
      `SELECT
        COUNT(*)::int AS total_events,
        COUNT(*) FILTER (WHERE al.action = 'LOGIN')::int AS successful_logins,
        COUNT(*) FILTER (WHERE al.action = 'LOGIN_FAILED')::int AS failed_logins,
        COUNT(DISTINCT al.ip_address)::int AS unique_ips
      FROM audit_log al
      LEFT JOIN users u ON u.user_id = al.user_id
      LEFT JOIN clients c ON c.client_id = al.client_id
      ${whereClause}`,
      params
    );

    const listParams = [...params, limit];
    const { rows } = await pool.query(
      `SELECT
        al.audit_log_id,
        al.client_id,
        c.company_name AS client_name,
        al.user_id,
        u.full_name AS user_name,
        u.email AS user_email,
        al.table_name,
        al.record_id,
        al.action,
        al.old_values,
        al.new_values,
        HOST(al.ip_address) AS ip_address,
        al.created_at
      FROM audit_log al
      LEFT JOIN users u ON u.user_id = al.user_id
      LEFT JOIN clients c ON c.client_id = al.client_id
      ${whereClause}
      ORDER BY al.created_at DESC, al.audit_log_id DESC
      LIMIT $${listParams.length}`,
      listParams
    );

    res.json({
      rows,
      summary: summaryRes.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

export default router;

