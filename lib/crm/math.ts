import {
  ACTION_LABEL,
  BLOCKED_ESCALATE_AFTER_HOURS,
  CAPACITY_SOFT_LIMIT,
  DEAL_STAGES,
  HEALTH_LABEL,
  OPEN_STAGES,
  RENEWAL_RISK_DAYS,
  STAGE_LABEL,
  STAGE_PROBABILITY,
  STALE_AFTER_DAYS,
  type Account,
  type ActivityEntry,
  type AutomationRule,
  type BoardItem,
  type Deal,
  type DealStage,
  type HealthLevel,
  type WorkStatus,
  isHealth,
  isOpenStage,
  isOpenWork,
  isStage,
} from "./model"

/**
 * The CRM's arithmetic.
 *
 * Every number the desk prints comes from a function in this file, and every
 * function takes `now` as an argument rather than reading the clock. That is what
 * makes a weighted pipeline, a stale flag and an SLA breach reproducible in a test
 * and identical on the server and in the browser.
 */

const round = (value: number) => Math.round(value)

/* ------------------------------------------------------------------ */
/* Probability and value                                               */
/* ------------------------------------------------------------------ */

/** A deal's probability, preferring the row's own figure over the stage default. */
export function probabilityOf(deal: Pick<Deal, "stage" | "probability">) {
  const own = deal.probability
  if (Number.isFinite(own) && own >= 0 && own <= 1) return own
  return STAGE_PROBABILITY[deal.stage]
}

export function weightedValue(deal: Pick<Deal, "stage" | "probability" | "amount">) {
  return round(Math.max(0, deal.amount) * probabilityOf(deal))
}

export interface StageRollup {
  stage: DealStage
  label: string
  count: number
  value: number
  weighted: number
  probability: number
}

/** The column headers on the board: count, raw value and weighted value per stage. */
export function stageRollup(deals: Deal[], stages: readonly DealStage[] = DEAL_STAGES): StageRollup[] {
  return stages.map((stage) => {
    const rows = deals.filter((deal) => deal.stage === stage)
    return {
      stage,
      label: STAGE_LABEL[stage],
      count: rows.length,
      value: round(rows.reduce((sum, deal) => sum + Math.max(0, deal.amount), 0)),
      weighted: round(rows.reduce((sum, deal) => sum + weightedValue(deal), 0)),
      probability: STAGE_PROBABILITY[stage],
    }
  })
}

export interface PipelineTotals {
  openCount: number
  openValue: number
  weightedValue: number
  wonCount: number
  wonValue: number
  lostCount: number
  lostValue: number
}

export function pipelineTotals(deals: Deal[]): PipelineTotals {
  let openCount = 0
  let openValue = 0
  let weighted = 0
  let wonCount = 0
  let wonValue = 0
  let lostCount = 0
  let lostValue = 0
  for (const deal of deals) {
    if (deal.stage === "won") {
      wonCount += 1
      wonValue += Math.max(0, deal.amount)
    } else if (deal.stage === "lost") {
      lostCount += 1
      lostValue += Math.max(0, deal.amount)
    } else {
      openCount += 1
      openValue += Math.max(0, deal.amount)
      weighted += weightedValue(deal)
    }
  }
  return {
    openCount,
    openValue: round(openValue),
    weightedValue: round(weighted),
    wonCount,
    wonValue: round(wonValue),
    lostCount,
    lostValue: round(lostValue),
  }
}

/** Won divided by every deal that reached a verdict. An empty book has no win rate. */
export function winRate(deals: Deal[]): number | null {
  const won = deals.filter((deal) => deal.stage === "won").length
  const lost = deals.filter((deal) => deal.stage === "lost").length
  const decided = won + lost
  if (!decided) return null
  return won / decided
}

/** The mean days from creation to close, over deals that actually closed. */
export function averageCycleDays(deals: Deal[]): number | null {
  const spans = deals
    .filter((deal) => (deal.stage === "won" || deal.stage === "lost") && deal.closedAt)
    .map((deal) => (Date.parse(deal.closedAt as string) - Date.parse(deal.createdAt)) / 86_400_000)
    .filter((value) => Number.isFinite(value) && value >= 0)
  if (!spans.length) return null
  return spans.reduce((sum, value) => sum + value, 0) / spans.length
}

