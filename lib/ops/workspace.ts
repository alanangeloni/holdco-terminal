import { derivePnl, consolidatedRunway, shiftPeriod, statementAt } from "@/lib/metrics"
import { filterBook } from "@/lib/narrow"
import { seed } from "@/lib/seed"
import type { Book } from "@/lib/types"
import { snapshotFor } from "@/lib/view"
import { companyScope, isHoldcoWide, type Principal } from "@/lib/ops/access"
import { listActors, listDocs, listTasks } from "@/lib/ops/repo"
import { OPS_COMPANIES } from "@/lib/ops/companies"
import { leaderboardFor, sprintReading, type LeaderboardEntry, type SprintReading } from "@/lib/ops/execution"
import { todayISO } from "@/lib/format"
import type { Actor, DocRecord, Task } from "@/lib/ops/types"

/**
 * The workspace payload.
 *
 * One call gives the work desk everything it renders: the board rows, the roster,
 * the companies in scope, the sprint reading and — for a holdco-wide session
 * only — the cross-company leaderboard. It is built from the principal, never
 * from a request body, so a company member cannot ask for another company's
 * board or for the Master View by passing an id.
 */

export interface WorkspaceCompany {
  id: string
  name: string
  code: string
  /** The business model the book files it under, for the KPI strip. */
  model: string
}

export interface LiveMetric {
  id: "mrr" | "cash" | "runway" | "net_margin" | "shipped" | "velocity"
  label: string
  /** `null` when the book cannot support the figure — a profitable company has no runway. */
  value: number | null
  /** How the number prints: money, months, a percentage, or a count. */
  kind: "money" | "months" | "pct" | "count"
  /** Where the figure came from, printed under it. */
  source: string
}

export interface WorkspacePayload {
  signedIn: boolean
  holdcoWide: boolean
  scope: string[]
  asOf: string
  today: string
  companies: WorkspaceCompany[]
  actors: Actor[]
  tasks: Task[]
  docs: DocRecord[]
  sprint: SprintReading
  /** `null` for a company member: the leaderboard is the Master View's. */
  leaderboard: LeaderboardEntry[] | null
  metrics: LiveMetric[]
}

/**
 * The figures a live block reads.
 *
 * Every one is taken from a statement the book already carries: revenue for the
 * closed month (the monthly run-rate), the closing cash, the runway in months,
 * and the net margin. Nothing is projected and nothing is annualised.
 */
export function liveMetricsFor(book: Book, companies: { id: string; name: string }[], tasks: Task[], today: string): LiveMetric[] {
  const rows = book.companies.filter((company) => companies.some((entry) => entry.id === company.id))
  const snap = snapshotFor(book, rows)
  const single = rows.length === 1 ? rows[0] : null
  const statement = single ? statementAt(book.statements, single.id, book.asOf) : null
  const prior = single ? statementAt(book.statements, single.id, shiftPeriod(book.asOf, -1)) : null
  const pnl = statement ? derivePnl(statement) : null
  const priorPnl = prior ? derivePnl(prior) : null
  const revenue = pnl ? pnl.revenue : snap.revenue
  const priorRevenue = priorPnl ? priorPnl.revenue : null
  const runwayMonths = single ? snap.runway : consolidatedRunway(book.statements, rows, book.asOf, "full")
  const netMargin = pnl ? pnl.netMargin : snap.netMargin
  const shipped = tasks.filter((task) => task.status === "done").length
  return [
    {
      id: "mrr",
      label: "MRR",
      value: revenue,
      kind: "money",
      source: priorRevenue ? `${revenue >= priorRevenue ? "+" : "−"}${Math.abs(((revenue - priorRevenue) / Math.max(1, priorRevenue)) * 100).toFixed(1)}% on the prior month` : "closed month",
    },
    { id: "cash", label: "Cash", value: snap.cash, kind: "money", source: "closing balance" },
    { id: "runway", label: "Runway", value: runwayMonths, kind: "months", source: runwayMonths === null ? "cash-flow positive" : "months at this burn" },
    { id: "net_margin", label: "Net margin", value: netMargin, kind: "pct", source: "closed month" },
    { id: "shipped", label: "Shipped", value: shipped, kind: "count", source: `of ${tasks.length} on the board` },
    { id: "velocity", label: "Velocity", value: sprintReading(tasks, today).velocity.score, kind: "count", source: sprintReading(tasks, today).velocity.grade },
  ]
}

function companyList(book: Book, scope: string[] | null): WorkspaceCompany[] {
  return OPS_COMPANIES.filter((entry) => scope === null || scope.includes(entry.id)).map((entry) => ({
    id: entry.id,
    name: entry.name,
    code: entry.code,
    model: book.companies.find((company) => company.id === entry.id)?.businessModel ?? "other",
  }))
}

export async function buildWorkspacePayload(principal: Principal): Promise<WorkspacePayload> {
  const wide = isHoldcoWide(principal)
  const scope = companyScope(principal) ?? []
  const today = todayISO()
  const book = filterBook(seed(), wide ? null : scope)
  const [tasks, actors, docs] = await Promise.all([
    listTasks(principal, { includeDone: true, limit: 600 }),
    listActors(principal),
    listDocs(principal, { limit: 300 }),
  ])
  const companies = companyList(book, wide ? null : scope)
  const sprint = sprintReading(tasks, today)
  return {
    signedIn: true,
    holdcoWide: wide,
    scope,
    asOf: book.asOf,
    today,
    companies,
    actors,
    tasks,
    docs,
    sprint,
    leaderboard: wide
      ? leaderboardFor({
          tasks,
          today,
          companies: [{ id: null, name: "Holdco" }, ...companies.map((company) => ({ id: company.id, name: company.name }))],
        })
      : null,
    metrics: liveMetricsFor(book, wide ? companies : companies.filter((company) => scope.includes(company.id)), tasks, today),
  }
}
