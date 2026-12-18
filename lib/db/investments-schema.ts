import { bigint, boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/**
 * The portfolio tables.
 *
 * They are prefixed `inv_` and live beside the command center and Books rather than
 * inside either, so the portfolio can grow without touching a table those two own.
 * Money is an integer number of minor units, ownership is basis points, share counts
 * are thousandths, and a multiple is basis points of a multiple — the same
 * conventions `lib/investments/types.ts` states, so nothing round-trips a float.
 */

const money = (name: string) => bigint(name, { mode: "number" })
const stamp = (name: string) => timestamp(name, { withTimezone: true })

export const invOperating = pgTable(
  "inv_operating",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    companyId: text("company_id"),
    sector: text("sector").notNull().default(""),
    stage: text("stage").notNull().default("operating"),
    ownershipBps: integer("ownership_bps").notNull().default(10000),
    method: text("method").notNull().default("formula"),
    formula: text("formula").notNull().default("arr_multiple"),
    multipleBps: integer("multiple_bps").notNull().default(0),
    arrCents: money("arr_cents").notNull().default(0),
    ebitdaCents: money("ebitda_cents").notNull().default(0),
    revenueCents: money("revenue_cents").notNull().default(0),
    bookCents: money("book_cents").notNull().default(0),
    cashCents: money("cash_cents").notNull().default(0),
    debtCents: money("debt_cents").notNull().default(0),
    postMoneyCents: money("post_money_cents").notNull().default(0),
    investedCents: money("invested_cents").notNull().default(0),
    manualMarkCents: money("manual_mark_cents").notNull().default(0),
    markedAt: text("marked_at").notNull(),
    note: text("note").notNull().default(""),
    liquidity: text("liquidity").notNull().default("locked"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("inv_operating_company").on(table.companyId)],
)

export const invPublic = pgTable(
  "inv_public",
  {
    id: text("id").primaryKey(),
    ticker: text("ticker").notNull(),
    name: text("name").notNull(),
    sharesMilli: bigint("shares_milli", { mode: "number" }).notNull().default(0),
    avgCostCents: money("avg_cost_cents").notNull().default(0),
    markCents: money("mark_cents").notNull().default(0),
    markAt: text("mark_at").notNull(),
    markSource: text("mark_source").notNull().default(""),
    dividendPerShareCents: money("dividend_per_share_cents").notNull().default(0),
    custodian: text("custodian").notNull().default(""),
    account: text("account").notNull().default(""),
    liquidity: text("liquidity").notNull().default("t1"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("inv_public_ticker").on(table.ticker)],
)

export const invVenture = pgTable(
  "inv_venture",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    instrument: text("instrument").notNull().default("safe"),
    stage: text("stage").notNull().default("seed"),
    status: text("status").notNull().default("active"),
    checkSizeCents: money("check_size_cents").notNull().default(0),
    postMoneyCents: money("post_money_cents").notNull().default(0),
    valuationCapCents: money("valuation_cap_cents").notNull().default(0),
    ownershipBps: integer("ownership_bps").notNull().default(0),
    proRataRights: boolean("pro_rata_rights").notNull().default(false),
    currentMarkCents: money("current_mark_cents").notNull().default(0),
    exitProceedsCents: money("exit_proceeds_cents").notNull().default(0),
    leadInvestor: text("lead_investor").notNull().default(""),
    vintageYear: integer("vintage_year").notNull().default(2024),
    notes: text("notes").notNull().default(""),
    markedAt: text("marked_at").notNull(),
    markBasis: text("mark_basis").notNull().default("manual"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("inv_venture_status").on(table.status), index("inv_venture_stage").on(table.stage)],
)

export const invFunds = pgTable("inv_funds", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  manager: text("manager").notNull().default(""),
  kind: text("kind").notNull().default("buyout"),
  commitmentCents: money("commitment_cents").notNull().default(0),
  calledCents: money("called_cents").notNull().default(0),
  navCents: money("nav_cents").notNull().default(0),
  distributionsCents: money("distributions_cents").notNull().default(0),
  vintageYear: integer("vintage_year").notNull().default(2022),
  liquidity: text("liquidity").notNull().default("locked"),
  markedAt: text("marked_at").notNull(),
})

export const invRealAssets = pgTable("inv_real_assets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("real_estate"),
  valueCents: money("value_cents").notNull().default(0),
  annualIncomeCents: money("annual_income_cents").notNull().default(0),
  liquidity: text("liquidity").notNull().default("t90"),
  markedAt: text("marked_at").notNull(),
})

export const invCash = pgTable("inv_cash", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  institution: text("institution").notNull().default(""),
  balanceCents: money("balance_cents").notNull().default(0),
  liquidity: text("liquidity").notNull().default("t0"),
})

export const invLiabilities = pgTable("inv_liabilities", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  lender: text("lender").notNull().default(""),
  principalCents: money("principal_cents").notNull().default(0),
  outstandingCents: money("outstanding_cents").notNull().default(0),
  rateBps: integer("rate_bps").notNull().default(0),
  maturity: text("maturity").notNull().default(""),
  kind: text("kind").notNull().default("term_loan"),
})

/** The mark ledger. Append-only: a valuation is recorded, never rewritten. */
export const invMarks = pgTable(
  "inv_marks",
  {
    id: text("id").primaryKey(),
    holdingKind: text("holding_kind").notNull(),
    holdingId: text("holding_id").notNull(),
    at: text("at").notNull(),
    basis: text("basis").notNull(),
    valueCents: money("value_cents").notNull().default(0),
    note: text("note").notNull().default(""),
    actorName: text("actor_name").notNull().default(""),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("inv_marks_holding").on(table.holdingKind, table.holdingId), index("inv_marks_at").on(table.at)],
)

/**
 * One persisted NAV reading, keyed by its date. The hero chart is drawn from these
 * rows and nothing else, so a historical point always has a stored row behind it.
 */
export const invSnapshots = pgTable(
  "inv_snapshots",
  {
    date: text("date").primaryKey(),
    at: text("at").notNull(),
    navCents: money("nav_cents").notNull().default(0),
    assetsCents: money("assets_cents").notNull().default(0),
    debtCents: money("debt_cents").notNull().default(0),
    cashCents: money("cash_cents").notNull().default(0),
    liquidCents: money("liquid_cents").notNull().default(0),
    source: text("source").notNull().default("manual"),
    lines: text("lines").notNull().default("{}"),
  },
  (table) => [index("inv_snapshots_at").on(table.at)],
)

export const invMeta = pgTable("inv_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
})