/** How far a deal has travelled through the funnel, as a fraction of the open stages. */
export function stageProgress(stage: DealStage): number {
  if (stage === "won") return 1
  if (stage === "lost") return 0
  return (DEAL_STAGES.indexOf(stage) + 1) / (OPEN_STAGES.length + 1)
}

export interface FunnelRow {
  stage: DealStage
  label: string
  count: number
  value: number
  /** Conversion from the stage above, or `null` for the first row. */
  conversion: number | null
}

/**
 * A stage-by-stage funnel.
 *
 * Every deal that ever reached a stage counts toward it, which is what a funnel
 * means: a won deal passed through proposal. The conversion rate is the share of
 * the stage above that made it to this one.
 */
export function conversionFunnel(deals: Deal[]): FunnelRow[] {
  const reached = (stage: DealStage) => {
    const floor = DEAL_STAGES.indexOf(stage)
    return deals.filter((deal) => {
      if (deal.stage === "lost") return false
      return DEAL_STAGES.indexOf(deal.stage) >= floor
    })
  }
  return OPEN_STAGES.map((stage, index) => {
    const rows = reached(stage)
    const prior = index === 0 ? null : reached(OPEN_STAGES[index - 1])
    return {
      stage,
      label: STAGE_LABEL[stage],
      count: rows.length,
      value: round(rows.reduce((sum, deal) => sum + Math.max(0, deal.amount), 0)),
      conversion: prior && prior.length ? rows.length / prior.length : null,
    }
  })
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

export { BLOCKED_ESCALATE_AFTER_HOURS, CAPACITY_SOFT_LIMIT, RENEWAL_RISK_DAYS, STALE_AFTER_DAYS } from "./model"

const millis = (value: string | Date) => (typeof value === "string" ? Date.parse(value) : value.getTime())

export function daysBetween(from: string | null | undefined, to: string | Date) {
  if (!from) return null
  const then = Date.parse(from)
  const now = millis(to)
  if (!Number.isFinite(then) || !Number.isFinite(now)) return null
  return (now - then) / 86_400_000
}

export function hoursBetween(from: string | null | undefined, to: string | Date) {
  const days = daysBetween(from, to)
  return days === null ? null : days * 24
}

/** A deal is stale when it is open, past the threshold, and has not been touched. */
export function isStaleDeal(
  deal: Pick<Deal, "stage" | "touchedAt">,
  now: string | Date = new Date(),
  thresholdDays = STALE_AFTER_DAYS,
) {
  if (!isOpenStage(deal.stage)) return false
  const age = daysBetween(deal.touchedAt, now)
  if (age === null) return false
  return age > thresholdDays
}

export function staleDays(deal: Pick<Deal, "touchedAt">, now: string | Date = new Date()) {
  const age = daysBetween(deal.touchedAt, now)
  return age === null ? 0 : Math.max(0, Math.floor(age))
}

/** A date that has passed, judged against the end of `now`'s day. */
export function isOverdue(dueDate: string | null | undefined, now: string | Date = new Date(), status?: WorkStatus) {
  if (!dueDate) return false
  if (status === "done") return false
  const due = Date.parse(`${dueDate}T23:59:59Z`)
  const today = typeof now === "string" ? Date.parse(`${now.slice(0, 10)}T23:59:59Z`) : now.getTime()
  if (!Number.isFinite(due)) return false
  return due < today
}

/** Days until a due date; negative when late. */
export function daysUntil(dueDate: string | null | undefined, now: string | Date = new Date()) {
  if (!dueDate) return null
  const due = Date.parse(`${dueDate}T23:59:59Z`)
  const today = typeof now === "string" ? Date.parse(`${now.slice(0, 10)}T23:59:59Z`) : now.getTime()
  if (!Number.isFinite(due)) return null
  return Math.ceil((due - today) / 86_400_000)
}

export function isAtRiskRenewal(
  account: Pick<Account, "renewalDate" | "health">,
  now: string | Date = new Date(),
  windowDays = RENEWAL_RISK_DAYS,
) {
  if (account.health === "at_risk") return true
  const days = daysUntil(account.renewalDate, now)
  if (days === null) return false
  return days >= 0 && days <= windowDays
}

/* ------------------------------------------------------------------ */
/* Forecast                                                            */
/* ------------------------------------------------------------------ */

export interface MonthForecast {
  month: string
  open: number
  weighted: number
  won: number
  deals: number
}

/** The weighted pipeline bucketed by the month a deal is expected to close. */
export function monthlyForecast(deals: Deal[]): MonthForecast[] {
  const buckets = new Map<string, MonthForecast>()
  for (const deal of deals) {
    if (!deal.expectedClose) continue
    const month = deal.expectedClose.slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(month)) continue
    const row = buckets.get(month) ?? { month, open: 0, weighted: 0, won: 0, deals: 0 }
    row.deals += 1
    if (deal.stage === "won") row.won += Math.max(0, deal.amount)
    else if (isOpenStage(deal.stage)) {
      row.open += Math.max(0, deal.amount)
      row.weighted += weightedValue(deal)
    }
    buckets.set(month, row)
  }
  return [...buckets.values()]
    .map((row) => ({ ...row, open: round(row.open), weighted: round(row.weighted), won: round(row.won) }))
    .sort((left, right) => left.month.localeCompare(right.month))
}

