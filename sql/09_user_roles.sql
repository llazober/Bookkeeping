-- ============================================================
-- DATALAZO BOOKKEEPING
-- Migration 09: Add 'Client' role to users for company-scoped access
-- ============================================================

BEGIN;

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_role_check;

ALTER TABLE users
    ADD CONSTRAINT users_role_check
    CHECK (role IN ('Administrator', 'Bookkeeper', 'Reviewer', 'Client'));

COMMIT;

