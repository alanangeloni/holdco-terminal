import { LANES, laneFor, shipXp, statusIndex, isBlocked } from "./work-engine"
import type { Task } from "./types"

/**
 * Execution telemetry.
 *
 * The readout above the work desk answers one question: is this holding company
 * converting intent into shipped work, and is that getting better or worse?
 *
 * Everything here is derived from the task rows the desk already renders — a
 * completion timestamp, a due date, a blocker, a lane. Nothing is invented and
 * nothing is stored: the score is recomputed from the board every time it is
 * read, so it cannot drift from the work it describes.
 *
 * The model is a 100-point reading in five bands. Each band has its own cap, so
 * one noisy input (a week with no ships, say) cannot run the whole score to zero,
 * and every band prints the count behind it.
 */

export type Grade = "S" | "A" | "B" | "C"

export interface VelocityFactor {
  id: "throughput" | "onTime" | "blockers" | "flow" | "discipline"
  label: string
  /** Points earned, out of `cap`. */
  points: number
  cap: number
  /** The count the reading is built from, printed beside it. */
  detail: string
}

export interface Velocity {
  score: number
  grade: Grade
  factors: VelocityFactor[]
  /** Ships inside the reading window. */
  shipped: number
  windowDays: number
}

export const VELOCITY_WINDOW_DAYS = 14
export const THROUGHPUT_TARGET = 12

const DAY = 86_400_000

export function dayKey(iso: string | null | undefined) {
  return iso ? iso.slice(0, 10) : ""
}

export function daysBetweenKeys(from: string, to: string) {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  if (Number.isNaN(a) || Number.isNaN(b)) return 0
  return Math.round((b - a) / DAY)
}

/** The Monday of the week `today` sits in, ISO. The weekly bar is a calendar week. */
export function weekStart(today: string) {
  const stamp = Date.parse(`${today}T00:00:00Z`)
  if (Number.isNaN(stamp)) return today
  const weekday = new Date(stamp).getUTCDay()
  const offset = (weekday + 6) % 7
  return new Date(stamp - offset * DAY).toISOString().slice(0, 10)
}

export function weekEnd(today: string) {
  return new Date(Date.parse(`${weekStart(today)}T00:00:00Z`) + 6 * DAY).toISOString().slice(0, 10)
}

export function shippedBetween(tasks: Task[], from: string, to: string) {
  return tasks.filter((task) => task.status === "done" && task.completedAt && dayKey(task.completedAt) >= from && dayKey(task.completedAt) <= to)
}

export function shippedInWindow(tasks: Task[], today: string, days = VELOCITY_WINDOW_DAYS) {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * DAY).toISOString().slice(0, 10)
  return shippedBetween(tasks, from, today)
}

export function weeklyShipped(tasks: Task[], today: string) {
  return shippedBetween(tasks, weekStart(today), weekEnd(today))
}

/** Points a set of shipped cards paid. */
export function xpFor(tasks: Task[], today: string) {
  return tasks.reduce((sum, task) => sum + shipXp(task, today), 0)
}

export function onTimeShare(tasks: Task[]) {
  const dated = tasks.filter((task) => task.dueDate && task.completedAt)
  if (!dated.length) return 1
  const onTime = dated.filter((task) => dayKey(task.completedAt) <= (task.dueDate as string)).length
  return onTime / dated.length
}

/**
 * The velocity reading.
 *
 * throughput (30)  ships against a target of twelve in fourteen days
 * on time    (20)  share of dated ships that landed on or before the date
 * blockers   (20)  share of live cards that are not blocked
 * flow       (15)  share of in-progress cards touched in the last seven days
 * discipline (15)  lanes inside their WIP limit
 */
