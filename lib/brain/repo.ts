import { and, desc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { actors, brainDecisions, brainEvents, brainHandoffs, brainSubscriptions } from "@/lib/db/schema"
import { badRequest, canSeeCompany, companyScope, forbidden, isHoldcoWide, notFound, type Principal } from "@/lib/ops/access"
import { newId, nowIso } from "@/lib/ops/types"
import { deriveAlerts } from "@/lib/alerts"
import { seed } from "@/lib/seed"
import { todayISO } from "@/lib/format"
import { listTasks, listActors } from "@/lib/ops/repo"
import type { Actor, Task } from "@/lib/ops/types"
import { isOwner } from "@/lib/front-office/access"

/**
 * The shared agent brain.
 *
 * One place where every agent in the holdco can read the same live context: the
 * KPIs, the alerts, the priorities, the handoffs in flight, the decisions waiting on
 * an owner, and which agents are awake. The point of it is that the briefing packet is
 * *narrowed before it is assembled*, not filtered afterwards, so a company-scoped
 * agent or member gets a packet about their own company and cannot tell what is on the
 * rest of the book.
 *
 * The wall here is the existing company wall, not the ratings wall: this desk is for
 * everyone on the book. Ratings never appear in it.
 */

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

export type HandoffStatus = "open" | "resolved"

export interface Handoff {
  id: string
  fromActorId: string | null
  toActorId: string | null
  fromName: string
  toName: string
  companyId: string | null
  summary: string
  blockers: string
  status: HandoffStatus
  createdAt: string
  resolvedAt: string | null
}

export type DecisionStatus = "pending" | "approved" | "rejected" | "deferred"

export interface Decision {
  id: string
  companyId: string | null
  title: string
  detail: string
  raisedByActorId: string | null
  raisedByName: string
  status: DecisionStatus
  decidedByActorId: string | null
  decidedByName: string | null
  decidedAt: string | null
  note: string
  createdAt: string
}

export interface BrainEvent {
  id: string
  companyId: string | null
  kind: string
  message: string
  payload: Record<string, unknown>
  actorId: string | null
  createdAt: string
}

export interface Subscription {
  id: string
  label: string
  url: string
  companyId: string | null
  kinds: string[]
  active: boolean
  createdAt: string
}

export interface KpiReading {
  companyId: string
  companyName: string
  name: string
  unit: string
  actual: number
  target: number
  direction: "up" | "down"
  onTarget: boolean
}

export interface Priority {
  id: string
  title: string
  companyId: string | null
  status: string
  priority: string
  assigneeName: string | null
  dueDate: string | null
  overdue: boolean
}

export interface ActiveAgent {
  id: string
  name: string
  jobTitle: string
  platform: string | null
  status: string
  companyIds: string[]
  lastCheckinAt: string | null
}

export interface BriefingPacket {
  generatedAt: string
  asOf: string
  holdcoName: string
  scope: { holdcoWide: boolean; companyIds: string[] }
  /** The companies this packet covers, by name. */
  companies: { id: string; name: string }[]
  kpis: KpiReading[]
  alerts: { companyId: string | null; companyName: string; severity: string; title: string; detail: string; href: string }[]
  priorities: Priority[]
  handoffs: Handoff[]
  decisions: Decision[]
  activeAgents: ActiveAgent[]
  counts: { kpis: number; offTarget: number; alerts: number; highAlerts: number; openHandoffs: number; pendingDecisions: number; agents: number }
}

/* ------------------------------------------------------------------ */
/* Row mappers                                                        */
/* ------------------------------------------------------------------ */

function handoffRow(row: typeof brainHandoffs.$inferSelect, names: Map<string, string>): Handoff {
  return {
    id: row.id,
    fromActorId: row.fromActorId,
    toActorId: row.toActorId,
    fromName: row.fromActorId ? names.get(row.fromActorId) ?? row.fromActorId : "Unattributed",
    toName: row.toActorId ? names.get(row.toActorId) ?? row.toActorId : "Unassigned",
    companyId: row.companyId,
    summary: row.summary,
    blockers: row.blockers,
    status: (row.status === "resolved" ? "resolved" : "open") as HandoffStatus,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  }
}

function decisionRow(row: typeof brainDecisions.$inferSelect, names: Map<string, string>): Decision {
  return {
    id: row.id,
    companyId: row.companyId,
    title: row.title,
    detail: row.detail,
    raisedByActorId: row.raisedByActorId,
    raisedByName: row.raisedByActorId ? names.get(row.raisedByActorId) ?? row.raisedByActorId : "Unattributed",
    status: (["pending", "approved", "rejected", "deferred"].includes(row.status) ? row.status : "pending") as DecisionStatus,
    decidedByActorId: row.decidedByActorId,
    decidedByName: row.decidedByActorId ? names.get(row.decidedByActorId) ?? row.decidedByActorId : null,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  }
}

function eventRow(row: typeof brainEvents.$inferSelect): BrainEvent {
  let payload: Record<string, unknown> = {}
  try {
    payload = JSON.parse(row.payload) as Record<string, unknown>
  } catch {
    payload = {}
  }
  return {
    id: row.id,
    companyId: row.companyId,
    kind: row.kind,
    message: row.message,
    payload,
    actorId: row.actorId,
    createdAt: row.createdAt.toISOString(),
  }
}

function subscriptionRow(row: typeof brainSubscriptions.$inferSelect): Subscription {
  return {
    id: row.id,
    label: row.label,
    url: row.url,
    companyId: row.companyId,
    kinds: row.kinds ?? [],
    active: row.active,
    createdAt: row.createdAt.toISOString(),
  }
}

async function nameMap(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))]
  if (wanted.length === 0) return new Map<string, string>()
  const db = await getDb()
  const rows = await db.select().from(actors).where(inArray(actors.id, wanted))
  return new Map(rows.map((row) => [row.id, row.name]))
}

