import { sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"

/**
 * The corporate structure's DDL.
 *
 * Idempotent, and run on first touch of the structure layer the same way the
 * Books layer migrates its own tables, so a fresh checkout and a long-lived dev
 * database end up in the same shape without a separate migration step.
 */
const STATEMENTS: string[] = [
  `create table if not exists cs_entities (
    id text primary key,
    name text not null,
    code text not null,
    entity_type text not null,
    jurisdiction text not null default '',
    company_id text,
    intercompany_note text not null default '',
    revenue integer not null default 0,
    net_income integer not null default 0,
    cash integer not null default 0,
    debt integer not null default 0,
    receivables integer not null default 0,
    seeded integer not null default 0,
    archived integer not null default 0,
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists cs_entities_company on cs_entities (company_id)`,
  `create table if not exists cs_edges (
    id text primary key,
    parent_id text not null,
    child_id text not null,
    ownership_bps integer not null default 10000,
    voting_bps integer not null default 10000,
    consolidation_method text not null default 'FULL',
    management_fee_annual integer not null default 0,
    dividend_upstream_annual integer not null default 0,
    intercompany_loan_balance integer not null default 0,
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists cs_edges_parent on cs_edges (parent_id)`,
  `create index if not exists cs_edges_child on cs_edges (child_id)`,
  `create table if not exists cs_audit (
    id text primary key,
    at timestamptz not null default now(),
    actor_id text not null,
    actor_name text not null default '',
    kind text not null,
    action text not null,
    summary text not null,
    entity_id text
  )`,
  `create index if not exists cs_audit_at on cs_audit (at)`,
]

let ready: Promise<void> | null = null

/** Migrate once per process; every entry point awaits this before it queries. */
export function migrateStructure() {
  if (!ready) {
    ready = (async () => {
      const db = await getDb()
      for (const statement of STATEMENTS) await db.execute(sql.raw(statement))
    })().catch((error) => {
      ready = null
      throw error
    })
  }
  return ready
}