export function velocityFor(tasks: Task[], today: string): Velocity {
  const live = tasks.filter((task) => task.status !== "done")
  const window = shippedInWindow(tasks, today)
  const throughputPoints = Math.round(Math.min(1, window.length / THROUGHPUT_TARGET) * 30)
  const onTime = onTimeShare(window)
  const onTimePoints = Math.round(onTime * 20)

  const blockers = live.filter((task) => isBlocked(task)).length
  const blockerPoints = live.length === 0 ? 20 : Math.round(((live.length - blockers) / live.length) * 20)

  const doing = tasks.filter((task) => task.status === "doing")
  const staleCutoff = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * DAY).toISOString().slice(0, 10)
  const moving = doing.filter((task) => dayKey(task.updatedAt) >= staleCutoff).length
  const flowPoints = doing.length === 0 ? 15 : Math.round((moving / doing.length) * 15)

  const capped = LANES.filter((lane) => lane.wip !== null)
  const inside = capped.filter((lane) => tasks.filter((task) => task.status === lane.status).length <= (lane.wip as number)).length
  const disciplinePoints = capped.length === 0 ? 15 : Math.round((inside / capped.length) * 15)

  const factors: VelocityFactor[] = [
    { id: "throughput", label: "Shipped, 14 days", points: throughputPoints, cap: 30, detail: `${window.length} against ${THROUGHPUT_TARGET}` },
    { id: "onTime", label: "On-time delivery", points: onTimePoints, cap: 20, detail: `${Math.round(onTime * 100)}% of dated ships` },
    { id: "blockers", label: "Zero-blocker uptime", points: blockerPoints, cap: 20, detail: `${blockers} blocked of ${live.length} live` },
    { id: "flow", label: "Flow", points: flowPoints, cap: 15, detail: `${moving} of ${doing.length} moving` },
    { id: "discipline", label: "WIP discipline", points: disciplinePoints, cap: 15, detail: `${inside} of ${capped.length} lanes inside limit` },
  ]

  const score = factors.reduce((sum, factor) => sum + factor.points, 0)
  return { score, grade: gradeFor(score), factors, shipped: window.length, windowDays: VELOCITY_WINDOW_DAYS }
}

export function gradeFor(score: number): Grade {
  if (score >= 85) return "S"
  if (score >= 68) return "A"
  if (score >= 50) return "B"
  return "C"
}

export const GRADE_LABEL: Record<Grade, string> = {
  S: "Sovereign",
  A: "Advancing",
  B: "Building",
  C: "Catching up",
}

/**
 * Consecutive days with at least one ship.
 *
 * A streak is alive if the last ship was today or yesterday: the day is not over,
 * so a streak must not break at midnight before the operator has had a chance to
 * ship. Counting starts from that anchor and walks back one day at a time.
 */
export function shipStreak(tasks: Task[], today: string) {
  const days = new Set(tasks.filter((task) => task.status === "done" && task.completedAt).map((task) => dayKey(task.completedAt)))
  if (!days.size) return { streak: 0, lastShip: null as string | null, active: false, days }
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - DAY).toISOString().slice(0, 10)
  const anchor = days.has(today) ? today : days.has(yesterday) ? yesterday : null
  if (!anchor) return { streak: 0, lastShip: [...days].sort().at(-1) ?? null, active: false, days }
  let streak = 0
  let cursor = anchor
  while (days.has(cursor)) {
    streak += 1
    cursor = new Date(Date.parse(`${cursor}T00:00:00Z`) - DAY).toISOString().slice(0, 10)
  }
  return { streak, lastShip: [...days].sort().at(-1) ?? null, active: days.has(today), days }
}

/** The longest run of consecutive ship days in the record, for the recap. */
export function longestStreak(days: Set<string>) {
  const sorted = [...days].sort()
  let best = 0
  let run = 0
  let previous: string | null = null
  for (const day of sorted) {
    run = previous && daysBetweenKeys(previous, day) === 1 ? run + 1 : 1
    best = Math.max(best, run)
    previous = day
  }
  return best
}

/* ------------------------------------------------------------------ */
/* The company execution leaderboard                                  */
/* ------------------------------------------------------------------ */

export interface LeaderboardEntry {
  companyId: string | null
  name: string
  /** Shipped over everything that was ever on the board, 0–1. */
  completion: number
  onTime: number
  velocity: number
  grade: Grade
  /** Share of live cards that are unblocked, 0–1. */
  blockerUptime: number
  shipped: number
  live: number
  blocked: number
  /** The single composite the table ranks on, 0–100. */
  score: number
  rank: number
}

