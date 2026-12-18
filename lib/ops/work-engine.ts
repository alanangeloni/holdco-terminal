import {
  EFFORT_XP,
  TASK_PRIORITY_RANK,
  type Task,
  type TaskEffort,
  type TaskPriority,
  type TaskStatus,
} from "./types"

/**
 * The work engine.
 *
 * One task database, read four ways. Everything in this module is pure: a lane is
 * an ordered list, a move is a new list, a WIP reading is a count against a limit.
 * The board, the list, the spreadsheet and the timeline all read the same rows
 * through these functions, so a card cannot be in one place on one view and
 * somewhere else on another.
 *
 * Ordering is carried by `rank`, a sparse integer. A drop between two cards takes
 * the midpoint of its neighbours, so a reorder rewrites exactly one row and two
 * consecutive drops can never collide. `normalise` re-spaces a lane when the gap
 * runs out.
 */

export interface LaneSpec {
  status: TaskStatus
  label: string
  short: string
  /** The most cards a lane should hold. `null` means uncapped. */
  wip: number | null
  /** The one-line job of the lane, printed under its title. */
  hint: string
}

/** The five lanes of the board, in the order work moves through them. */
export const LANES: LaneSpec[] = [
  { status: "backlog", label: "Backlog", short: "BL", wip: null, hint: "Captured, not yet chosen" },
  { status: "todo", label: "Up next", short: "NX", wip: 6, hint: "Chosen for this sprint" },
  { status: "doing", label: "In progress", short: "IP", wip: 3, hint: "Being worked right now" },
  { status: "review", label: "In review", short: "RV", wip: 3, hint: "Waiting on a read" },
  { status: "done", label: "Shipped", short: "SH", wip: null, hint: "Done and counted" },
]

export const LANE_STATUSES: TaskStatus[] = LANES.map((lane) => lane.status)

export function laneFor(status: TaskStatus): LaneSpec {
  return LANES.find((lane) => lane.status === status) ?? LANES[0]
}

/** The lane order, so a "forward" move and a timeline share one sequence. */
export function statusIndex(status: TaskStatus) {
  const index = LANE_STATUSES.indexOf(status)
  return index === -1 ? 0 : index
}

export function nextStatus(status: TaskStatus): TaskStatus {
  return LANE_STATUSES[Math.min(LANE_STATUSES.length - 1, statusIndex(status) + 1)]
}

export function previousStatus(status: TaskStatus): TaskStatus {
  return LANE_STATUSES[Math.max(0, statusIndex(status) - 1)]
}

export type WipReading = "none" | "ok" | "at" | "over"

/**
 * A lane's load against its limit.
 *
 * `at` is the amber reading — the lane is full and the next card is a choice, not
 * an accident. `over` is red: the limit has already been broken. An uncapped lane
 * never reads anything but `ok`.
 */
export function wipReading(status: TaskStatus, count: number): WipReading {
  const limit = laneFor(status).wip
  if (limit === null) return "ok"
  if (count > limit) return "over"
  if (count >= limit) return "at"
  return "none"
}

export function wipLabel(status: TaskStatus, count: number) {
  const limit = laneFor(status).wip
  return limit === null ? `${count}` : `${count}/${limit}`
}

/** The board order inside a lane: rank, then the priority the operator set, then title. */
export function compareCards(left: Pick<Task, "rank" | "priority" | "title" | "createdAt">, right: Pick<Task, "rank" | "priority" | "title" | "createdAt">) {
  return (
    left.rank - right.rank ||
    TASK_PRIORITY_RANK[left.priority] - TASK_PRIORITY_RANK[right.priority] ||
    left.title.localeCompare(right.title) ||
    left.createdAt.localeCompare(right.createdAt)
  )
}

export interface BoardLane {
  spec: LaneSpec
  tasks: Task[]
  count: number
  wip: WipReading
  wipLabel: string
}

