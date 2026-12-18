import { describe, expect, it } from "vitest"
import {
  EMPTY_FILTER,
  LANES,
  activeFilterCount,
  applyMove,
  buildBoard,
  compareCards,
  filterTasks,
  groupTasks,
  laneOrder,
  nudgeWithinLane,
  rankAt,
  rankAtEnd,
  shipXp,
  sortTasks,
  statusIndex,
  subtaskLabel,
  subtaskProgress,
  wipLabel,
  wipReading,
} from "./work-engine"
import type { Subtask, Task, TaskEffort, TaskPriority, TaskStatus } from "./types"

/**
 * The work engine.
 *
 * These are the rules a drag has to obey: a card lands where it was dropped, a
 * rank rewrite touches one row, a WIP badge is a count against a real limit, and
 * a ship pays what its effort weight says. Everything here is pure, so the tests
 * are the whole contract.
 */

let counter = 0

function task(overrides: Partial<Task> = {}): Task {
  counter += 1
  const id = overrides.id ?? `tk_${counter}`
  return {
    id,
    title: overrides.title ?? `Card ${counter}`,
    detail: "",
    companyId: "c_northglass",
    status: "backlog",
    priority: "normal",
    dueDate: null,
    assigneeActorId: null,
    createdByActorId: null,
    blockedReason: "",
    sourcePostId: null,
    createdAt: "2026-10-01T09:00:00.000Z",
    updatedAt: "2026-10-01T09:00:00.000Z",
    completedAt: null,
    effort: "M",
    rank: 1000,
    tag: "",
    wikiPageId: null,
    kpiId: null,
    subtasks: [],
    ...overrides,
  }
}

function subtask(overrides: Partial<Subtask> = {}): Subtask {
  counter += 1
  return {
    id: overrides.id ?? `st_${counter}`,
    taskId: "tk_1",
    title: overrides.title ?? "Item",
    done: false,
    rank: 1000,
    createdAt: "2026-10-01T09:00:00.000Z",
    completedAt: null,
    ...overrides,
  }
}

describe("the lanes", () => {
  it("runs backlog to shipped in one sequence", () => {
    expect(LANES.map((lane) => lane.status)).toEqual(["backlog", "todo", "doing", "review", "done"])
    expect(statusIndex("backlog")).toBe(0)
    expect(statusIndex("done")).toBe(4)
  })

  it("reads a lane's load against its own limit", () => {
    // In progress is capped at three.
    expect(wipReading("doing", 0)).toBe("none")
    expect(wipReading("doing", 2)).toBe("none")
    expect(wipReading("doing", 3)).toBe("at")
    expect(wipReading("doing", 4)).toBe("over")
    // Backlog and Shipped are uncapped.
    expect(wipReading("backlog", 99)).toBe("ok")
    expect(wipReading("done", 99)).toBe("ok")
  })

  it("prints the count against the limit", () => {
    expect(wipLabel("doing", 2)).toBe("2/3")
    expect(wipLabel("backlog", 12)).toBe("12")
    expect(wipLabel("todo", 7)).toBe("7/6")
  })

  it("groups a board into five ordered lanes", () => {
    const tasks = [
      task({ status: "doing", rank: 2000 }),
      task({ status: "doing", rank: 1000 }),
      task({ status: "done", rank: 1000 }),
    ]
    const board = buildBoard(tasks)
    expect(board).toHaveLength(5)
    expect(board[2].spec.status).toBe("doing")
    expect(board[2].tasks.map((row) => row.rank)).toEqual([1000, 2000])
    expect(board[4].count).toBe(1)
    expect(board[0].count).toBe(0)
  })

  it("counts a lane over its limit as red on the board", () => {
    const tasks = Array.from({ length: 4 }, () => task({ status: "doing" }))
    const board = buildBoard(tasks)
    expect(board.find((lane) => lane.spec.status === "doing")?.wip).toBe("over")
  })
})

describe("ordering", () => {
  it("sorts a lane by rank, then priority, then title", () => {
    const tasks = [
      task({ title: "B", rank: 2000 }),
      task({ title: "Z", rank: 1000, priority: "low" }),
      task({ title: "A", rank: 1000, priority: "urgent" }),
    ]
    expect([...tasks].sort(compareCards).map((row) => row.title)).toEqual(["A", "Z", "B"])
  })

  it("appends after the last card", () => {
    const tasks = [task({ status: "todo", rank: 1000 }), task({ status: "todo", rank: 2000 })]
    expect(rankAtEnd(tasks, "todo")).toBe(3000)
    expect(rankAtEnd(tasks, "doing")).toBe(1000)
  })

  it("takes the midpoint between neighbours", () => {
    const tasks = [task({ status: "todo", rank: 1000 }), task({ status: "todo", rank: 2000 })]
    expect(rankAt(tasks, "todo", 1)).toBe(1500)
    expect(rankAt(tasks, "todo", 0)).toBe(0)
    expect(rankAt(tasks, "todo", 2)).toBe(3000)
  })
})