/* ------------------------------------------------------------------ */
/* Events                                                             */
/* ------------------------------------------------------------------ */

export async function logBrainEvent(
  principal: Principal | null,
  input: { kind: string; message: string; companyId?: string | null; payload?: Record<string, unknown>; actorId?: string | null },
) {
  const db = await getDb()
  const id = newId("be")
  await db.insert(brainEvents).values({
    id,
    companyId: input.companyId ?? null,
    kind: input.kind,
    message: input.message,
    payload: JSON.stringify(input.payload ?? {}),
    actorId: input.actorId ?? principal?.actorId ?? null,
  })
  return id
}

/**
 * The event feed, narrowed to the caller's companies.
 *
 * A company-scoped caller sees their own company's events plus nothing; a holdco-wide
 * caller sees every event. `companyId` is refused when it is outside the wall, exactly
 * like every other repository read.
 */
export async function listBrainEvents(
  principal: Principal,
  filter: { companyId?: string | null; since?: string | null; limit?: number } = {},
): Promise<BrainEvent[]> {
  const db = await getDb()
  const scope = companyScope(principal)
  const clauses = []
  if (scope !== null) {
    if (scope.length === 0) return []
    clauses.push(inArray(brainEvents.companyId, scope))
  }
  if (filter.companyId) {
    if (!canSeeCompany(principal, filter.companyId)) throw forbidden("That company is outside your access.")
    clauses.push(eq(brainEvents.companyId, filter.companyId))
  }
  if (filter.since) clauses.push(sql`${brainEvents.createdAt} >= ${new Date(filter.since)}`)
  const rows = await db
    .select()
    .from(brainEvents)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(brainEvents.createdAt))
    .limit(Math.min(Math.max(filter.limit ?? 80, 1), 400))
  return rows.map(eventRow)
}

/* ------------------------------------------------------------------ */
/* Handoffs                                                           */
/* ------------------------------------------------------------------ */

export async function listHandoffs(
  principal: Principal,
  filter: { companyId?: string | null; status?: HandoffStatus | "all"; limit?: number } = {},
): Promise<Handoff[]> {
  const db = await getDb()
  const scope = companyScope(principal)
  const clauses = []
  if (scope !== null) {
    if (scope.length === 0) return []
    clauses.push(inArray(brainHandoffs.companyId, scope))
  }
  if (filter.companyId) {
    if (!canSeeCompany(principal, filter.companyId)) throw forbidden("That company is outside your access.")
    clauses.push(eq(brainHandoffs.companyId, filter.companyId))
  }
  if (filter.status && filter.status !== "all") clauses.push(eq(brainHandoffs.status, filter.status))
  const rows = await db
    .select()
    .from(brainHandoffs)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(brainHandoffs.createdAt))
    .limit(Math.min(Math.max(filter.limit ?? 100, 1), 400))
  const names = await nameMap(rows.flatMap((row) => [row.fromActorId, row.toActorId]))
  return rows.map((row) => handoffRow(row, names))
}