/** Group a task list into the five lanes, each lane already ordered. */
export function buildBoard(tasks: Task[]): BoardLane[] {
  return LANES.map((spec) => {
    const lane = tasks.filter((task) => task.status === spec.status).sort(compareCards)
    return { spec, tasks: lane, count: lane.length, wip: wipReading(spec.status, lane.length), wipLabel: wipLabel(spec.status, lane.length) }
  })
}

/** The order inside one lane, so a caller can compute a drop index. */
export function laneOrder(tasks: Task[], status: TaskStatus) {
  return tasks.filter((task) => task.status === status).sort(compareCards)
}

export const RANK_GAP = 1000

/** The rank a card takes when it is appended to the end of a lane. */
export function rankAtEnd(tasks: Task[], status: TaskStatus) {
  const lane = laneOrder(tasks, status)
  if (lane.length === 0) return RANK_GAP
  return lane[lane.length - 1].rank + RANK_GAP
}

/** The rank a card takes when it is inserted at `index` in a lane. */
export function rankAt(tasks: Task[], status: TaskStatus, index: number) {
  const lane = laneOrder(tasks, status)
  if (lane.length === 0) return RANK_GAP
  const clamped = Math.max(0, Math.min(lane.length, Math.round(index)))
  if (clamped === 0) return lane[0].rank - RANK_GAP
  if (clamped === lane.length) return lane[lane.length - 1].rank + RANK_GAP
  const before = lane[clamped - 1].rank
  const after = lane[clamped].rank
  if (after - before > 1) return before + Math.floor((after - before) / 2)
  return before
}

/**
 * Re-space one lane to whole gaps and return only the rows that changed.
 *
 * Called when a midpoint would collide (two ranks with no integer between them).
 * It rewrites the lane's ranks and nothing else, so an unrelated card's order is
 * never disturbed.
 */
export function normaliseLane(tasks: Task[], status: TaskStatus): Task[] {
  const lane = laneOrder(tasks, status)
  const byId = new Map(lane.map((task, index) => [task.id, (index + 1) * RANK_GAP]))
  return tasks.map((task) => (task.status === status ? { ...task, rank: byId.get(task.id) ?? task.rank } : task))
}

export interface MoveInput {
  id: string
  toStatus: TaskStatus
  /** Index inside the destination lane, after the card has been lifted out. */
  toIndex: number
  /** ISO timestamp the caller stamps the move with, so this stays pure. */
  at?: string
}

export interface MoveResult {
  tasks: Task[]
  moved: Task | null
  fromStatus: TaskStatus | null
  /** True when the move crossed into `done`, which is what pays points. */
  shipped: boolean
  /** True when the move crossed into `blocked`, which is what opens a blocker. */
  blocked: boolean
  normalised: boolean
}

/**
 * Move one card to a lane and an index.
 *
 * The card is lifted out of its lane first, so an index computed against the
 * destination lane after the lift is the index the operator saw. Dropping a card
 * where it already sits returns the same list untouched. Crossing into `done`
 * stamps `completedAt`; leaving `done` clears it, so a reopened card stops
 * counting toward a ship streak.
 */
export function applyMove(tasks: Task[], move: MoveInput): MoveResult {
  const current = tasks.find((task) => task.id === move.id)
  if (!current) return { tasks, moved: null, fromStatus: null, shipped: false, blocked: false, normalised: false }

  const rest = tasks.filter((task) => task.id !== move.id)
  const destinationLane = laneOrder(rest, move.toStatus)
  const clamped = Math.max(0, Math.min(destinationLane.length, Math.round(move.toIndex)))

  let rank = rankAt(rest, move.toStatus, clamped)
  let normalised = false
  let working = rest
  const neighbours = [destinationLane[clamped - 1]?.rank, destinationLane[clamped]?.rank].filter((value): value is number => typeof value === "number")
  if (neighbours.length === 2 && Math.abs(neighbours[0] - neighbours[1]) <= 1) {
    working = normaliseLane(rest, move.toStatus)
    normalised = true
    rank = rankAt(working, move.toStatus, clamped)
  }

  const shipped = move.toStatus === "done" && current.status !== "done"
  const reopened = move.toStatus !== "done" && current.status === "done"
  const stamp = move.at ?? new Date().toISOString()
  const moved: Task = {
    ...current,
    status: move.toStatus,
    rank,
    updatedAt: stamp,
    completedAt: shipped ? stamp : reopened ? null : current.completedAt,
  }

  const next = [...working, moved]
  return {
    tasks: next,
    moved,
    fromStatus: current.status,
    shipped,
    blocked: move.toStatus === "blocked" && current.status !== "blocked",
    normalised,
  }
}

