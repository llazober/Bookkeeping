import { Router } from 'express';
import multer from 'multer';
import { parse } from 'csv-parse/sync';
import { pool } from '../db.js';
import {
  learnCorrection,
  normalizeOcrDescription,
  resolveOcrMatch,
} from '../services/ocrCorrector.js';
import { logAudit } from '../services/audit.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function parseFlexibleDate(raw: string): string {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!match) {
    throw new Error(`Invalid date format: "${raw}" (expected MM/DD/YYYY or YYYY-MM-DD)`);
  }
  const month = match[1].padStart(2, '0');
  const day = match[2].padStart(2, '0');
  const year = match[3].length === 2 ? `20${match[3]}` : match[3];
  return `${year}-${month}-${day}`;
}

// GET /api/transactions
router.get('/', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }

    const search = req.query.search ? String(req.query.search).trim() : '';
    const account = req.query.account ? String(req.query.account).trim() : '';
    const status = req.query.status ? String(req.query.status).trim() : '';
    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    const limit = Math.min(Number(req.query.limit || 200), 1000);
    const offset = Math.max(Number(req.query.offset || 0), 0);

    const params: unknown[] = [clientId];
    const conditions: string[] = ['bt.client_id = $1'];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(COALESCE(bt.description, '') ILIKE $${params.length} OR COALESCE(bt.reference, '') ILIKE $${params.length} OR bt.account ILIKE $${params.length} OR COALESCE(ca.account_name, '') ILIKE $${params.length})`);
    }
    if (account) {
      params.push(account);
      conditions.push(`bt.account = $${params.length}`);
    }
    if (status) {
      params.push(status);
      conditions.push(`bt.status = $${params.length}`);
    }
    if (from) {
      params.push(from);
      conditions.push(`bt.transaction_date >= $${params.length}`);
    }
    if (to) {
      params.push(to);
      conditions.push(`bt.transaction_date <= $${params.length}`);
    }

    const whereClause = conditions.join(' AND ');

    const summaryRes = await pool.query(
      `SELECT
        COUNT(*)::int AS total_count,
        COALESCE(SUM(CASE WHEN bt.status <> 'Void' THEN COALESCE(bt.debit, 0) ELSE 0 END), 0)::numeric(18,2) AS total_debit,
        COALESCE(SUM(CASE WHEN bt.status <> 'Void' THEN COALESCE(bt.credit, 0) ELSE 0 END), 0)::numeric(18,2) AS total_credit
      FROM bank_transactions bt
      LEFT JOIN client_accounts ca
        ON ca.client_id = bt.client_id AND ca.account_number = bt.account
      WHERE ${whereClause}`,
      params
    );

    const listParams = [...params, limit, offset];
    const { rows } = await pool.query(
      `SELECT
        bt.transaction_id,
        bt.client_id,
        bt.transaction_type,
        TO_CHAR(bt.transaction_date, 'YYYY-MM-DD') AS transaction_date,
        bt.entity_code,
        bt.account,
        bt.raw_account,
        ca.account_name,
        ca.account_type,
        bt.debit,
        bt.credit,
        bt.description,
        bt.raw_description,
        bt.auto_corrected,
        bt.reference,
        bt.import_batch_id,
        bt.status,
        bt.created_at
      FROM bank_transactions bt
      LEFT JOIN client_accounts ca
        ON ca.client_id = bt.client_id AND ca.account_number = bt.account
      WHERE ${whereClause}
      ORDER BY bt.transaction_date DESC, bt.transaction_id DESC
      LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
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