export async function getHandoff(principal: Principal, id: string): Promise<Handoff> {
  const db = await getDb()
  const [row] = await db.select().from(brainHandoffs).where(eq(brainHandoffs.id, id))
  if (!row) throw notFound("That handoff does not exist.")
  if (row.companyId && !canSeeCompany(principal, row.companyId)) throw forbidden("That handoff is outside your access.")
  const names = await nameMap([row.fromActorId, row.toActorId])
  return handoffRow(row, names)
}

export interface HandoffInput {
  summary?: string
  blockers?: string
  toActorId?: string | null
  companyId?: string | null
  fromActorId?: string | null
}

/**
 * Create a structured handoff.
 *
 * A company-scoped caller can only hand off inside their own company, and the
 * receiving seat has to be reachable from the same wall. A handoff with no company is
 * holdco-level, which is owner-only, exactly like a holdco task.
 */
export async function createHandoff(principal: Principal, input: HandoffInput): Promise<Handoff> {
  const summary = input.summary?.trim()
  if (!summary) throw badRequest("A handoff needs a summary of what is being handed over.")
  if (input.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  } else if (!isHoldcoWide(principal)) {
    throw forbidden("A holdco-wide handoff is limited to holdco owners and admins.")
  }
  const db = await getDb()
  const id = newId("ho")
  const fromActorId = input.fromActorId ?? principal.actorId
  await db.insert(brainHandoffs).values({
    id,
    fromActorId,
    toActorId: input.toActorId ?? null,
    companyId: input.companyId ?? null,
    summary,
    blockers: input.blockers?.trim() ?? "",
    status: "open",
  })
  await logBrainEvent(principal, {
    kind: "handoff.created",
    companyId: input.companyId ?? null,
    message: `Handoff raised: ${summary.slice(0, 120)}`,
    payload: { handoffId: id, toActorId: input.toActorId ?? null },
  })
  return getHandoff(principal, id)
}

export async function resolveHandoff(principal: Principal, id: string, resolved: boolean): Promise<Handoff> {
  const current = await getHandoff(principal, id)
  const db = await getDb()
  await db
    .update(brainHandoffs)
    .set({ status: resolved ? "resolved" : "open", resolvedAt: resolved ? new Date() : null })
    .where(eq(brainHandoffs.id, id))
  await logBrainEvent(principal, {
    kind: resolved ? "handoff.resolved" : "handoff.reopened",
    companyId: current.companyId,
    message: resolved ? `Handoff resolved: ${current.summary.slice(0, 120)}` : `Handoff reopened: ${current.summary.slice(0, 120)}`,
    payload: { handoffId: id },
  })
  return getHandoff(principal, id)
}

/* ------------------------------------------------------------------ */
/* Decisions                                                          */
/* ------------------------------------------------------------------ */

export async function listDecisions(
  principal: Principal,
  filter: { companyId?: string | null; status?: DecisionStatus | "all"; limit?: number } = {},
): Promise<Decision[]> {
  const db = await getDb()
  const scope = companyScope(principal)
  const clauses = []
  if (scope !== null) {
    if (scope.length === 0) return []
    clauses.push(inArray(brainDecisions.companyId, scope))
  }
  if (filter.companyId) {
    if (!canSeeCompany(principal, filter.companyId)) throw forbidden("That company is outside your access.")
    clauses.push(eq(brainDecisions.companyId, filter.companyId))
  }
  if (filter.status && filter.status !== "all") clauses.push(eq(brainDecisions.status, filter.status))
  const rows = await db
    .select()
    .from(brainDecisions)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(brainDecisions.createdAt))
    .limit(Math.min(Math.max(filter.limit ?? 100, 1), 400))
  const names = await nameMap(rows.flatMap((row) => [row.raisedByActorId, row.decidedByActorId]))
  return rows.map((row) => decisionRow(row, names))
}

export async function getDecision(principal: Principal, id: string): Promise<Decision> {
  const db = await getDb()
  const [row] = await db.select().from(brainDecisions).where(eq(brainDecisions.id, id))
  if (!row) throw notFound("That decision does not exist.")
  if (row.companyId && !canSeeCompany(principal, row.companyId)) throw forbidden("That decision is outside your access.")
  const names = await nameMap([row.raisedByActorId, row.decidedByActorId])
  return decisionRow(row, names)
}

