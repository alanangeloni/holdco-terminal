import { deriveAlerts, type Alert } from "./alerts"
import { customerShares, ownerEarnings, returnOnCapital } from "./additions"
import { derivePnl, runway, shiftPeriod, statementAt, companyPeriods } from "./metrics"
import { monthLabel } from "./format"
import type { Book, Company, Span } from "./types"
import { headcount, snapshotFor } from "./view"

/**
 * The company overview's readings.
 *
 * The page is a hub, not a second ledger: every number here is read from the same
 * function the desk that owns it uses, and every section carries a link to that
 * desk. Nothing in this file computes a new financial figure — it only gathers the
 * canonical ones into one place and reads the delta against the prior month.
 *
 * `lib/company-overview.test.ts` pins the rule that matters: a company's overview
 * figure equals the figure its desk prints, so the two can never drift.
 */

export type Tone = "up" | "down" | "flat"

export interface Readout {
  key: string
  label: string
  /** The formatted value. */
  text: string
  /** The raw number, for sorting and for a test to compare. */
  value: number | null
  /** The change against the prior month, as a fraction. */
  delta: number | null
  tone: Tone
  /** Where the figure comes from, in words. */
  source: string
  /** The desk that owns the number. */
  href: string
  /** True when the figure is a period flow rather than a balance. */
  flow?: boolean
}

function toneOf(delta: number | null, betterWhen: "up" | "down" = "up"): Tone {
  if (delta === null || !Number.isFinite(delta) || Math.abs(delta) < 0.0005) return "flat"
  const good = betterWhen === "up" ? delta > 0 : delta < 0
  return good ? "up" : "down"
}

function change(current: number, prior: number | null | undefined) {
  if (prior === null || prior === undefined || !Number.isFinite(prior) || prior === 0) return null
  return (current - prior) / Math.abs(prior)
}

const money = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(
    Number.isFinite(value) ? value : 0,
  )

const exact = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(
    Number.isFinite(value) ? value : 0,
  )

export interface KeyNumbers {
  readouts: Readout[]
  /** The month every readout is measured at. */
  asOf: string
  /** The month the deltas are measured against. */
  prior: string
}

/**
 * The key numbers strip: eight figures, each from its own canonical source, each
 * with the change against the prior month and a link to the desk behind it.
 */
