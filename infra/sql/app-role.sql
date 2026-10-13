-- Least-privilege runtime role for the API and jobs. Run by the migration
-- (owner) role after every `prisma migrate deploy`; idempotent.
-- The password is set out of band (from Secrets Manager), never here.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'petauto_app') THEN
    CREATE ROLE petauto_app LOGIN;
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO petauto_app', current_database());
END $$;

GRANT USAGE ON SCHEMA public TO petauto_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO petauto_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO petauto_app;

-- History can't be rewritten by the application, even if it is compromised:
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditLog", "RewardEvent" FROM petauto_app; -- append-only
REVOKE DELETE, TRUNCATE ON "Visit" FROM petauto_app;                              -- clinical records are never deleted
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "_prisma_migrations" FROM petauto_app; -- schema history
-- PostGIS reference data is read-only.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON spatial_ref_sys FROM petauto_app;
