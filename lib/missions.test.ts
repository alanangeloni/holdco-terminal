import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { filterBook } from "./narrow"
import { deriveAlerts } from "./alerts"
import type { OpsSlice } from "./hud"
import {
  EMPTY_OPERATOR,
  buildPriorities,
  clearPriority,
  clearedToday,
  focusToday,
  logFocus,
  priorityContext,
  nextPriority,
  queueProgress,
  rankFor,
  healthXp,
  type PriorityItem,
} from "./missions"

const NOW = Date.parse("2026-10-06T12:00:00Z")
const TODAY = "2026-10-06"

function ops(): OpsSlice {
  return {
    tasks: [
      {
        id: "tk_blocked",
        title: "Get the collar signed",
        status: "blocked",
        priority: "urgent",
        companyId: "c_helio",
        assigneeActorId: "hm_priya",
        dueDate: "2026-10-02",
        blockedReason: "Waiting on the counterparty.",
        completedAt: null,
      },
      {
        id: "tk_late",
        title: "Send the price letter",
        status: "doing",
        priority: "normal",
        companyId: "c_vesper",
        assigneeActorId: "hm_ruth",
        dueDate: "2026-10-01",
        blockedReason: "",
        completedAt: null,
      },
      {
        id: "tk_future",
        title: "Plan next quarter",
        status: "todo",
        priority: "low",
        companyId: "c_vesper",
        assigneeActorId: "hm_ruth",
        dueDate: "2026-12-01",
        blockedReason: "",
        completedAt: null,
      },
    ],
    actors: [
      { id: "hm_ruth", name: "Ruth", kind: "human", status: "active", companyIds: ["c_vesper"], lastCheckinAt: "2026-10-06T09:00:00.000Z" },
      { id: "hm_priya", name: "Priya", kind: "human", status: "blocked", companyIds: ["c_helio"], lastCheckinAt: "2026-09-30T09:00:00.000Z" },
      { id: "hm_owen", name: "Owen", kind: "human", status: "offline", companyIds: ["c_kite"], lastCheckinAt: null },
    ],
  }
}

