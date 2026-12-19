import { deriveAlerts } from "./alerts"
import { compactMoney } from "./format"
import { consolidatedStatement, derivePnl, runway, shiftPeriod, statementAt } from "./metrics"
import type { Book, HealthTier } from "./types"

/**
 * The desk HUD readings.
 *
 * Three things live here, all pure and all derived from records the book and the
 * operations board already hold:
 *
 *   - `healthFor` turns the real operating picture into a PORTFOLIO HEALTH level
 *     1–5, and returns the exact factors behind it so the number is never a mood.
 *   - `pulseFor` reads book equity, cash and monthly net income off the closed month
 *     and the one before it, for the companies the session may see. Total HoldCo NAV
 *     is attached separately by the server from the portfolio's own mark series, so a
 *     book figure is never presented as a mark-to-market total.
 *   - `nodesFor` builds the portfolio radar: one node per company with its health,
 *     velocity, runway threat, and the people and agents currently assigned.
 *
 * `scope` is the wall: `null` means every company, an array means only those ids.
 * Every function filters on it explicitly, so a caller that forgets to prune the
 * book still cannot leak a company through the HUD.
 */

export type Scope = string[] | null

export interface OpsTaskLike {
  id: string
  title: string
  status: string
  priority: string
  companyId: string | null
  assigneeActorId: string | null
  dueDate: string | null
  blockedReason: string
  completedAt: string | null
}

export interface OpsActorLike {
  id: string
  name: string
  kind: "human" | "agent"
  status: string
  companyIds: string[]
  lastCheckinAt: string | null
}

export interface OpsSlice {
  tasks: OpsTaskLike[]
  actors: OpsActorLike[]
}

export const EMPTY_OPS: OpsSlice = { tasks: [], actors: [] }

/** Two days without a check-in is the line the terminal draws for "stale". */
export const STALE_AFTER_HOURS = 48

export function inScope(scope: Scope, companyId: string | null | undefined) {
  if (scope === null) return true
  if (!companyId) return false
  return scope.includes(companyId)
}

export function visibleCompanies(book: Book, scope: Scope) {
  if (scope === null) return book.companies
  const allowed = new Set(scope)
  return book.companies.filter((company) => allowed.has(company.id))
}

/** A book narrowed to the session's companies, for deriving alerts honestly. */
function scopedBook(book: Book, scope: Scope): Book {
  const companies = visibleCompanies(book, scope)
  const ids = new Set(companies.map((company) => company.id))
  const keep = <T extends { companyId: string }>(rows: T[]) => rows.filter((row) => ids.has(row.companyId))
  return {
    ...book,
    companies,
    statements: keep(book.statements),
    kpis: keep(book.kpis),
    invoices: keep(book.invoices),
    debt: keep(book.debt),
    risks: keep(book.risks),
    events: keep(book.events),
  }
}

/* ------------------------------------------------------------------ */
/* Portfolio health                                                   */
/* ------------------------------------------------------------------ */

export type HealthFactorId = "alerts" | "runway" | "kpis" | "checks" | "blocked" | "stale" | "filings"

export interface HealthFactor {
  id: HealthFactorId
  label: string
  /** How many real records this factor counted. */
  count: number
  /** Points one record takes off the score. */
  weight: number
  /** Points this factor actually took off, after its cap. */
  demerit: number
  detail: string
  href: string
}

export type HealthLevel = 1 | 2 | 3 | 4 | 5

export interface PortfolioHealth {
  level: HealthLevel
  score: number
  label: string
  /** The compact reading a header prints, e.g. `3/5 · WATCH`. */
  reading: string
  tone: "up" | "warn" | "down"
  summary: string
  factors: HealthFactor[]
  /** Elevated alerts counted by this reading. */
  elevated: number
  /** True when the roster or board could not be read, so two factors are missing. */
  partial: boolean
}

/**
 * The level names avoid the words the rest of the desk already uses for counts, so
 * "health 3/5 · watch" can never be misread as "three elevated alerts".
 */
