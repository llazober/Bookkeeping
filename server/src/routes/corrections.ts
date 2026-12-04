import { Router } from 'express';
import { pool } from '../db.js';
import { learnCorrection, normalizeOcrDescription } from '../services/ocrCorrector.js';

const router = Router();

// GET /api/corrections?clientId=1&search=
router.get('/', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId query parameter is required' });
    }
    const search = req.query.search ? String(req.query.search).trim() : '';
    const params: unknown[] = [clientId];
    const conds = ['dc.client_id = $1'];
    if (search) {
      params.push(`%${search}%`);
      conds.push(
        `(dc.raw_pattern ILIKE $${params.length} OR dc.corrected_description ILIKE $${params.length} OR COALESCE(dc.corrected_account, '') ILIKE $${params.length})`
      );
    }

    const { rows } = await pool.query(
      `SELECT
         dc.*,
         ca.account_name AS corrected_account_name
       FROM description_corrections dc
       LEFT JOIN client_accounts ca
         ON ca.client_id = dc.client_id
        AND ca.account_number = dc.corrected_account
       WHERE ${conds.join(' AND ')}
       ORDER BY dc.times_applied DESC, dc.updated_at DESC`,
      params
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/corrections - Add or update a learned OCR correction rule
router.post('/', async (req, res, next) => {
  try {
    const { client_id, raw_pattern, corrected_description, corrected_account = null } = req.body;
    if (!client_id || !raw_pattern || !corrected_description) {
      return res.status(400).json({ error: 'client_id, raw_pattern, and corrected_description are required' });
    }
    const saved = await learnCorrection(
      pool,
      Number(client_id),
      String(raw_pattern),
      String(corrected_description),
      'manual',
      100,
      corrected_account ? String(corrected_account) : null
    );
    if (!saved) {
      return res.status(400).json({ error: 'Provide a different corrected description or a target account' });
    }
    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/corrections/:id
router.patch('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { corrected_description, corrected_account, is_active } = req.body;

    const hasAccountField = Object.prototype.hasOwnProperty.call(req.body, 'corrected_account');
    const nextAccount = hasAccountField
      ? corrected_account
        ? String(corrected_account).trim()
        : null
      : undefined;

    const { rows: [updated] } = await pool.query(
      `UPDATE description_corrections
       SET
         corrected_description = COALESCE($2, corrected_description),
         corrected_account = CASE WHEN $3::boolean THEN $4 ELSE corrected_account END,
         is_active = COALESCE($5, is_active),
         updated_at = CURRENT_TIMESTAMP
       WHERE correction_id = $1
       RETURNING *`,
      [
        id,
        corrected_description !== undefined ? String(corrected_description).trim() : null,
        hasAccountField,
        nextAccount ?? null,
        is_active !== undefined ? Boolean(is_active) : null,
      ]
    );
    if (!updated) return res.status(404).json({ error: 'Correction rule not found' });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/corrections/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { rowCount } = await pool.query('DELETE FROM description_corrections WHERE correction_id = $1', [id]);
    if (!rowCount) return res.status(404).json({ error: 'Correction rule not found' });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/corrections/apply-existing - Apply a client's active rules (description + account) to existing ledger rows
router.post('/apply-existing', async (req, res, next) => {
  const clientId = Number(req.body.client_id);
  if (!clientId) {
    return res.status(400).json({ error: 'client_id is required' });
  }

  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const { rows: rules } = await dbClient.query(
      `SELECT correction_id, raw_pattern, corrected_description, corrected_account
       FROM description_corrections
       WHERE client_id = $1 AND is_active = TRUE`,
      [clientId]
    );

    if (rules.length === 0) {
      await dbClient.query('COMMIT');
      return res.json({ updated: 0 });
    }

    const ruleMap = new Map(rules.map((r) => [r.raw_pattern, r]));

    const { rows: txns } = await dbClient.query(
      `SELECT transaction_id, account, raw_account, description, raw_description
       FROM bank_transactions
       WHERE client_id = $1`,
      [clientId]
    );

    let updated = 0;
    for (const tx of txns) {
      const sourceText = tx.raw_description || tx.description;
      const norm = normalizeOcrDescription(sourceText);
      const exact = ruleMap.get(norm);
      if (!exact) continue;

      const descChanged = tx.description !== exact.corrected_description;
      const acctChanged = Boolean(exact.corrected_account && tx.account !== exact.corrected_account);

      if (descChanged || acctChanged) {
        await dbClient.query(
          `UPDATE bank_transactions
           SET description = $2,
               raw_description = COALESCE(raw_description, $3),
               account = COALESCE($4, account),
               raw_account = COALESCE(raw_account, $5),
               auto_corrected = TRUE,
               updated_at = CURRENT_TIMESTAMP
           WHERE transaction_id = $1`,
          [
            tx.transaction_id,
            exact.corrected_description,
            sourceText,
            exact.corrected_account || null,
            tx.account,
          ]
        );
        await dbClient.query(
          'UPDATE description_corrections SET times_applied = times_applied + 1 WHERE correction_id = $1',
          [exact.correction_id]
        );
        updated++;
      }
    }

    await dbClient.query('COMMIT');
    res.json({ updated });
  } catch (err) {
    await dbClient.query('ROLLBACK');
    next(err);
  } finally {
    dbClient.release();
  }
});

export default router;
