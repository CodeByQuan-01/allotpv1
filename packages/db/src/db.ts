import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://allotp:allotp@localhost:5433/allotp",
  // P2-14: explicit bounds — pg defaults (max 10 per process, NO connect
  // timeout) let a hung Postgres hang queries forever. Two processes × 10
  // conns still fits the dev server's max_connections=30.
  max: 10,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 30_000,
});

export const db = drizzle(pool, { schema });

export { schema };