const LEVEL_LABEL: Record<HealthLevel, string> = {
  5: "STRONG",
  4: "STEADY",
  3: "WATCH",
  2: "AT RISK",
  1: "CRITICAL",
}

export function levelFor(score: number): HealthLevel {
  if (score >= 92) return 5
  if (score >= 78) return 4
  if (score >= 60) return 3
  if (score >= 38) return 2
  return 1
}

function toneFor(level: HealthLevel): "up" | "warn" | "down" {
  if (level >= 4) return "up"
  if (level === 3) return "warn"
  return "down"
}

export interface HealthInput {
  book: Book
  ops?: OpsSlice | null
  scope: Scope
  /** Close checks are one holdco-wide record, so only a holdco-wide session reads them. */
  holdcoWide: boolean
  today: string
  /** Epoch milliseconds, passed in so the reading is deterministic under test. */
  now?: number
}

/**
 * HEALTH 5 is an unencumbered close; HEALTH 1 is a close in trouble.
 *
 * The four headline factors are the ones the executive can act on today: elevated
 * alerts, runway inside six months, KPIs off target, and close checks still open.
 * Blocked work, overdue filings and stale check-ins are secondary and capped, so a
 * noisy roster cannot drag the level down on its own.
 */
export function healthFor({ book, ops, scope, holdcoWide, today, now = Date.now() }: HealthInput): PortfolioHealth {
  const companies = visibleCompanies(book, scope)
  const ids = new Set(companies.map((company) => company.id))
  const alerts = deriveAlerts(scopedBook(book, scope), today)

  const runwayAlerts = alerts.filter((alert) => alert.kind === "runway")
  const otherHigh = alerts.filter((alert) => alert.severity === "high" && alert.kind !== "runway")
  const runwayCompanies = companies.filter((company) => {
    const months = runway(book.statements, company.id, book.asOf)
    return months !== null && months < 6
  })
  const kpisOff = book.kpis.filter((kpi) => {
    if (!ids.has(kpi.companyId)) return false
    return kpi.direction === "up" ? kpi.actual < kpi.target : kpi.actual > kpi.target
  })
  const openChecks = holdcoWide ? book.checks.filter((check) => check.period === book.asOf && !check.done) : []
  const blockedTasks = (ops?.tasks ?? []).filter((task) => task.status === "blocked" && inScope(scope, task.companyId))
  const staleActors = (ops?.actors ?? []).filter((actor) => {
    if (!actor.companyIds.some((id) => inScope(scope, id))) return false
    if (actor.status === "offline") return true
    if (!actor.lastCheckinAt) return true
    const then = Date.parse(actor.lastCheckinAt)
    return Number.isFinite(then) && now - then > STALE_AFTER_HOURS * 3_600_000
  })
  const overdueFilings = book.events.filter(
    (event) => ids.has(event.companyId) && event.status !== "done" && event.due < today,
  )

  const factor = (
    id: HealthFactorId,
    label: string,
    count: number,
    weight: number,
    cap: number,
    detail: string,
    href: string,
  ): HealthFactor => ({ id, label, count, weight, demerit: Math.min(cap, count * weight), detail, href })

  const factors: HealthFactor[] = [
    factor(
      "alerts",
      "Elevated alerts",
      otherHigh.length,
      2,
      8,
      otherHigh.length ? `${otherHigh.length} high-severity alert${otherHigh.length === 1 ? "" : "s"} this close` : "No elevated alert this close",
      "/alerts",
    ),
    factor(
      "runway",
      "Runway under six months",
      runwayCompanies.length,
      3,
      6,
      runwayCompanies.length
        ? `${runwayCompanies.map((company) => company.name).join(", ")} inside six months of cash`
        : "Every company clears six months of cash",
      "/treasury",
    ),
    factor(
      "kpis",
      "KPIs off target",
      kpisOff.length,
      1,
      3,
      kpisOff.length ? `${kpisOff.length} KPI${kpisOff.length === 1 ? "" : "s"} below target` : "Every KPI is on target",
      "/scorecard",
    ),
    factor(
      "checks",
      "Close checks open",
      openChecks.length,
      1,
      2,
      holdcoWide
        ? openChecks.length
          ? `${openChecks.length} item${openChecks.length === 1 ? "" : "s"} still open on the ${book.asOf} close`
          : "The close checklist is clear"
        : "Close checks belong to the holdco close, so they are outside a company scope",
      "/owner",
    ),
    factor(
      "blocked",
      "Blocked work",
      blockedTasks.length,
      1,
      2,
      ops ? (blockedTasks.length ? `${blockedTasks.length} blocked task${blockedTasks.length === 1 ? "" : "s"} on the board` : "Nothing blocked on the board") : "The task board is not linked",
      "/operations/tasks",
    ),
    factor(
      "stale",
      "Stale check-ins",
      staleActors.length,
      1,
      2,
      ops ? (staleActors.length ? `${staleActors.length} operator${staleActors.length === 1 ? "" : "s"} silent past two days` : "Everyone reported in inside two days") : "The roster is not linked",
      "/operations/who",
    ),
    factor(
      "filings",
      "Past-due filings",
      overdueFilings.length,
      2,
      4,
      overdueFilings.length ? `${overdueFilings.length} corporate date${overdueFilings.length === 1 ? "" : "s"} past due` : "No corporate date is past due",
      "/corporate",
    ),
  ]

  const demerit = factors.reduce((sum, row) => sum + row.demerit, 0)
  const score = Math.max(0, 100 - demerit)
  const elevated = otherHigh.length + runwayAlerts.length
  /**
   * A level has to be earned, not just totalled: an unencumbered close is the only
   * thing that reads STRONG, and a board full of elevated alerts can never read
   * STEADY. The caps are applied to the band the score already landed in, so the
   * number and the label can never contradict each other.
   */
  const level = Math.min(levelFor(score), elevated >= 5 ? 3 : elevated > 0 ? 4 : 5) as HealthLevel
  const partial = !ops
  const movers = factors.filter((row) => row.count > 0)
  const summary = movers.length
    ? `${LEVEL_LABEL[level]} · ${movers.map((row) => `${row.count} ${row.label.toLowerCase()}`).join(" · ")}`
    : `${LEVEL_LABEL[level]} · nothing is asking for the operator`

  return {
    level,
    score,
    label: LEVEL_LABEL[level],
    reading: `${level}/5 · ${LEVEL_LABEL[level]}`,
    tone: toneFor(level),
    summary,
    factors,
    elevated,
    partial,
  }
}

