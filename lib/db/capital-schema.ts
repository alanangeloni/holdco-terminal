import { bigint, boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/**
 * The capital and deals tables.
 *
 * They are prefixed `cp_` and `dl_` so they sit beside the command center and the
 * Books ledger without touching either. Money is a whole dollar amount; a rate is an
 * integer number of basis points, so no column holds a float and a stored rate can
 * always be read back to the same fraction.
 */

const money = (name: string) => bigint(name, { mode: "number" })
const stamp = (name: string) => timestamp(name, { withTimezone: true })

/** One row, id `pool`: the deployable free cash flow and the holdco's hurdles. */
export const capitalPool = pgTable("cp_pool", {
  id: text("id").primaryKey(),
  deployableCash: money("deployable_cash").notNull().default(0),
  targetRoicBps: integer("target_roic_bps").notNull().default(2000),
  targetIrrBps: integer("target_irr_bps").notNull().default(2500),
  updatedAt: stamp("updated_at").notNull().defaultNow(),
})

/** Cash sweeps, dividends, intercompany loans and injections, up and down. */
export const capitalLedger = pgTable(
  "cp_ledger",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    direction: text("direction").notNull(),
    counterparty: text("counterparty").notNull().default(""),
    companyId: text("company_id"),
    principal: money("principal").notNull().default(0),
    rateBps: integer("rate_bps").notNull().default(0),
    balance: money("balance").notNull().default(0),
    status: text("status").notNull().default("active"),
    effectiveDate: text("effective_date").notNull(),
    note: text("note").notNull().default(""),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("cp_ledger_status").on(table.status), index("cp_ledger_company").on(table.companyId)],
)

/** The niche SaaS acquisition pipeline. */
export const dealTargets = pgTable(
  "dl_deals",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    niche: text("niche").notNull().default(""),
    stage: text("stage").notNull().default("sourced"),
    arr: money("arr").notNull().default(0),
    ebitda: money("ebitda").notNull().default(0),
    churnBps: integer("churn_bps").notNull().default(0),
    askingPrice: money("asking_price").notNull().default(0),
    owner: text("owner").notNull().default(""),
    sellerFinancingBps: integer("seller_financing_bps").notNull().default(0),
    debtBps: integer("debt_bps").notNull().default(0),
    interestBps: integer("interest_bps").notNull().default(0),
    arrGrowthBps: integer("arr_growth_bps").notNull().default(0),
    marginExpansionBps: integer("margin_expansion_bps").notNull().default(0),
    exitMultipleBps: integer("exit_multiple_bps").notNull().default(60000),
    holdYears: integer("hold_years").notNull().default(5),
    dFinancial: boolean("d_financial").notNull().default(false),
    dTech: boolean("d_tech").notNull().default(false),
    dLegal: boolean("d_legal").notNull().default(false),
    dConcentration: boolean("d_concentration").notNull().default(false),
    dChurn: boolean("d_churn").notNull().default(false),
    notes: text("notes").notNull().default(""),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("dl_deals_stage").on(table.stage)],
)

/** The incubation lab: stage-gated studio theses. */
export const incubations = pgTable(
  "dl_incubations",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    thesis: text("thesis").notNull().default(""),
    lead: text("lead").notNull().default(""),
    stage: text("stage").notNull().default("concept"),
    capitalCap: money("capital_cap").notNull().default(0),
    spent: money("spent").notNull().default(0),
    weeklyMrr: money("weekly_mrr").notNull().default(0),
    weeklyUsers: integer("weekly_users").notNull().default(0),
    killCriteria: text("kill_criteria").notNull().default(""),
    notes: text("notes").notNull().default(""),
    spunOutCompanyId: text("spun_out_company_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("dl_incubations_stage").on(table.stage)],
)

export const capitalMeta = pgTable("cp_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
})