/* ------------------------------------------------------------------ */
/* Leaderboard                                                         */
/* ------------------------------------------------------------------ */

export interface LeaderRow {
  actorId: string
  name: string
  kind: "human" | "agent"
  quota: number
  closedWon: number
  pipelineGenerated: number
  openDeals: number
  /** Closed won over quota. `null` when no quota is set. */
  attainment: number | null
  /** Mean hours from a deal's creation to its first logged touch. */
  responseHours: number | null
  score: number
}

/**
 * Rank humans and agents on one board.
 *
 * The score is quota attainment first, closed won second and pipeline third, so an
 * agent that closes more than its quota is not buried under a human with a larger
 * book. A seat with no quota is ranked on closed won alone.
 */
export function leaderboard(
  deals: Deal[],
  seats: { actorId: string; name: string; kind: "human" | "agent"; quota: number }[],
  activities: ActivityEntry[] = [],
): LeaderRow[] {
  const rows = seats.map((seat) => {
    const owned = deals.filter((deal) => deal.ownerActorId === seat.actorId)
    const closedWon = round(owned.filter((deal) => deal.stage === "won").reduce((sum, deal) => sum + Math.max(0, deal.amount), 0))
    const pipelineGenerated = round(owned.reduce((sum, deal) => sum + Math.max(0, deal.amount), 0))
    const openDeals = owned.filter((deal) => isOpenStage(deal.stage)).length
    const firstTouch = owned
      .map((deal) => {
        const touches = activities
          .filter((entry) => entry.dealId === deal.id)
          .map((entry) => Date.parse(entry.at))
          .filter(Number.isFinite)
        if (!touches.length) return null
        return (Math.min(...touches) - Date.parse(deal.createdAt)) / 3_600_000
      })
      .filter((value): value is number => value !== null && Number.isFinite(value) && value >= 0)
    const attainment = seat.quota > 0 ? closedWon / seat.quota : null
    const responseHours = firstTouch.length ? firstTouch.reduce((sum, value) => sum + value, 0) / firstTouch.length : null
    const score = (attainment ?? 0) * 1000 + closedWon / 1000 + pipelineGenerated / 1_000_000
    return {
      actorId: seat.actorId,
      name: seat.name,
      kind: seat.kind,
      quota: seat.quota,
      closedWon,
      pipelineGenerated,
      openDeals,
      attainment,
      responseHours,
      score,
    }
  })
  return rows.sort((left, right) => right.score - left.score || right.closedWon - left.closedWon)
}

/* ------------------------------------------------------------------ */
/* Capacity and accountability                                         */
/* ------------------------------------------------------------------ */

export interface CapacityRow {
  actorId: string
  name: string
  kind: "human" | "agent"
  companyId: string | null
  activeLoad: number
  blocked: number
  overdue: number
  critical: number
  velocity7d: number
  /** Mean progress across open items, 0–100. */
  progress: number
  slaHealth: "healthy" | "watch" | "breach"
  escalationCount: number
}

/**
 * Roll the board up per seat.
 *
 * SLA health is a judgement, and it is stated plainly: a blocked item, an overdue
 * item or more than the soft limit of open work puts a seat on watch; two or more
 * blocked items, or any blocked item past the escalation window, is a breach.
 */
