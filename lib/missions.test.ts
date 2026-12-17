import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { filterBook } from "./narrow"
import { deriveAlerts } from "./alerts"
import type { OpsSlice } from "./hud"
import {
  EMPTY_OPERATOR,
  buildMissions,
  clearMission,
  clearedToday,
  focusToday,
  logFocus,
  missionContext,
  nextMission,
  queueProgress,
  rankFor,
  readinessXp,
  type Mission,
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
    const queue = buildMissions({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    expect(queue.total).toBeGreaterThan(0)
    expect(queue.missions.length).toBeGreaterThan(0)
    for (const mission of queue.missions) {
      expect(mission.href.startsWith("/")).toBe(true)
      expect(mission.xp).toBeGreaterThan(0)
      expect(mission.code.length).toBeGreaterThanOrEqual(2)
    }
    // Every mission kind that has a real record behind it is represented.
    expect(queue.byKind.blocked).toBe(1)
    expect(queue.byKind.overdue).toBe(1)
    expect(queue.byKind.stale).toBeGreaterThanOrEqual(1)
  })

  it("orders the queue by what it costs to leave alone", () => {
    const queue = buildMissions({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    const weights = queue.missions.map((mission) => mission.weight)
    expect([...weights].sort((a, b) => b - a)).toEqual(weights)
    // An elevated alert or a blocked item sorts above a routine.
    expect(queue.missions[0].kind === "alert" || queue.missions[0].kind === "blocked").toBe(true)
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
    const queue = buildMissions({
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
    const first = buildMissions({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    const target = first.missions[0]
    const second = buildMissions({
      book,
      ops: ops(),
      scope: null,
      holdcoWide: true,
      today: TODAY,
      now: NOW,
      cleared: new Set([target.id]),
    })
    expect(second.missions.some((mission) => mission.id === target.id)).toBe(false)
    expect(second.total).toBe(first.total - 1)
  })

  it("carries the alert detail through, never a summary", () => {
    const alerts = deriveAlerts(book, TODAY)
    const queue = buildMissions({ book, alerts, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    const firstAlert = queue.missions.find((mission) => mission.kind === "alert")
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
    const queue = buildMissions({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: TODAY, now: NOW })
    for (const mission of queue.missions) {
      expect(mission.companyId === "c_vesper" || mission.companyId === null).toBe(true)
      expect(mission.companyId).not.toBe("c_helio")
      expect(mission.companyId).not.toBe("c_kite")
    }
    expect(queue.missions.some((mission) => mission.id === "blocked:tk_blocked")).toBe(false)
    expect(queue.missions.some((mission) => mission.id === "overdue:tk_late")).toBe(true)
  })

  it("never offers a holdco close check to a member", () => {
    const wide = buildMissions({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    const narrow = buildMissions({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: TODAY, now: NOW })
    expect(wide.byKind.check).toBeGreaterThan(0)
    expect(narrow.byKind.check).toBe(0)
  })

  it("never leaks a hidden company through a mission title or detail", () => {
    const queue = buildMissions({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: TODAY, now: NOW })
    const hidden = ["Helio", "Kite", "Northglass", "Lumen", "Atlas"]
    for (const mission of queue.missions) {
      for (const name of hidden) {
        expect(mission.title).not.toContain(name)
        expect(mission.detail).not.toContain(name)
        expect(mission.companyName ?? "").not.toContain(name)
      }
    }
  })
})

describe("operator telemetry", () => {
  const mission: Mission = {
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
    const first = clearMission(EMPTY_OPERATOR, mission, TODAY)
    expect(first.already).toBe(false)
    expect(first.gained).toBe(20)
    expect(first.state.xp).toBe(20)
    expect(first.state.lifetime).toBe(1)
    expect(first.state.streak).toBe(1)
    expect(clearedToday(first.state, TODAY)).toBe(1)

    const again = clearMission(first.state, mission, TODAY)
    expect(again.already).toBe(true)
    expect(again.gained).toBe(0)
    expect(again.state.xp).toBe(20)
    expect(again.state.lifetime).toBe(1)
  })

  it("advances the streak on the next day and resets it after a gap", () => {
    const day1 = clearMission(EMPTY_OPERATOR, mission, "2026-10-06").state
    const day2 = clearMission(day1, { ...mission, id: "other" }, "2026-10-07").state
    expect(day2.streak).toBe(2)
    const later = clearMission(day2, { ...mission, id: "third" }, "2026-10-12").state
    expect(later.streak).toBe(1)
  })

  it("keeps a same-day clear from breaking the streak", () => {
    const day1 = clearMission(EMPTY_OPERATOR, mission, TODAY).state
    const same = clearMission(day1, { ...mission, id: "second" }, TODAY).state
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

  it("climbs the ranks only on earned XP", () => {
    expect(rankFor(0).name).toBe("Observer")
    expect(rankFor(0).level).toBe(1)
    expect(rankFor(60).level).toBe(2)
    expect(rankFor(160).level).toBe(3)
    expect(rankFor(1400).name).toBe("Commander")
    expect(rankFor(1400).next).toBeNull()
    expect(rankFor(1400).progress).toBe(1)
    expect(rankFor(30).progress).toBeCloseTo(0.5)
  })

  it("reads the next mission and the queue progress off the cleared set", () => {
    const book = seed()
    const queue = buildMissions({ book, ops: ops(), scope: null, holdcoWide: true, today: TODAY, now: NOW })
    expect(nextMission(queue, new Set())?.id).toBe(queue.missions[0].id)
    const cleared = new Set([queue.missions[0].id])
    expect(nextMission(queue, cleared)?.id).toBe(queue.missions[1].id)
    expect(queueProgress(queue, new Set())).toBe(0)
    expect(queueProgress(queue, new Set(queue.missions.map((row) => row.id)))).toBe(1)
    expect(queueProgress({ missions: [], byKind: {} as never, total: 0 }, new Set())).toBe(1)
  })

  it("pays a close for its readiness as well as its clears", () => {
    expect(readinessXp(5, 0)).toBe(50)
    expect(readinessXp(5, 2)).toBe(60)
    expect(readinessXp(1, 0)).toBe(10)
  })

  it("gives the Lock-In stage real context from the company's close", () => {
    const book = seed()
    const lines = missionContext(mission, book, ops())
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.join(" ")).toContain("Revenue")
    const stale: Mission = { ...mission, kind: "stale", targetId: "hm_priya" }
    expect(missionContext(stale, book, ops()).some((line) => line.includes("human"))).toBe(true)
  })
})