export function keyNumbers(book: Book, company: Company): KeyNumbers {
  const current = statementAt(book.statements, company.id, book.asOf)
  const prior = statementAt(book.statements, company.id, shiftPeriod(book.asOf, -1))
  const pnl = current ? derivePnl(current) : null
  const priorPnl = prior ? derivePnl(prior) : null
  const snap = snapshotFor(book, [company], "full")
  const months = runway(book.statements, company.id, book.asOf)
  const staff = headcount(book, company.id)
  const priorStaff = (() => {
    // Headcount is a stock with no monthly history on this book, so the prior
    // point is the same reading: the delta is deliberately absent rather than
    // invented from an allocation that never changed.
    return null
  })()

  const href = `/companies/${company.id}`
  const readouts: Readout[] = [
    {
      key: "revenue",
      label: "Revenue",
      text: money(snap.revenue),
      value: snap.revenue,
      delta: change(pnl?.revenue ?? 0, priorPnl?.revenue ?? null),
      tone: toneOf(change(pnl?.revenue ?? 0, priorPnl?.revenue ?? null)),
      source: `Closed ${monthLabel(book.asOf)} statement`,
      href: `${href}?tab=statements`,
      flow: true,
    },
    {
      key: "grossMargin",
      label: "Gross margin",
      text: pnl ? `${(pnl.grossMargin * 100).toFixed(1)}%` : "—",
      value: pnl?.grossMargin ?? null,
      delta: pnl && priorPnl ? pnl.grossMargin - priorPnl.grossMargin : null,
      tone: toneOf(pnl && priorPnl ? pnl.grossMargin - priorPnl.grossMargin : null),
      source: "Gross profit over revenue",
      href: `${href}?tab=statements`,
      flow: true,
    },
    {
      key: "netIncome",
      label: "Net income",
      text: money(snap.netIncome),
      value: snap.netIncome,
      delta: change(pnl?.netIncome ?? 0, priorPnl?.netIncome ?? null),
      tone: toneOf(change(pnl?.netIncome ?? 0, priorPnl?.netIncome ?? null)),
      source: `Closed ${monthLabel(book.asOf)} statement`,
      href: `${href}?tab=statements`,
      flow: true,
    },
    {
      key: "cash",
      label: "Cash",
      text: money(snap.cash),
      value: snap.cash,
      delta: change(current?.cash ?? 0, prior?.cash ?? null),
      tone: toneOf(change(current?.cash ?? 0, prior?.cash ?? null)),
      source: "Closing balance sheet",
      href: `${href}?tab=treasury`,
    },
    {
      key: "runway",
      label: "Runway",
      text: months === null ? "no burn" : `${months.toFixed(1)} mo`,
      value: months,
      delta: null,
      tone: months === null ? "flat" : months < 6 ? "down" : "up",
      source: "Cash over the trailing three-month burn",
      href: `${href}?tab=treasury`,
    },
    {
      key: "ar",
      label: "A/R",
      text: money(snap.ar),
      value: snap.ar,
      delta: change(current?.ar ?? 0, prior?.ar ?? null),
      // More receivable is not automatically good: it is cash that has not arrived.
      tone: toneOf(change(current?.ar ?? 0, prior?.ar ?? null), "down"),
      source: "Receivables at the close",
      href: "/customers",
    },
    {
      key: "headcount",
      label: "Headcount",
      text: String(staff),
      value: staff,
      delta: priorStaff,
      tone: "flat",
      source: "People and agents allocated here",
      href: "/operations/who",
    },
    {
      key: "ownerEarnings",
      label: "Owner earnings",
      text: money(current ? ownerEarnings(current) : 0),
      value: current ? ownerEarnings(current) : null,
      delta: change(current ? ownerEarnings(current) : 0, prior ? ownerEarnings(prior) : null),
      tone: toneOf(change(current ? ownerEarnings(current) : 0, prior ? ownerEarnings(prior) : null)),
      source: "Net income plus depreciation less maintenance capex",
      href: "/owner",
      flow: true,
    },
  ]
  return { readouts, asOf: book.asOf, prior: shiftPeriod(book.asOf, -1) }
}

export interface TrendPoint {
  period: string
  revenue: number
  cash: number
  grossMargin: number
  netIncome: number
  /** So a trend row can be handed straight to the generic chart frame. */
  [key: string]: string | number
}

/** Twelve closed months for this company, straight from its own statements. */
export function trend(book: Book, company: Company, span: Span = "12M"): TrendPoint[] {
  const available = companyPeriods(book.statements, company.id).filter((period) => period <= book.asOf)
  const months = span === "12M" ? available.slice(-12) : available.slice(-6)
  return months.map((period) => {
    const statement = statementAt(book.statements, company.id, period)
    const pnl = statement ? derivePnl(statement) : null
    return {
      period,
      revenue: pnl?.revenue ?? 0,
      cash: statement?.cash ?? 0,
      grossMargin: pnl?.grossMargin ?? 0,
      netIncome: pnl?.netIncome ?? 0,
    }
  })
}

export interface Concentration {
  rows: { name: string; amount: number; share: number }[]
  /** The largest customer's share of invoiced revenue. */
  topShare: number
  topName: string | null
  invoiced: number
}

/** Who the company's invoiced revenue comes from, largest first. */
export function concentrationFor(book: Book, company: Company): Concentration {
  const shares = customerShares(book, company.id)
  const invoiced = shares.reduce((sum, row) => sum + row.amount, 0)
  const rows = shares.slice(0, 5).map((row) => ({
    name: row.name,
    amount: row.amount,
    share: invoiced ? row.amount / invoiced : 0,
  }))
  return {
    rows,
    topShare: invoiced && shares[0] ? shares[0].amount / invoiced : 0,
    topName: shares[0]?.name ?? null,
    invoiced,
  }
}