export function capacityRollup(
  items: BoardItem[],
  seats: { actorId: string; name: string; kind: "human" | "agent"; companyId: string | null }[],
  now: string | Date = new Date(),
): CapacityRow[] {
  return seats.map((seat) => {
    const owned = items.filter((item) => item.ownerActorId === seat.actorId)
    const open = owned.filter((item) => isOpenWork(item.status))
    const blocked = open.filter((item) => item.status === "blocked")
    const overdue = open.filter((item) => isOverdue(item.dueDate, now, item.status))
    const critical = open.filter((item) => item.priority === "critical")
    const velocity7d = owned.filter((item) => {
      if (item.status !== "done" || !item.completedAt) return false
      const hours = hoursBetween(item.completedAt, now)
      return hours !== null && hours <= 24 * 7
    }).length
    const progress = open.length ? open.reduce((sum, item) => sum + Math.max(0, Math.min(100, item.progress)), 0) / open.length : 0
    const longBlocked = blocked.filter((item) => {
      const hours = hoursBetween(item.blockedSince ?? item.updatedAt, now)
      return hours !== null && hours > BLOCKED_ESCALATE_AFTER_HOURS
    })
    const slaHealth: CapacityRow["slaHealth"] =
      blocked.length >= 2 || longBlocked.length > 0
        ? "breach"
        : blocked.length > 0 || overdue.length > 0 || open.length > CAPACITY_SOFT_LIMIT
          ? "watch"
          : "healthy"
    return {
      actorId: seat.actorId,
      name: seat.name,
      kind: seat.kind,
      companyId: seat.companyId,
      activeLoad: open.length,
      blocked: blocked.length,
      overdue: overdue.length,
      critical: critical.length,
      velocity7d,
      progress: round(progress),
      slaHealth,
      escalationCount: blocked.filter((item) => Boolean(item.escalatedAt)).length,
    }
  })
}

/* ------------------------------------------------------------------ */
/* Automation evaluation                                               */
/* ------------------------------------------------------------------ */

export interface AutomationContext {
  accounts: Account[]
  deals: Deal[]
  boardItems: BoardItem[]
  now?: string | Date
}

export interface AutomationHit {
  targetId: string
  targetLabel: string
  companyId: string | null
  summary: string
}

/** The stage a rule names, when its trigger is `deal_stage`. */
function stageOf(condition: string): DealStage | null {
  return isStage(condition) ? condition : null
}

/**
 * Which rows a rule matches right now.
 *
 * Pure and total: a malformed condition matches nothing rather than throwing, so a
 * bad rule in the database cannot take the desk down. The function is what the
 * "Test / Run Rule" button calls, and what the API runs before it writes a log line.
 */
export function evaluateRule(rule: AutomationRule, context: AutomationContext): AutomationHit[] {
  const now = context.now ?? new Date()
  switch (rule.trigger) {
    case "deal_stage": {
      const stage = stageOf(rule.condition)
      if (!stage) return []
      return context.deals
        .filter((deal) => deal.stage === stage)
        .map((deal) => ({
          targetId: deal.id,
          targetLabel: `${deal.accountName} · ${deal.name}`,
          companyId: deal.companyId,
          summary: `${deal.accountName} sits in ${STAGE_LABEL[stage]} at ${deal.amount.toLocaleString("en-US")}.`,
        }))
    }
    case "deal_stale": {
      const stage = stageOf(rule.condition)
      const threshold = rule.thresholdDays > 0 ? rule.thresholdDays : STALE_AFTER_DAYS
      return context.deals
        .filter((deal) => (stage ? deal.stage === stage : isOpenStage(deal.stage)))
        .filter((deal) => isStaleDeal(deal, now, threshold))
        .map((deal) => ({
          targetId: deal.id,
          targetLabel: `${deal.accountName} · ${deal.name}`,
          companyId: deal.companyId,
          summary: `${deal.name} has sat in ${STAGE_LABEL[deal.stage]} for ${staleDays(deal, now)} days.`,
        }))
    }
    case "board_blocked": {
      const thresholdHours = rule.thresholdDays > 0 ? rule.thresholdDays * 24 : 0
      return context.boardItems
        .filter((item) => item.status === "blocked")
        .filter((item) => {
          if (!thresholdHours) return true
          const hours = hoursBetween(item.blockedSince ?? item.updatedAt, now)
          return hours !== null && hours > thresholdHours
        })
        .map((item) => {
          const hours = hoursBetween(item.blockedSince ?? item.updatedAt, now) ?? 0
          return {
            targetId: item.id,
            targetLabel: item.title,
            companyId: item.companyId,
            summary: `${item.title} has been blocked for ${Math.floor(hours)} hours.`,
          }
        })
    }
    case "account_health": {
      if (!isHealth(rule.condition)) return []
      const level: HealthLevel = rule.condition
      return context.accounts
        .filter((account) => account.health === level)
        .map((account) => ({
          targetId: account.id,
          targetLabel: account.name,
          companyId: account.companyId,
          summary: `${account.name} reads ${HEALTH_LABEL[account.health]} on a health score of ${account.healthScore}.`,
        }))
    }
    default:
      return []
  }
}

