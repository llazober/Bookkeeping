import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export interface OcrMatchResult {
  status: 'exact' | 'fuzzy_auto' | 'fuzzy_suggest' | 'none';
  corrected: string | null;
  corrected_account: string | null;
  similarity: number;
  correction_id: string | null;
  normalized: string;
}

/**
 * Deterministic pre-cleaning for OCR check/bank descriptions.
 * Examples:
 *  - "or Abbis Cuan"              -> "abbis cuan"
 *  - "Abbis cuah 1,12200"         -> "abbis cuah"
 *  - "Ricardo Sacz Cordero ,"     -> "ricardo sacz cordero"
 *  - "or Amwins Group Benefits , LLC 472.07-" -> "amwins group benefits , llc"
 */
export function normalizeOcrDescription(raw: string | null | undefined): string {
  if (!raw) return '';
  let s = raw.trim().replace(/\s+/g, ' ');

  // Strip common OCR leading prefixes on check scans ("or ", "for ")
  s = s.replace(/^(?:or|for)\s+(?=[a-zA-Z])/i, '');

  // Strip trailing stray monetary amounts captured by OCR (e.g., "1,600,00", "472.07-", "1,12200")
  s = s.replace(/\s+\$?\d{1,3}(?:[.,]\d{2,3})+(?:[.,]\d{2})?-?\s*$/, '');

  // Strip trailing commas, periods, dashes, whitespace
  s = s.replace(/[\s,.\-]+$/, '').trim();

  return s.toLowerCase();
}

export async function resolveOcrMatch(
  db: Queryable,
  clientId: number,
  rawDescription: string | null | undefined,
  rawAccount?: string | null
): Promise<OcrMatchResult> {
  const normalized = normalizeOcrDescription(rawDescription);
  if (!normalized || normalized.length < 2) {
    return {
      status: 'none',
      corrected: null,
      corrected_account: null,
      similarity: 0,
      correction_id: null,
      normalized,
    };
  }

  const trimmedRaw = (rawDescription || '').trim();
  const trimmedAccount = (rawAccount || '').trim();

  // Tier 1: Exact normalized match in client's learned corrections
  const exactRes = await db.query(
    `SELECT correction_id, corrected_description, corrected_account
     FROM description_corrections
     WHERE client_id = $1
       AND is_active = TRUE
       AND raw_pattern = $2
     LIMIT 1`,
    [clientId, normalized]
  );

  if (exactRes.rows.length > 0) {
    const row = exactRes.rows[0];
    const descChanged = row.corrected_description.trim() !== trimmedRaw;
    const acctChanged = Boolean(row.corrected_account && row.corrected_account !== trimmedAccount);
    if (!descChanged && !acctChanged) {
      return {
        status: 'none',
        corrected: null,
        corrected_account: null,
        similarity: 1,
        correction_id: row.correction_id,
        normalized,
      };
    }
    return {
      status: 'exact',
      corrected: row.corrected_description,
      corrected_account: acctChanged ? row.corrected_account : null,
      similarity: 1,
      correction_id: row.correction_id,
      normalized,
    };
  }

  // Tier 2: Local Fuzzy ML via PostgreSQL pg_trgm similarity against learned raw patterns & canonical names
  const fuzzyRes = await db.query(
    `SELECT
       correction_id,
       corrected_description,
       corrected_account,
       GREATEST(
         similarity(raw_pattern, $2),
         similarity(LOWER(corrected_description), $2)
       ) AS sim
     FROM description_corrections
     WHERE client_id = $1
       AND is_active = TRUE
       AND (
         similarity(raw_pattern, $2) >= 0.55
         OR similarity(LOWER(corrected_description), $2) >= 0.55
       )
     ORDER BY sim DESC, times_applied DESC
     LIMIT 1`,
    [clientId, normalized]
  );

  if (fuzzyRes.rows.length > 0) {
    const row = fuzzyRes.rows[0];
    const sim = Number(row.sim);
    const descChanged = row.corrected_description.trim() !== trimmedRaw;
    const acctChanged = Boolean(row.corrected_account && row.corrected_account !== trimmedAccount);
    if (!descChanged && !acctChanged) {
      return {
        status: 'none',
        corrected: null,
        corrected_account: null,
        similarity: sim,
        correction_id: row.correction_id,
        normalized,
      };
    }
    if (sim >= 0.75) {
      return {
        status: 'fuzzy_auto',
        corrected: row.corrected_description,
        corrected_account: acctChanged ? row.corrected_account : null,
        similarity: sim,
        correction_id: row.correction_id,
        normalized,
      };
    }
    return {
      status: 'fuzzy_suggest',
      corrected: row.corrected_description,
      corrected_account: acctChanged ? row.corrected_account : null,
      similarity: sim,
      correction_id: row.correction_id,
      normalized,
    };
  }

  return {
    status: 'none',
    corrected: null,
    corrected_account: null,
    similarity: 0,
    correction_id: null,
    normalized,
  };
}

export async function learnCorrection(
  db: Queryable,
  clientId: number,
  rawDescription: string,
  correctedDescription: string,
  source: 'manual' | 'fuzzy' | 'ai' = 'manual',
  confidence = 100,
  correctedAccount?: string | null
) {
  const rawPattern = normalizeOcrDescription(rawDescription);
  const clean = correctedDescription.trim();
  const cleanAccount = correctedAccount ? correctedAccount.trim() : null;
  if (!rawPattern || !clean) return null;
  if (rawPattern === clean.toLowerCase() && !cleanAccount) return null;

  const { rows: [saved] } = await db.query(
    `INSERT INTO description_corrections (
       client_id, raw_pattern, corrected_description, corrected_account,
       match_source, confidence, times_applied, is_active
     )
     VALUES ($1, $2, $3, $4, $5, $6, 1, TRUE)
     ON CONFLICT (client_id, raw_pattern)
     DO UPDATE SET
       corrected_description = EXCLUDED.corrected_description,
       corrected_account = COALESCE(EXCLUDED.corrected_account, description_corrections.corrected_account),
       match_source = EXCLUDED.match_source,
       confidence = EXCLUDED.confidence,
       is_active = TRUE,
       updated_at = CURRENT_TIMESTAMP
     RETURNING *`,
    [clientId, rawPattern, clean, cleanAccount, source, confidence]
  );

  return saved;
}
