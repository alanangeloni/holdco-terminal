import { deriveAlerts, type Alert } from "./alerts"
import { hurdleRate, ownerEarnings, returnOnCapital } from "./additions"
import { HEALTH_LABEL, openAsks } from "./capital"
import { compactMoney, money, todayISO } from "./format"
import { derivePnl, descendants, mom, shiftPeriod, statementAt } from "./metrics"
import type { Book, Company, HealthTier, MonthlyStatement } from "./types"

/**
 * Situation-room readings.
 *
 * One unit per company, built only from the closed month, the alerts that month
 * raises, and the capital record. Nothing here calculates a new financial figure:
 * it ranks and describes figures the book already holds.
 */

export interface Unit {
  company: Company
  statement: MonthlyStatement | null
  revenue: number | null
  netIncome: number | null
  cash: number | null
  ownerEarnings: number | null
  returnOnCapital: number | null
  clearsHurdle: boolean | null
  /** Month over month revenue change, `null` on the first month. */
  momentum: number | null
  /** Alerts that name this company. */
  alerts: Alert[]
  highAlerts: number
  /** 0–100: the share of this close's alerts that are only watch-level. */
  readiness: number
  /** Does the #1 priority point here? */
  flagship: boolean
  openAskCash: number
  openAsks: number
  /** Health tier as a number, for a stable secondary sort. */
  rank: number
}

function healthRank(health: HealthTier) {
  return health === "grow" ? 4 : health === "hold" ? 3 : health === "fix" ? 2 : 1
}

export function unitsFor(book: Book, today = todayISO(), options: { includeCapital?: boolean } = {}): Unit[] {
  const includeCapital = options.includeCapital ?? true
  const alerts = deriveAlerts(book, today)
  const hurdleCache = new Map<string, number>()
  const hurdle = (company: Company) => {
    const key = company.holdcoId ?? "standalone"
    const cached = hurdleCache.get(key)
    if (cached !== undefined) return cached
    const value = hurdleRate(book.holdcos.find((holdco) => holdco.id === company.holdcoId))
    hurdleCache.set(key, value)
    return value
  }
  const asks = openAsks(book.asks)
  const prior = shiftPeriod(book.asOf, -1)

  return book.companies.map((company) => {
    const statement = statementAt(book.statements, company.id, book.asOf) ?? null
    const priorStatement = statementAt(book.statements, company.id, prior)
    const pnl = statement ? derivePnl(statement) : null
    const priorPnl = priorStatement ? derivePnl(priorStatement) : null
    const mine = alerts.filter((alert) => alert.companyId === company.id)
    const high = mine.filter((alert) => alert.severity === "high").length
    const roc = statement ? returnOnCapital(statement) : null
    const ownAsks = asks.filter((ask) => ask.companyId === company.id)
    return {
      company,
      statement,
      revenue: pnl?.revenue ?? null,
      netIncome: pnl?.netIncome ?? null,
      cash: statement?.cash ?? null,
      ownerEarnings: statement ? ownerEarnings(statement) : null,
      returnOnCapital: roc,
      clearsHurdle: roc === null ? null : roc >= hurdle(company),
      momentum: pnl && priorPnl ? mom(pnl.revenue, priorPnl.revenue) : null,
      alerts: mine,
      highAlerts: high,
      readiness: mine.length ? Math.round(((mine.length - high) / mine.length) * 100) : 100,
      // The #1 priority and the ask book are holdco-level capital records. A
      // company-scoped session gets neither, rather than a partial view of them.
      flagship: includeCapital && book.capital.priorityCompanyId === company.id,
      openAskCash: includeCapital ? ownAsks.reduce((sum, ask) => sum + (ask.cashAmount ?? 0), 0) : 0,
      openAsks: includeCapital ? ownAsks.length : 0,
      rank: healthRank(company.health),
    }
  })
}

