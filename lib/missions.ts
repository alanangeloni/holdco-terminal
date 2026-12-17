import type { Alert } from "./alerts"
import { deriveAlerts } from "./alerts"
import { STALE_AFTER_HOURS, inScope, visibleCompanies, type OpsSlice, type Scope } from "./hud"
import { derivePnl, runway, shiftPeriod, statementAt } from "./metrics"
import { daysApart, routineStatus } from "./daily-brief"
import type { Book } from "./types"

/**
 * The daily work loop.
 *
 * A **priority item** is one piece of real work that is already on the book: an
 * elevated alert to triage, a blocked or overdue task, a decision waiting on a
 * person, an open close check, a KPI off target, a stale check-in, or a routine
 * past its slot. Nothing here invents work, and nothing here touches a financial
 * figure: the priority queue is the desk's own telemetry that points at the book,
 * never a second set of numbers beside it.
 *
 * Everything in this module is pure. The browser keeps the operator's progress in
 * the store; the queue itself is recomputed from the book and the board each time,
 * so an item that resolves disappears rather than lingering as a stale row.
 */

export type PriorityKind = "alert" | "blocked" | "overdue" | "decision" | "check" | "kpi" | "stale" | "routine"

export type PriorityAction = "open" | "complete" | "ack" | "check"

export interface PriorityItem {
  /** Stable across renders, so a cleared row stays cleared. */
  id: string
  kind: PriorityKind
  title: string
  detail: string
  companyId: string | null
  companyName: string | null
  /** Where the underlying record lives. */
  href: string
  /** What the primary button does. */
  action: PriorityAction
  /** The id the action writes to, when it writes to a store row. */
  targetId: string | null
  tone: "down" | "warn" | "up"
  /** Points this item is worth when cleared. */
  xp: number
  /** Higher first: the queue is ordered by what it costs to leave alone. */
  weight: number
  /** A label the row prints in its left gutter. */
  code: string
}

export interface PriorityQueue {
  items: PriorityItem[]
  byKind: Record<PriorityKind, number>
  total: number
}

const CODE: Record<PriorityKind, string> = {
  alert: "ALR",
  blocked: "BLK",
  overdue: "OVD",
  decision: "DEC",
  check: "CLS",
  kpi: "KPI",
  stale: "STL",
  routine: "RTN",
}

const XP: Record<PriorityKind, number> = {
  alert: 20,
  blocked: 18,
  overdue: 14,
  decision: 16,
  check: 12,
  kpi: 10,
  stale: 8,
  routine: 8,
}

const WEIGHT: Record<PriorityKind, number> = {
  alert: 100,
  blocked: 90,
  overdue: 80,
  decision: 70,
  check: 60,
  kpi: 50,
  stale: 30,
  routine: 20,
}

export interface PriorityInput {
  book: Book
  alerts?: Alert[]
  ops?: OpsSlice | null
  scope: Scope
  /** Close checks and holdco decisions are holdco-level records. */
  holdcoWide: boolean
  today: string
  now?: number
  /** Items the operator has already cleared this session. */
  cleared?: Set<string>
  limit?: number
}

/**
 * Build the queue.
 *
 * `scope` is applied here, not only upstream: a company member's queue is built
 * from their own companies' alerts, tasks, KPIs, events and operators, and from
 * nothing else. Holdco-level records (the close checklist) are skipped for a
 * member rather than shown with a number they cannot act on.
 */
