import type { Request } from 'express';
import { pool } from '../db.js';

export type AuditAction =
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'POST'
  | 'EXPORT'
  | 'IMPORT'
  | 'LOGIN'
  | 'LOGIN_FAILED'
  | 'LOGIN_2FA_SENT'
  | 'LOGOUT'
  | 'PASSWORD_RESET';

export function extractClientIp(req: Request): string | null {
  const xff = req.headers['x-forwarded-for'];
  let raw = '';
  if (typeof xff === 'string' && xff.trim()) {
    raw = xff.split(',')[0].trim();
  } else if (Array.isArray(xff) && xff.length > 0) {
    raw = xff[0].split(',')[0].trim();
  } else {
    raw = req.ip || req.socket?.remoteAddress || '';
  }

  raw = raw.replace(/^::ffff:/, '').trim();
  if (!raw || raw.length > 45) return null;
  // Basic IPv4 / IPv6 sanity check for Postgres INET column
  if (!/^[0-9a-fA-F:.]+$/.test(raw)) return null;
  return raw;
}

export async function logAudit(
  req: Request,
  params: {
    clientId?: number | string | null;
    userId?: number | string | null;
    tableName: string;
    recordId?: number | string | null;
    action: AuditAction;
    oldValues?: Record<string, unknown> | null;
    newValues?: Record<string, unknown> | null;
  }
): Promise<void> {
  try {
    const ip = extractClientIp(req);
    const resolvedUserId =
      params.userId !== undefined
        ? params.userId
          ? Number(params.userId)
          : null
        : req.user?.user_id
        ? Number(req.user.user_id)
        : null;
    const resolvedClientId = params.clientId ? Number(params.clientId) : null;
    const resolvedRecordId = params.recordId ? Number(params.recordId) : null;

    const ua = req.headers['user-agent'];
    const isAuthEvent = ['LOGIN', 'LOGIN_FAILED', 'LOGIN_2FA_SENT', 'LOGOUT', 'PASSWORD_RESET'].includes(
      params.action
    );
    const newVals = isAuthEvent
      ? { ...(params.newValues || {}), user_agent: ua ? String(ua).slice(0, 200) : null }
      : params.newValues || null;

    await pool.query(
      `INSERT INTO audit_log (
         client_id, user_id, table_name, record_id, action,
         old_values, new_values, ip_address
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::inet)`,
      [
        resolvedClientId,
        resolvedUserId,
        params.tableName,
        resolvedRecordId,
        params.action,
        params.oldValues ? JSON.stringify(params.oldValues) : null,
        newVals ? JSON.stringify(newVals) : null,
        ip,
      ]
    );
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}

