import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

export const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes('sslmode=disable')
        ? false
        : process.env.PGSSL === 'true'
        ? { rejectUnauthorized: false }
        : undefined,
    })
  : new Pool({
      host: process.env.PGHOST || 'localhost',
      port: Number(process.env.PGPORT || 5432),
      database: process.env.PGDATABASE || 'bookkeeping',
      user: process.env.PGUSER || 'postgres',
      password: process.env.PGPASSWORD || undefined,
    });

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err);
});