// GET /api/transactions/import-batches?clientId=1
router.get('/import-batches', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }
    const { rows } = await pool.query(
      `SELECT * FROM import_batches
       WHERE client_id = $1
       ORDER BY import_date DESC
       LIMIT 20`,
      [clientId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/transactions - Add single GJ transaction
router.post('/', async (req, res, next) => {
  try {
    const {
      client_id,
      transaction_date,
      entity_code = null,
      account,
      debit = null,
      credit = null,
      description = null,
      reference = null,
      status = 'Pending',
    } = req.body;

    if (!client_id || !transaction_date || !account) {
      return res.status(400).json({ error: 'client_id, transaction_date, and account are required' });
    }

    const debitNum = debit !== null && debit !== '' ? Number(debit) : null;
    const creditNum = credit !== null && credit !== '' ? Number(credit) : null;

    if ((debitNum && debitNum > 0 && creditNum && creditNum > 0) || (!debitNum && !creditNum)) {
      return res.status(400).json({ error: 'Provide either a positive debit OR a positive credit (not both)' });
    }

    const { rows: [created] } = await pool.query(
      `INSERT INTO bank_transactions (
         client_id, transaction_type, transaction_date, entity_code,
         account, debit, credit, description, reference, status
       )
       VALUES ($1, 'GJ', $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *, TO_CHAR(transaction_date, 'YYYY-MM-DD') AS transaction_date`,
      [
        Number(client_id),
        parseFlexibleDate(String(transaction_date)),
        entity_code ? String(entity_code).trim() : null,
        String(account).trim(),
        debitNum && debitNum > 0 ? debitNum : null,
        creditNum && creditNum > 0 ? creditNum : null,
        description ? String(description).trim() : null,
        reference ? String(reference).trim() : null,
        status,
      ]
    );

    await logAudit(req, {
      clientId: created.client_id,
      tableName: 'bank_transactions',
      recordId: created.transaction_id,
      action: 'INSERT',
      newValues: { account: created.account, debit: created.debit, credit: created.credit, description: created.description },
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/transactions/:id - Update transaction fields (inline editing + optional OCR learning)
router.patch('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const {
      account,
      status,
      description,
      reference,
      transaction_date,
      debit,
      credit,
      learn = false,
      learn_account = false,
      apply_to_existing = false,
    } = req.body;

    const { rows: [existing] } = await pool.query(
      'SELECT * FROM bank_transactions WHERE transaction_id = $1',
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Transaction not found' });
    }

    const nextDebit = debit !== undefined ? (debit === null || debit === '' ? null : Number(debit)) : existing.debit;
    const nextCredit = credit !== undefined ? (credit === null || credit === '' ? null : Number(credit)) : existing.credit;
    const nextDesc = description !== undefined ? String(description).trim() : null;
    const rawOriginal = existing.raw_description || existing.description;

    const { rows: [updated] } = await pool.query(
      `UPDATE bank_transactions
       SET
         account = COALESCE($2, account),
         status = COALESCE($3, status),
         description = COALESCE($4, description),
         raw_description = COALESCE(raw_description, $5),
         reference = COALESCE($6, reference),
         transaction_date = COALESCE($7::date, transaction_date),
         debit = $8,
         credit = $9,
         updated_at = CURRENT_TIMESTAMP
       WHERE transaction_id = $1
       RETURNING *, TO_CHAR(transaction_date, 'YYYY-MM-DD') AS transaction_date`,
      [
        id,
        account !== undefined ? String(account).trim() : null,
        status !== undefined ? String(status).trim() : null,
        nextDesc,
        rawOriginal,
        reference !== undefined ? String(reference).trim() : null,
        transaction_date !== undefined ? parseFlexibleDate(String(transaction_date)) : null,
        nextDebit,
        nextCredit,
      ]
    );

    let learnedRule = null;
    let alsoUpdated = 0;

    const learnedAccount = learn_account ? String(updated.account) : null;

    if (learn && nextDesc && rawOriginal && (nextDesc !== rawOriginal || learnedAccount)) {
      learnedRule = await learnCorrection(
        pool,
        Number(existing.client_id),
        rawOriginal,
        nextDesc,
        'manual',
        100,
        learnedAccount
      );

      if (apply_to_existing && learnedRule) {
        const targetNorm = normalizeOcrDescription(rawOriginal);
        const { rows: siblings } = await pool.query(
          `SELECT transaction_id, account, description, raw_description
           FROM bank_transactions
           WHERE client_id = $1 AND transaction_id <> $2`,
          [existing.client_id, id]
        );
        for (const sib of siblings) {
          const sibRaw = sib.raw_description || sib.description;
          const descDiff = sib.description !== nextDesc;
          const acctDiff = Boolean(learnedAccount && sib.account !== learnedAccount);
          if (normalizeOcrDescription(sibRaw) === targetNorm && (descDiff || acctDiff)) {
            await pool.query(
              `UPDATE bank_transactions
               SET description = $2,
                   raw_description = COALESCE(raw_description, $3),
                   account = COALESCE($4, account),
                   raw_account = COALESCE(raw_account, $5),
                   auto_corrected = TRUE,
                   updated_at = CURRENT_TIMESTAMP
               WHERE transaction_id = $1`,
              [sib.transaction_id, nextDesc, sibRaw, learnedAccount, sib.account]
            );
            alsoUpdated++;
          }
        }
        if (alsoUpdated > 0) {
          await pool.query(
            'UPDATE description_corrections SET times_applied = times_applied + $2 WHERE correction_id = $1',
            [learnedRule.correction_id, alsoUpdated]
          );
        }
      }
    }

    await logAudit(req, {
      clientId: existing.client_id,
      tableName: 'bank_transactions',
      recordId: id,
      action: 'UPDATE',
      oldValues: { account: existing.account, status: existing.status, description: existing.description },
      newValues: { account: updated.account, status: updated.status, description: updated.description },
    });

    res.json({ ...updated, learned_rule: learnedRule, also_updated: alsoUpdated });
  } catch (err) {
    next(err);
  }
});

// POST /api/transactions/bulk-status
router.post('/bulk-status', async (req, res, next) => {
  try {
    const { transaction_ids, status } = req.body;
    if (!Array.isArray(transaction_ids) || transaction_ids.length === 0) {
      return res.status(400).json({ error: 'transaction_ids array is required' });
    }
    if (!['Pending', 'Approved', 'Posted', 'Void'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const { rowCount } = await pool.query(
      `UPDATE bank_transactions
       SET status = $1, updated_at = CURRENT_TIMESTAMP
       WHERE transaction_id = ANY($2::bigint[])`,
      [status, transaction_ids.map(Number)]
    );

    res.json({ updated: rowCount });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/transactions/client/:clientId - Temporary utility to clear all GJ transactions for a client
router.delete('/client/:clientId', async (req, res, next) => {
  const clientId = Number(req.params.clientId);
  if (!clientId) {
    return res.status(400).json({ error: 'Valid clientId is required' });
  }

  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const txRes = await dbClient.query(
      'DELETE FROM bank_transactions WHERE client_id = $1',
      [clientId]
    );
    const batchRes = await dbClient.query(
      'DELETE FROM import_batches WHERE client_id = $1',
      [clientId]
    );
    await dbClient.query('COMMIT');
    await logAudit(req, {
      clientId,
      tableName: 'bank_transactions',
      action: 'DELETE',
      newValues: {
        deleted_transactions: txRes.rowCount || 0,
        deleted_batches: batchRes.rowCount || 0,
      },
    });
    res.json({
      deleted_transactions: txRes.rowCount || 0,
      deleted_batches: batchRes.rowCount || 0,
    });
  } catch (err) {
    await dbClient.query('ROLLBACK');
    next(err);
  } finally {
    dbClient.release();
  }
});

// POST /api/transactions/import-csv - Upload GJ CSV
router.post('/import-csv', upload.single('file'), async (req, res) => {
  const clientId = Number(req.body.clientId);
  if (!clientId) {
    return res.status(400).json({ error: 'clientId is required' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'CSV file is required' });
  }

  let records: Record<string, string>[];
  try {
    const content = req.file.buffer.toString('utf8').replace(/^\uFEFF/, '');
    records = parse(content, {
      columns: (headers: string[]) => headers.map((h) => h.trim().toLowerCase()),
      skip_empty_lines: true,
      skip_records_with_empty_values: true,
      relax_column_count: true,
      relax_quotes: true,
      trim: true,
    });
  } catch (err) {
    console.error('CSV parse error:', err);
    return res.status(400).json({
      error: `Failed to parse CSV: ${err instanceof Error ? err.message : 'invalid format'}`,
    });
  }

  if (records.length === 0) {
    return res.status(400).json({ error: 'CSV file contains no data rows' });
  }

  const parseAmount = (raw: string | undefined): number | null => {
    if (!raw) return null;
    const cleaned = raw.replace(/[$,\s]/g, '');
    if (!cleaned) return null;
    const num = Number(cleaned);
    if (Number.isNaN(num)) {
      throw new Error(`Invalid numeric amount: "${raw}"`);
    }
    return num === 0 ? null : Math.abs(num);
  };

  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    // Validate all accounts exist for this client
    const accountsSet = new Set<string>();
    const parsedRows = records.map((r, idx) => {
      const account = (r['account'] || r['account number'] || r['account_number'] || r['acct'] || '').trim();
      const dateRaw = (r['date'] || r['transaction_date'] || r['transaction date'] || '').trim();
      const debitRaw = r['debit'] ?? '';
      const creditRaw = r['credit'] ?? '';
      const type = (r['type'] || r['transaction_type'] || 'GJ').trim() || 'GJ';
      const entityCode = (r['entity code'] || r['entity_code'] || '').trim().slice(0, 150) || null;
      const description = (r['description'] || r['memo'] || '').trim().slice(0, 1000) || null;
      const reference = (r['reference'] || r['ref'] || '').trim().slice(0, 255) || null;

      if (!account) throw new Error(`Row ${idx + 2}: missing Account`);
      if (!dateRaw) throw new Error(`Row ${idx + 2}: missing Date`);

      const debit = parseAmount(debitRaw);
      const credit = parseAmount(creditRaw);
      if ((debit && credit) || (!debit && !credit)) {
        throw new Error(`Row ${idx + 2}: must have either a positive Debit or a positive Credit`);
      }

      accountsSet.add(account);
      return {
        type: type.toUpperCase() === 'GJ' ? 'GJ' : 'GJ',
        transaction_date: parseFlexibleDate(dateRaw),
        entity_code: entityCode,
        account,
        debit,
        credit,
        description,
        reference,
      };
    });

    const { rows: existingAccounts } = await dbClient.query(
      'SELECT account_number FROM client_accounts WHERE client_id = $1 AND account_number = ANY($2::varchar[])',
      [clientId, Array.from(accountsSet)]
    );
    const existingSet = new Set(existingAccounts.map((a) => a.account_number));
    const missing = Array.from(accountsSet).filter((a) => !existingSet.has(a));
    if (missing.length > 0) {
      throw new Error(`Account(s) not found in client Chart of Accounts: ${missing.join(', ')}`);
    }

    // Run per-client OCR auto-fix / fuzzy matching for every row (description + optional account)
    const evaluated = [];
    for (let i = 0; i < parsedRows.length; i++) {
      const row = parsedRows[i];
      const match = await resolveOcrMatch(dbClient, clientId, row.description, row.account);
      evaluated.push({ index: i, row, match });
    }

    // Preview mode: return proposed auto-fixes and fuzzy suggestions without writing to DB
    if (req.query.preview === 'true') {
      await dbClient.query('ROLLBACK');
      const autoFixes = evaluated
        .filter((e) => e.match.status === 'exact' || e.match.status === 'fuzzy_auto')
        .map((e) => ({
          rowIndex: e.index,
          date: e.row.transaction_date,
          account: e.row.account,
          corrected_account: e.match.corrected_account,
          raw_description: e.row.description,
          corrected_description: e.match.corrected,
          match_type: e.match.status,
          similarity: Math.round(e.match.similarity * 100),
        }));

      const suggestions = evaluated
        .filter((e) => e.match.status === 'fuzzy_suggest')
        .map((e) => ({
          rowIndex: e.index,
          date: e.row.transaction_date,
          account: e.row.account,
          suggested_account: e.match.corrected_account,
          raw_description: e.row.description,
          suggested_description: e.match.corrected,
          similarity: Math.round(e.match.similarity * 100),
        }));

      return res.json({
        preview: true,
        file_name: req.file.originalname,
        total_rows: parsedRows.length,
        auto_fixes: autoFixes,
        suggestions,
      });
    }

    // Actual import mode: respect user accept/reject choices from preview
    let acceptedSuggestions: Record<string, string | { description: string; account?: string | null }> = {};
    let rejectedAutoFixes = new Set<number>();
    try {
      if (req.body.acceptedSuggestions) {
        acceptedSuggestions = JSON.parse(String(req.body.acceptedSuggestions));
      }
      if (req.body.rejectedAutoFixes) {
        rejectedAutoFixes = new Set((JSON.parse(String(req.body.rejectedAutoFixes)) as number[]).map(Number));
      }
    } catch {
      // Ignore malformed optional override payloads
    }

    const { rows: [batch] } = await dbClient.query(
      `INSERT INTO import_batches (client_id, file_name, file_type, total_records, imported_records, rejected_records, status, notes)
       VALUES ($1, $2, 'CSV', $3, $3, 0, 'Completed', 'Imported via VRT Services Bookkeeping Web UI')
       RETURNING *`,
      [clientId, req.file.originalname, parsedRows.length]
    );

    let autoFixedCount = 0;

    for (const { index, row, match } of evaluated) {
      let finalDesc = row.description;
      let finalAccount = row.account;
      let autoCorrected = false;

      if (
        (match.status === 'exact' || match.status === 'fuzzy_auto') &&
        (match.corrected || match.corrected_account) &&
        !rejectedAutoFixes.has(index)
      ) {
        if (match.corrected) finalDesc = match.corrected;
        if (match.corrected_account) finalAccount = match.corrected_account;
        autoCorrected = true;
        autoFixedCount++;
        if (match.correction_id) {
          await dbClient.query(
            'UPDATE description_corrections SET times_applied = times_applied + 1 WHERE correction_id = $1',
            [match.correction_id]
          );
        }
      } else if (acceptedSuggestions[String(index)]) {
        const accepted = acceptedSuggestions[String(index)];
        const acceptedDesc = typeof accepted === 'string' ? accepted : accepted.description;
        const acceptedAcct = typeof accepted === 'string' ? match.corrected_account : accepted.account || null;
        finalDesc = acceptedDesc;
        if (acceptedAcct) finalAccount = acceptedAcct;
        autoCorrected = true;
        autoFixedCount++;
        if (row.description) {
          await learnCorrection(
            dbClient,
            clientId,
            row.description,
            finalDesc,
            'fuzzy',
            Math.round(match.similarity * 100),
            acceptedAcct
          );
        }
      }

      await dbClient.query(
        `INSERT INTO bank_transactions (
           client_id, transaction_type, transaction_date, entity_code,
           account, raw_account, debit, credit, description, raw_description, auto_corrected,
           reference, import_batch_id, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'Pending')`,
        [
          clientId,
          row.type,
          row.transaction_date,
          row.entity_code,
          finalAccount,
          row.account,
          row.debit,
          row.credit,
          finalDesc,
          row.description,
          autoCorrected,
          row.reference,
          batch.import_batch_id,
        ]
      );
    }

    await dbClient.query('COMMIT');
    await logAudit(req, {
      clientId,
      tableName: 'import_batches',
      recordId: batch.import_batch_id,
      action: 'IMPORT',
      newValues: { file_name: req.file.originalname, imported: parsedRows.length, auto_fixed: autoFixedCount },
    });
    res.status(201).json({ batch, imported: parsedRows.length, auto_fixed: autoFixedCount });
  } catch (err) {
    await dbClient.query('ROLLBACK');
    console.error('CSV import error:', err);
    res.status(400).json({ error: err instanceof Error ? err.message : 'Import failed' });
  } finally {
    dbClient.release();
  }
});

export default router;