/** Shift one card up or down inside its own lane, for the keyboard path. */
export function nudgeWithinLane(tasks: Task[], id: string, delta: number): MoveResult {
  const card = tasks.find((task) => task.id === id)
  if (!card) return { tasks, moved: null, fromStatus: null, shipped: false, blocked: false, normalised: false }
  const lane = laneOrder(tasks, card.status)
  const index = lane.findIndex((task) => task.id === id)
  const target = Math.max(0, Math.min(lane.length - 1, index + delta))
  if (target === index) return { tasks, moved: card, fromStatus: card.status, shipped: false, blocked: false, normalised: false }
  return applyMove(tasks, { id, toStatus: card.status, toIndex: target })
}

/* ------------------------------------------------------------------ */
/* Filters                                                            */
/* ------------------------------------------------------------------ */

export interface WorkFilter {
  companyId?: string | null
  ownerId?: string | null
  priority?: TaskPriority | null
  effort?: TaskEffort | null
  blockersOnly?: boolean
  search?: string
  tag?: string | null
}

export const EMPTY_FILTER: WorkFilter = {
  companyId: null,
  ownerId: null,
  priority: null,
  effort: null,
  blockersOnly: false,
  search: "",
  tag: null,
}

export function filterTasks(tasks: Task[], filter: WorkFilter) {
  const needle = filter.search?.trim().toLowerCase() ?? ""
  return tasks.filter((task) => {
    if (filter.companyId && task.companyId !== filter.companyId) return false
    if (filter.ownerId && task.assigneeActorId !== filter.ownerId) return false
    if (filter.priority && task.priority !== filter.priority) return false
    if (filter.effort && task.effort !== filter.effort) return false
    if (filter.tag && task.tag !== filter.tag) return false
    if (filter.blockersOnly && task.status !== "blocked" && !task.blockedReason) return false
    if (needle) {
      const haystack = `${task.title} ${task.detail} ${task.tag} ${task.blockedReason}`.toLowerCase()
      if (!haystack.includes(needle)) return false
    }
    return true
  })
}

export function activeFilterCount(filter: WorkFilter) {
  let count = 0
  if (filter.companyId) count += 1
  if (filter.ownerId) count += 1
  if (filter.priority) count += 1
  if (filter.effort) count += 1
  if (filter.tag) count += 1
  if (filter.blockersOnly) count += 1
  if (filter.search?.trim()) count += 1
  return count
}

/* ------------------------------------------------------------------ */
/* Sorting and grouping, for the list and the spreadsheet              */
/* ------------------------------------------------------------------ */

export type SortKey = "rank" | "title" | "status" | "priority" | "company" | "owner" | "due" | "effort" | "blocker"

export interface SortSpec {
  key: SortKey
  direction: "asc" | "desc"
}

const EFFORT_ORDER: Record<TaskEffort, number> = { XS: 0, S: 1, M: 2, L: 3, XL: 4 }

export function effortRank(effort: TaskEffort) {
  return EFFORT_ORDER[effort] ?? 2
}