export interface LeaderboardOptions {
  tasks: Task[]
  today: string
  /** `[id, name]` pairs, in the order the desk wants ties broken. */
  companies: { id: string | null; name: string }[]
}

/**
 * Rank every operating company on the four readings that make a sprint real:
 * how much of the board got shipped, how much of it landed on time, how fast the
 * board is moving, and how much of it is unblocked.
 *
 * The composite weights completion at 40, on-time at 25, velocity at 20 and
 * blocker uptime at 15, so a company that ships a lot but late cannot outrank one
 * that ships on time. A company with no work sits at the bottom rather than being
 * dropped, because an empty board is a fact the operator should see.
 */
export function leaderboardFor({ tasks, today, companies }: LeaderboardOptions): LeaderboardEntry[] {
  const rows = companies.map((company) => {
    const scoped = tasks.filter((task) => task.companyId === company.id)
    const shipped = scoped.filter((task) => task.status === "done")
    const live = scoped.filter((task) => task.status !== "done")
    const completion = scoped.length ? shipped.length / scoped.length : 0
    const onTime = onTimeShare(shippedInWindow(scoped, today))
    const velocity = velocityFor(scoped, today).score
    const blocked = live.filter((task) => isBlocked(task)).length
    const blockerUptime = live.length ? (live.length - blocked) / live.length : 1
    const score = Math.round(completion * 40 + onTime * 25 + (velocity / 100) * 20 + blockerUptime * 15)
    return {
      companyId: company.id,
      name: company.name,
      completion,
      onTime,
      velocity,
      grade: gradeFor(score),
      blockerUptime,
      shipped: shipped.length,
      live: live.length,
      blocked,
      score,
      rank: 0,
    }
  })
  const ordered = [...rows].sort((left, right) => right.score - left.score || right.shipped - left.shipped || left.name.localeCompare(right.name))
  ordered.forEach((row, index) => {
    row.rank = index + 1
  })
  return ordered
}

/* ------------------------------------------------------------------ */
/* The sprint reading                                                 */
/* ------------------------------------------------------------------ */

export interface SprintReading {
  total: number
  shipped: number
  live: number
  blocked: number
  overdue: number
  doing: number
  review: number
  /** Shipped over the whole board, 0–1. */
  completion: number
  /** Points the current week has paid. */
  weeklyXp: number
  /** Points the week's ships were worth, so the bar has a denominator. */
  weeklyTarget: number
  weeklyProgress: number
  streak: number
  streakActive: boolean
  longest: number
  velocity: Velocity
}

export const WEEKLY_XP_TARGET = 60

export function sprintReading(tasks: Task[], today: string): SprintReading {
  const shipped = tasks.filter((task) => task.status === "done")
  const live = tasks.filter((task) => task.status !== "done")
  const weekly = weeklyShipped(tasks, today)
  const weeklyXp = xpFor(weekly, today)
  const streak = shipStreak(tasks, today)
  return {
    total: tasks.length,
    shipped: shipped.length,
    live: live.length,
    blocked: live.filter((task) => isBlocked(task)).length,
    overdue: live.filter((task) => task.dueDate && task.dueDate < today).length,
    doing: tasks.filter((task) => task.status === "doing").length,
    review: tasks.filter((task) => task.status === "review").length,
    completion: tasks.length ? shipped.length / tasks.length : 0,
    weeklyXp,
    weeklyTarget: WEEKLY_XP_TARGET,
    weeklyProgress: Math.min(1, weeklyXp / WEEKLY_XP_TARGET),
    streak: streak.streak,
    streakActive: streak.active,
    longest: longestStreak(streak.days),
    velocity: velocityFor(tasks, today),
  }
}

/** How far through the sprint the board is, printed as a percentage. */
export function completionPct(tasks: Task[]) {
  if (!tasks.length) return 0
  return Math.round((tasks.filter((task) => task.status === "done").length / tasks.length) * 100)
}

/** The lane a card is nearest to shipping from, for the timeline read. */
export function laneProgress(task: Task) {
  const index = statusIndex(task.status)
  return Math.min(1, Math.max(0, index / (LANES.length - 1)))
}

export function laneLabel(status: Task["status"]) {
  return laneFor(status).label
}