export interface TeamLine {
  id: string
  name: string
  kind: "person" | "agent"
  role: string
  percent: number
  /** Annual cost apportioned to this company by the allocation. */
  cost: number
}

/** Everyone and every agent with time on this company, and what that costs. */
export function teamFor(book: Book, company: Company): { lines: TeamLine[]; totalCost: number; agents: number; people: number } {
  const lines = book.allocations
    .filter((row) => row.companyId === company.id && row.percent > 0)
    .map((row) => {
      const person = book.people.find((item) => item.id === row.personId)
      if (!person || person.status !== "active") return null
      return {
        id: person.id,
        name: person.name,
        kind: person.kind,
        role: person.role,
        percent: row.percent,
        cost: Math.round((person.annualCost * row.percent) / 100),
      } satisfies TeamLine
    })
    .filter((row): row is TeamLine => Boolean(row))
    .sort((a, b) => b.cost - a.cost)
  return {
    lines,
    totalCost: lines.reduce((sum, line) => sum + line.cost, 0),
    agents: lines.filter((line) => line.kind === "agent").length,
    people: lines.filter((line) => line.kind === "person").length,
  }
}

export interface ActiveWork {
  id: string
  title: string
  status: string
  assignee: string | null
  assigneeKind: "person" | "agent" | null
  due: string | null
}

/** Work on this company that is not finished, blocked first. */
export function activeWork(book: Book, company: Company): ActiveWork[] {
  const order: Record<string, number> = { blocked: 0, doing: 1, backlog: 2 }
  return book.work
    .filter((item) => item.companyId === company.id && item.status !== "done")
    .map((item) => {
      const assignee = book.people.find((person) => person.id === item.assigneeId) ?? null
      return {
        id: item.id,
        title: item.title,
        status: item.status,
        assignee: assignee?.name ?? null,
        assigneeKind: assignee?.kind ?? null,
        due: item.due,
      }
    })
    .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || (a.due ?? "9999").localeCompare(b.due ?? "9999"))
}

export interface DecisionLine {
  id: string
  title: string
  status: string
  due: string | null
  meeting: string
  at: string
}

/** The most recent decisions and meetings for this company. */
export function recentMeetings(book: Book, company: Company, limit = 4) {
  return book.meetings
    .filter((meeting) => meeting.companyId === company.id)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
    .map((meeting) => ({
      id: meeting.id,
      title: meeting.title,
      at: meeting.at,
      kind: meeting.kind,
      decisions: meeting.decisions.map<DecisionLine>((decision) => ({
        id: decision.id,
        title: decision.title,
        status: decision.status,
        due: decision.due,
        meeting: meeting.title,
        at: meeting.at,
      })),
    }))
}

export interface GoalLine {
  id: string
  title: string
  quarter: string
  progress: number
  owner: string | null
  keyResults: number
}

export function goalsFor(book: Book, company: Company): GoalLine[] {
  return book.objectives
    .filter((objective) => objective.companyId === company.id)
    .sort((a, b) => b.quarter.localeCompare(a.quarter) || b.progress - a.progress)
    .map((objective) => ({
      id: objective.id,
      title: objective.title,
      quarter: objective.quarter,
      progress: objective.progress,
      owner: book.people.find((person) => person.id === objective.ownerId)?.name ?? null,
      keyResults: objective.keyResults.length,
    }))
}

export interface KpiLine {
  id: string
  name: string
  actual: number
  target: number
  unit: string
  direction: "up" | "down"
  onTarget: boolean
  gap: number
}