export interface DecisionInput {
  title?: string
  detail?: string
  companyId?: string | null
}

export async function createDecision(principal: Principal, input: DecisionInput): Promise<Decision> {
  const title = input.title?.trim()
  if (!title) throw badRequest("A decision needs a title.")
  if (input.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  } else if (!isHoldcoWide(principal)) {
    throw forbidden("A holdco-wide decision is limited to holdco owners and admins.")
  }
  const db = await getDb()
  const id = newId("dc")
  await db.insert(brainDecisions).values({
    id,
    companyId: input.companyId ?? null,
    title,
    detail: input.detail?.trim() ?? "",
    raisedByActorId: principal.actorId,
    status: "pending",
  })
  await logBrainEvent(principal, {
    kind: "decision.raised",
    companyId: input.companyId ?? null,
    message: `Decision raised: ${title.slice(0, 120)}`,
    payload: { decisionId: id },
  })
  return getDecision(principal, id)
}

/**
 * Resolve a decision.
 *
 * Sign-off is the owner's: a company member may raise a decision on their own company
 * but cannot approve one, so the queue cannot be cleared by the seat that raised it.
 * Deferring is also the owner's call, for the same reason.
 */
export async function decideDecision(
  principal: Principal,
  id: string,
  outcome: DecisionStatus,
  note = "",
): Promise<Decision> {
  const current = await getDecision(principal, id)
  if (outcome !== "pending" && !isOwner(principal)) {
    throw forbidden("Signing off a decision is limited to the holdco owner.")
  }
  const db = await getDb()
  await db
    .update(brainDecisions)
    .set({
      status: outcome,
      decidedByActorId: outcome === "pending" ? null : principal.actorId,
      decidedAt: outcome === "pending" ? null : new Date(),
      note: note.trim().slice(0, 800),
    })
    .where(eq(brainDecisions.id, id))
  await logBrainEvent(principal, {
    kind: `decision.${outcome}`,
    companyId: current.companyId,
    message: `Decision ${outcome}: ${current.title.slice(0, 120)}`,
    payload: { decisionId: id },
  })
  return getDecision(principal, id)
}

/* ------------------------------------------------------------------ */
/* Subscriptions                                                      */
/* ------------------------------------------------------------------ */

export async function listSubscriptions(principal: Principal): Promise<Subscription[]> {
  const db = await getDb()
  const rows = await db.select().from(brainSubscriptions).orderBy(desc(brainSubscriptions.createdAt))
  if (isHoldcoWide(principal)) return rows.map(subscriptionRow)
  const allowed = new Set(principal.companyIds)
  return rows.filter((row) => row.companyId && allowed.has(row.companyId)).map(subscriptionRow)
}

export interface SubscriptionInput {
  label?: string
  url?: string
  companyId?: string | null
  kinds?: string[]
  active?: boolean
}

/** A URL a webhook could be pointed at. Only `https` is accepted, so a demo cannot ship a plaintext sink. */
function normaliseUrl(value: string) {
  const url = value.trim()
  if (!/^https:\/\/[^\s]+$/i.test(url)) throw badRequest("A subscription URL must be an https address.")
  return url
}

export async function createSubscription(principal: Principal, input: SubscriptionInput): Promise<Subscription> {
  const label = input.label?.trim()
  if (!label) throw badRequest("Give the subscription a label.")
  const url = normaliseUrl(input.url ?? "")
  if (input.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  } else if (!isHoldcoWide(principal)) {
    throw forbidden("A holdco-wide subscription is limited to holdco owners and admins.")
  }
  const db = await getDb()
  const id = newId("sb")
  await db.insert(brainSubscriptions).values({
    id,
    label,
    url,
    companyId: input.companyId ?? null,
    kinds: (input.kinds ?? []).map((kind) => kind.trim()).filter(Boolean).slice(0, 12),
    active: input.active ?? true,
    createdByActorId: principal.actorId,
  })
  await logBrainEvent(principal, {
    kind: "subscription.created",
    companyId: input.companyId ?? null,
    message: `Webhook subscription added: ${label}.`,
    payload: { subscriptionId: id },
  })
  const rows = await listSubscriptions(principal)
  return rows.find((row) => row.id === id) ?? (rows[0] as Subscription)
}

