import { boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/**
 * The CRM's own tables.
 *
 * They live beside the command center's tables, for the same reason the corporate
 * structure does: a company member must never be sent another company's pipeline,
 * account list, board or automation rules, not even in a payload the browser does
 * not draw. A book kept in `localStorage` could be narrowed in the UI and would
 * still have been serialised in full, so the sales record is kept here and
 * narrowed on the server before a response is built.
 *
 * Nothing here touches a statement, a ledger or an invoice. The CRM reads the
 * book's company ids; it never writes to it.
 */

export const crmAccounts = pgTable(
  "crm_accounts",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    segment: text("segment").notNull().default(""),
    lifecycle: text("lifecycle").notNull().default("prospect"),
    health: text("health").notNull().default("healthy"),
    healthScore: integer("health_score").notNull().default(80),
    acv: integer("acv").notNull().default(0),
    arr: integer("arr").notNull().default(0),
    renewalDate: text("renewal_date"),
    ownerActorId: text("owner_actor_id"),
    industry: text("industry").notNull().default(""),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("crm_accounts_company").on(table.companyId), index("crm_accounts_owner").on(table.ownerActorId)],
)

export const crmContacts = pgTable(
  "crm_contacts",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    accountId: text("account_id").notNull(),
    name: text("name").notNull(),
    title: text("title").notNull().default(""),
    email: text("email").notNull().default(""),
    phone: text("phone").notNull().default(""),
    role: text("role").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("crm_contacts_company").on(table.companyId), index("crm_contacts_account").on(table.accountId)],
)

export const crmDeals = pgTable(
  "crm_deals",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    accountId: text("account_id"),
    accountName: text("account_name").notNull().default(""),
    name: text("name").notNull(),
    stage: text("stage").notNull().default("lead"),
    amount: integer("amount").notNull().default(0),
    probability: integer("probability").notNull().default(-1),
    ownerActorId: text("owner_actor_id"),
    nextStep: text("next_step").notNull().default(""),
    expectedClose: text("expected_close"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    touchedAt: timestamp("touched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("crm_deals_company").on(table.companyId),
    index("crm_deals_stage").on(table.stage),
    index("crm_deals_owner").on(table.ownerActorId),
    index("crm_deals_account").on(table.accountId),
  ],
)

export const crmActivity = pgTable(
  "crm_activity",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    accountId: text("account_id"),
    dealId: text("deal_id"),
    kind: text("kind").notNull().default("note"),
    subject: text("subject").notNull().default(""),
    body: text("body").notNull().default(""),
    actorActorId: text("actor_actor_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("crm_activity_company").on(table.companyId),
    index("crm_activity_account").on(table.accountId),
    index("crm_activity_deal").on(table.dealId),
    index("crm_activity_at").on(table.at),
  ],
)

export const crmBoard = pgTable(
  "crm_board",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    ownerActorId: text("owner_actor_id"),
    status: text("status").notNull().default("in_progress"),
    priority: text("priority").notNull().default("medium"),
    dueDate: text("due_date"),
    progress: integer("progress").notNull().default(0),
    blockedSince: timestamp("blocked_since", { withTimezone: true }),
    escalatedAt: timestamp("escalated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [index("crm_board_company").on(table.companyId), index("crm_board_owner").on(table.ownerActorId)],
)

export const crmRules = pgTable(
  "crm_rules",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id"),
    name: text("name").notNull(),
    trigger: text("trigger").notNull(),
    condition: text("condition").notNull().default(""),
    thresholdDays: integer("threshold_days").notNull().default(0),
    action: text("action").notNull(),
    actionNote: text("action_note").notNull().default(""),
    active: boolean("active").notNull().default(true),
    createdByActorId: text("created_by_actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("crm_rules_company").on(table.companyId)],
)

export const crmRuns = pgTable(
  "crm_runs",
  {
    id: text("id").primaryKey(),
    ruleId: text("rule_id").notNull(),
    ruleName: text("rule_name").notNull().default(""),
    companyId: text("company_id"),
    firedAt: timestamp("fired_at", { withTimezone: true }).notNull().defaultNow(),
    targetId: text("target_id"),
    targetLabel: text("target_label").notNull().default(""),
    summary: text("summary").notNull().default(""),
    result: text("result").notNull().default("fired"),
  },
  (table) => [index("crm_runs_rule").on(table.ruleId), index("crm_runs_fired").on(table.firedAt)],
)

/** The quota a seat carries, which is what the leaderboard ranks attainment against. */
export const crmQuotas = pgTable("crm_quotas", {
  actorId: text("actor_id").primaryKey(),
  companyId: text("company_id"),
  quota: integer("quota").notNull().default(0),
})
