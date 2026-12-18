import { sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"

/**
 * The portfolio migration.
 *
 * Idempotent, and run on first touch of the portfolio layer the same way Books runs
 * its own. It lives here rather than in `lib/db/client.ts` so a parallel pass on the
 * rest of the site never has to touch this file, and so a fresh checkout and a
 * long-lived dev database end up in the same shape.
 */
const STATEMENTS: string[] = [
  `create table if not exists inv_operating (
    id text primary key,
    name text not null,
    company_id text,
    sector text not null default '',
    stage text not null default 'operating',
    ownership_bps integer not null default 10000,
    method text not null default 'formula',
    formula text not null default 'arr_multiple',
    multiple_bps integer not null default 0,
    arr_cents bigint not null default 0,
    ebitda_cents bigint not null default 0,
    revenue_cents bigint not null default 0,
    book_cents bigint not null default 0,
    cash_cents bigint not null default 0,
    debt_cents bigint not null default 0,
    post_money_cents bigint not null default 0,
    invested_cents bigint not null default 0,
    manual_mark_cents bigint not null default 0,
    marked_at text not null,
    note text not null default '',
    liquidity text not null default 'locked',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists inv_operating_company on inv_operating (company_id)`,
  `create table if not exists inv_public (
    id text primary key,
    ticker text not null,
    name text not null,
    shares_milli bigint not null default 0,
    avg_cost_cents bigint not null default 0,
    mark_cents bigint not null default 0,
    mark_at text not null,
    mark_source text not null default '',
    dividend_per_share_cents bigint not null default 0,
    custodian text not null default '',
    account text not null default '',
    liquidity text not null default 't1',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists inv_public_ticker on inv_public (ticker)`,
  `create table if not exists inv_venture (
    id text primary key,
    name text not null,
    instrument text not null default 'safe',
    stage text not null default 'seed',
    status text not null default 'active',
    check_size_cents bigint not null default 0,
    post_money_cents bigint not null default 0,
    valuation_cap_cents bigint not null default 0,
    ownership_bps integer not null default 0,
    pro_rata_rights boolean not null default false,
    current_mark_cents bigint not null default 0,
    exit_proceeds_cents bigint not null default 0,
    lead_investor text not null default '',
    vintage_year integer not null default 2024,
    notes text not null default '',
    marked_at text not null,
    mark_basis text not null default 'manual',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists inv_venture_status on inv_venture (status)`,
  `create index if not exists inv_venture_stage on inv_venture (stage)`,
  `create table if not exists inv_funds (
    id text primary key,
    name text not null,
    manager text not null default '',
    kind text not null default 'buyout',
    commitment_cents bigint not null default 0,
    called_cents bigint not null default 0,
    nav_cents bigint not null default 0,
    distributions_cents bigint not null default 0,
    vintage_year integer not null default 2022,
    liquidity text not null default 'locked',
    marked_at text not null
  )`,
  `create table if not exists inv_real_assets (
    id text primary key,
    name text not null,
    kind text not null default 'real_estate',
    value_cents bigint not null default 0,
    annual_income_cents bigint not null default 0,
    liquidity text not null default 't90',
    marked_at text not null
  )`,
  `create table if not exists inv_cash (
    id text primary key,
    name text not null,
    institution text not null default '',
    balance_cents bigint not null default 0,
    liquidity text not null default 't0'
  )`,
  `create table if not exists inv_liabilities (
    id text primary key,
    name text not null,
    lender text not null default '',
    principal_cents bigint not null default 0,
    outstanding_cents bigint not null default 0,
    rate_bps integer not null default 0,
    maturity text not null default '',
    kind text not null default 'term_loan'
  )`,
  `create table if not exists inv_marks (
    id text primary key,
    holding_kind text not null,
    holding_id text not null,
    at text not null,
    basis text not null,
    value_cents bigint not null default 0,
    note text not null default '',
    actor_name text not null default '',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists inv_marks_holding on inv_marks (holding_kind, holding_id)`,
  `create index if not exists inv_marks_at on inv_marks (at)`,
  `create table if not exists inv_snapshots (
    date text primary key,
    at text not null,
    nav_cents bigint not null default 0,
    assets_cents bigint not null default 0,
    debt_cents bigint not null default 0,
    cash_cents bigint not null default 0,
    liquid_cents bigint not null default 0,
    source text not null default 'manual',
    lines text not null default '{}'
  )`,
  `create index if not exists inv_snapshots_at on inv_snapshots (at)`,
  `create table if not exists inv_meta (
    key text primary key,
    value text not null
  )`,
]

let migrated: Promise<void> | null = null

export async function migrateInvestments() {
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

/** Tables to clear, in an order that respects the implicit foreign keys. */
export const INVESTMENT_TABLES = [
  "inv_meta",
  "inv_snapshots",
  "inv_marks",
  "inv_liabilities",
  "inv_cash",
  "inv_real_assets",
  "inv_funds",
  "inv_venture",
  "inv_public",
  "inv_operating",
]

/** Tests and the demo reset both need a clean portfolio without a second process. */
export async function resetInvestments() {
  await migrateInvestments()
  const db = await getDb()
  for (const table of INVESTMENT_TABLES) await db.execute(sql.raw(`delete from ${table}`))
}
