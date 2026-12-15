import { and, asc, desc, eq, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { pgTable, text, timestamp } from "drizzle-orm/pg-core"
import type { Principal } from "@/lib/ops/access"
import { validateChartSpec } from "./chart-spec"
import type { BiConversation, BiEvent, BiMessage, BiMode, BiPin, ChartSpec } from "./types"

/**
 * Conversation history, persisted per user.
 *
 * The BI tables live in the same local store the command center already uses: a
 * real database when DATABASE_URL is set, the embedded fallback otherwise. They are
 * created by this module on first use, so the shared migration list is untouched
 * and another agent working in parallel cannot collide here.
 *
 * Every read is filtered on `actorId`, so one user can never open another's
 * conversation even if they guess an id.
 */

export const biConversations = pgTable("bi_conversations", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  title: text("title").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

export const biMessages = pgTable("bi_messages", {
  id: text("id").primaryKey(),
  conversationId: text("conversation_id").notNull(),
  actorId: text("actor_id").notNull(),
  role: text("role").notNull(),
  body: text("body").notNull().default(""),
  events: text("events").notNull().default("[]"),
  mode: text("mode").notNull().default("fallback"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})

export const biPins = pgTable("bi_pins", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  title: text("title").notNull().default(""),
  chart: text("chart").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})

const BI_TABLES = [
  `create table if not exists bi_conversations (
    id text primary key,
    actor_id text not null,
    title text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists bi_conversations_actor on bi_conversations (actor_id, updated_at desc)`,
  `create table if not exists bi_messages (
    id text primary key,
    conversation_id text not null,
    actor_id text not null,
    role text not null,
    body text not null default '',
    events text not null default '[]',
    mode text not null default 'fallback',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists bi_messages_conversation on bi_messages (conversation_id, created_at)`,
  `create table if not exists bi_pins (
    id text primary key,
    actor_id text not null,
    title text not null default '',
    chart text not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists bi_pins_actor on bi_pins (actor_id, created_at desc)`,
]

const GLOBAL = globalThis as unknown as { __biTables?: Promise<void> }

async function ready() {
  if (!GLOBAL.__biTables) {
    GLOBAL.__biTables = (async () => {
      const db = await getDb()
      for (const statement of BI_TABLES) await db.execute(sql.raw(statement))
    })().catch((error) => {
      GLOBAL.__biTables = undefined
      throw error
    })
  }
  return GLOBAL.__biTables
}

export function newBiId(prefix: string) {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return `${prefix}_${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`
}

/** The first line of a question, trimmed to a readable conversation title. */
export function titleFrom(question: string) {
  const clean = question.replace(/\s+/g, " ").trim()
  if (clean.length <= 72) return clean || "New conversation"
  return `${clean.slice(0, 69)}…`
}

export async function listConversations(principal: Principal): Promise<BiConversation[]> {
  await ready()
  const db = await getDb()
  const rows = await db
    .select()
    .from(biConversations)
    .where(eq(biConversations.actorId, principal.actorId))
    .orderBy(desc(biConversations.updatedAt))
    .limit(50)
  if (rows.length === 0) return []
  const counts = await db
    .select({ conversationId: biMessages.conversationId, count: sql<number>`count(*)::int` })
    .from(biMessages)
    .where(eq(biMessages.actorId, principal.actorId))
    .groupBy(biMessages.conversationId)
  const byId = new Map(counts.map((row) => [row.conversationId, Number(row.count)]))
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    messageCount: byId.get(row.id) ?? 0,
  }))
}

export async function createConversation(principal: Principal, title: string) {
  await ready()
  const db = await getDb()
  const id = newBiId("bic")
  const stamp = new Date()
  await db.insert(biConversations).values({ id, actorId: principal.actorId, title: titleFrom(title), createdAt: stamp, updatedAt: stamp })
  return { id, title: titleFrom(title), createdAt: stamp.toISOString(), updatedAt: stamp.toISOString(), messageCount: 0 } satisfies BiConversation
}

export async function getConversation(principal: Principal, id: string) {
  await ready()
  const db = await getDb()
  const [row] = await db
    .select()
    .from(biConversations)
    .where(and(eq(biConversations.id, id), eq(biConversations.actorId, principal.actorId)))
  return row ?? null
}