/* ------------------------------------------------------------------ */
/* Portfolio pulse                                                    */
/* ------------------------------------------------------------------ */

export interface Pulse {
  /** Balance-sheet equity of the companies in scope. A company's own book equity. */
  bookEquity: number
  bookEquityDelta: number | null
  /**
   * Total HoldCo NAV, marked to market across every sleeve. `null` for a company
   * scope, and for a holdco scope whose portfolio series could not be read — a
   * member never sees a holdco figure, and an unread figure is never guessed.
   */
  holdcoNav: number | null
  holdcoNavDelta: number | null
  cash: number
  cashDelta: number | null
  netIncome: number
  netIncomeDelta: number | null
  revenue: number
  revenueDelta: number | null
  /** Book equity over the prior month, as a fraction; `null` when there is no prior month. */
  priorBookEquity: number | null
}

function delta(current: number, prior: number | null | undefined) {
  if (prior === null || prior === undefined || prior === 0) return null
  return (current - prior) / Math.abs(prior)
}

/**
 * The holdco's Total NAV from the persisted mark-to-market series.
 *
 * The series is the record, so the reading is the newest snapshot and the delta is
 * the step from the one before it. Nothing is interpolated: a two-month gap prints
 * as a two-month step, and the desk shows the dates.
 */
export function holdcoNavFor(series: { date: string; navCents: number }[]): { navCents: number; deltaCents: number; deltaPct: number | null; asOf: string | null } | null {
  if (!series.length) return null
  const sorted = [...series].sort((left, right) => left.date.localeCompare(right.date))
  const last = sorted[sorted.length - 1]
  const prior = sorted.length > 1 ? sorted[sorted.length - 2] : null
  const deltaCents = prior ? last.navCents - prior.navCents : 0
  return {
    navCents: last.navCents,
    deltaCents,
    deltaPct: prior && prior.navCents !== 0 ? deltaCents / Math.abs(prior.navCents) : null,
    asOf: last.date,
  }
}

