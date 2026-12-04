-- ============================================================
-- DATALAZO BOOKKEEPING
-- Migration 05: Per-Client OCR Description Auto-Fix Engine
-- ============================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Preserve original OCR description and track auto-fixed status
ALTER TABLE bank_transactions
    ADD COLUMN IF NOT EXISTS raw_description VARCHAR(500),
    ADD COLUMN IF NOT EXISTS auto_corrected BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill raw_description for existing rows
UPDATE bank_transactions
SET raw_description = description
WHERE raw_description IS NULL AND description IS NOT NULL;

-- Per-client learned OCR correction rules
CREATE TABLE IF NOT EXISTS description_corrections (
    correction_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id BIGINT NOT NULL
        REFERENCES clients(client_id) ON DELETE CASCADE,

    raw_pattern VARCHAR(500) NOT NULL,
    corrected_description VARCHAR(500) NOT NULL,

    match_source VARCHAR(20) NOT NULL DEFAULT 'manual'
        CHECK (match_source IN ('manual', 'fuzzy', 'ai')),

    confidence NUMERIC(5,2) NOT NULL DEFAULT 100.00
        CHECK (confidence BETWEEN 0 AND 100),

    times_applied INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE(client_id, raw_pattern)
);

CREATE INDEX IF NOT EXISTS idx_desc_corr_client_active
    ON description_corrections(client_id, is_active);

CREATE INDEX IF NOT EXISTS idx_desc_corr_raw_trgm
    ON description_corrections USING GIN (raw_pattern gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_desc_corr_clean_trgm
    ON description_corrections USING GIN (corrected_description gin_trgm_ops);

COMMIT;