export async function ensureConversation(principal: Principal, id: string | null | undefined, question: string) {
  if (id) {
    const existing = await getConversation(principal, id)
    if (existing) return { id: existing.id, title: existing.title }
  }
  const created = await createConversation(principal, question)
  return { id: created.id, title: created.title }
}

export async function listMessages(principal: Principal, conversationId: string): Promise<BiMessage[]> {
  await ready()
  const conversation = await getConversation(principal, conversationId)
  if (!conversation) return []
  const db = await getDb()
  const rows = await db
    .select()
    .from(biMessages)
    .where(and(eq(biMessages.conversationId, conversationId), eq(biMessages.actorId, principal.actorId)))
    .orderBy(asc(biMessages.createdAt))
  return rows.map((row) => ({
    id: row.id,
    conversationId: row.conversationId,
    role: row.role === "user" ? "user" : "assistant",
    body: row.body,
    events: parseEvents(row.events),
    mode: row.mode === "model" ? "model" : "fallback",
    createdAt: row.createdAt.toISOString(),
  }))
}

function parseEvents(raw: string): BiEvent[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as BiEvent[]) : []
  } catch {
    return []
  }
}

export async function appendMessage(
  principal: Principal,
  input: { conversationId: string; role: "user" | "assistant"; body: string; events?: BiEvent[]; mode?: BiMode },
) {
  await ready()
  const db = await getDb()
  const id = newBiId("bim")
  await db.insert(biMessages).values({
    id,
    conversationId: input.conversationId,
    actorId: principal.actorId,
    role: input.role,
    body: input.body,
    events: JSON.stringify(input.events ?? []),
    mode: input.mode ?? "fallback",
  })
  await db.update(biConversations).set({ updatedAt: new Date() }).where(eq(biConversations.id, input.conversationId))
  return id
}

export async function renameConversation(principal: Principal, id: string, title: string) {
  await ready()
  const existing = await getConversation(principal, id)
  if (!existing) return null
  const db = await getDb()
  await db.update(biConversations).set({ title: titleFrom(title), updatedAt: new Date() }).where(eq(biConversations.id, id))
  return { id, title: titleFrom(title) }
}

export async function deleteConversation(principal: Principal, id: string) {
  await ready()
  const existing = await getConversation(principal, id)
  if (!existing) return false
  const db = await getDb()
  await db.delete(biMessages).where(and(eq(biMessages.conversationId, id), eq(biMessages.actorId, principal.actorId)))
  await db.delete(biConversations).where(and(eq(biConversations.id, id), eq(biConversations.actorId, principal.actorId)))
  return true
}

/* ------------------------------------------------------------------ */
/* pinned charts                                                       */
/* ------------------------------------------------------------------ */

export async function listPins(principal: Principal): Promise<BiPin[]> {
  await ready()
  const db = await getDb()
  const rows = await db.select().from(biPins).where(eq(biPins.actorId, principal.actorId)).orderBy(desc(biPins.createdAt)).limit(24)
  const pins: BiPin[] = []
  for (const row of rows) {
    try {
      const chart = validateChartSpec(JSON.parse(row.chart))
      pins.push({ id: row.id, title: row.title, chart, createdAt: row.createdAt.toISOString() })
    } catch {
      // A pin whose spec no longer validates is skipped rather than breaking the board.
    }
  }
  return pins
}

export async function createPin(principal: Principal, chart: ChartSpec, title?: string) {
  await ready()
  const db = await getDb()
  const id = newBiId("bip")
  await db.insert(biPins).values({ id, actorId: principal.actorId, title: (title?.trim() || chart.title).slice(0, 120), chart: JSON.stringify(chart) })
  return { id, title: title?.trim() || chart.title, chart, createdAt: new Date().toISOString() } satisfies BiPin
}

export async function deletePin(principal: Principal, id: string) {
  await ready()
  const db = await getDb()
  await db.delete(biPins).where(and(eq(biPins.id, id), eq(biPins.actorId, principal.actorId)))
  return true
}

/** Test helper: clear this actor's BI rows without touching anything else. */
export async function __resetBiForTests(actorId: string) {
  await ready()
  const db = await getDb()
  await db.delete(biMessages).where(eq(biMessages.actorId, actorId))
  await db.delete(biConversations).where(eq(biConversations.actorId, actorId))
  await db.delete(biPins).where(eq(biPins.actorId, actorId))
}
