-- ============================================================
-- DATALAZO BOOKKEEPING
-- Migration 10: Saved Client Monthly Report Email Settings
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS client_report_email_settings (
    setting_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id BIGINT NOT NULL UNIQUE
        REFERENCES clients(client_id) ON DELETE CASCADE,
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    recipient_emails TEXT NOT NULL DEFAULT '',
    include_pl BOOLEAN NOT NULL DEFAULT TRUE,
    include_bs BOOLEAN NOT NULL DEFAULT TRUE,
    include_pl_detail BOOLEAN NOT NULL DEFAULT TRUE,
    include_tb BOOLEAN NOT NULL DEFAULT TRUE,
    group_by VARCHAR(20) NOT NULL DEFAULT 'month'
        CHECK (group_by IN ('total', 'month', 'quarter', 'week')),
    last_sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMIT;