export function buildPriorities({
  book,
  alerts,
  ops,
  scope,
  holdcoWide,
  today,
  now = Date.now(),
  cleared = new Set<string>(),
  limit = 40,
}: PriorityInput): PriorityQueue {
  const companies = visibleCompanies(book, scope)
  const ids = new Set(companies.map((company) => company.id))
  const nameOf = (id: string | null) => companies.find((company) => company.id === id)?.name ?? null
  const derived = alerts ?? deriveAlerts(book, today)
  const items: PriorityItem[] = []

  const push = (item: Omit<PriorityItem, "code" | "xp" | "weight"> & { xp?: number; weight?: number }) => {
    if (cleared.has(item.id)) return
    items.push({
      ...item,
      code: CODE[item.kind],
      xp: item.xp ?? XP[item.kind],
      weight: item.weight ?? WEIGHT[item.kind],
    })
  }

  for (const alert of derived) {
    if (!inScope(scope, alert.companyId)) continue
    if (alert.severity !== "high") continue
    push({
      id: `alert:${alert.id}`,
      kind: "alert",
      title: alert.title,
      detail: alert.detail,
      companyId: alert.companyId,
      companyName: alert.companyName,
      href: alert.href,
      action: "ack",
      targetId: alert.id,
      tone: "down",
    })
  }

  for (const task of ops?.tasks ?? []) {
    if (!inScope(scope, task.companyId)) continue
    if (task.status === "blocked") {
      push({
        id: `blocked:${task.id}`,
        kind: "blocked",
        title: task.title,
        detail: task.blockedReason || "Blocked with no reason recorded.",
        companyId: task.companyId,
        companyName: nameOf(task.companyId),
        href: `/operations/tasks/${task.id}`,
        action: "open",
        targetId: task.id,
        tone: "down",
      })
      continue
    }
    if (task.status === "done" || !task.dueDate) continue
    if (task.dueDate >= today) continue
    push({
      id: `overdue:${task.id}`,
      kind: "overdue",
      title: task.title,
      detail: `Due ${task.dueDate}, still ${task.status}.`,
      companyId: task.companyId,
      companyName: nameOf(task.companyId),
      href: `/operations/tasks/${task.id}`,
      action: "complete",
      targetId: task.id,
      tone: "warn",
    })
  }

  for (const meeting of book.meetings) {
    if (!ids.has(meeting.companyId)) continue
    for (const decision of meeting.decisions) {
      if (decision.status !== "proposed") continue
      push({
        id: `decision:${decision.id}`,
        kind: "decision",
        title: decision.title,
        detail: `${meeting.title} · waiting on a call`,
        companyId: meeting.companyId,
        companyName: nameOf(meeting.companyId),
        href: `/meetings`,
        action: "open",
        targetId: decision.id,
        tone: "warn",
      })
    }
  }

  if (holdcoWide) {
    for (const check of book.checks.filter((row) => row.period === book.asOf && !row.done)) {
      push({
        id: `check:${check.id}`,
        kind: "check",
        title: check.label,
        detail: `Close checklist · ${check.owner || "unowned"}`,
        companyId: null,
        companyName: null,
        href: "/owner",
        action: "check",
        targetId: check.id,
        tone: "warn",
      })
    }
  }

  for (const kpi of book.kpis) {
    if (!ids.has(kpi.companyId)) continue
    const miss = kpi.direction === "up" ? kpi.actual < kpi.target : kpi.actual > kpi.target
    if (!miss) continue
    push({
      id: `kpi:${kpi.id}`,
      kind: "kpi",
      title: `${kpi.name} off target`,
      detail: `${kpi.actual} ${kpi.unit} against a target of ${kpi.target}`,
      companyId: kpi.companyId,
      companyName: nameOf(kpi.companyId),
      href: `/companies/${kpi.companyId}?tab=scorecard`,
      action: "open",
      targetId: kpi.id,
      tone: "warn",
    })
  }

  for (const actor of ops?.actors ?? []) {
    if (!actor.companyIds.some((id) => inScope(scope, id))) continue
    const stale =
      actor.status === "offline" ||
      !actor.lastCheckinAt ||
      (Number.isFinite(Date.parse(actor.lastCheckinAt)) && now - Date.parse(actor.lastCheckinAt) > STALE_AFTER_HOURS * 3_600_000)
    if (!stale) continue
    const companyId = actor.companyIds.find((id) => inScope(scope, id)) ?? null
    push({
      id: `stale:${actor.id}`,
      kind: "stale",
      title: `${actor.name} has gone quiet`,
      detail: actor.lastCheckinAt ? `Last check-in ${actor.lastCheckinAt.slice(0, 10)}` : "No check-in recorded",
      companyId,
      companyName: nameOf(companyId),
      href: `/operations/team/${actor.id}`,
      action: "open",
      targetId: actor.id,
      tone: "warn",
    })
  }

  for (const routine of book.routines) {
    if (!ids.has(routine.companyId)) continue
    if (routineStatus(routine.nextDue, today) !== "late") continue
    push({
      id: `routine:${routine.id}`,
      kind: "routine",
      title: routine.title,
      detail: `${routine.cadence} routine · ${Math.abs(daysApart(routine.nextDue, today))} days past its slot`,
      companyId: routine.companyId,
      companyName: nameOf(routine.companyId),
      href: "/routines",
      action: "check",
      targetId: routine.id,
      tone: "warn",
    })
  }

  /**
   * A company on the stop or fix tier is not a queue item on its own — it is a
   * judgement, and the alert and KPI rows above already point at what is wrong.
   * It does raise the weight of that company's rows, so trouble sorts first.
   */
  const trouble = new Set(
    companies.filter((company) => company.health === "fix" || company.health === "stop").map((company) => company.id),
  )
  for (const item of items) {
    if (item.companyId && trouble.has(item.companyId)) item.weight += 5
  }

  items.sort((left, right) => right.weight - left.weight || left.title.localeCompare(right.title))

  const byKind: Record<PriorityKind, number> = { alert: 0, blocked: 0, overdue: 0, decision: 0, check: 0, kpi: 0, stale: 0, routine: 0 }
  for (const item of items) byKind[item.kind] += 1

  return { items: items.slice(0, limit), byKind, total: items.length }
}

