-- ============================================================
-- DATALAZO BOOKKEEPING
-- Migration 08: Expand audit_log actions for access tracking
-- ============================================================

BEGIN;

ALTER TABLE audit_log
    DROP CONSTRAINT IF EXISTS audit_log_action_check;

ALTER TABLE audit_log
    ADD CONSTRAINT audit_log_action_check
    CHECK (action IN (
        'INSERT',
        'UPDATE',
        'DELETE',
        'POST',
        'EXPORT',
        'IMPORT',
        'LOGIN',
        'LOGIN_FAILED',
        'LOGIN_2FA_SENT',
        'LOGOUT',
        'PASSWORD_RESET'
    ));

CREATE INDEX IF NOT EXISTS idx_audit_log_action_date
    ON audit_log(action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_user_date
    ON audit_log(user_id, created_at DESC);

COMMIT;