/** A one-line description of a rule, in the desk's own words. */
export function describeRule(rule: Pick<AutomationRule, "trigger" | "condition" | "thresholdDays" | "action">) {
  const stage = stageOf(rule.condition)
  const stageLabel = stage ? STAGE_LABEL[stage] : rule.condition
  const condition =
    rule.trigger === "deal_stage"
      ? `a deal moves to ${stageLabel}`
      : rule.trigger === "deal_stale"
        ? `a deal sits in ${stageLabel} longer than ${rule.thresholdDays || STALE_AFTER_DAYS} days`
        : rule.trigger === "board_blocked"
          ? `a team or agent item is Blocked${rule.thresholdDays > 0 ? ` for over ${rule.thresholdDays * 24}h` : ""}`
          : `account health drops to ${HEALTH_LABEL[isHealth(rule.condition) ? rule.condition : "at_risk"]}`
  return `When ${condition} → ${ACTION_LABEL[rule.action]}`
}

/* ------------------------------------------------------------------ */
/* Board grouping                                                      */
/* ------------------------------------------------------------------ */

export type BoardGrouping = "company" | "owner" | "status" | "attention"

export interface BoardGroup {
  key: string
  label: string
  items: BoardItem[]
}

/**
 * The four ways the operations board groups.
 *
 * `attention` is the one the owner reads first: blocked and overdue only, sorted so
 * the oldest block sits at the top. Everything else keeps a stable order so a card
 * does not jump columns between renders.
 */
export function groupBoard(
  items: BoardItem[],
  grouping: BoardGrouping,
  labels: { company: (id: string) => string; owner: (id: string | null) => string },
  now: string | Date = new Date(),
): BoardGroup[] {
  const order = (row: BoardItem) => row.priority
  const sorted = [...items].sort((left, right) => {
    const rank = { critical: 0, high: 1, medium: 2, low: 3 } as const
    return rank[order(left)] - rank[order(right)] || left.title.localeCompare(right.title)
  })
  if (grouping === "attention") {
    const rows = sorted
      .filter((item) => item.status === "blocked" || isOverdue(item.dueDate, now, item.status))
      .sort((left, right) => {
        const leftAge = hoursBetween(left.blockedSince ?? left.updatedAt, now) ?? 0
        const rightAge = hoursBetween(right.blockedSince ?? right.updatedAt, now) ?? 0
        return rightAge - leftAge
      })
    return rows.length ? [{ key: "attention", label: "Blocked & overdue", items: rows }] : []
  }
  const buckets = new Map<string, BoardItem[]>()
  for (const item of sorted) {
    const key =
      grouping === "company" ? item.companyId : grouping === "owner" ? (item.ownerActorId ?? "unassigned") : item.status
    const list = buckets.get(key) ?? []
    list.push(item)
    buckets.set(key, list)
  }
  return [...buckets.entries()].map(([key, rows]) => ({
    key,
    label:
      grouping === "company"
        ? labels.company(key)
        : grouping === "owner"
          ? labels.owner(key === "unassigned" ? null : key)
          : statusLabel(key as WorkStatus),
    items: rows,
  }))
}

function statusLabel(status: WorkStatus) {
  return status
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}
