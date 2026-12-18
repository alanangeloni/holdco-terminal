import { mkdir } from "node:fs/promises"
import { sql } from "drizzle-orm"
import type { PgDatabase } from "drizzle-orm/pg-core"
import * as schema from "./schema"

export type Db = PgDatabase<never, typeof schema>

type Loaded = { db: Db; kind: "postgres" | "embedded" }

/** Held on `globalThis` so a dev-server hot reload reuses the open handle. */
const REGISTRY = globalThis as unknown as { __holdcoDb?: Promise<Loaded> }

const MIGRATIONS: string[] = [
  `create table if not exists ops_actors (
    id text primary key,
    name text not null,
    kind text not null,
    job_title text not null default '',
    platform text,
    platform_note text not null default '',
    access_role text not null default 'member',
    status text not null default 'active',
    reports_to_id text,
    email text not null default '',
    notes text not null default '',
    last_checkin_at timestamptz,
    archived_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists ops_memberships (
    id text primary key,
    actor_id text not null,
    company_id text not null,
    access_role text not null default 'member',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists ops_memberships_actor on ops_memberships (actor_id)`,
  `create index if not exists ops_memberships_company on ops_memberships (company_id)`,
  `create table if not exists ops_tasks (
    id text primary key,
    title text not null,
    detail text not null default '',
    company_id text,
    status text not null default 'todo',
    priority text not null default 'normal',
    due_date text,
    assignee_actor_id text,
    created_by_actor_id text,
    blocked_reason text not null default '',
    source_post_id text,
    effort text not null default 'M',
    rank integer not null default 1000,
    tag text not null default '',
    wiki_page_id text,
    kpi_id text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    completed_at timestamptz
  )`,
  // A database created before this pass has the old task table; the columns are
  // added in place so an existing demo book keeps its rows.
  `alter table ops_tasks add column if not exists effort text not null default 'M'`,
  `alter table ops_tasks add column if not exists rank integer not null default 1000`,
  `alter table ops_tasks add column if not exists tag text not null default ''`,
  `alter table ops_tasks add column if not exists wiki_page_id text`,
  `alter table ops_tasks add column if not exists kpi_id text`,
  `create index if not exists ops_tasks_company on ops_tasks (company_id)`,
  `create index if not exists ops_tasks_assignee on ops_tasks (assignee_actor_id)`,
  `create table if not exists ops_subtasks (
    id text primary key,
    task_id text not null,
    title text not null,
    done boolean not null default false,
    rank integer not null default 1000,
    created_at timestamptz not null default now(),
    completed_at timestamptz
  )`,
  `create index if not exists ops_subtasks_task on ops_subtasks (task_id)`,
  `create table if not exists ops_docs (
    id text primary key,
    company_id text,
    kind text not null default 'brief',
    title text not null,
    body text not null default '',
    parent_id text,
    template text not null default '',
    pinned boolean not null default false,
    created_by_actor_id text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    archived_at timestamptz
  )`,
  `create index if not exists ops_docs_company on ops_docs (company_id)`,
  `create index if not exists ops_docs_parent on ops_docs (parent_id)`,
  `create table if not exists ops_task_comments (
    id text primary key,
    task_id text not null,
    author_actor_id text,
    body text not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists ops_task_comments_task on ops_task_comments (task_id)`,
  `create table if not exists ops_channels (
    id text primary key,
    slug text not null,
    name text not null,
    kind text not null default 'channel',
    company_id text,
    description text not null default '',
    created_by_actor_id text,
    created_at timestamptz not null default now(),
    archived_at timestamptz
  )`,
  `create index if not exists ops_channels_company on ops_channels (company_id)`,
  `create table if not exists ops_posts (
    id text primary key,
    channel_id text not null,
    author_actor_id text,
    kind text not null default 'post',
    body text not null,
    parent_post_id text,
    task_id text,
    mentions text[] not null default '{}',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists ops_posts_channel on ops_posts (channel_id)`,
  `create index if not exists ops_posts_created on ops_posts (created_at)`,
  `create table if not exists ops_activity (
    id text primary key,
    actor_id text,
    kind text not null,
    company_id text,
    task_id text,
    channel_id text,
    post_id text,
    message text not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists ops_activity_created on ops_activity (created_at)`,
  `create index if not exists ops_activity_company on ops_activity (company_id)`,
  `create table if not exists ops_agent_tokens (
    id text primary key,
    actor_id text not null,
    label text not null default '',
    prefix text not null,
    token_hash text not null,
    created_at timestamptz not null default now(),
    last_used_at timestamptz,
    revoked_at timestamptz,
    revoked boolean not null default false
  )`,
  `create index if not exists ops_agent_tokens_actor on ops_agent_tokens (actor_id)`,
  `create index if not exists ops_agent_tokens_hash on ops_agent_tokens (token_hash)`,
  `create table if not exists ops_sessions (
    id text primary key,
    actor_id text not null,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null
  )`,
  `create table if not exists ops_meta (
    key text primary key,
    value text not null
  )`,
  `create table if not exists fo_scout_overrides (
    subject_id text primary key,
    scout_ovr integer not null,
    note text not null default '',
    created_by_actor_id text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists fo_scout_overrides_created on fo_scout_overrides (created_at)`,
  `create table if not exists fo_rating_audit (
    id text primary key,
    actor_id text,
    kind text not null,
    subject_id text,
    message text not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists fo_rating_audit_created on fo_rating_audit (created_at)`,
  `create index if not exists fo_rating_audit_subject on fo_rating_audit (subject_id)`,
  `create table if not exists brain_handoffs (
    id text primary key,
    from_actor_id text,
    to_actor_id text,
    company_id text,
    summary text not null,
    blockers text not null default '',
    status text not null default 'open',
    created_at timestamptz not null default now(),
    resolved_at timestamptz
  )`,
  `create index if not exists brain_handoffs_company on brain_handoffs (company_id)`,
  `create index if not exists brain_handoffs_status on brain_handoffs (status)`,
  `create table if not exists brain_decisions (
    id text primary key,
    company_id text,
    title text not null,
    detail text not null default '',
    raised_by_actor_id text,
    status text not null default 'pending',
    decided_by_actor_id text,
    decided_at timestamptz,
    note text not null default '',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists brain_decisions_company on brain_decisions (company_id)`,
  `create index if not exists brain_decisions_status on brain_decisions (status)`,
  `create table if not exists brain_events (
    id text primary key,
    company_id text,
    kind text not null,
    message text not null,
    payload text not null default '{}',
    actor_id text,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists brain_events_created on brain_events (created_at)`,
  `create index if not exists brain_events_company on brain_events (company_id)`,
  `create table if not exists brain_subscriptions (
    id text primary key,
    label text not null,
    url text not null,
    company_id text,
    kinds text[] not null default '{}',
    active boolean not null default true,
    created_by_actor_id text,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists brain_subscriptions_company on brain_subscriptions (company_id)`,
]

