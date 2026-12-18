import { sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"

/**
 * The capital and deals migration.
 *
 * Idempotent, and run on first touch of either layer, the same way the Books ledger
 * owns its own DDL. Keeping it here means the parallel work on the rest of the site
 * never has to edit the shared migration list, and a fresh checkout and a long-lived
 * dev database still end up in the same shape.
 */
const STATEMENTS: string[] = [
  `create table if not exists cp_pool (
    id text primary key,
    deployable_cash bigint not null default 0,
    target_roic_bps integer not null default 2000,
    target_irr_bps integer not null default 2500,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists cp_ledger (
    id text primary key,
    kind text not null,
    direction text not null,
    counterparty text not null default '',
    company_id text,
    principal bigint not null default 0,
    rate_bps integer not null default 0,
    balance bigint not null default 0,
    status text not null default 'active',
    effective_date text not null,
    note text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists cp_ledger_status on cp_ledger (status)`,
  `create index if not exists cp_ledger_company on cp_ledger (company_id)`,
  `create table if not exists dl_deals (
    id text primary key,
    name text not null,
    niche text not null default '',
    stage text not null default 'sourced',
    arr bigint not null default 0,
    ebitda bigint not null default 0,
    churn_bps integer not null default 0,
    asking_price bigint not null default 0,
    owner text not null default '',
    seller_financing_bps integer not null default 0,
    debt_bps integer not null default 0,
    interest_bps integer not null default 0,
    arr_growth_bps integer not null default 0,
    margin_expansion_bps integer not null default 0,
    exit_multiple_bps integer not null default 60000,
    hold_years integer not null default 5,
    d_financial boolean not null default false,
    d_tech boolean not null default false,
    d_legal boolean not null default false,
    d_concentration boolean not null default false,
    d_churn boolean not null default false,
    notes text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists dl_deals_stage on dl_deals (stage)`,
  `create table if not exists dl_incubations (
    id text primary key,
    name text not null,
    thesis text not null default '',
    lead text not null default '',
    stage text not null default 'concept',
    capital_cap bigint not null default 0,
    spent bigint not null default 0,
    weekly_mrr bigint not null default 0,
    weekly_users integer not null default 0,
    kill_criteria text not null default '',
    notes text not null default '',
    spun_out_company_id text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists dl_incubations_stage on dl_incubations (stage)`,
  `create table if not exists cp_meta (
    key text primary key,
    value text not null
  )`,
]

let migrated: Promise<void> | null = null

export async function migrateCapital() {
  if (!migrated) {
    migrated = run().catch((error) => {
      migrated = null
      throw error
    })
  }
  return migrated
}

async function run() {
  const db = await getDb()
  for (const statement of STATEMENTS) await db.execute(sql.raw(statement))
}

/** Tables to clear, children first. Used by the test helper, not by a screen. */
export const CAPITAL_TABLES = ["cp_ledger", "dl_deals", "dl_incubations", "cp_meta", "cp_pool"]

/** Forget the memo so a suite can re-run the migration against a fresh database. */
export function forgetCapitalMigration() {
  migrated = null
}
