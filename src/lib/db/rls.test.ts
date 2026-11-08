import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import { afterAll, describe, expect, it } from "vitest";
import { createPool } from "./connect";
import * as schema from "./schema";

// Integration tests: run only when a database is available (see db.test.ts).
//
// Row level security is a backstop. It is ENABLED (not FORCED) on every table with one policy,
// for the site's own role `monmon_app`, so the table owner (the migration role) and monmon_app
// keep full access while any other role sees and changes nothing.
const databaseUrl = process.env.DATABASE_URL;

const tableNames = Object.values(schema as Record<string, unknown>)
  .filter((value): value is PgTable => is(value, PgTable))
  .map((table) => getTableConfig(table).name);

describe.skipIf(!databaseUrl)("row level security (integration)", () => {
  const pool = createPool(databaseUrl ?? "postgres://unused@localhost/unused");
  afterAll(() => pool.end());

  it("finds the tables in schema.ts", () => {
    expect(tableNames.length).toBeGreaterThan(20);
  });

  it("has RLS enabled (not forced) on every table in schema.ts", async () => {
    const { rows } = await pool.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = any($1)`,
      [tableNames],
    );
    expect(rows.map((r) => r.relname).sort()).toEqual([...tableNames].sort());
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
    expect(rows.filter((r) => r.relforcerowsecurity).map((r) => r.relname)).toEqual([]);
  });

  it("gives every table exactly one policy, for monmon_app only", async () => {
    // A table without it would be unreadable to the deployed site (it connects as monmon_app).
    const { rows } = await pool.query<{ tablename: string; roles: string[] }>(
      "select tablename, roles::text[] as roles from pg_policies where schemaname = 'public'",
    );
    for (const name of tableNames) {
      const policies = rows.filter((r) => r.tablename === name);
      expect(policies, name).toHaveLength(1);
      expect(policies[0].roles).toEqual(["monmon_app"]);
    }
  });

  it("shows another role no rows and refuses its writes", async () => {
    // Local `postgres` is a superuser and a superuser (like the owner) bypasses RLS, so this test
    // switches to a throwaway role that is neither. Everything runs in one transaction that is
    // rolled back, so the role and the row never outlive the test.
    const role = `rls_probe_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(`create role ${role} nologin`);
      await client.query(`grant select, insert on collections to ${role}`);
      await client.query(`grant usage on all sequences in schema public to ${role}`);

      await client.query("insert into collections (slug, name) values ('rls-probe', 'RLS probe')");
      const asOwner = await client.query("select 1 from collections where slug = 'rls-probe'");
      expect(asOwner.rowCount).toBe(1);

      await client.query(`set local role ${role}`);
      const asProbe = await client.query("select 1 from collections");
      expect(asProbe.rowCount).toBe(0);

      await client.query("savepoint probe_insert");
      await expect(
        client.query("insert into collections (slug, name) values ('rls-probe-2', 'nope')"),
      ).rejects.toThrow(/row-level security/);
      await client.query("rollback to savepoint probe_insert");
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("lets monmon_app read and write", async () => {
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("grant select, insert on collections to monmon_app");
      await client.query("grant usage on all sequences in schema public to monmon_app");
      await client.query("set local role monmon_app");
      await client.query("insert into collections (slug, name) values ('rls-app', 'RLS app')");
      const rows = await client.query("select 1 from collections where slug = 'rls-app'");
      expect(rows.rowCount).toBe(1);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});