describe("the mission queue", () => {
  const book = seed()

  it("is built only from records that exist on the book and the board", () => {
    const queue = buildPriorities({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    expect(queue.total).toBeGreaterThan(0)
    expect(queue.items.length).toBeGreaterThan(0)
    for (const item of queue.items) {
      expect(item.href.startsWith("/")).toBe(true)
      expect(item.xp).toBeGreaterThan(0)
      expect(item.code.length).toBeGreaterThanOrEqual(2)
    }
    // Every mission kind that has a real record behind it is represented.
    expect(queue.byKind.blocked).toBe(1)
    expect(queue.byKind.overdue).toBe(1)
    expect(queue.byKind.stale).toBeGreaterThanOrEqual(1)
  })

  it("orders the queue by what it costs to leave alone", () => {
    const queue = buildPriorities({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    const weights = queue.items.map((item) => item.weight)
    expect([...weights].sort((a, b) => b - a)).toEqual(weights)
    // An elevated alert or a blocked item sorts above a routine.
    expect(queue.items[0].kind === "alert" || queue.items[0].kind === "blocked").toBe(true)
  })

  it("never invents a mission the book cannot back", () => {
    const clean = {
      ...book,
      checks: book.checks.map((check) => ({ ...check, done: true })),
      routines: book.routines.map((routine) => ({ ...routine, nextDue: "2026-12-01" })),
      meetings: book.meetings.map((meeting) => ({
        ...meeting,
        decisions: meeting.decisions.map((decision) => ({ ...decision, status: "decided" as const })),
      })),
      kpis: book.kpis.map((kpi) => ({ ...kpi, actual: kpi.direction === "up" ? kpi.target + 1 : kpi.target - 1 })),
    }
    const queue = buildPriorities({
      book: clean,
      alerts: [],
      ops: { tasks: [], actors: [] },
      scope: null,
      holdcoWide: true,
      today: TODAY,
      now: NOW,
    })
    expect(queue.byKind.check).toBe(0)
    expect(queue.byKind.decision).toBe(0)
    expect(queue.byKind.kpi).toBe(0)
    expect(queue.byKind.routine).toBe(0)
    expect(queue.byKind.blocked).toBe(0)
    expect(queue.byKind.overdue).toBe(0)
  })

  it("drops a mission the operator has already cleared", () => {
    const first = buildPriorities({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    const target = first.items[0]
    const second = buildPriorities({
      book,
      ops: ops(),
      scope: null,
      holdcoWide: true,
      today: TODAY,
      now: NOW,
      cleared: new Set([target.id]),
    })
    expect(second.items.some((item) => item.id === target.id)).toBe(false)
    expect(second.total).toBe(first.total - 1)
  })

  it("carries the alert detail through, never a summary", () => {
    const alerts = deriveAlerts(book, TODAY)
    const queue = buildPriorities({ book, alerts, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    const firstAlert = queue.items.find((item) => item.kind === "alert")
    expect(firstAlert).toBeDefined()
    const source = alerts.find((alert) => `alert:${alert.id}` === firstAlert?.id)
    expect(firstAlert?.detail).toBe(source?.detail)
    expect(firstAlert?.title).toBe(source?.title)
  })
})

describe("a company-scoped mission queue", () => {
  const book = seed()
  const scoped = filterBook(book, ["c_vesper"])

  it("keeps only the member's own work", () => {
    const queue = buildPriorities({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: TODAY, now: NOW })
    for (const item of queue.items) {
      expect(item.companyId === "c_vesper" || item.companyId === null).toBe(true)
      expect(item.companyId).not.toBe("c_helio")
      expect(item.companyId).not.toBe("c_kite")
    }
    expect(queue.items.some((item) => item.id === "blocked:tk_blocked")).toBe(false)
    expect(queue.items.some((item) => item.id === "overdue:tk_late")).toBe(true)
  })

  it("never offers a holdco close check to a member", () => {
    const wide = buildPriorities({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    const narrow = buildPriorities({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: TODAY, now: NOW })
    expect(wide.byKind.check).toBeGreaterThan(0)
    expect(narrow.byKind.check).toBe(0)
  })

  it("never leaks a hidden company through a mission title or detail", () => {
    const queue = buildPriorities({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: TODAY, now: NOW })
    const hidden = ["Helio", "Kite", "Northglass", "Lumen", "Atlas"]
    for (const item of queue.items) {
      for (const name of hidden) {
        expect(item.title).not.toContain(name)
        expect(item.detail).not.toContain(name)
        expect(item.companyName ?? "").not.toContain(name)
      }
    }
  })
})

describe("operator telemetry", () => {
  const item: PriorityItem = {
    id: "alert:revenue:c_vesper",
    kind: "alert",
    title: "Revenue down",
    detail: "detail",
    companyId: "c_vesper",
    companyName: "Vesper",
    href: "/alerts",
    action: "ack",
    targetId: "revenue:c_vesper",
    tone: "down",
    xp: 20,
    weight: 100,
    code: "ALR",
  }

  it("starts empty and pays exactly the mission's XP once", () => {
    const first = clearPriority(EMPTY_OPERATOR, item, TODAY)
    expect(first.already).toBe(false)
    expect(first.gained).toBe(20)
    expect(first.state.xp).toBe(20)
    expect(first.state.lifetime).toBe(1)
    expect(first.state.streak).toBe(1)
    expect(clearedToday(first.state, TODAY)).toBe(1)

    const again = clearPriority(first.state, item, TODAY)
    expect(again.already).toBe(true)
    expect(again.gained).toBe(0)
    expect(again.state.xp).toBe(20)
    expect(again.state.lifetime).toBe(1)
  })

  it("advances the streak on the next day and resets it after a gap", () => {
    const day1 = clearPriority(EMPTY_OPERATOR, item, "2026-10-06").state
    const day2 = clearPriority(day1, { ...item, id: "other" }, "2026-10-07").state
    expect(day2.streak).toBe(2)
    const later = clearPriority(day2, { ...item, id: "third" }, "2026-10-12").state
    expect(later.streak).toBe(1)
  })

  it("keeps a same-day clear from breaking the streak", () => {
    const day1 = clearPriority(EMPTY_OPERATOR, item, TODAY).state
    const same = clearPriority(day1, { ...item, id: "second" }, TODAY).state
    expect(same.streak).toBe(1)
    expect(same.lifetime).toBe(2)
  })

  it("logs focus minutes per day and ignores a zero", () => {
    const once = logFocus(EMPTY_OPERATOR, 25, TODAY)
    expect(focusToday(once, TODAY)).toBe(25)
    const twice = logFocus(once, 25, TODAY)
    expect(focusToday(twice, TODAY)).toBe(50)
    expect(logFocus(once, 0, TODAY)).toBe(once)
  })

  it("climbs the bands only on earned points", () => {
    expect(rankFor(0).name).toBe("Analyst")
    expect(rankFor(0).level).toBe(1)
    expect(rankFor(60).level).toBe(2)
    expect(rankFor(60).name).toBe("Associate")
    expect(rankFor(160).level).toBe(3)
    expect(rankFor(320).name).toBe("Vice President")
    expect(rankFor(560).name).toBe("Director")
    expect(rankFor(900).name).toBe("Principal")
    expect(rankFor(1400).name).toBe("Partner")
    expect(rankFor(1400).next).toBeNull()
    expect(rankFor(1400).progress).toBe(1)
    expect(rankFor(30).progress).toBeCloseTo(0.5)
  })

  it("reads the next mission and the queue progress off the cleared set", () => {
    const book = seed()
    const queue = buildPriorities({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    expect(nextPriority(queue, new Set())?.id).toBe(queue.items[0].id)
    const cleared = new Set([queue.items[0].id])
    expect(nextPriority(queue, cleared)?.id).toBe(queue.items[1].id)
    expect(queueProgress(queue, new Set())).toBe(0)
    expect(queueProgress(queue, new Set(queue.items.map((row) => row.id)))).toBe(1)
    expect(queueProgress({ items: [], byKind: {} as never, total: 0 }, new Set())).toBe(1)
  })

  it("pays a close for its health as well as its clears", () => {
    expect(healthXp(5, 0)).toBe(50)
    expect(healthXp(5, 2)).toBe(60)
    expect(healthXp(1, 0)).toBe(10)
  })

  it("gives the Lock-In stage real context from the company's close", () => {
    const book = seed()
    const lines = priorityContext(item, book, ops())
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.join(" ")).toContain("Revenue")
    const stale: PriorityItem = { ...item, kind: "stale", targetId: "hm_priya" }
    expect(priorityContext(stale, book, ops()).some((line) => line.includes("human"))).toBe(true)
  })
})
