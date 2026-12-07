-- ============================================================
-- VRT SERVICES BOOKKEEPING
-- Migration 12: Widen bank_transactions text columns for CSV imports
-- ============================================================

BEGIN;

ALTER TABLE bank_transactions
    ALTER COLUMN entity_code TYPE VARCHAR(150),
    ALTER COLUMN reference TYPE VARCHAR(255),
    ALTER COLUMN description TYPE VARCHAR(1000),
    ALTER COLUMN raw_description TYPE VARCHAR(1000);

COMMIT;