/**
 * Book equity is the balance-sheet equity of the companies in scope: what they own
 * less what they owe. Cash and net income come from the same closed month, and each
 * carries its month-over-month change. Total HoldCo NAV is a separate reading,
 * attached by the server from the portfolio's own mark series, because a
 * mark-to-market total is not a book figure.
 */
export function pulseFor(book: Book, scope: Scope): Pulse {
  const companies = visibleCompanies(book, scope)
  const current = consolidatedStatement(book.statements, companies, book.asOf, "full")
  const prior = consolidatedStatement(book.statements, companies, shiftPeriod(book.asOf, -1), "full")
  const pnl = current ? derivePnl(current) : null
  const priorPnl = prior ? derivePnl(prior) : null
  const bookEquity = current?.equity ?? 0
  const priorBookEquity = prior?.equity ?? null
  return {
    bookEquity,
    bookEquityDelta: delta(bookEquity, priorBookEquity),
    holdcoNav: null,
    holdcoNavDelta: null,
    cash: current?.cash ?? 0,
    cashDelta: delta(current?.cash ?? 0, prior?.cash ?? null),
    netIncome: pnl?.netIncome ?? 0,
    netIncomeDelta: delta(pnl?.netIncome ?? 0, priorPnl?.netIncome ?? null),
    revenue: pnl?.revenue ?? 0,
    revenueDelta: delta(pnl?.revenue ?? 0, priorPnl?.revenue ?? null),
    priorBookEquity,
  }
}

/* ------------------------------------------------------------------ */
/* Portfolio radar                                                    */
/* ------------------------------------------------------------------ */

export type NodeTone = "up" | "warn" | "down" | "idle"

export interface PortfolioNode {
  id: string
  name: string
  health: HealthTier
  tone: NodeTone
  revenue: number | null
  revenueLabel: string
  /** Month-over-month revenue change. */
  velocity: number | null
  grossMargin: number | null
  netIncome: number | null
  cash: number | null
  runway: number | null
  /** Runway inside six months is a warning. */
  runwayThreat: boolean
  alerts: number
  highAlerts: number
  humans: number
  agents: number
  agentNames: string[]
  /** Live people and agents on this company, for the status pips. */
  online: number
  flagship: boolean
  href: string
  booksHref: string
  /** Position in a 0–100 viewBox. */
  x: number
  y: number
  /** Index of the ring the node sits on: 0 is the outer ring. */
  ring: number
  angle: number
}

const HEALTH_TONE: Record<HealthTier, NodeTone> = {
  grow: "up",
  hold: "warn",
  fix: "warn",
  stop: "down",
}

export interface NodesInput {
  book: Book
  ops?: OpsSlice | null
  scope: Scope
  /** The #1 priority is a holdco-level capital record. */
  holdcoWide: boolean
  today: string
}

/**
 * One node per company in scope. Alerts are derived from the same close the alert
 * desk reads, and the people come from the walled roster, so a company member sees
 * only their own company and only the people and agents on it.
 */
