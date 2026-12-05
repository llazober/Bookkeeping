-- ============================================================
-- DATALAZO / VRT SERVICES BOOKKEEPING
-- Migration 11: Add CRM cust_id to clients for Document Upload
-- ============================================================

BEGIN;

ALTER TABLE clients
    ADD COLUMN IF NOT EXISTS cust_id VARCHAR(50);

UPDATE clients SET cust_id = 'CUST-4059' WHERE LOWER(company_name) LIKE 'toirak%';
UPDATE clients SET cust_id = 'CUST-4060' WHERE LOWER(company_name) LIKE 'd''payano%';
UPDATE clients SET cust_id = 'CUST-4061' WHERE LOWER(company_name) LIKE 'datalazo%';

COMMIT;

