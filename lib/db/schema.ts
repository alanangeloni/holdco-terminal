import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core"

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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [index("ops_tasks_company").on(table.companyId), index("ops_tasks_assignee").on(table.assigneeActorId)],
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