/**
 * One connection per server process. A real Postgres wins when DATABASE_URL is
 * set; otherwise the app falls back to an embedded Postgres (PGlite) in a local
 * directory so `npm run dev` and the tests need no setup at all.
 */
export async function getDb(): Promise<Db> {
  const loaded = await load()
  return loaded.db
}

export async function dbKind() {
  return (await load()).kind
}

async function load(): Promise<Loaded> {
  if (!REGISTRY.__holdcoDb) {
    REGISTRY.__holdcoDb = boot().catch((error) => {
      REGISTRY.__holdcoDb = undefined
      throw error
    })
  }
  return REGISTRY.__holdcoDb
}

async function boot(): Promise<Loaded> {
  const url = process.env.DATABASE_URL?.trim()
  let db: Db
  let kind: Loaded["kind"]
  if (url) {
    const { Pool } = await import("pg")
    const { drizzle } = await import("drizzle-orm/node-postgres")
    const pool = new Pool({ connectionString: url, max: 6 })
    db = drizzle(pool, { schema }) as unknown as Db
    kind = "postgres"
  } else {
    const { PGlite } = await import("@electric-sql/pglite")
    const { drizzle } = await import("drizzle-orm/pglite")
    // A directory keeps one copy of the data across dev-server module graphs and
    // restarts. `idb://` would only work in a browser, so the default is disk.
    const dataDir = process.env.HOLDCO_DB_DIR?.trim() || ".data/ops"
    if (dataDir !== ":memory:") await mkdir(dataDir, { recursive: true })
    const client = new PGlite(dataDir === ":memory:" ? undefined : dataDir)
    await client.waitReady
    db = drizzle(client, { schema }) as unknown as Db
    kind = "embedded"
  }
  await migrate(db)
  return { db, kind }
}

export async function migrate(db: Db) {
  for (const statement of MIGRATIONS) await db.execute(sql.raw(statement))
}

/** Tests need a clean slate without a second server process. */
export async function resetDb() {
  const db = await getDb()
  for (const table of [
    "ops_docs",
    "ops_subtasks",
    "ops_posts",
    "ops_channels",
    "ops_task_comments",
    "ops_tasks",
    "ops_activity",
    "ops_agent_tokens",
    "ops_sessions",
    "ops_memberships",
    "ops_actors",
    "ops_meta",
    "fo_scout_overrides",
    "fo_rating_audit",
    "brain_handoffs",
    "brain_decisions",
    "brain_events",
    "brain_subscriptions",
  ]) {
    await db.execute(sql.raw(`delete from ${table}`))
  }
}
