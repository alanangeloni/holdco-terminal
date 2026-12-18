import { sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"

/**
 * The CRM's DDL.
 *
 * Idempotent and run on first touch of the CRM layer, the way the corporate
 * structure and the books migrate their own tables, so a fresh checkout and a
 * long-lived dev database end up in the same shape without a separate step. The
 * CRM never alters an existing table: it only adds its own.
 */
const STATEMENTS: string[] = [
  `create table if not exists crm_accounts (
    id text primary key,
    company_id text not null,
    name text not null,
    segment text not null default '',
    lifecycle text not null default 'prospect',
    health text not null default 'healthy',
    health_score integer not null default 80,
    acv integer not null default 0,
    arr integer not null default 0,
    renewal_date text,
    owner_actor_id text,
    industry text not null default '',
    notes text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists crm_accounts_company on crm_accounts (company_id)`,
  `create index if not exists crm_accounts_owner on crm_accounts (owner_actor_id)`,
  `create table if not exists crm_contacts (
    id text primary key,
    company_id text not null,
    account_id text not null,
    name text not null,
    title text not null default '',
    email text not null default '',
    phone text not null default '',
    role text not null default '',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists crm_contacts_company on crm_contacts (company_id)`,
  `create index if not exists crm_contacts_account on crm_contacts (account_id)`,
  `create table if not exists crm_deals (
    id text primary key,
    company_id text not null,
    account_id text,
    account_name text not null default '',
    name text not null,
    stage text not null default 'lead',
    amount integer not null default 0,
    probability integer not null default -1,
    owner_actor_id text,
    next_step text not null default '',
    expected_close text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    closed_at timestamptz,
    touched_at timestamptz not null default now()
  )`,
  `create index if not exists crm_deals_company on crm_deals (company_id)`,
  `create index if not exists crm_deals_stage on crm_deals (stage)`,
  `create index if not exists crm_deals_owner on crm_deals (owner_actor_id)`,
  `create index if not exists crm_deals_account on crm_deals (account_id)`,
  `create table if not exists crm_activity (
    id text primary key,
    company_id text not null,
    account_id text,
    deal_id text,
    kind text not null default 'note',
    subject text not null default '',
    body text not null default '',
    actor_actor_id text,
    at timestamptz not null default now(),
    created_at timestamptz not null default now()
  )`,
  `create index if not exists crm_activity_company on crm_activity (company_id)`,
  `create index if not exists crm_activity_account on crm_activity (account_id)`,
  `create index if not exists crm_activity_deal on crm_activity (deal_id)`,
  `create index if not exists crm_activity_at on crm_activity (at)`,
  `create table if not exists crm_board (
    id text primary key,
    company_id text not null,
    title text not null,
    detail text not null default '',
    owner_actor_id text,
    status text not null default 'in_progress',
    priority text not null default 'medium',
    due_date text,
    progress integer not null default 0,
    blocked_since timestamptz,
    escalated_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    completed_at timestamptz
  )`,
  `create index if not exists crm_board_company on crm_board (company_id)`,
  `create index if not exists crm_board_owner on crm_board (owner_actor_id)`,
  `create table if not exists crm_rules (
    id text primary key,
    company_id text,
    name text not null,
    trigger text not null,
    condition text not null default '',
    threshold_days integer not null default 0,
    action text not null,
    action_note text not null default '',
    active boolean not null default true,
    created_by_actor_id text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists crm_rules_company on crm_rules (company_id)`,
  `create table if not exists crm_runs (
    id text primary key,
    rule_id text not null,
    rule_name text not null default '',
    company_id text,
    fired_at timestamptz not null default now(),
    target_id text,
    target_label text not null default '',
    summary text not null default '',
    result text not null default 'fired'
  )`,
  `create index if not exists crm_runs_rule on crm_runs (rule_id)`,
  `create index if not exists crm_runs_fired on crm_runs (fired_at)`,
  `create table if not exists crm_quotas (
    actor_id text primary key,
    company_id text,
    quota integer not null default 0
  )`,
]

const TABLES = ["crm_runs", "crm_rules", "crm_board", "crm_activity", "crm_deals", "crm_contacts", "crm_accounts", "crm_quotas"]

let ready: Promise<void> | null = null

/** Migrate once per process; every entry point awaits this before it queries. */
export function migrateCrm() {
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

/** Tests need a clean CRM without a second database; the marker is cleared too. */
export async function resetCrm() {
  await migrateCrm()
  const db = await getDb()
  for (const table of TABLES) await db.execute(sql.raw(`delete from ${table}`))
}