/* ------------------------------------------------------------------ */
/* Operator telemetry                                                 */
/* ------------------------------------------------------------------ */

export interface OperatorState {
  /** Items cleared, keyed by item id, with the day they were cleared. */
  cleared: Record<string, string>
  /** Consecutive days with at least one item cleared. */
  streak: number
  /** The last day an item was cleared, ISO. */
  lastClearedOn: string | null
  /** Lifetime items cleared. */
  lifetime: number
  /** Points earned, one entry per cleared item. */
  xp: number
  /** Focus minutes logged by the Lock-In timer, by day. */
  focusMinutes: Record<string, number>
}

export const EMPTY_OPERATOR: OperatorState = {
  cleared: {},
  streak: 0,
  lastClearedOn: null,
  lifetime: 0,
  xp: 0,
  focusMinutes: {},
}

/** A record of what one clear was worth, so a re-render cannot double count it. */
export interface ClearResult {
  state: OperatorState
  item: PriorityItem | null
  gained: number
  already: boolean
}

/**
 * Clear one priority item for one day.
 *
 * Idempotent: clearing the same item twice on the same day returns the state
 * unchanged with `already: true`. The streak advances only when the new day is the
 * day after the last one; a gap resets it to one. Pure, so the store only has to
 * hold the result.
 */
export function clearPriority(
  state: OperatorState,
  item: PriorityItem | null,
  today: string,
): ClearResult {
  if (!item) return { state, item: null, gained: 0, already: false }
  if (state.cleared[item.id]) return { state, item, gained: 0, already: true }
  const gap = state.lastClearedOn ? daysApart(state.lastClearedOn, today) : null
  const streak = gap === 1 ? state.streak + 1 : gap === 0 ? Math.max(1, state.streak) : 1
  return {
    state: {
      cleared: { ...state.cleared, [item.id]: today },
      streak,
      lastClearedOn: today,
      lifetime: state.lifetime + 1,
      xp: state.xp + item.xp,
      focusMinutes: state.focusMinutes,
    },
    item,
    gained: item.xp,
    already: false,
  }
}

/** Add focus minutes from a finished Lock-In session. */
export function logFocus(state: OperatorState, minutes: number, today: string): OperatorState {
  const clean = Math.max(0, Math.round(minutes))
  if (!clean) return state
  return { ...state, focusMinutes: { ...state.focusMinutes, [today]: (state.focusMinutes[today] ?? 0) + clean } }
}

/** Items cleared today, from the record rather than a counter. */
export function clearedToday(state: OperatorState, today: string) {
  return Object.values(state.cleared).filter((day) => day === today).length
}

