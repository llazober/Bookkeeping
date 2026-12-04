import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { pool } from './db.js';
import { requireAuth } from './middleware/auth.js';
import { requireAdmin, requireClientAccess, requireNonClient } from './middleware/authorize.js';
import authRouter from './routes/auth.js';
import clientsRouter from './routes/clients.js';
import accountsRouter from './routes/accounts.js';
import transactionsRouter from './routes/transactions.js';
import dashboardRouter from './routes/dashboard.js';
import reportsRouter from './routes/reports.js';
import correctionsRouter from './routes/corrections.js';
import auditRouter from './routes/audit.js';
import usersRouter from './routes/users.js';
import reportEmailsRouter from './routes/reportEmails.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Public routes
app.get('/api/health', async (_req, res) => {
  try {
    const result = await pool.query('SELECT NOW() AS now, current_database() AS database');
    res.json({ ok: true, ...result.rows[0] });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Database connection failed';
    res.status(500).json({ ok: false, error: message });
  }
});

app.use('/api/auth', authRouter);

// Protected API routes (RBAC + company-scoped access)
app.use('/api/clients', requireAuth, clientsRouter);
app.use('/api/dashboard', requireAuth, requireClientAccess('Viewer'), dashboardRouter);
app.use('/api/reports', requireAuth, requireClientAccess('Viewer'), reportsRouter);
app.use('/api/accounts', requireAuth, requireNonClient, requireClientAccess('Bookkeeper'), accountsRouter);
app.use('/api/transactions', requireAuth, requireNonClient, requireClientAccess('Bookkeeper'), transactionsRouter);
app.use('/api/corrections', requireAuth, requireNonClient, requireClientAccess('Bookkeeper'), correctionsRouter);
app.use('/api/report-emails', requireAuth, requireNonClient, reportEmailsRouter);
app.use('/api/audit', requireAuth, requireAdmin, auditRouter);
app.use('/api/users', requireAuth, requireAdmin, usersRouter);

// Serve built React SPA in production (for Easypanel / Docker single-container deploy)
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`VRT Services Bookkeeping API listening on http://localhost:${PORT}`);
});
