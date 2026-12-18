import { boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/**
 * The command center keeps its own tables next to the demo book. The book itself
 * (statements, invoices, and the rest) still lives in the browser; only the
 * people, tasks, channels, and audit trail need a server.
 */
export const actors = pgTable("ops_actors", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  jobTitle: text("job_title").notNull().default(""),
  platform: text("platform"),
  platformNote: text("platform_note").notNull().default(""),
  accessRole: text("access_role").notNull().default("member"),
  status: text("status").notNull().default("active"),
  reportsToId: text("reports_to_id"),
  email: text("email").notNull().default(""),
  notes: text("notes").notNull().default(""),
  lastCheckinAt: timestamp("last_checkin_at", { withTimezone: true }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

export const memberships = pgTable(
  "ops_memberships",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    companyId: text("company_id").notNull(),
    accessRole: text("access_role").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ops_memberships_actor").on(table.actorId), index("ops_memberships_company").on(table.companyId)],
)

export const tasks = pgTable(
  "ops_tasks",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    companyId: text("company_id"),
    status: text("status").notNull().default("todo"),
    priority: text("priority").notNull().default("normal"),
    dueDate: text("due_date"),
    assigneeActorId: text("assignee_actor_id"),
    createdByActorId: text("created_by_actor_id"),
    blockedReason: text("blocked_reason").notNull().default(""),
    sourcePostId: text("source_post_id"),
    /** Effort weight: XS, S, M, L or XL. Sets the points a ship pays. */
    effort: text("effort").notNull().default("M"),
    /** Order inside a status lane. Sparse, so a drop rewrites one row. */
    rank: integer("rank").notNull().default(1000),
    /** A slice the board and a doc's live board can filter on. */
    tag: text("tag").notNull().default(""),
    /** The `/wiki` page this card is documented on. */
    wikiPageId: text("wiki_page_id"),
    /** The KPI this card moves. */
    kpiId: text("kpi_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [index("ops_tasks_company").on(table.companyId), index("ops_tasks_assignee").on(table.assigneeActorId)],
)

/**
 * A checklist item under a task.
 *
 * Kept in its own table rather than a JSON column so a tick is a row write the
 * server can wall and log, and so two people ticking different items never
 * overwrite each other's card.
 */
export const subtasks = pgTable(
  "ops_subtasks",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id").notNull(),
    title: text("title").notNull(),
    done: boolean("done").notNull().default(false),
    rank: integer("rank").notNull().default(1000),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [index("ops_subtasks_task").on(table.taskId)],
)

/**
 * A live block document.
 *
 * The body is the serialized block list, so a page is portable text that the
 * editor parses on open. A doc belongs to one company (or to the holdco when
 * `companyId` is null, which only a holdco-wide session may read), and the wall
 * is applied on every read exactly as it is for tasks.
 */
export const docs = pgTable(
  "ops_docs",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id"),
    kind: text("kind").notNull().default("brief"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** Nested page tree: the doc this one sits under. */
    parentId: text("parent_id"),
    /** The starter template it was created from, when it was. */
    template: text("template").notNull().default(""),
    pinned: boolean("pinned").notNull().default(false),
    createdByActorId: text("created_by_actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("ops_docs_company").on(table.companyId), index("ops_docs_parent").on(table.parentId)],
)

export const taskComments = pgTable(
  "ops_task_comments",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id").notNull(),
    authorActorId: text("author_actor_id"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ops_task_comments_task").on(table.taskId)],
)

export const channels = pgTable(
  "ops_channels",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("channel"),
    companyId: text("company_id"),
    description: text("description").notNull().default(""),
    createdByActorId: text("created_by_actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("ops_channels_company").on(table.companyId)],
)

export const posts = pgTable(
  "ops_posts",
  {
    id: text("id").primaryKey(),
    channelId: text("channel_id").notNull(),
    authorActorId: text("author_actor_id"),
    kind: text("kind").notNull().default("post"),
    body: text("body").notNull(),
    parentPostId: text("parent_post_id"),
    taskId: text("task_id"),
    mentions: text("mentions").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ops_posts_channel").on(table.channelId), index("ops_posts_created").on(table.createdAt)],
)

export const activity = pgTable(
  "ops_activity",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id"),
    kind: text("kind").notNull(),
    companyId: text("company_id"),
    taskId: text("task_id"),
    channelId: text("channel_id"),
    postId: text("post_id"),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ops_activity_created").on(table.createdAt), index("ops_activity_company").on(table.companyId)],
)

export const agentTokens = pgTable(
  "ops_agent_tokens",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    label: text("label").notNull().default(""),
    prefix: text("prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revoked: boolean("revoked").notNull().default(false),
  },
  (table) => [index("ops_agent_tokens_actor").on(table.actorId), index("ops_agent_tokens_hash").on(table.tokenHash)],
)

export const opsSessions = pgTable(
  "ops_sessions",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("ops_sessions_actor").on(table.actorId)],
)

export const opsMeta = pgTable("ops_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
})

/* ------------------------------------------------------------------ */
/* Front office: the owner-only rating system                          */
/* ------------------------------------------------------------------ */

/**
 * The owner's scout override for one seat.
 *
 * Kept apart from the telemetry on purpose: the computed OVR is never overwritten,
 * so a card can show both readings side by side and a reader can see where the
 * owner's judgement departs from the book. Every write is also logged in
 * `fo_audit`, so an override is never a silent edit.
 */
export const scoutOverrides = pgTable(
  "fo_scout_overrides",
  {
    subjectId: text("subject_id").primaryKey(),
    scoutOvr: integer("scout_ovr").notNull(),
    note: text("note").notNull().default(""),
    createdByActorId: text("created_by_actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("fo_scout_overrides_created").on(table.createdAt)],
)

/** The rating audit trail: every scout override written, changed or cleared. */
export const ratingAudit = pgTable(
  "fo_rating_audit",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id"),
    kind: text("kind").notNull(),
    subjectId: text("subject_id"),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("fo_rating_audit_created").on(table.createdAt), index("fo_rating_audit_subject").on(table.subjectId)],
)

/* ------------------------------------------------------------------ */
/* The shared agent brain                                             */
/* ------------------------------------------------------------------ */

/**
 * A structured handoff between an agent and a human, or between two agents.
 *
 * The existing `handoff` post kind is a message in a channel; this is the record
 * behind it — who is handing what to whom, in which company, what is in the way, and
 * whether it has been picked up. A handoff is open until the receiving seat resolves
 * it, so a stuck handoff is visible rather than buried in a channel.
 */
export const brainHandoffs = pgTable(
  "brain_handoffs",
  {
    id: text("id").primaryKey(),
    fromActorId: text("from_actor_id"),
    toActorId: text("to_actor_id"),
    companyId: text("company_id"),
    summary: text("summary").notNull(),
    blockers: text("blockers").notNull().default(""),
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [index("brain_handoffs_company").on(table.companyId), index("brain_handoffs_status").on(table.status)],
)

/**
 * The decision escalation queue.
 *
 * An agent or an operator raises a decision that needs owner sign-off. It sits in the
 * queue until it is approved, rejected or deferred, and the outcome is written back
 * with who decided and when, so the queue is a record and not an inbox.
 */
export const brainDecisions = pgTable(
  "brain_decisions",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id"),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    raisedByActorId: text("raised_by_actor_id"),
    status: text("status").notNull().default("pending"),
    decidedByActorId: text("decided_by_actor_id"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("brain_decisions_company").on(table.companyId), index("brain_decisions_status").on(table.status)],
)

/** The event feed the brain broadcasts and the webhook config subscribes to. */
export const brainEvents = pgTable(
  "brain_events",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id"),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    payload: text("payload").notNull().default("{}"),
    actorId: text("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("brain_events_created").on(table.createdAt), index("brain_events_company").on(table.companyId)],
)

/**
 * A webhook subscription.
 *
 * Stored, not delivered: this is a demo book with no outbound network, so the
 * subscription is a durable configuration a receiver could be pointed at. The desk
 * says so in words rather than implying a delivery that never happens.
 */
export const brainSubscriptions = pgTable(
  "brain_subscriptions",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    url: text("url").notNull(),
    companyId: text("company_id"),
    kinds: text("kinds").array().notNull().default([]),
    active: boolean("active").notNull().default(true),
    createdByActorId: text("created_by_actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("brain_subscriptions_company").on(table.companyId)],
)