export function kpisFor(book: Book, company: Company): KpiLine[] {
  return book.kpis
    .filter((kpi) => kpi.companyId === company.id)
    .map((kpi) => {
      const gap = kpi.actual - kpi.target
      const onTarget = kpi.direction === "up" ? gap >= 0 : gap <= 0
      return { id: kpi.id, name: kpi.name, actual: kpi.actual, target: kpi.target, unit: kpi.unit, direction: kpi.direction, onTarget, gap }
    })
    .sort((a, b) => Number(a.onTarget) - Number(b.onTarget))
}

export interface CompanyOverview {
  company: Company
  numbers: KeyNumbers
  trend: TrendPoint[]
  /** Months on the trend where something notable was decided or filed. */
  markers: { period: string; label: string; tone: "up" | "down" | "warn" | "neutral" }[]
  alerts: Alert[]
  goals: GoalLine[]
  kpis: KpiLine[]
  work: ActiveWork[]
  meetings: ReturnType<typeof recentMeetings>
  concentration: Concentration
  team: ReturnType<typeof teamFor>
  documents: Book["documents"]
  activity: { id: string; at: string; message: string }[]
  capital: { ownerEarnings: number; returnOnCapital: number | null }
  /** Where every other figure on the page lives. */
  links: { statements: string; books: string; kpis: string; goals: string; meetings: string; documents: string; work: string; alerts: string }
}

/** Everything the overview draws, in one call, so the page has no logic of its own. */
export function companyOverview(book: Book, company: Company, today: string): CompanyOverview {
  const current = statementAt(book.statements, company.id, book.asOf)
  const trendPoints = trend(book, company)
  const onTrend = new Set(trendPoints.map((point) => point.period))
  // An annotation only where the data can carry it: a meeting in a month the
  // trend draws, labelled with the decision it produced.
  const markers = (() => {
    const meetings = book.meetings
      .filter((meeting) => meeting.companyId === company.id && onTrend.has(meeting.at.slice(0, 7)))
      .sort((a, b) => b.at.localeCompare(a.at))
    const kept: { period: string; label: string; tone: "warn" }[] = []
    for (const meeting of meetings) {
      const period = meeting.at.slice(0, 7)
      // Two markers in the same month, or in adjacent months, would print over each
      // other. A rule is drawn only where there is room for its label.
      if (kept.some((mark) => Math.abs(monthGap(mark.period, period)) < 3)) continue
      kept.push({ period, label: (meeting.decisions[0]?.title ?? meeting.title).slice(0, 16), tone: "warn" })
      if (kept.length === 2) break
    }
    return kept
  })()
  return {
    company,
    numbers: keyNumbers(book, company),
    trend: trendPoints,
    markers,
    alerts: deriveAlerts(book, today).filter((alert) => alert.companyId === company.id),
    goals: goalsFor(book, company),
    kpis: kpisFor(book, company),
    work: activeWork(book, company),
    meetings: recentMeetings(book, company),
    concentration: concentrationFor(book, company),
    team: teamFor(book, company),
    documents: book.documents.filter((row) => row.companyId === company.id).sort((a, b) => b.added.localeCompare(a.added)),
    activity: book.activity.filter((event) => event.message.includes(company.name)).slice(0, 8),
    capital: {
      ownerEarnings: current ? ownerEarnings(current) : 0,
      returnOnCapital: current ? returnOnCapital(current) : null,
    },
    links: {
      statements: `/companies/${company.id}?tab=statements`,
      // A link only: Books is its own pass. This points at that company's own
      // books, which the Books wall already narrows to the session.
      books: `/books/c/${company.id}`,
      kpis: "/scorecard",
      goals: "/goals",
      meetings: "/meetings",
      documents: "/documents",
      work: "/work",
      alerts: "/alerts",
    },
  }
}

export { exact as exactMoney, money as compactMoneyText }

/** Months between two `YYYY-MM` periods, signed. */
function monthGap(from: string, to: string) {
  const [fy, fm] = from.split("-").map(Number)
  const [ty, tm] = to.split("-").map(Number)
  return (ty - fy) * 12 + (tm - fm)
}
