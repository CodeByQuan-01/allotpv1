#!/usr/bin/env node
/**
 * AllOTP migration runner.
 *
 * Applies every SQL file in packages/db/src/migrations/ (in filename order)
 * to the database at DATABASE_URL, tracking what has run in a `_migrations`
 * table so it is safe to re-run (idempotent).
 *
 * Usage:
 *   DATABASE_URL=postgres://... node scripts/migrate.mjs
 *   # or against local docker Postgres:
 *   DATABASE_URL=postgres://allotp:allotp@localhost:5433/allotp node scripts/migrate.mjs
 *
 * This is what you point at a managed Postgres (Neon / Supabase / Vercel Postgres)
 * before deploying to Vercel.
 */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Pool } from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(__dirname, "..", "packages", "db", "src", "migrations");

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("ERROR: DATABASE_URL is not set.");
  console.error("  Example: DATABASE_URL=postgres://user:pass@host:5432/dbname node scripts/migrate.mjs");
  process.exit(1);
}

const pool = new Pool({ connectionString });

async function main() {
  const client = await pool.connect();
  try {
    // Tracking table
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      )
    `);

    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    const { rows: applied } = await client.query("SELECT name FROM _migrations");
    const appliedSet = new Set(applied.map((r) => r.name));

    let ran = 0;
    for (const file of files) {
      if (appliedSet.has(file)) {
        console.log(`skip   ${file} (already applied)`);
        continue;
      }
      const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
      console.log(`apply  ${file} ...`);
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("INSERT INTO _migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        ran++;
        console.log(`ok     ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        console.error(`FAIL   ${file}: ${err.message}`);
        throw err;
      }
    }

    console.log(`\nDone. ${ran} new migration(s) applied, ${files.length - ran} already up to date.`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("\nMigration failed:", err.message);
  process.exit(1);
});
