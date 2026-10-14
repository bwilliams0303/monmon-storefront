-- Least-privilege database role for the running site (Neon staging/production).
--
-- The site and the hold-expiry cron only read and write rows. They never create, alter or drop
-- tables, so they connect as `monmon_app`, which can do exactly that and nothing more. Migrations
-- keep using the branch owner role (the STAGING_/PRODUCTION_DATABASE_URL GitHub secrets).
--
-- Run it as the branch OWNER role (e.g. neondb_owner), on each Neon branch separately (roles
-- are per branch). It is safe to re-run: it creates the role if missing, resets its password and
-- re-applies the grants. Normally run through scripts/db/create-app-role.sh, which supplies the
-- password; by hand:
--
--   psql "$OWNER_URL" -v ON_ERROR_STOP=1 -v app_password="$APP_PASSWORD" -f scripts/db/app-role.sql

\set ON_ERROR_STOP on

\if :{?app_password}
\else
  \echo 'app_password is not set. Pass -v app_password=... (see the header of this file).'
  \quit
\endif

SELECT 'CREATE ROLE monmon_app'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'monmon_app')
\gexec

-- A plain login role: no superuser, no CREATEDB/CREATEROLE, no replication, not neon_superuser.
-- Those attributes can't be named here: Postgres lets only a role that has an attribute set it,
-- even to turn it off (SUPERUSER needs a superuser), and the Neon owner isn't a superuser. A new
-- role starts without any of them, so they are checked below instead.
ALTER ROLE monmon_app WITH LOGIN PASSWORD :'app_password';
DO $$
BEGIN
  IF EXISTS (
    SELECT FROM pg_roles
    WHERE rolname = 'monmon_app'
      AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'monmon_app has SUPERUSER, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS; drop it and re-run';
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'neon_superuser')
     AND pg_has_role('monmon_app', 'neon_superuser', 'MEMBER') THEN
    RAISE EXCEPTION 'monmon_app is a member of neon_superuser; drop it and re-run';
  END IF;
END
$$;
-- Fail fast rather than letting a stuck query hold connections.
ALTER ROLE monmon_app SET statement_timeout = '30s';

-- Nobody but the owner may create objects in the schema (Postgres 15+ default, made explicit).
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- Connect, and see the schema.
SELECT format('GRANT CONNECT ON DATABASE %I TO monmon_app', current_database())
\gexec
GRANT USAGE ON SCHEMA public TO monmon_app;

-- Row access on every table that exists now, and on tables future migrations create
-- (default privileges apply to objects the role running this script creates later).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO monmon_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO monmon_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO monmon_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO monmon_app;

-- Drizzle's migration bookkeeping (schema "drizzle") stays off-limits.
\echo 'monmon_app is ready.'
