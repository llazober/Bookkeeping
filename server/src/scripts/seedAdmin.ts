import dotenv from 'dotenv';
import { pool } from '../db.js';
import { hashPassword } from '../middleware/auth.js';

dotenv.config();

async function main() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const fullName = (process.env.ADMIN_NAME || 'Administrator').trim();

  if (!email || !password) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD environment variables before running seedAdmin.');
    process.exit(1);
  }

  const passwordHash = hashPassword(password);

  const { rows: [user] } = await pool.query(
    `INSERT INTO users (full_name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, 'Administrator', TRUE)
     ON CONFLICT (email)
     DO UPDATE SET
       full_name = EXCLUDED.full_name,
       password_hash = EXCLUDED.password_hash,
       role = 'Administrator',
       is_active = TRUE,
       updated_at = CURRENT_TIMESTAMP
     RETURNING user_id, full_name, email, role`,
    [fullName, email, passwordHash]
  );

  console.log('Seeded admin user:', user);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