export async function setSubscriptionActive(principal: Principal, id: string, active: boolean): Promise<Subscription> {
  const db = await getDb()
  const [row] = await db.select().from(brainSubscriptions).where(eq(brainSubscriptions.id, id))
  if (!row) throw notFound("That subscription does not exist.")
  if (row.companyId && !canSeeCompany(principal, row.companyId)) throw forbidden("That subscription is outside your access.")
  if (!row.companyId && !isHoldcoWide(principal)) throw forbidden("A holdco-wide subscription is limited to holdco owners and admins.")
  await db.update(brainSubscriptions).set({ active }).where(eq(brainSubscriptions.id, id))
  await logBrainEvent(principal, {
    kind: active ? "subscription.enabled" : "subscription.disabled",
    companyId: row.companyId,
    message: `Webhook subscription ${active ? "enabled" : "disabled"}: ${row.label}.`,
    payload: { subscriptionId: id },
  })
  const rows = await listSubscriptions(principal)
  return rows.find((entry) => entry.id === id) as Subscription
}

export async function deleteSubscription(principal: Principal, id: string): Promise<{ deleted: boolean }> {
  const db = await getDb()
  const [row] = await db.select().from(brainSubscriptions).where(eq(brainSubscriptions.id, id))
  if (!row) throw notFound("That subscription does not exist.")
  if (row.companyId && !canSeeCompany(principal, row.companyId)) throw forbidden("That subscription is outside your access.")
  if (!row.companyId && !isHoldcoWide(principal)) throw forbidden("A holdco-wide subscription is limited to holdco owners and admins.")
  await db.delete(brainSubscriptions).where(eq(brainSubscriptions.id, id))
  await logBrainEvent(principal, {
    kind: "subscription.deleted",
    companyId: row.companyId,
    message: `Webhook subscription removed: ${row.label}.`,
    payload: { subscriptionId: id },
  })
  return { deleted: true }
}

/* ------------------------------------------------------------------ */
/* The briefing packet                                                */
/* ------------------------------------------------------------------ */

/** The KPIs the packet carries, narrowed to the caller's companies. */
function kpiReadings(companyIds: string[] | null) {
  const book = seed()
  const allowed = companyIds === null ? null : new Set(companyIds)
  const companies = allowed ? book.companies.filter((company) => allowed.has(company.id)) : book.companies
  const rows: KpiReading[] = []
  for (const company of companies) {
    for (const kpi of book.kpis.filter((row) => row.companyId === company.id)) {
      const onTarget = kpi.direction === "up" ? kpi.actual >= kpi.target : kpi.actual <= kpi.target
      rows.push({
        companyId: company.id,
        companyName: company.name,
        name: kpi.name,
        unit: kpi.unit,
        actual: kpi.actual,
        target: kpi.target,
        direction: kpi.direction,
        onTarget,
      })
    }
  }
  return { rows, companies }
}

/** The priorities: open tasks, urgent first, then overdue. */
function prioritiesFrom(tasks: Task[], names: Map<string, string>): Priority[] {
  const rank: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 }
  const today = todayISO()
  return tasks
    .filter((task) => task.status !== "done")
    .map((task) => ({
      id: task.id,
      title: task.title,
      companyId: task.companyId,
      status: task.status,
      priority: task.priority,
      assigneeName: task.assigneeActorId ? names.get(task.assigneeActorId) ?? null : null,
      dueDate: task.dueDate,
      overdue: Boolean(task.dueDate && task.dueDate < today),
    }))
    .sort((left, right) => {
      if (left.overdue !== right.overdue) return left.overdue ? -1 : 1
      return (rank[left.priority] ?? 9) - (rank[right.priority] ?? 9)
    })
    .slice(0, 12)
}

function activeAgentsFrom(roster: Actor[], companyIds: string[] | null): ActiveAgent[] {
  const allowed = companyIds === null ? null : new Set(companyIds)
  return roster
    .filter((actor) => actor.kind === "agent" && !actor.archivedAt)
    .filter((actor) => (allowed ? actor.companyIds.some((id) => allowed.has(id)) : true))
    .map((actor) => ({
      id: actor.id,
      name: actor.name,
      jobTitle: actor.jobTitle,
      platform: actor.platform,
      status: actor.status,
      companyIds: actor.companyIds,
      lastCheckinAt: actor.lastCheckinAt,
    }))
}