export function nodesFor({ book, ops, scope, holdcoWide, today }: NodesInput): PortfolioNode[] {
  const companies = visibleCompanies(book, scope)
  const alerts = deriveAlerts(scopedBook(book, scope), today)
  const priorPeriod = shiftPeriod(book.asOf, -1)
  const currency = book.holdcos[0]?.currency ?? "USD"

  const nodes = companies.map((company) => {
    const statement = statementAt(book.statements, company.id, book.asOf) ?? null
    const prior = statementAt(book.statements, company.id, priorPeriod) ?? null
    const pnl = statement ? derivePnl(statement) : null
    const priorPnl = prior ? derivePnl(prior) : null
    const mine = alerts.filter((alert) => alert.companyId === company.id)
    const assigned = (ops?.actors ?? []).filter((actor) => actor.companyIds.includes(company.id))
    const agents = assigned.filter((actor) => actor.kind === "agent")
    const months = runway(book.statements, company.id, book.asOf)
    return {
      id: company.id,
      name: company.name,
      health: company.health,
      tone: HEALTH_TONE[company.health],
      revenue: pnl?.revenue ?? null,
      revenueLabel: pnl ? compactMoney(pnl.revenue, currency) : "—",
      velocity: pnl && priorPnl && priorPnl.revenue ? (pnl.revenue - priorPnl.revenue) / Math.abs(priorPnl.revenue) : null,
      grossMargin: pnl?.grossMargin ?? null,
      netIncome: pnl?.netIncome ?? null,
      cash: statement?.cash ?? null,
      runway: months,
      runwayThreat: months !== null && months < 6,
      alerts: mine.length,
      highAlerts: mine.filter((alert) => alert.severity === "high").length,
      humans: assigned.filter((actor) => actor.kind === "human").length,
      agents: agents.length,
      agentNames: agents.map((actor) => actor.name),
      online: assigned.filter((actor) => actor.status === "active").length,
      flagship: holdcoWide && book.capital.priorityCompanyId === company.id,
      href: `/companies/${company.id}`,
      booksHref: `/books/c/${company.id}`,
      x: 50,
      y: 50,
      ring: 0,
      angle: 0,
    } satisfies PortfolioNode
  })

  return layoutNodes(nodes)
}

/**
 * Place nodes on a constellation around a centre hub. Trouble sits on the outer
 * ring where the eye lands first, and the rest alternate inward. Deterministic, so
 * the view does not jump between renders and a screenshot is reproducible.
 */
export function layoutNodes(nodes: PortfolioNode[]): PortfolioNode[] {
  const ordered = [...nodes].sort(
    (left, right) => right.highAlerts - left.highAlerts || (right.revenue ?? 0) - (left.revenue ?? 0) || left.name.localeCompare(right.name),
  )
  const total = ordered.length
  return ordered.map((node, index) => {
    if (total === 1) return { ...node, x: 50, y: 50, ring: 0, angle: 0 }
    const ring = index % 2
    const radius = ring === 0 ? 35 : 24
    const angle = -90 + (index * 360) / total
    const radians = (angle * Math.PI) / 180
    return {
      ...node,
      x: round(50 + radius * Math.cos(radians)),
      y: round(50 + radius * Math.sin(radians) * 0.82),
      ring,
      angle: round(angle),
    }
  })
}

function round(value: number) {
  return Math.round(value * 100) / 100
}

/* ------------------------------------------------------------------ */
/* Agents online                                                      */
/* ------------------------------------------------------------------ */

export function agentsOnline(ops: OpsSlice | null | undefined) {
  return (ops?.actors ?? []).filter((actor) => actor.kind === "agent" && actor.status === "active").length
}

export function humansOnline(ops: OpsSlice | null | undefined) {
  return (ops?.actors ?? []).filter((actor) => actor.kind === "human" && actor.status === "active").length
}

/* ------------------------------------------------------------------ */
/* Live operations feed                                               */
/* ------------------------------------------------------------------ */

export type FeedTone = "up" | "down" | "warn" | "neutral"

export interface FeedLine {
  id: string
  at: string
  code: string
  actor: string
  message: string
  companyId: string | null
  companyName: string | null
  href: string
  tone: FeedTone
  /** What Enter does on this line. */
  action: "open" | "ack"
}

export interface FeedInput {
  book: Book
  ops?: OpsSlice | null
  activity?: { id: string; actorId: string | null; kind: string; companyId: string | null; message: string; createdAt: string }[]
  scope: Scope
  holdcoWide: boolean
  today: string
  /** Alert ids the operator has already acknowledged, keyed `alert:<id>`. */
  acked: Set<string>
  limit?: number
}

/**
 * The operations feed: agent work, decisions, alerts, and close progress as one
 * terminal log. Every line carries the href where the underlying record lives, so
 * Enter is always a way in rather than a dead end.
 */
