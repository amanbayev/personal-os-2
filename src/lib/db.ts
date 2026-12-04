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
create table if not exists users (
  id text primary key,
  name text not null,
  pin_hash text not null unique,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
create table if not exists meta (
  key text primary key,
  value text not null
);
alter table login_attempts add column if not exists kind text not null default 'admin';
alter table login_attempts add column if not exists ip text not null default '';
alter table files add column if not exists user_id text not null default '';
alter table items add column if not exists user_id text not null default '';
do $$ begin
  -- Records belong to a user; '' marks those made before users existed.
  if exists (select 1 from pg_constraint where conname = 'items_pkey' and array_length(conkey, 1) = 1) then
    alter table items drop constraint items_pkey;
    alter table items add primary key (user_id, id);
  end if;
end $$;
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