/** Units ordered the way a commander reads a map: trouble first, then the flagship. */
export function rankedUnits(units: Unit[]) {
  return [...units].sort((left, right) => {
    if (right.highAlerts !== left.highAlerts) return right.highAlerts - left.highAlerts
    if (left.flagship !== right.flagship) return left.flagship ? -1 : 1
    return left.company.name.localeCompare(right.company.name)
  })
}

export interface DeploymentStatus {
  deployable: number
  requested: number
  /** Requested over deployable. Can exceed 1; `null` when there is no dry powder. */
  pressure: number | null
  openAsks: number
  cashAsks: number
  priorityName: string | null
  callDate: string
  callNote: string
}

export function deploymentStatus(book: Book): DeploymentStatus {
  const asks = openAsks(book.asks)
  const requested = asks.reduce((sum, ask) => sum + (ask.cashAmount ?? 0), 0)
  return {
    deployable: book.capital.deployableCash,
    requested,
    pressure: book.capital.deployableCash > 0 ? requested / book.capital.deployableCash : null,
    openAsks: asks.length,
    cashAsks: asks.filter((ask) => ask.kind === "cash").length,
    priorityName: book.companies.find((company) => company.id === book.capital.priorityCompanyId)?.name ?? null,
    callDate: book.capital.callDate,
    callNote: book.capital.callNote,
  }
}

export interface ThreatLine {
  id: string
  severity: "high" | "watch"
  companyName: string
  title: string
  detail: string
  href: string
  companyId: string
}

/** The alert board: every alert this close raises, most severe first. */
export function threatBoard(book: Book, today = todayISO()): ThreatLine[] {
  return deriveAlerts(book, today).map((alert) => ({
    id: alert.id,
    severity: alert.severity,
    companyName: alert.companyName,
    title: alert.title,
    detail: alert.detail,
    href: alert.href,
    companyId: alert.companyId,
  }))
}

export interface TickerItem {
  label: string
  text: string
  tone?: "up" | "down"
}

/**
 * The tape. Every value is a real figure from the current close, and each item
 * carries a label so the ribbon reads as a feed rather than loose numbers.
 *
 * `includeCapital` is false for a company-scoped session: dry powder and the ask
 * count are holdco-level, and the wall hides them rather than printing them.
 */
export function tickerFor(book: Book, units: Unit[], currency: string, includeCapital = true, today = todayISO()): TickerItem[] {
  const alerts = threatBoard(book, today)
  const items: TickerItem[] = [
    { label: "CLOSE", text: book.asOf },
    { label: "UNITS", text: String(units.length) },
    { label: "ALERTS", text: String(alerts.length), tone: alerts.length ? "down" : "up" },
    { label: "HIGH", text: String(alerts.filter((alert) => alert.severity === "high").length), tone: alerts.some((alert) => alert.severity === "high") ? "down" : "up" },
  ]
  if (includeCapital) {
    items.push({ label: "DRY", text: compactMoney(book.capital.deployableCash, currency) })
    items.push({ label: "ASKS", text: String(openAsks(book.asks).length) })
  }
  for (const unit of units) {
    if (unit.revenue !== null) items.push({ label: unit.company.name.toUpperCase(), text: compactMoney(unit.revenue, currency) })
    if (unit.momentum !== null) {
      items.push({
        label: `${unit.company.name.toUpperCase()} M/M`,
        text: `${unit.momentum >= 0 ? "+" : ""}${(unit.momentum * 100).toFixed(1)}%`,
        tone: unit.momentum >= 0 ? "up" : "down",
      })
    }
  }
  return items
}

export function unitHeadline(unit: Unit, currency: string) {
  if (unit.revenue === null) return "No closed month."
  return `${money(unit.revenue, currency)} revenue · ${HEALTH_LABEL[unit.company.health]}`
}

export function holdcoUnits(book: Book, holdcoId: string) {
  return descendants(book.companies, holdcoId)
}
