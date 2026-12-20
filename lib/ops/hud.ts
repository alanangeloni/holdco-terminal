import { deriveAlerts } from "@/lib/alerts"
import { todayISO } from "@/lib/format"
import { companyScope, isHoldcoWide, type Principal } from "@/lib/ops/access"
import { listActivity, listActors, listTasks } from "@/lib/ops/repo"
import { seed } from "@/lib/seed"
import { filterBook } from "@/lib/narrow"
import {
  agentsOnline,
  feedFor,
  healthFor,
  holdcoNavFor,
  humansOnline,
  nodesFor,
  pulseFor,
  type FeedLine,
  type OpsSlice,
  type PortfolioHealth,
  type PortfolioNode,
  type Pulse,
} from "@/lib/hud"
import { buildPriorities, rankFor, type OperatorState, type PriorityQueue } from "@/lib/missions"

/**
 * The server's desk HUD.
 *
 * The browser draws the HUD from its own copy of the book, but the number a
 * company member is shown must be settled on the server too — a wall that only
 * exists in the browser is not a wall. This module builds the whole payload from
 * the principal: the book is narrowed by `companyScope`, and the board and the
 * roster come from `lib/ops/repo`, which already narrows on the same principal.
 *
 * Nothing here trusts a request body. There is no company id parameter: the scope
 * is the session's.
 */

export interface HudPayload {
  signedIn: boolean
  holdcoWide: boolean
  /** The companies the session may see, by id. Never `null` for a member. */
  scope: string[]
  health: PortfolioHealth
  pulse: Pulse
  nodes: PortfolioNode[]
  priorities: PriorityQueue
  feed: FeedLine[]
  agentsOnline: number
  humansOnline: number
  asOf: string
  today: string
}

function sliceOf(tasks: Awaited<ReturnType<typeof listTasks>>, actors: Awaited<ReturnType<typeof listActors>>): OpsSlice {
  return {
    tasks: tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      priority: task.priority,
      companyId: task.companyId,
      assigneeActorId: task.assigneeActorId,
      dueDate: task.dueDate,
      blockedReason: task.blockedReason,
      completedAt: task.completedAt,
    })),
    actors: actors.map((actor) => ({
      id: actor.id,
      name: actor.name,
      kind: actor.kind,
      status: actor.status,
      companyIds: actor.companyIds,
      lastCheckinAt: actor.lastCheckinAt,
    })),
  }
}

export async function buildHudPayload(principal: Principal, options: { operator?: OperatorState | null } = {}): Promise<HudPayload> {
  const wide = isHoldcoWide(principal)
  const scope = companyScope(principal) ?? []
  const today = todayISO()
  const book = filterBook(seed(), wide ? null : scope)

  const [tasks, actors, activity] = await Promise.all([
    listTasks(principal, { includeDone: true, limit: 400 }),
    listActors(principal),
    listActivity(principal, { limit: 60 }),
  ])
  const ops = sliceOf(tasks, actors)

  /**
   * Total HoldCo NAV, from the portfolio's own mark-to-market series.
   *
   * Only a holdco-wide session reads it, and only through the same repository the
   * portfolio desk uses, so the top bar and the desk can never print two different
   * totals. A read that fails leaves the reading `null` rather than falling back to
   * book equity: an unread mark is not a mark.
   */
  const pulse = pulseFor(book, wide ? null : scope)
  if (wide) {
    try {
      const { ensureInvestmentsSeed } = await import("@/lib/investments/seed")
      const { listSnapshots } = await import("@/lib/investments/repo")
      await ensureInvestmentsSeed()
      const snapshots = await listSnapshots(principal)
      const nav = holdcoNavFor(snapshots.map((row) => ({ date: row.date, navCents: row.navCents })))
      if (nav) {
        pulse.holdcoNav = nav.navCents
        pulse.holdcoNavDelta = nav.deltaPct
      }
    } catch {
      pulse.holdcoNav = null
      pulse.holdcoNavDelta = null
    }
  }

  const cleared = new Set(Object.keys(options.operator?.cleared ?? {}))
  const priorities = buildPriorities({
    book,
    alerts: deriveAlerts(book, today),
    ops,
    scope: wide ? null : scope,
    holdcoWide: wide,
    today,
    cleared,
  })

  return {
    signedIn: true,
    holdcoWide: wide,
    scope,
    health: healthFor({ book, ops, scope: wide ? null : scope, holdcoWide: wide, today }),
    pulse,
    nodes: nodesFor({ book, ops, scope: wide ? null : scope, holdcoWide: wide, today }),
    priorities,
    feed: feedFor({
      book,
      ops,
      activity: activity.map((event) => ({
        id: event.id,
        actorId: event.actorId,
        kind: event.kind,
        companyId: event.companyId,
        message: event.message,
        createdAt: event.createdAt,
      })),
      scope: wide ? null : scope,
      holdcoWide: wide,
      today,
      acked: new Set(),
      limit: 30,
    }),
    agentsOnline: agentsOnline(ops),
    humansOnline: humansOnline(ops),
    asOf: book.asOf,
    today,
  }
}

/** The points band a payload's clears sit in, so the header and the server agree. */
export function operatorRank(state: OperatorState | null | undefined) {
  return rankFor(state?.xp ?? 0)
}