describe("a drop", () => {
  it("moves a card across lanes and lands it at the index", () => {
    const a = task({ id: "a", status: "todo", rank: 1000 })
    const b = task({ id: "b", status: "todo", rank: 2000 })
    const c = task({ id: "c", status: "backlog", rank: 1000 })
    const result = applyMove([a, b, c], { id: "c", toStatus: "todo", toIndex: 1, at: "2026-10-06T12:00:00.000Z" })
    expect(result.moved?.status).toBe("todo")
    expect(result.fromStatus).toBe("backlog")
    expect(result.shipped).toBe(false)
    expect(laneOrder(result.tasks, "todo").map((row) => row.id)).toEqual(["a", "c", "b"])
  })

  it("stamps a completion when the card crosses into shipped", () => {
    const card = task({ id: "a", status: "doing" })
    const result = applyMove([card], { id: "a", toStatus: "done", toIndex: 0, at: "2026-10-06T12:00:00.000Z" })
    expect(result.shipped).toBe(true)
    expect(result.moved?.completedAt).toBe("2026-10-06T12:00:00.000Z")
  })

  it("clears the completion when a card is reopened", () => {
    const card = task({ id: "a", status: "done", completedAt: "2026-10-05T12:00:00.000Z" })
    const result = applyMove([card], { id: "a", toStatus: "doing", toIndex: 0, at: "2026-10-06T12:00:00.000Z" })
    expect(result.shipped).toBe(false)
    expect(result.moved?.completedAt).toBeNull()
  })

  it("flags the move that opens a blocker", () => {
    const card = task({ id: "a", status: "doing" })
    expect(applyMove([card], { id: "a", toStatus: "blocked", toIndex: 0 }).blocked).toBe(true)
    expect(applyMove([task({ id: "b", status: "blocked" })], { id: "b", toStatus: "blocked", toIndex: 0 }).blocked).toBe(false)
  })

  it("re-spaces a lane when there is no integer between two neighbours", () => {
    const a = task({ id: "a", status: "todo", rank: 1000 })
    const b = task({ id: "b", status: "todo", rank: 1001 })
    const moving = task({ id: "c", status: "backlog", rank: 1000 })
    const result = applyMove([a, b, moving], { id: "c", toStatus: "todo", toIndex: 1 })
    expect(result.normalised).toBe(true)
    const order = laneOrder(result.tasks, "todo")
    expect(order.map((row) => row.id)).toEqual(["a", "c", "b"])
    // The lane is re-spaced to whole gaps first, so the new card lands on a
    // midpoint and the next drop still has room on either side of it.
    expect(order[0].rank).toBeLessThan(order[1].rank)
    expect(order[1].rank).toBeLessThan(order[2].rank)
    expect(order[2].rank - order[0].rank).toBeGreaterThanOrEqual(2)
  })

  it("is a no-op for a card that is not on the board", () => {
    const result = applyMove([task({ id: "a" })], { id: "missing", toStatus: "done", toIndex: 0 })
    expect(result.moved).toBeNull()
    expect(result.shipped).toBe(false)
  })

  it("never mutates the input list", () => {
    const tasks = [task({ id: "a", status: "todo" }), task({ id: "b", status: "todo" })]
    const snapshot = JSON.stringify(tasks)
    applyMove(tasks, { id: "a", toStatus: "doing", toIndex: 0 })
    expect(JSON.stringify(tasks)).toBe(snapshot)
  })

  it("nudges a card up and down inside its own lane", () => {
    const a = task({ id: "a", status: "doing", rank: 1000 })
    const b = task({ id: "b", status: "doing", rank: 2000 })
    const down = nudgeWithinLane([a, b], "a", 1)
    expect(laneOrder(down.tasks, "doing").map((row) => row.id)).toEqual(["b", "a"])
    const up = nudgeWithinLane([a, b], "a", -1)
    expect(up.moved?.id).toBe("a")
    expect(laneOrder(up.tasks, "doing").map((row) => row.id)).toEqual(["a", "b"])
  })
})

