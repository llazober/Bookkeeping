import type { Request, Response, NextFunction } from 'express';
import { pool } from '../db.js';

const ACCESS_RANK: Record<string, number> = {
  Viewer: 1,
  Bookkeeper: 2,
  Administrator: 3,
};

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'Administrator') {
    return res.status(403).json({ error: 'Administrator access required' });
  }
  next();
}

export function requireNonClient(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.role === 'Client' || req.user.role === 'Reviewer') {
    return res.status(403).json({ error: 'Your account only has access to Dashboard and Financial Reports' });
  }
  next();
}

export function requireClientAccess(minLevel: 'Viewer' | 'Bookkeeper' = 'Viewer') {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (req.user.role === 'Administrator') {
        return next();
      }

      const rawClientId =
        req.query.clientId ??
        req.body?.client_id ??
        req.body?.clientId ??
        req.params?.clientId;

      if (!rawClientId) {
        return next();
      }

      const clientId = Number(rawClientId);
      if (!clientId) {
        return res.status(400).json({ error: 'Invalid clientId' });
      }

      const { rows } = await pool.query(
        `SELECT access_role
         FROM user_client_access
         WHERE user_id = $1 AND client_id = $2
         LIMIT 1`,
        [Number(req.user.user_id), clientId]
      );

      if (rows.length === 0) {
        return res.status(403).json({ error: 'You do not have access to this client' });
      }

      const userRank = ACCESS_RANK[rows[0].access_role] || 0;
      const requiredRank = ACCESS_RANK[minLevel] || 1;
      if (userRank < requiredRank) {
        return res.status(403).json({ error: 'Insufficient permissions for this action' });
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