export function sortTasks(tasks: Task[], sort: SortSpec) {
  const sign = sort.direction === "asc" ? 1 : -1
  const value = (task: Task): number | string => {
    switch (sort.key) {
      case "title":
        return task.title.toLowerCase()
      case "status":
        return statusIndex(task.status)
      case "priority":
        return TASK_PRIORITY_RANK[task.priority]
      case "company":
        return task.companyId ?? ""
      case "owner":
        return task.assigneeActorId ?? ""
      case "due":
        return task.dueDate ?? "9999-12-31"
      case "effort":
        return EFFORT_ORDER[task.effort] ?? 2
      case "blocker":
        return task.status === "blocked" || task.blockedReason ? 0 : 1
      default:
        return task.rank
    }
  }
  return [...tasks].sort((left, right) => {
    const a = value(left)
    const b = value(right)
    if (typeof a === "string" || typeof b === "string") return String(a).localeCompare(String(b)) * sign
    return (a - b || compareCards(left, right)) * sign
  })
}

export type GroupKey = "status" | "company" | "owner" | "priority"

export interface TaskGroup {
  key: string
  label: string
  tasks: Task[]
}

/** Group the list view. Groups keep the lane order, then the card order. */
export function groupTasks(tasks: Task[], group: GroupKey, label: (key: string) => string): TaskGroup[] {
  const buckets = new Map<string, Task[]>()
  for (const task of tasks) {
    const key =
      group === "status" ? task.status : group === "company" ? (task.companyId ?? "holdco") : group === "owner" ? (task.assigneeActorId ?? "unassigned") : task.priority
    const list = buckets.get(key) ?? []
    list.push(task)
    buckets.set(key, list)
  }
  const order = (key: string) => {
    if (group === "status") return statusIndex(key as TaskStatus)
    if (group === "priority") return TASK_PRIORITY_RANK[key as TaskPriority] ?? 9
    return 0
  }
  return [...buckets.entries()]
    .map(([key, list]) => ({ key, label: label(key), tasks: list.sort(compareCards) }))
    .sort((left, right) => order(left.key) - order(right.key) || left.label.localeCompare(right.label))
}

/* ------------------------------------------------------------------ */
/* Points                                                             */
/* ------------------------------------------------------------------ */

/** What a ship pays: the effort weight, and a bump for a card that beat its date. */
export function shipXp(task: Pick<Task, "effort" | "priority" | "dueDate" | "completedAt">, today?: string) {
  const base = EFFORT_XP[task.effort] ?? EFFORT_XP.M
  const priorityBump = task.priority === "urgent" ? 2 : task.priority === "high" ? 1 : 0
  // A card with no date, or one not yet stamped, still counts as on time: there
  // is nothing it could have missed. A dated card is on time when it landed on or
  // before the date, read against the day it actually completed.
  const landed = task.completedAt ? task.completedAt.slice(0, 10) : today
  const onTime = !task.dueDate || !landed || landed <= task.dueDate
  return base + priorityBump + (onTime ? 1 : 0)
}

export function isBlocked(task: Pick<Task, "status" | "blockedReason">) {
  return task.status === "blocked" || Boolean(task.blockedReason)
}

export function isOverdue(task: Pick<Task, "status" | "dueDate">, today: string) {
  return task.status !== "done" && Boolean(task.dueDate) && (task.dueDate as string) < today
}

export function isDueToday(task: Pick<Task, "status" | "dueDate">, today: string) {
  return task.status !== "done" && task.dueDate === today
}

/** Subtask progress, 0–1. A card with no checklist reads 0. */
export function subtaskProgress(task: Pick<Task, "subtasks">) {
  if (!task.subtasks.length) return 0
  return task.subtasks.filter((item) => item.done).length / task.subtasks.length
}

export function subtaskLabel(task: Pick<Task, "subtasks">) {
  if (!task.subtasks.length) return ""
  return `${task.subtasks.filter((item) => item.done).length}/${task.subtasks.length}`
}
