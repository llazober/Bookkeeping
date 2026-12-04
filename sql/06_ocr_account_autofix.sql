-- ============================================================
-- DATALAZO BOOKKEEPING
-- Migration 06: Extend OCR Auto-Fix to Account Numbers
-- ============================================================

BEGIN;

-- Optional target account on learned OCR correction rules
ALTER TABLE description_corrections
    ADD COLUMN IF NOT EXISTS corrected_account VARCHAR(30);

-- Composite FK ensuring corrected_account belongs to the same client's COA
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_desc_corr_account'
    ) THEN
        ALTER TABLE description_corrections
            ADD CONSTRAINT fk_desc_corr_account
            FOREIGN KEY (client_id, corrected_account)
            REFERENCES client_accounts(client_id, account_number)
            ON DELETE RESTRICT;
    END IF;
END $$;

-- Preserve original imported account on bank_transactions
ALTER TABLE bank_transactions
    ADD COLUMN IF NOT EXISTS raw_account VARCHAR(30);

UPDATE bank_transactions
SET raw_account = account
WHERE raw_account IS NULL;

COMMIT;

