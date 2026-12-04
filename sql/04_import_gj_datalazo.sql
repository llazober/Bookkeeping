-- ============================================================
-- DATALAZO BOOKKEEPING
-- Import GJ CSV into bank_transactions for Datalazo LLC
-- ============================================================

\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE stg_gj_import (
    transaction_type VARCHAR(10),
    transaction_date_raw VARCHAR(30),
    entity_code VARCHAR(30),
    account VARCHAR(30),
    debit NUMERIC(18,2),
    credit NUMERIC(18,2),
    description VARCHAR(500),
    reference VARCHAR(100)
) ON COMMIT DROP;

\copy stg_gj_import FROM 'd:/Bookkeeping/data/gj_2026_10_datalazo.csv' WITH (FORMAT csv, HEADER true, NULL '', ENCODING 'UTF8')

DO $$
DECLARE
    v_client_id BIGINT;
    v_batch_id BIGINT;
    v_total INTEGER;
    v_missing_accounts TEXT;
BEGIN
    SELECT client_id INTO v_client_id
    FROM clients
    WHERE company_name = 'Datalazo LLC'
    LIMIT 1;

    IF v_client_id IS NULL THEN
        RAISE EXCEPTION 'Client "Datalazo LLC" not found. Run 03_seed_test_client.sql first.';
    END IF;

    -- Verify all accounts exist in client_accounts for this client
    SELECT STRING_AGG(DISTINCT TRIM(s.account), ', ' ORDER BY TRIM(s.account))
    INTO v_missing_accounts
    FROM stg_gj_import s
    LEFT JOIN client_accounts ca
      ON ca.client_id = v_client_id
     AND ca.account_number = TRIM(s.account)
    WHERE ca.client_account_id IS NULL;

    IF v_missing_accounts IS NOT NULL THEN
        RAISE EXCEPTION 'Missing account(s) in client_accounts for Datalazo LLC: %', v_missing_accounts;
    END IF;

    SELECT COUNT(*) INTO v_total FROM stg_gj_import;

    -- Create import batch record
    INSERT INTO import_batches (
        client_id,
        file_name,
        file_type,
        total_records,
        imported_records,
        rejected_records,
        status,
        notes
    )
    VALUES (
        v_client_id,
        'gj_2026_10_datalazo.csv',
        'CSV',
        v_total,
        v_total,
        0,
        'Completed',
        'October 2026 GJ import for Datalazo LLC'
    )
    RETURNING import_batch_id INTO v_batch_id;

    -- Insert transactions linked to the import batch
    INSERT INTO bank_transactions (
        client_id,
        transaction_type,
        transaction_date,
        entity_code,
        account,
        debit,
        credit,
        description,
        reference,
        import_batch_id,
        status
    )
    SELECT
        v_client_id,
        TRIM(transaction_type),
        TO_DATE(TRIM(transaction_date_raw), 'MM/DD/YYYY'),
        NULLIF(TRIM(entity_code), ''),
        TRIM(account),
        debit,
        credit,
        NULLIF(TRIM(description), ''),
        NULLIF(TRIM(reference), ''),
        v_batch_id,
        'Pending'
    FROM stg_gj_import;

    RAISE NOTICE 'Imported % GJ transactions for Datalazo LLC (import_batch_id = %).', v_total, v_batch_id;
END $$;

COMMIT;