export function focusToday(state: OperatorState, today: string) {
  return state.focusMinutes[today] ?? 0
}

export interface Rank {
  level: number
  name: string
  /** Points needed for the next band, or `null` at the top. */
  next: number | null
  /** Progress into this band, 0–1. */
  progress: number
  floor: number
}

/**
 * The desk's own progression. Earned only from real actions: each cleared item
 * pays its kind's points, and nothing else does. The bands are deliberately short
 * at the start so the first day of work visibly moves the number.
 */
const RANKS = [
  { at: 0, name: "Analyst" },
  { at: 60, name: "Associate" },
  { at: 160, name: "Senior Associate" },
  { at: 320, name: "Vice President" },
  { at: 560, name: "Director" },
  { at: 900, name: "Principal" },
  { at: 1400, name: "Partner" },
]

export function rankFor(xp: number): Rank {
  const total = Math.max(0, xp)
  let index = 0
  for (let cursor = 0; cursor < RANKS.length; cursor += 1) {
    if (total >= RANKS[cursor].at) index = cursor
  }
  const band = RANKS[index]
  const nextBand = RANKS[index + 1] ?? null
  const span = nextBand ? nextBand.at - band.at : 0
  return {
    level: index + 1,
    name: band.name,
    next: nextBand ? nextBand.at : null,
    progress: nextBand ? Math.min(1, Math.max(0, (total - band.at) / span)) : 1,
    floor: band.at,
  }
}

/** The single next item, for the Lock-In stage. */
export function nextPriority(queue: PriorityQueue, cleared: Set<string>) {
  return queue.items.find((item) => !cleared.has(item.id)) ?? null
}

/** A rough read on how much of today's queue is done, 0–1. */
export function queueProgress(queue: PriorityQueue, cleared: Set<string>) {
  if (!queue.total) return 1
  const done = queue.items.filter((item) => cleared.has(item.id)).length
  return Math.min(1, done / queue.items.length)
}

/* ------------------------------------------------------------------ */
/* Health points                                                      */
/* ------------------------------------------------------------------ */

/**
 * The points a close is worth on its own: cleared items plus a bonus for the
 * portfolio health level, so a clean close still pays something on a quiet day.
 */
export function healthXp(level: number, clearedCount: number) {
  return clearedCount * 5 + level * 10
}

/* ------------------------------------------------------------------ */
/* The item's own context                                             */
/* ------------------------------------------------------------------ */

/** One line of context for the Lock-In stage: what the item is about, in figures. */
export function priorityContext(item: PriorityItem, book: Book, ops?: OpsSlice | null): string[] {
  const lines: string[] = []
  if (item.companyId) {
    const company = book.companies.find((row) => row.id === item.companyId)
    if (company) {
      const statement = statementAt(book.statements, company.id, book.asOf)
      const prior = statementAt(book.statements, company.id, shiftPeriod(book.asOf, -1))
      const pnl = statement ? derivePnl(statement) : null
      const priorPnl = prior ? derivePnl(prior) : null
      if (pnl) lines.push(`Revenue ${Math.round(pnl.revenue).toLocaleString("en-US")} · net ${Math.round(pnl.netIncome).toLocaleString("en-US")} this close`)
      if (pnl && priorPnl && priorPnl.revenue) {
        const move = (pnl.revenue - priorPnl.revenue) / Math.abs(priorPnl.revenue)
        lines.push(`${move >= 0 ? "Up" : "Down"} ${Math.abs(move * 100).toFixed(1)}% on the prior month`)
      }
      const months = runway(book.statements, company.id, book.asOf)
      if (months !== null) lines.push(`${months.toFixed(1)} months of runway`)
    }
  }
  if (item.kind === "stale" && item.targetId) {
    const actor = (ops?.actors ?? []).find((row) => row.id === item.targetId)
    if (actor) lines.push(`${actor.kind} · ${actor.status} · ${actor.companyIds.length} compan${actor.companyIds.length === 1 ? "y" : "ies"}`)
  }
  return lines
}
