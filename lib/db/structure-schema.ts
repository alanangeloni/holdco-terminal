import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/**
 * The corporate structure's own tables.
 *
 * They live beside the command center's tables rather than inside the browser
 * book, and that is deliberate. The ownership record is the one collection in the
 * app whose whole shape is confidential: a company member must not receive a
 * sibling subsidiary's name, a parent's name, or another group's figures, not even
 * in a payload they are not shown. A structure kept in the browser could not
 * promise that, so it is kept here and narrowed on the server before it is sent.
 *
 * Nothing in these tables touches a company, a statement, or a ledger. The
 * structure reads the book; it never writes to it.
 */
export const structureEntities = pgTable(
  "cs_entities",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    code: text("code").notNull(),
    entityType: text("entity_type").notNull(),
    jurisdiction: text("jurisdiction").notNull().default(""),
    companyId: text("company_id"),
    intercompanyNote: text("intercompany_note").notNull().default(""),
    /** Declared figures for a holding vehicle with no company on the book. */
    revenue: integer("revenue").notNull().default(0),
    netIncome: integer("net_income").notNull().default(0),
    cash: integer("cash").notNull().default(0),
    debt: integer("debt").notNull().default(0),
    receivables: integer("receivables").notNull().default(0),
    /** A seeded entity is part of the record and is never archived. */
    seeded: integer("seeded").notNull().default(0),
    archived: integer("archived").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("cs_entities_company").on(table.companyId)],
)

export const structureEdges = pgTable(
  "cs_edges",
  {
    id: text("id").primaryKey(),
    parentId: text("parent_id").notNull(),
    childId: text("child_id").notNull(),
    /** Basis points, so 85% is 8500 and no float rounding creeps into a roll-up. */
    ownershipBps: integer("ownership_bps").notNull().default(10000),
    votingBps: integer("voting_bps").notNull().default(10000),
    consolidationMethod: text("consolidation_method").notNull().default("FULL"),
    managementFeeAnnual: integer("management_fee_annual").notNull().default(0),
    dividendUpstreamAnnual: integer("dividend_upstream_annual").notNull().default(0),
    intercompanyLoanBalance: integer("intercompany_loan_balance").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("cs_edges_parent").on(table.parentId), index("cs_edges_child").on(table.childId)],
)

/**
 * The structure's audit trail.
 *
 * Separate from the book's browser-side audit log because the structure is
 * server-side: a write that happened on one machine has to be readable from
 * another, and a log that lived in localStorage could not do that.
 */
export const structureAudit = pgTable(
  "cs_audit",
  {
    id: text("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull().default(""),
    kind: text("kind").notNull(),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    entityId: text("entity_id"),
  },
  (table) => [index("cs_audit_at").on(table.at)],
)
