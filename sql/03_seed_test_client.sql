-- ============================================================
-- DATALAZO BOOKKEEPING
-- Seed Test Client: Datalazo LLC
-- ============================================================

BEGIN;

DO $$
DECLARE
    v_client_id BIGINT;
BEGIN
    -- Create client if it does not already exist
    SELECT client_id INTO v_client_id
    FROM clients
    WHERE company_name = 'Datalazo LLC'
    LIMIT 1;

    IF v_client_id IS NULL THEN
        INSERT INTO clients (
            company_name,
            legal_name,
            fiscal_year_start_month,
            is_active
        )
        VALUES (
            'Datalazo LLC',
            'Datalazo LLC',
            1,
            TRUE
        )
        RETURNING client_id INTO v_client_id;
    END IF;

    -- Create default client settings
    INSERT INTO client_settings (
        client_id,
        accounting_method,
        currency_code,
        fiscal_year_start_month,
        allow_negative_balances
    )
    VALUES (
        v_client_id,
        'Cash',
        'USD',
        1,
        FALSE
    )
    ON CONFLICT (client_id) DO NOTHING;

    -- Copy root accounts from coa_template (account_level = 0, parent_account_id = NULL)
    INSERT INTO client_accounts (
        client_id,
        parent_account_id,
        account_number,
        account_name,
        account_type,
        sub_type,
        account_level,
        is_active,
        is_custom
    )
    SELECT
        v_client_id,
        NULL,
        t.account_number,
        t.account_name,
        t.account_type,
        t.sub_type,
        0,
        t.is_active,
        FALSE
    FROM coa_template t
    WHERE t.parent_account_number IS NULL
    ON CONFLICT (client_id, account_number) DO NOTHING;

    -- Copy child accounts from coa_template (account_level = 1, linked to parent_account_id)
    INSERT INTO client_accounts (
        client_id,
        parent_account_id,
        account_number,
        account_name,
        account_type,
        sub_type,
        account_level,
        is_active,
        is_custom
    )
    SELECT
        v_client_id,
        p.client_account_id,
        t.account_number,
        t.account_name,
        t.account_type,
        t.sub_type,
        1,
        t.is_active,
        FALSE
    FROM coa_template t
    JOIN client_accounts p
      ON p.client_id = v_client_id
     AND p.account_number = t.parent_account_number
    WHERE t.parent_account_number IS NOT NULL
    ON CONFLICT (client_id, account_number) DO NOTHING;
END $$;

COMMIT;

