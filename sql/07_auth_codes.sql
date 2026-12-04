-- ============================================================
-- DATALAZO BOOKKEEPING
-- Migration 07: Email 2FA & Password Reset Verification Codes
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS auth_verification_codes (
    code_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL
        REFERENCES users(user_id) ON DELETE CASCADE,
    purpose VARCHAR(30) NOT NULL
        CHECK (purpose IN ('login_2fa', 'password_reset')),
    code_hash TEXT NOT NULL,
    attempts SMALLINT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_auth_codes_user_purpose
    ON auth_verification_codes(user_id, purpose, created_at DESC);

COMMIT;

