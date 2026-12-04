import crypto from 'crypto';
import { Router } from 'express';
import { pool } from '../db.js';
import {
  hashPassword,
  requireAuth,
  signAuthToken,
  verifyPassword,
} from '../middleware/auth.js';
import { sendVerificationEmail } from '../services/email.js';
import { logAudit } from '../services/audit.js';

const router = Router();

const CHALLENGE_SECRET = process.env.JWT_SECRET || 'datalazo-local-dev-secret-change-in-prod';
const MAX_CODE_ATTEMPTS = 5;

function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function hashCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim()).digest('hex');
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function signChallengeToken(userId: string, email: string): string {
  const payload = { user_id: userId, email, exp: Date.now() + 10 * 60 * 1000 };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', CHALLENGE_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyChallengeToken(token: string): { user_id: string; email: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', CHALLENGE_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      user_id: string;
      email: string;
      exp: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return { user_id: parsed.user_id, email: parsed.email };
  } catch {
    return null;
  }
}

async function issueCode(
  userId: string,
  email: string,
  fullName: string,
  purpose: 'login_2fa' | 'password_reset',
  expiresMinutes: number
) {
  const code = generateSixDigitCode();
  const codeHash = hashCode(code);

  // Invalidate any previous unused codes for this user & purpose
  await pool.query(
    `UPDATE auth_verification_codes
     SET used_at = CURRENT_TIMESTAMP
     WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
    [Number(userId), purpose]
  );

  await pool.query(
    `INSERT INTO auth_verification_codes (user_id, purpose, code_hash, expires_at)
     VALUES ($1, $2, $3, CURRENT_TIMESTAMP + ($4 || ' minutes')::interval)`,
    [Number(userId), purpose, codeHash, String(expiresMinutes)]
  );

  await sendVerificationEmail({
    to: email,
    fullName,
    code,
    purpose,
    expiresMinutes,
  });
}

// POST /api/auth/login -> Step 1: verify password & email 6-digit 2FA code
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const { rows } = await pool.query(
      `SELECT user_id, full_name, email, password_hash, role, is_active
       FROM users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [normalizedEmail]
    );

    if (rows.length === 0) {
      await logAudit(req, {
        tableName: 'users',
        action: 'LOGIN_FAILED',
        newValues: { email: normalizedEmail, reason: 'user_not_found' },
      });
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = rows[0];
    if (!user.is_active) {
      await logAudit(req, {
        userId: user.user_id,
        tableName: 'users',
        recordId: user.user_id,
        action: 'LOGIN_FAILED',
        newValues: { email: user.email, reason: 'account_inactive' },
      });
      return res.status(403).json({ error: 'Account is inactive' });
    }

    const valid = verifyPassword(String(password), user.password_hash);
    if (!valid) {
      await logAudit(req, {
        userId: user.user_id,
        tableName: 'users',
        recordId: user.user_id,
        action: 'LOGIN_FAILED',
        newValues: { email: user.email, reason: 'invalid_password' },
      });
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    await issueCode(String(user.user_id), user.email, user.full_name, 'login_2fa', 10);

    await logAudit(req, {
      userId: user.user_id,
      tableName: 'users',
      recordId: user.user_id,
      action: 'LOGIN_2FA_SENT',
      newValues: { email: user.email },
    });

    const challengeToken = signChallengeToken(String(user.user_id), user.email);
    res.json({
      requires_2fa: true,
      challenge_token: challengeToken,
      masked_email: maskEmail(user.email),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-2fa -> Step 2: verify 6-digit code & issue session token
router.post('/verify-2fa', async (req, res, next) => {
  try {
    const { challenge_token, code } = req.body;
    if (!challenge_token || !code) {
      return res.status(400).json({ error: 'Verification code is required' });
    }

    const challenge = verifyChallengeToken(String(challenge_token));
    if (!challenge) {
      return res.status(401).json({ error: 'Verification session expired. Please sign in again.' });
    }

    const { rows: codeRows } = await pool.query(
      `SELECT code_id, code_hash, attempts, expires_at
       FROM auth_verification_codes
       WHERE user_id = $1 AND purpose = 'login_2fa' AND used_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [Number(challenge.user_id)]
    );

    if (codeRows.length === 0) {
      return res.status(401).json({ error: 'No active verification code found. Please request a new code.' });
    }

    const latest = codeRows[0];
    if (new Date(latest.expires_at).getTime() < Date.now()) {
      return res.status(401).json({ error: 'Verification code has expired. Please request a new code.' });
    }
    if (Number(latest.attempts) >= MAX_CODE_ATTEMPTS) {
      return res.status(429).json({ error: 'Too many invalid attempts. Please sign in again.' });
    }

    const submittedHash = hashCode(String(code));
    const match = crypto.timingSafeEqual(
      Buffer.from(submittedHash, 'hex'),
      Buffer.from(latest.code_hash, 'hex')
    );

    if (!match) {
      await pool.query(
        'UPDATE auth_verification_codes SET attempts = attempts + 1 WHERE code_id = $1',
        [latest.code_id]
      );
      await logAudit(req, {
        userId: challenge.user_id,
        tableName: 'users',
        recordId: challenge.user_id,
        action: 'LOGIN_FAILED',
        newValues: { email: challenge.email, reason: 'invalid_2fa_code' },
      });
      return res.status(401).json({ error: 'Invalid verification code' });
    }

    await pool.query(
      'UPDATE auth_verification_codes SET used_at = CURRENT_TIMESTAMP WHERE code_id = $1',
      [latest.code_id]
    );

    const { rows: [user] } = await pool.query(
      'SELECT user_id, full_name, email, role FROM users WHERE user_id = $1 AND is_active = TRUE',
      [Number(challenge.user_id)]
    );
    if (!user) {
      return res.status(403).json({ error: 'Account is inactive' });
    }

    const safeUser = {
      user_id: String(user.user_id),
      full_name: user.full_name,
      email: user.email,
      role: user.role,
    };

    await logAudit(req, {
      userId: user.user_id,
      tableName: 'users',
      recordId: user.user_id,
      action: 'LOGIN',
      newValues: { email: user.email, role: user.role },
    });

    const token = signAuthToken(safeUser);
    res.json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/resend-2fa -> Send a fresh 6-digit login code
router.post('/resend-2fa', async (req, res, next) => {
  try {
    const { challenge_token } = req.body;
    const challenge = challenge_token ? verifyChallengeToken(String(challenge_token)) : null;
    if (!challenge) {
      return res.status(401).json({ error: 'Verification session expired. Please sign in again.' });
    }

    const { rows: [user] } = await pool.query(
      'SELECT user_id, full_name, email FROM users WHERE user_id = $1 AND is_active = TRUE',
      [Number(challenge.user_id)]
    );
    if (!user) {
      return res.status(403).json({ error: 'Account is inactive' });
    }

    await issueCode(String(user.user_id), user.email, user.full_name, 'login_2fa', 10);
    const refreshedChallenge = signChallengeToken(String(user.user_id), user.email);
    res.json({
      ok: true,
      challenge_token: refreshedChallenge,
      masked_email: maskEmail(user.email),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password -> Send 6-digit password reset code via email
router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: 'Email address is required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const { rows } = await pool.query(
      `SELECT user_id, full_name, email
       FROM users
       WHERE LOWER(email) = $1 AND is_active = TRUE
       LIMIT 1`,
      [normalizedEmail]
    );

    if (rows.length > 0) {
      const user = rows[0];
      await issueCode(String(user.user_id), user.email, user.full_name, 'password_reset', 15);
    }

    res.json({
      ok: true,
      message: 'If an active account exists for that email, a 6-digit reset code has been sent.',
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password -> Verify 6-digit reset code & set new password
router.post('/reset-password', async (req, res, next) => {
  try {
    const { email, code, new_password } = req.body;
    if (!email || !code || !new_password) {
      return res.status(400).json({ error: 'Email, reset code, and new password are required' });
    }
    if (String(new_password).length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const { rows: userRows } = await pool.query(
      'SELECT user_id FROM users WHERE LOWER(email) = $1 AND is_active = TRUE LIMIT 1',
      [normalizedEmail]
    );
    if (userRows.length === 0) {
      return res.status(400).json({ error: 'Invalid email or reset code' });
    }

    const userId = Number(userRows[0].user_id);
    const { rows: codeRows } = await pool.query(
      `SELECT code_id, code_hash, attempts, expires_at
       FROM auth_verification_codes
       WHERE user_id = $1 AND purpose = 'password_reset' AND used_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId]
    );

    if (codeRows.length === 0) {
      return res.status(400).json({ error: 'Invalid or expired reset code' });
    }

    const latest = codeRows[0];
    if (new Date(latest.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Reset code has expired. Please request a new one.' });
    }
    if (Number(latest.attempts) >= MAX_CODE_ATTEMPTS) {
      return res.status(429).json({ error: 'Too many invalid attempts. Please request a new reset code.' });
    }

    const submittedHash = hashCode(String(code));
    const match = crypto.timingSafeEqual(
      Buffer.from(submittedHash, 'hex'),
      Buffer.from(latest.code_hash, 'hex')
    );

    if (!match) {
      await pool.query(
        'UPDATE auth_verification_codes SET attempts = attempts + 1 WHERE code_id = $1',
        [latest.code_id]
      );
      return res.status(400).json({ error: 'Invalid reset code' });
    }

    const newHash = hashPassword(String(new_password));
    await pool.query(
      'UPDATE users SET password_hash = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1',
      [userId, newHash]
    );
    await pool.query(
      'UPDATE auth_verification_codes SET used_at = CURRENT_TIMESTAMP WHERE code_id = $1',
      [latest.code_id]
    );

    await logAudit(req, {
      userId,
      tableName: 'users',
      recordId: userId,
      action: 'PASSWORD_RESET',
      newValues: { email: normalizedEmail, status: 'completed' },
    });

    res.json({ ok: true, message: 'Password updated successfully. You can now sign in.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', requireAuth, async (req, res) => {
  await logAudit(req, {
    userId: req.user?.user_id,
    tableName: 'users',
    recordId: req.user?.user_id,
    action: 'LOGOUT',
    newValues: { email: req.user?.email },
  });
  res.json({ ok: true });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
