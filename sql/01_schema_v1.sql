-- ============================================================
-- DATALAZO BOOKKEEPING
-- PostgreSQL Database Schema
-- Version 1.0
-- ============================================================

BEGIN;

-- Remove legacy table if it was previously created
DROP TABLE IF EXISTS clientaccounts;

-- ============================================================
-- 1. CLIENT MANAGEMENT
-- ============================================================

CREATE TABLE clients (
    client_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_name VARCHAR(200) NOT NULL,
    legal_name VARCHAR(200),
    ein VARCHAR(20),
    address VARCHAR(300),
    city VARCHAR(100),
    state VARCHAR(50),
    zip_code VARCHAR(20),
    phone VARCHAR(30),
    email VARCHAR(200),
    fiscal_year_start_month SMALLINT NOT NULL DEFAULT 1
        CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 2. CLIENT SETTINGS
-- ============================================================

CREATE TABLE client_settings (
    client_setting_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id BIGINT NOT NULL UNIQUE
        REFERENCES clients(client_id) ON DELETE CASCADE,
    accounting_method VARCHAR(20) NOT NULL DEFAULT 'Cash'
        CHECK (accounting_method IN ('Cash', 'Accrual')),
    currency_code VARCHAR(3) NOT NULL DEFAULT 'USD',
    fiscal_year_start_month SMALLINT NOT NULL DEFAULT 1
        CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
    allow_negative_balances BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 3. USERS
-- ============================================================

CREATE TABLE users (
    user_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(200) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(30) NOT NULL DEFAULT 'Bookkeeper'
        CHECK (role IN ('Administrator', 'Bookkeeper', 'Reviewer')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 4. USER CLIENT ACCESS
-- ============================================================

CREATE TABLE user_client_access (
    user_client_access_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL
        REFERENCES users(user_id) ON DELETE CASCADE,
    client_id BIGINT NOT NULL
        REFERENCES clients(client_id) ON DELETE CASCADE,
    access_role VARCHAR(30) NOT NULL DEFAULT 'Bookkeeper'
        CHECK (access_role IN ('Administrator', 'Bookkeeper', 'Viewer')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE(user_id, client_id)
);

-- ============================================================
-- 5. MASTER CHART OF ACCOUNTS
-- ============================================================

CREATE TABLE coa_template (
    coa_template_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_number VARCHAR(30) NOT NULL UNIQUE,
    account_name VARCHAR(150) NOT NULL,
    account_type VARCHAR(50) NOT NULL,
    sub_type VARCHAR(100),
    account_level INTEGER NOT NULL DEFAULT 0
        CHECK (account_level >= 0),
    parent_account_number VARCHAR(30),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_coa_template_parent
        FOREIGN KEY (parent_account_number)
        REFERENCES coa_template(account_number)
        ON DELETE RESTRICT
);

-- ============================================================
-- 6. CLIENT CHART OF ACCOUNTS
-- ============================================================

CREATE TABLE client_accounts (
    client_account_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id BIGINT NOT NULL
        REFERENCES clients(client_id) ON DELETE CASCADE,

    parent_account_id BIGINT,

    account_number VARCHAR(30) NOT NULL,
    account_name VARCHAR(150) NOT NULL,
    account_type VARCHAR(50) NOT NULL,
    sub_type VARCHAR(100),
    account_level INTEGER NOT NULL DEFAULT 0
        CHECK (account_level >= 0),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE(client_id, account_number),
    UNIQUE(client_id, client_account_id),

    CONSTRAINT fk_client_account_parent
        FOREIGN KEY (client_id, parent_account_id)
        REFERENCES client_accounts(client_id, client_account_id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_client_account_parent_level
        CHECK (
            (account_level = 0 AND parent_account_id IS NULL)
            OR
            (account_level > 0 AND parent_account_id IS NOT NULL)
        )
);

-- ============================================================
-- 7. IMPORT BATCHES
-- ============================================================

CREATE TABLE import_batches (
    import_batch_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id BIGINT NOT NULL
        REFERENCES clients(client_id) ON DELETE RESTRICT,

    file_name VARCHAR(255) NOT NULL,
    file_type VARCHAR(20),
    import_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    total_records INTEGER NOT NULL DEFAULT 0,
    imported_records INTEGER NOT NULL DEFAULT 0,
    rejected_records INTEGER NOT NULL DEFAULT 0,

    status VARCHAR(20) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Processing', 'Completed', 'Failed')),

    notes TEXT,

    UNIQUE(client_id, import_batch_id)
);

-- ============================================================
-- 8. BANK TRANSACTIONS
-- Your existing GJ transaction structure
-- ============================================================

CREATE TABLE bank_transactions (
    transaction_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    client_id BIGINT NOT NULL
        REFERENCES clients(client_id) ON DELETE RESTRICT,

    transaction_type VARCHAR(2) NOT NULL DEFAULT 'GJ'
        CHECK (transaction_type = 'GJ'),

    transaction_date DATE NOT NULL,

    entity_code VARCHAR(30) DEFAULT NULL,

    account VARCHAR(30) NOT NULL,

    debit NUMERIC(18,2) DEFAULT NULL,
    credit NUMERIC(18,2) DEFAULT NULL,

    description VARCHAR(500),
    reference VARCHAR(100),

    import_batch_id BIGINT,

    status VARCHAR(20) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Approved', 'Posted', 'Void')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE(client_id, transaction_id),

    CONSTRAINT fk_transaction_account
        FOREIGN KEY (client_id, account)
        REFERENCES client_accounts(client_id, account_number)
        ON DELETE RESTRICT,

    CONSTRAINT fk_transaction_import
        FOREIGN KEY (client_id, import_batch_id)
        REFERENCES import_batches(client_id, import_batch_id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_debit_credit
        CHECK (
            COALESCE(debit, 0) >= 0
            AND COALESCE(credit, 0) >= 0
            AND (
                (COALESCE(debit, 0) > 0 AND COALESCE(credit, 0) = 0)
                OR
                (COALESCE(credit, 0) > 0 AND COALESCE(debit, 0) = 0)
            )
        )
);

-- ============================================================
-- 9. EXPORT BATCHES
-- ============================================================

CREATE TABLE export_batches (
    export_batch_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id BIGINT NOT NULL
        REFERENCES clients(client_id) ON DELETE RESTRICT,

    destination_name VARCHAR(150),
    destination_database VARCHAR(150),
    file_name VARCHAR(255),

    export_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    total_records INTEGER NOT NULL DEFAULT 0,

    status VARCHAR(20) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Completed', 'Failed')),

    notes TEXT,

    UNIQUE(client_id, export_batch_id)
);

-- ============================================================
-- 10. DOCUMENT TYPES
-- ============================================================

CREATE TABLE document_types (
    document_type_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    document_type_name VARCHAR(100) NOT NULL UNIQUE,
    description VARCHAR(300),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- ============================================================
-- 11. DOCUMENTS
-- ============================================================

CREATE TABLE documents (
    document_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    client_id BIGINT NOT NULL
        REFERENCES clients(client_id) ON DELETE RESTRICT,

    document_type_id BIGINT
        REFERENCES document_types(document_type_id) ON DELETE SET NULL,

    file_name VARCHAR(255) NOT NULL,
    original_file_name VARCHAR(255),
    file_path TEXT NOT NULL,
    file_extension VARCHAR(20),
    file_size BIGINT,

    document_date DATE,
    tax_year INTEGER,

    uploaded_by BIGINT
        REFERENCES users(user_id) ON DELETE SET NULL,

    upload_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    status VARCHAR(20) NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Archived', 'Deleted')),

    notes TEXT,

    UNIQUE(client_id, document_id)
);

-- ============================================================
-- 12. TRANSACTION ATTACHMENTS
-- ============================================================

CREATE TABLE transaction_attachments (
    transaction_attachment_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    client_id BIGINT NOT NULL,

    transaction_id BIGINT NOT NULL,
    document_id BIGINT NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_attachment_transaction
        FOREIGN KEY (client_id, transaction_id)
        REFERENCES bank_transactions(client_id, transaction_id)
        ON DELETE CASCADE,

    CONSTRAINT fk_attachment_document
        FOREIGN KEY (client_id, document_id)
        REFERENCES documents(client_id, document_id)
        ON DELETE CASCADE,

    UNIQUE(transaction_id, document_id)
);

-- ============================================================
-- 13. FISCAL PERIODS
-- ============================================================

CREATE TABLE fiscal_periods (
    fiscal_period_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    client_id BIGINT NOT NULL
        REFERENCES clients(client_id) ON DELETE RESTRICT,

    fiscal_year INTEGER NOT NULL,
    period_number SMALLINT NOT NULL
        CHECK (period_number BETWEEN 1 AND 13),

    period_name VARCHAR(50) NOT NULL,

    start_date DATE NOT NULL,
    end_date DATE NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'Open'
        CHECK (status IN ('Open', 'Closed')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CHECK (end_date >= start_date),

    UNIQUE(client_id, fiscal_year, period_number),
    UNIQUE(client_id, fiscal_period_id)
);

-- ============================================================
-- 14. MONTHLY CLOSING
-- ============================================================

CREATE TABLE monthly_closing (
    monthly_closing_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    client_id BIGINT NOT NULL,

    fiscal_period_id BIGINT NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'Open'
        CHECK (status IN ('Open', 'In Progress', 'Reviewed', 'Closed')),

    assigned_to BIGINT
        REFERENCES users(user_id) ON DELETE SET NULL,

    reviewed_by BIGINT
        REFERENCES users(user_id) ON DELETE SET NULL,

    closing_date TIMESTAMPTZ,
    notes TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE(client_id, fiscal_period_id),

    FOREIGN KEY (client_id, fiscal_period_id)
        REFERENCES fiscal_periods(client_id, fiscal_period_id)
        ON DELETE RESTRICT
);

-- ============================================================
-- 15. ACCOUNT MAPPINGS
-- ============================================================

CREATE TABLE account_mappings (
    account_mapping_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    client_id BIGINT NOT NULL,

    match_type VARCHAR(30) NOT NULL
        CHECK (match_type IN ('Description', 'Vendor', 'Reference')),

    match_value VARCHAR(300) NOT NULL,

    account_number VARCHAR(30) NOT NULL,

    confidence NUMERIC(5,2),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_mapping_account
        FOREIGN KEY (client_id, account_number)
        REFERENCES client_accounts(client_id, account_number)
        ON DELETE RESTRICT,

    UNIQUE(client_id, match_type, match_value),

    CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 100)
);

-- ============================================================
-- 16. AUDIT LOG
-- ============================================================

CREATE TABLE audit_log (
    audit_log_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    client_id BIGINT
        REFERENCES clients(client_id) ON DELETE SET NULL,

    user_id BIGINT
        REFERENCES users(user_id) ON DELETE SET NULL,

    table_name VARCHAR(100) NOT NULL,
    record_id BIGINT,

    action VARCHAR(30) NOT NULL
        CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'POST', 'EXPORT', 'IMPORT')),

    old_values JSONB,
    new_values JSONB,

    ip_address INET,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- INDEXES
-- ============================================================

-- Clients
CREATE INDEX idx_clients_company_name
    ON clients(company_name);

-- User access
CREATE INDEX idx_user_client_access_client
    ON user_client_access(client_id);

-- Client accounts
CREATE INDEX idx_client_accounts_client
    ON client_accounts(client_id);

CREATE INDEX idx_client_accounts_type
    ON client_accounts(client_id, account_type);

CREATE INDEX idx_client_accounts_parent
    ON client_accounts(client_id, parent_account_id);

-- Bank transactions
CREATE INDEX idx_bank_transactions_client_date
    ON bank_transactions(client_id, transaction_date);

CREATE INDEX idx_bank_transactions_account_date
    ON bank_transactions(client_id, account, transaction_date);

CREATE INDEX idx_bank_transactions_status
    ON bank_transactions(client_id, status);

CREATE INDEX idx_bank_transactions_entity
    ON bank_transactions(client_id, entity_code);

CREATE INDEX idx_bank_transactions_import
    ON bank_transactions(import_batch_id);

-- Imports and exports
CREATE INDEX idx_import_batches_client_date
    ON import_batches(client_id, import_date);

CREATE INDEX idx_export_batches_client_date
    ON export_batches(client_id, export_date);

-- Documents
CREATE INDEX idx_documents_client
    ON documents(client_id);

CREATE INDEX idx_documents_type
    ON documents(document_type_id);

-- Fiscal periods
CREATE INDEX idx_fiscal_periods_dates
    ON fiscal_periods(client_id, start_date, end_date);

-- Monthly closing
CREATE INDEX idx_monthly_closing_status
    ON monthly_closing(client_id, status);

-- Account mappings
CREATE INDEX idx_account_mappings_lookup
    ON account_mappings(client_id, match_type, match_value);

-- Audit
CREATE INDEX idx_audit_log_client_date
    ON audit_log(client_id, created_at);

CREATE INDEX idx_audit_log_record
    ON audit_log(table_name, record_id);

-- ============================================================
-- INITIAL DOCUMENT TYPES
-- ============================================================

INSERT INTO document_types (document_type_name, description)
VALUES
    ('Bank Statement', 'Bank account statements'),
    ('Credit Card Statement', 'Credit card statements'),
    ('Invoice', 'Vendor invoices'),
    ('Receipt', 'Expense receipts'),
    ('Check', 'Check images and copies'),
    ('1099', '1099 tax documents'),
    ('W2', 'W2 tax documents'),
    ('Other', 'Other accounting documents')
ON CONFLICT (document_type_name) DO NOTHING;

COMMIT;

-- ============================================================
-- END OF DATABASE SCHEMA
-- ============================================================