export function feedFor({ book, ops, activity, scope, holdcoWide, today, acked, limit = 40 }: FeedInput): FeedLine[] {
  const companies = visibleCompanies(book, scope)
  const nameOf = (id: string | null) => companies.find((company) => company.id === id)?.name ?? null
  const alerts = deriveAlerts(scopedBook(book, scope), today).filter((alert) => !acked.has(`alert:${alert.id}`))
  const lines: FeedLine[] = []

  for (const alert of alerts) {
    lines.push({
      id: `alert:${alert.id}`,
      at: `${book.asOf}-01T00:00:00.000Z`,
      code: alert.severity === "high" ? "ALR" : "WCH",
      actor: "close",
      message: `${alert.companyName} · ${alert.title}`,
      companyId: alert.companyId,
      companyName: alert.companyName,
      href: alert.href,
      tone: alert.severity === "high" ? "down" : "warn",
      action: "ack",
    })
  }

  for (const event of activity ?? []) {
    if (!inScope(scope, event.companyId)) continue
    const actor = (ops?.actors ?? []).find((row) => row.id === event.actorId)
    const tone: FeedTone = event.kind === "task.completed" ? "up" : event.kind === "token.revoked" || event.kind === "actor.archived" ? "down" : "neutral"
    const code =
      event.kind === "task.completed"
        ? "DONE"
        : event.kind.startsWith("checkin")
          ? "CHK"
          : event.kind.startsWith("post") || event.kind === "reply"
            ? "COM"
            : event.kind.startsWith("handoff")
              ? "HND"
              : "OPS"
    lines.push({
      id: `act:${event.id}`,
      at: event.createdAt,
      code,
      actor: actor?.name ?? "operations",
      message: event.message,
      companyId: event.companyId,
      companyName: nameOf(event.companyId),
      href: event.companyId ? `/companies/${event.companyId}` : "/operations/activity",
      tone,
      action: "open",
    })
  }

  for (const task of (ops?.tasks ?? []).filter((row) => row.status === "blocked" && inScope(scope, row.companyId))) {
    lines.push({
      id: `task:${task.id}`,
      at: task.dueDate ? `${task.dueDate}T00:00:00.000Z` : `${book.asOf}-01T00:00:00.000Z`,
      code: "BLK",
      actor: (ops?.actors ?? []).find((row) => row.id === task.assigneeActorId)?.name ?? "unassigned",
      message: task.blockedReason ? `${task.title} — ${task.blockedReason}` : task.title,
      companyId: task.companyId,
      companyName: nameOf(task.companyId),
      href: `/operations/tasks/${task.id}`,
      tone: "down",
      action: "open",
    })
  }

  if (holdcoWide) {
    for (const check of book.checks.filter((row) => row.period === book.asOf && !row.done)) {
      lines.push({
        id: `check:${check.id}`,
        at: `${book.asOf}-28T00:00:00.000Z`,
        code: "CLS",
        actor: check.owner || "close",
        message: `Close check open · ${check.label}`,
        companyId: null,
        companyName: null,
        href: "/owner",
        tone: "warn",
        action: "open",
      })
    }
  }

  const rank: Record<FeedTone, number> = { down: 0, warn: 1, up: 2, neutral: 3 }
  return lines.sort((left, right) => right.at.localeCompare(left.at) || rank[left.tone] - rank[right.tone]).slice(0, limit)
}

/* ------------------------------------------------------------------ */
/* Small honest labels                                                */
/* ------------------------------------------------------------------ */

export function deltaChip(value: number | null, digits = 1) {
  if (value === null || !Number.isFinite(value)) return { text: "—", tone: "neutral" as const }
  const text = `${value >= 0 ? "+" : ""}${(value * 100).toFixed(digits)}%`
  return { text, tone: value > 0 ? ("up" as const) : value < 0 ? ("down" as const) : ("neutral" as const) }
}

export function companyCodeFor(companyId: string) {
  return companyId.replace(/^c_/, "").slice(0, 3).toUpperCase()
}
