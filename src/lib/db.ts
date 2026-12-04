import { Pool } from "pg";

const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

export const dbConfigured = () => url().length > 0;

type Cache = { pool?: Pool; ready?: Promise<void> };
const g = globalThis as unknown as { __pos?: Cache };
const cache: Cache = (g.__pos ??= {});

const SCHEMA = `
create table if not exists items (
  id text primary key,
  kind text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists items_kind on items (kind);
create table if not exists files (
  id text primary key,
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create table if not exists login_attempts (
  ts timestamptz not null default now()
);
`;

/** The connection pool, with tables created on first use. */
export async function db(): Promise<Pool> {
  if (!dbConfigured()) throw new Error("DATABASE_URL is not set");
  cache.pool ??= new Pool({ connectionString: url(), max: 3, idleTimeoutMillis: 10_000 });
  cache.ready ??= cache.pool
    .query(SCHEMA)
    .then(() => undefined)
    .catch((e) => {
      cache.ready = undefined;
      throw e;
    });
  await cache.ready;
  return cache.pool;
}