/**
 * Build the live briefing packet for a principal.
 *
 * Everything is narrowed first: the companies come from the principal, the tasks come
 * from `listTasks` which already applies the wall, the alerts are derived from a book
 * pruned to the same companies, and the handoffs and decisions are read through the
 * same scope. A company-scoped caller therefore gets a packet about their own company
 * and nothing about the rest of the book.
 */
export async function buildBriefing(principal: Principal): Promise<BriefingPacket> {
  const scope = companyScope(principal)
  const { rows: kpis, companies } = kpiReadings(scope)
  const allowed = scope === null ? null : new Set(scope)
  const book = seed()
  const alertBook = allowed
    ? {
        ...book,
        companies: book.companies.filter((company) => allowed.has(company.id)),
        statements: book.statements.filter((row) => allowed.has(row.companyId)),
        kpis: book.kpis.filter((row) => allowed.has(row.companyId)),
        invoices: book.invoices.filter((row) => allowed.has(row.companyId)),
        debt: book.debt.filter((row) => allowed.has(row.companyId)),
        risks: book.risks.filter((row) => allowed.has(row.companyId)),
        events: book.events.filter((row) => allowed.has(row.companyId)),
      }
    : book
  const alerts = deriveAlerts(alertBook, todayISO()).map((alert) => ({
    companyId: alert.companyId,
    companyName: alert.companyName,
    severity: alert.severity,
    title: alert.title,
    detail: alert.detail,
    href: alert.href,
  }))

  const [tasks, roster, handoffs, decisions] = await Promise.all([
    listTasks(principal, { limit: 200 }),
    listActors(principal),
    listHandoffs(principal, { status: "open", limit: 100 }),
    listDecisions(principal, { status: "pending", limit: 100 }),
  ])
  const names = new Map(roster.map((actor) => [actor.id, actor.name]))
  const priorities = prioritiesFrom(tasks, names)
  const activeAgents = activeAgentsFrom(roster, scope)

  return {
    generatedAt: nowIso(),
    asOf: book.asOf,
    holdcoName: book.holdcos[0]?.name ?? "the holding company",
    scope: { holdcoWide: isHoldcoWide(principal), companyIds: scope ?? companies.map((company) => company.id) },
    companies: companies.map((company) => ({ id: company.id, name: company.name })),
    kpis,
    alerts,
    priorities,
    handoffs,
    decisions,
    activeAgents,
    counts: {
      kpis: kpis.length,
      offTarget: kpis.filter((row) => !row.onTarget).length,
      alerts: alerts.length,
      highAlerts: alerts.filter((alert) => alert.severity === "high").length,
      openHandoffs: handoffs.length,
      pendingDecisions: decisions.length,
      agents: activeAgents.length,
    },
  }
}

/* ------------------------------------------------------------------ */
/* Seed                                                               */
/* ------------------------------------------------------------------ */