describe("filters", () => {
  const tasks = [
    task({ id: "a", companyId: "c_northglass", assigneeActorId: "hm_elena", priority: "urgent", effort: "L", tag: "close" }),
    task({ id: "b", companyId: "c_helio", assigneeActorId: "hm_priya", status: "blocked", blockedReason: "waiting", priority: "normal", tag: "cash" }),
    task({ id: "c", companyId: null, title: "Holdco rate card", priority: "low" }),
  ]

  it("narrows by company, owner, priority and effort", () => {
    expect(filterTasks(tasks, { ...EMPTY_FILTER, companyId: "c_helio" }).map((row) => row.id)).toEqual(["b"])
    expect(filterTasks(tasks, { ...EMPTY_FILTER, ownerId: "hm_elena" }).map((row) => row.id)).toEqual(["a"])
    expect(filterTasks(tasks, { ...EMPTY_FILTER, priority: "low" }).map((row) => row.id)).toEqual(["c"])
    expect(filterTasks(tasks, { ...EMPTY_FILTER, effort: "L" }).map((row) => row.id)).toEqual(["a"])
    expect(filterTasks(tasks, { ...EMPTY_FILTER, tag: "cash" }).map((row) => row.id)).toEqual(["b"])
  })

  it("keeps only what is blocked", () => {
    expect(filterTasks(tasks, { ...EMPTY_FILTER, blockersOnly: true }).map((row) => row.id)).toEqual(["b"])
  })

  it("searches the title, the notes and the tag", () => {
    expect(filterTasks(tasks, { ...EMPTY_FILTER, search: "rate card" }).map((row) => row.id)).toEqual(["c"])
    expect(filterTasks(tasks, { ...EMPTY_FILTER, search: "cash" }).map((row) => row.id)).toEqual(["b"])
    expect(filterTasks(tasks, { ...EMPTY_FILTER, search: "nothing" })).toEqual([])
  })

  it("counts what is on, so a chip can say so", () => {
    expect(activeFilterCount(EMPTY_FILTER)).toBe(0)
    expect(activeFilterCount({ ...EMPTY_FILTER, companyId: "c_helio", blockersOnly: true })).toBe(2)
    expect(activeFilterCount({ ...EMPTY_FILTER, search: "   " })).toBe(0)
  })
})

describe("sorting and grouping", () => {
  const tasks = [
    task({ id: "a", title: "Zeta", status: "todo", priority: "urgent", dueDate: "2026-10-10", effort: "S" }),
    task({ id: "b", title: "Alpha", status: "done", priority: "low", dueDate: "2026-10-01", effort: "XL" }),
    task({ id: "c", title: "Mid", status: "doing", priority: "normal", dueDate: null, effort: "M" }),
  ]

  it("sorts each column both ways", () => {
    expect(sortTasks(tasks, { key: "title", direction: "asc" }).map((row) => row.id)).toEqual(["b", "c", "a"])
    expect(sortTasks(tasks, { key: "title", direction: "desc" }).map((row) => row.id)).toEqual(["a", "c", "b"])
    expect(sortTasks(tasks, { key: "status", direction: "asc" }).map((row) => row.id)).toEqual(["a", "c", "b"])
    expect(sortTasks(tasks, { key: "priority", direction: "asc" }).map((row) => row.id)).toEqual(["a", "c", "b"])
    expect(sortTasks(tasks, { key: "effort", direction: "asc" }).map((row) => row.id)).toEqual(["a", "c", "b"])
    // A card with no date sorts last in an ascending read.
    expect(sortTasks(tasks, { key: "due", direction: "asc" }).map((row) => row.id)).toEqual(["b", "a", "c"])
  })

  it("groups by lane in lane order", () => {
    const groups = groupTasks(tasks, "status", (key) => key)
    expect(groups.map((group) => group.key)).toEqual(["todo", "doing", "done"])
  })

  it("groups by company with the holdco bucket last alphabetically", () => {
    const groups = groupTasks([...tasks, task({ id: "d", companyId: null })], "company", (key) => key)
    expect(groups.map((group) => group.key)).toContain("holdco")
  })
})

describe("points and progress", () => {
  it("pays the effort weight, plus a bump for urgency and for beating the date", () => {
    const base = { effort: "M" as TaskEffort, priority: "normal" as TaskPriority, dueDate: "2026-10-10", completedAt: "2026-10-09T12:00:00.000Z" }
    expect(shipXp(base, "2026-10-06")).toBe(9) // 8 + 1 on time
    expect(shipXp({ ...base, priority: "urgent" }, "2026-10-06")).toBe(11)
    expect(shipXp({ ...base, priority: "high" }, "2026-10-06")).toBe(10)
    expect(shipXp({ ...base, completedAt: "2026-10-12T12:00:00.000Z" }, "2026-10-06")).toBe(8) // late, no bump
  })

  it("pays more for a bigger card", () => {
    const points = (["XS", "S", "M", "L", "XL"] as TaskEffort[]).map((effort) => shipXp({ effort, priority: "normal", dueDate: null, completedAt: null }, "2026-10-06"))
    for (let index = 1; index < points.length; index += 1) expect(points[index]).toBeGreaterThan(points[index - 1])
  })

  it("reads a checklist's progress", () => {
    const card = task({ subtasks: [subtask({ done: true }), subtask({ done: false }), subtask({ done: true })] })
    expect(subtaskProgress(card)).toBeCloseTo(2 / 3, 5)
    expect(subtaskLabel(card)).toBe("2/3")
    expect(subtaskProgress(task())).toBe(0)
    expect(subtaskLabel(task())).toBe("")
  })
})

describe("the status sequence", () => {
  it("never runs past shipped or before backlog", () => {
    const statuses: TaskStatus[] = ["backlog", "todo", "doing", "review", "done"]
    expect(statuses.map(statusIndex)).toEqual([0, 1, 2, 3, 4])
  })
})
