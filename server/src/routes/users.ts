import { Router } from 'express';
import { pool } from '../db.js';
import { hashPassword } from '../middleware/auth.js';
import { logAudit } from '../services/audit.js';

const router = Router();

const VALID_ROLES = new Set(['Administrator', 'Bookkeeper', 'Reviewer', 'Client']);

function defaultAccessRoleForUserRole(role: string): 'Administrator' | 'Bookkeeper' | 'Viewer' {
  if (role === 'Administrator') return 'Administrator';
  if (role === 'Bookkeeper') return 'Bookkeeper';
  return 'Viewer';
}

// GET /api/users - List all users with assigned clients
router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        u.user_id,
        u.full_name,
        u.email,
        u.role,
        u.is_active,
        u.created_at,
        COALESCE(
          JSON_AGG(
            JSON_BUILD_OBJECT(
              'client_id', c.client_id::text,
              'company_name', c.company_name,
              'access_role', uca.access_role
            )
            ORDER BY c.company_name ASC
          ) FILTER (WHERE c.client_id IS NOT NULL),
          '[]'::json
        ) AS clients
      FROM users u
      LEFT JOIN user_client_access uca ON uca.user_id = u.user_id
      LEFT JOIN clients c ON c.client_id = uca.client_id
      GROUP BY u.user_id
      ORDER BY u.role ASC, u.full_name ASC
    `);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/users - Create user + assign company access
router.post('/', async (req, res, next) => {
  const { full_name, email, password, role = 'Client', client_ids = [] } = req.body;

  if (!full_name || !email || !password) {
    return res.status(400).json({ error: 'full_name, email, and password are required' });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (!VALID_ROLES.has(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const passwordHash = hashPassword(String(password));
  const accessRole = defaultAccessRoleForUserRole(role);

  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const { rows: [created] } = await dbClient.query(
      `INSERT INTO users (full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING user_id, full_name, email, role, is_active, created_at`,
      [String(full_name).trim(), normalizedEmail, passwordHash, role]
    );

    if (role !== 'Administrator' && Array.isArray(client_ids)) {
      for (const cid of client_ids) {
        const numCid = Number(cid);
        if (!numCid) continue;
        await dbClient.query(
          `INSERT INTO user_client_access (user_id, client_id, access_role)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, client_id) DO UPDATE SET access_role = EXCLUDED.access_role`,
          [created.user_id, numCid, accessRole]
        );
      }
    }

    await dbClient.query('COMMIT');

    await logAudit(req, {
      tableName: 'users',
      recordId: created.user_id,
      action: 'INSERT',
      newValues: { email: created.email, role: created.role, client_ids },
    });

    res.status(201).json(created);
  } catch (err: unknown) {
    await dbClient.query('ROLLBACK');
    if (typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === '23505') {
      return res.status(409).json({ error: 'A user with that email already exists' });
    }
    next(err);
  } finally {
    dbClient.release();
  }
});

// PATCH /api/users/:id - Update user profile, role, active status, password, and company access
router.patch('/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  const { full_name, role, is_active, password, client_ids } = req.body;

  if (role !== undefined && !VALID_ROLES.has(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  if (password !== undefined && password !== '' && String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  // Prevent admin from locking themselves out
  if (req.user && Number(req.user.user_id) === id) {
    if (is_active === false) {
      return res.status(400).json({ error: 'You cannot deactivate your own account' });
    }
    if (role && role !== 'Administrator') {
      return res.status(400).json({ error: 'You cannot remove your own Administrator role' });
    }
  }

  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const { rows: [existing] } = await dbClient.query(
      'SELECT user_id, full_name, email, role, is_active FROM users WHERE user_id = $1',
      [id]
    );
    if (!existing) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found' });
    }

    const nextRole = role !== undefined ? String(role) : existing.role;
    const nextHash = password && String(password).trim() ? hashPassword(String(password)) : null;

    const { rows: [updated] } = await dbClient.query(
      `UPDATE users
       SET
         full_name = COALESCE($2, full_name),
         role = COALESCE($3, role),
         is_active = COALESCE($4, is_active),
         password_hash = COALESCE($5, password_hash),
         updated_at = CURRENT_TIMESTAMP
       WHERE user_id = $1
       RETURNING user_id, full_name, email, role, is_active, created_at`,
      [
        id,
        full_name !== undefined ? String(full_name).trim() : null,
        role !== undefined ? nextRole : null,
        is_active !== undefined ? Boolean(is_active) : null,
        nextHash,
      ]
    );

    if (Array.isArray(client_ids)) {
      await dbClient.query('DELETE FROM user_client_access WHERE user_id = $1', [id]);
      if (nextRole !== 'Administrator') {
        const accessRole = defaultAccessRoleForUserRole(nextRole);
        for (const cid of client_ids) {
          const numCid = Number(cid);
          if (!numCid) continue;
          await dbClient.query(
            `INSERT INTO user_client_access (user_id, client_id, access_role)
             VALUES ($1, $2, $3)
             ON CONFLICT (user_id, client_id) DO UPDATE SET access_role = EXCLUDED.access_role`,
            [id, numCid, accessRole]
          );
        }
      }
    }

    await dbClient.query('COMMIT');

    await logAudit(req, {
      tableName: 'users',
      recordId: id,
      action: 'UPDATE',
      oldValues: { role: existing.role, is_active: existing.is_active },
      newValues: { role: updated.role, is_active: updated.is_active, client_ids },
    });

    res.json(updated);
  } catch (err) {
    await dbClient.query('ROLLBACK');
    next(err);
  } finally {
    dbClient.release();
  }
});

// DELETE /api/users/:id
router.delete('/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (req.user && Number(req.user.user_id) === id) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }
  try {
    const { rows: [deleted] } = await pool.query(
      'DELETE FROM users WHERE user_id = $1 RETURNING user_id, email, role',
      [id]
    );
    if (!deleted) {
      return res.status(404).json({ error: 'User not found' });
    }
    await logAudit(req, {
      tableName: 'users',
      recordId: id,
      action: 'DELETE',
      oldValues: { email: deleted.email, role: deleted.role },
    });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;