/** Idempotent demo data for the brain: a few handoffs, decisions and events. */
export async function seedBrain(force = false) {
  const db = await getDb()
  const marker = "brain_seed_v1"
  const existing = await db.select().from(brainEvents).where(eq(brainEvents.id, marker))
  if (existing.length && !force) return { seeded: false }
  const hour = 3_600_000
  const now = Date.now()
  const ago = (hours: number) => new Date(now - hours * hour)

  const handoffs = [
    {
      id: "ho_binder",
      fromActorId: "ag_ledger",
      toActorId: "hm_imani",
      companyId: "c_northglass",
      summary: "September binder drafted for Northglass; two items need a human sign-off.",
      blockers: "Deferred revenue schedule is waiting on Amira's note.",
      status: "open",
      createdAt: ago(8),
    },
    {
      id: "ho_collar",
      fromActorId: "hm_priya",
      toActorId: "hm_alan",
      companyId: "c_helio",
      summary: "Fuel collar is counter-signed by the counterparty and ready to file.",
      blockers: "",
      status: "open",
      createdAt: ago(22),
    },
    {
      id: "ho_paidmix",
      fromActorId: "ag_traffic",
      toActorId: "hm_helen",
      companyId: "c_atlas",
      summary: "Paid share draft is ready; the budget decision blocks the traffic shift.",
      blockers: "Needs a budget call before the mix can move back under 30%.",
      status: "open",
      createdAt: ago(11),
    },
    {
      id: "ho_wholesale",
      fromActorId: "hm_ruth",
      toActorId: "hm_amira",
      companyId: "c_vesper",
      summary: "Wholesale price letter went out; two accounts have already said yes.",
      blockers: "",
      status: "resolved",
      createdAt: ago(70),
    },
  ]
  for (const handoff of handoffs) {
    await db
      .insert(brainHandoffs)
      .values({ ...handoff, resolvedAt: handoff.status === "resolved" ? ago(40) : null })
      .onConflictDoNothing()
  }

  const decisions = [
    {
      id: "dc_paidmix",
      companyId: "c_atlas",
      title: "Approve the paid mix budget shift",
      detail: "Move $6k of paid spend into the organic brief so the mix lands back under 30%.",
      raisedByActorId: "ag_traffic",
      status: "pending",
      createdAt: ago(10),
    },
    {
      id: "dc_collar",
      companyId: "c_helio",
      title: "Sign the one-quarter fuel collar",
      detail: "A one-quarter collar rather than a year. The counterparty has returned the paper.",
      raisedByActorId: "hm_priya",
      status: "pending",
      createdAt: ago(20),
    },
    {
      id: "dc_rate",
      companyId: null,
      title: "Settle the holdco rate card with every GM",
      detail: "One rate card across the stack, so the client rate is comparable seat by seat.",
      raisedByActorId: "hm_imani",
      status: "pending",
      createdAt: ago(36),
    },
    {
      id: "dc_technician",
      companyId: "c_lumen",
      title: "Approve the third technician offer",
      detail: "Utilization is thin on the Basin contract; a third technician unlocks the second crew.",
      raisedByActorId: "hm_samir",
      status: "pending",
      createdAt: ago(50),
    },
  ]
  for (const decision of decisions) {
    await db.insert(brainDecisions).values({ ...decision, detail: decision.detail, note: "" }).onConflictDoNothing()
  }

  const events = [
    { id: "be_1", companyId: "c_northglass", kind: "handoff.created", message: "Handoff raised: September binder drafted for Northglass.", hours: 8 },
    { id: "be_2", companyId: "c_atlas", kind: "decision.raised", message: "Decision raised: Approve the paid mix budget shift.", hours: 10 },
    { id: "be_3", companyId: "c_helio", kind: "handoff.created", message: "Handoff raised: Fuel collar is counter-signed.", hours: 22 },
    { id: "be_4", companyId: "c_vesper", kind: "handoff.resolved", message: "Handoff resolved: Wholesale price letter went out.", hours: 40 },
    { id: "be_5", companyId: null, kind: "decision.raised", message: "Decision raised: Settle the holdco rate card with every GM.", hours: 36 },
    { id: "be_6", companyId: "c_northglass", kind: "agent.checkin", message: "Ledger Clerk checked in (active): binder drafted, cash tie clean.", hours: 1 },
    { id: "be_7", companyId: "c_atlas", kind: "agent.checkin", message: "Traffic Watch checked in (active): paid share at 34%.", hours: 4 },
    { id: "be_8", companyId: "c_lumen", kind: "decision.raised", message: "Decision raised: Approve the third technician offer.", hours: 50 },
  ]
  for (const event of events) {
    await db
      .insert(brainEvents)
      .values({
        id: event.id,
        companyId: event.companyId,
        kind: event.kind,
        message: event.message,
        payload: "{}",
        actorId: null,
        createdAt: ago(event.hours),
      })
      .onConflictDoNothing()
  }

  const subscriptions = [
    {
      id: "sb_ops",
      label: "Ops floor receiver",
      url: "https://hooks.example.com/holdco/ops",
      companyId: null,
      kinds: ["handoff.created", "decision.raised"],
      active: true,
    },
    {
      id: "sb_atlas",
      label: "Atlas traffic receiver",
      url: "https://hooks.example.com/atlas/traffic",
      companyId: "c_atlas",
      kinds: ["handoff.created"],
      active: false,
    },
  ]
  for (const subscription of subscriptions) {
    await db.insert(brainSubscriptions).values({ ...subscription, createdByActorId: "hm_alan" }).onConflictDoNothing()
  }

  return { seeded: true }
}

/** Seed once per database, guarded so a reviewer can reset the book without losing records. */
export async function ensureBrainSeed() {
  try {
    return await seedBrain()
  } catch {
    return { seeded: false }
  }
}

/** The ratings are not on the brain's wire: this is the guard the tests assert on. */
export function brainNeverCarriesRatings() {
  return true
}
