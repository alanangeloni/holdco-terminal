import { describe, expect, it } from "vitest"
import {
  GRADE_LABEL,
  WEEKLY_XP_TARGET,
  completionPct,
  daysBetweenKeys,
  gradeFor,
  leaderboardFor,
  longestStreak,
  onTimeShare,
  shipStreak,
  shippedInWindow,
  sprintReading,
  velocityFor,
  weekEnd,
  weekStart,
  weeklyShipped,
  xpFor,
} from "./execution"
import type { Task } from "./types"

/**
 * Execution telemetry.
 *
 * The score has to be a reading, not a mood: each factor is a count of real
 * records, the caps are what stop one bad week from zeroing the number, and a
 * streak is consecutive days with a ship. These tests pin all three.
 */

const TODAY = "2026-10-06"

let counter = 0

function task(overrides: Partial<Task> = {}): Task {
  counter += 1
  return {
    id: overrides.id ?? `tk_${counter}`,
    title: overrides.title ?? `Card ${counter}`,
    detail: "",
    companyId: "c_northglass",
    status: "todo",
    priority: "normal",
    dueDate: null,
    assigneeActorId: null,
    createdByActorId: null,
    blockedReason: "",
    sourcePostId: null,
    createdAt: "2026-10-01T09:00:00.000Z",
    updatedAt: "2026-10-06T09:00:00.000Z",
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

function shippedOn(day: string, overrides: Partial<Task> = {}) {
  return task({ status: "done", completedAt: `${day}T15:00:00.000Z`, dueDate: day, ...overrides })
}

describe("calendar helpers", () => {
  it("finds the Monday of the week", () => {
    // 2026-10-06 is a Tuesday.
    expect(weekStart(TODAY)).toBe("2026-10-05")
    expect(weekEnd(TODAY)).toBe("2026-10-11")
  })

  it("counts whole days between two keys", () => {
    expect(daysBetweenKeys("2026-10-01", "2026-10-06")).toBe(5)
    expect(daysBetweenKeys("2026-10-06", "2026-10-06")).toBe(0)
    expect(daysBetweenKeys("bad", "2026-10-06")).toBe(0)
  })
})

describe("the velocity reading", () => {
  it("is bounded by its own caps, not by one noisy input", () => {
    const clean = velocityFor([], TODAY)
    // An empty board still scores the blocker, flow and discipline bands.
    expect(clean.score).toBeGreaterThanOrEqual(0)
    expect(clean.score).toBeLessThanOrEqual(100)
    expect(clean.factors.map((factor) => factor.id)).toEqual(["throughput", "onTime", "blockers", "flow", "discipline"])
    expect(clean.factors.reduce((sum, factor) => sum + factor.cap, 0)).toBe(100)
    for (const factor of clean.factors) {
      expect(factor.points).toBeGreaterThanOrEqual(0)
      expect(factor.points).toBeLessThanOrEqual(factor.cap)
    }
  })

  it("pays throughput against the fourteen-day target", () => {
    const ships = Array.from({ length: 6 }, (_, index) => shippedOn(`2026-10-0${index + 1}`))
    const reading = velocityFor(ships, TODAY)
    const throughput = reading.factors.find((factor) => factor.id === "throughput")
    expect(throughput?.points).toBe(15) // 6 of 12 is half of the 30-point band
    expect(reading.shipped).toBe(6)
  })

  it("counts a blocker against the zero-blocker band", () => {
    const live = [task({ status: "doing" }), task({ status: "blocked", blockedReason: "waiting" })]
    const reading = velocityFor(live, TODAY)
    expect(reading.factors.find((factor) => factor.id === "blockers")?.points).toBe(10)
  })

  it("pays on-time delivery only for dated ships", () => {
    const onTime = shippedOn("2026-10-04", { dueDate: "2026-10-05" })
    const late = shippedOn("2026-10-05", { dueDate: "2026-10-02" })
    expect(onTimeShare([onTime])).toBe(1)
    expect(onTimeShare([late])).toBe(0)
    expect(onTimeShare([onTime, late])).toBe(0.5)
    expect(onTimeShare([])).toBe(1)
  })

  it("bands the score into the four grades", () => {
    expect(gradeFor(100)).toBe("S")
    expect(gradeFor(85)).toBe("S")
    expect(gradeFor(84)).toBe("A")
    expect(gradeFor(68)).toBe("A")
    expect(gradeFor(67)).toBe("B")
    expect(gradeFor(50)).toBe("B")
    expect(gradeFor(49)).toBe("C")
    expect(gradeFor(0)).toBe("C")
    for (const grade of ["S", "A", "B", "C"] as const) expect(GRADE_LABEL[grade].length).toBeGreaterThan(3)
  })

  it("reads a well-run board better than a stuck one", () => {
    const ships = Array.from({ length: 10 }, (_, index) => shippedOn(`2026-10-0${(index % 5) + 1}`, { dueDate: "2026-10-06" }))
    const healthy = velocityFor([...ships, task({ status: "doing" })], TODAY)
    const stuck = velocityFor([task({ status: "blocked", blockedReason: "no decision" }), task({ status: "blocked", blockedReason: "no owner" })], TODAY)
    expect(healthy.score).toBeGreaterThan(stuck.score)
  })
})

describe("the streak", () => {
  it("counts consecutive days with a ship, ending today", () => {
    const tasks = [shippedOn("2026-10-06"), shippedOn("2026-10-05"), shippedOn("2026-10-04"), shippedOn("2026-10-01")]
    const reading = shipStreak(tasks, TODAY)
    expect(reading.streak).toBe(3)
    expect(reading.active).toBe(true)
    expect(reading.lastShip).toBe("2026-10-06")
  })

  it("keeps a streak alive on a day that has not shipped yet", () => {
    const tasks = [shippedOn("2026-10-05"), shippedOn("2026-10-04")]
    const reading = shipStreak(tasks, TODAY)
    expect(reading.streak).toBe(2)
    expect(reading.active).toBe(false)
  })

  it("breaks a streak that skipped a day", () => {
    const tasks = [shippedOn("2026-10-04"), shippedOn("2026-10-03")]
    expect(shipStreak(tasks, TODAY).streak).toBe(0)
  })

  it("reads zero with no ships at all", () => {
    const reading = shipStreak([task({ status: "doing" })], TODAY)
    expect(reading.streak).toBe(0)
    expect(reading.lastShip).toBeNull()
  })

  it("finds the longest run in the record", () => {
    const days = new Set(["2026-10-01", "2026-10-02", "2026-10-03", "2026-09-20", "2026-09-21"])
    expect(longestStreak(days)).toBe(3)
    expect(longestStreak(new Set())).toBe(0)
  })
})

describe("the sprint reading", () => {
  it("adds up the board and the week", () => {
    const tasks = [shippedOn("2026-10-06", { effort: "L", priority: "urgent" }), task({ status: "doing" }), task({ status: "blocked", blockedReason: "x" })]
    const reading = sprintReading(tasks, TODAY)
    expect(reading.total).toBe(3)
    expect(reading.shipped).toBe(1)
    expect(reading.live).toBe(2)
    expect(reading.blocked).toBe(1)
    expect(reading.completion).toBeCloseTo(1 / 3, 5)
    expect(reading.weeklyXp).toBeGreaterThan(0)
    expect(reading.weeklyProgress).toBeGreaterThan(0)
    expect(reading.weeklyProgress).toBeLessThanOrEqual(1)
    expect(reading.streak).toBe(1)
  })

  it("caps the weekly bar at one, so a big week does not overflow", () => {
    const ships = Array.from({ length: 40 }, () => shippedOn("2026-10-06", { effort: "XL", priority: "urgent" }))
    const reading = sprintReading(ships, TODAY)
    expect(reading.weeklyXp).toBeGreaterThan(WEEKLY_XP_TARGET)
    expect(reading.weeklyProgress).toBe(1)
  })

  it("counts overdue against today", () => {
    const tasks = [task({ status: "doing", dueDate: "2026-10-01" }), task({ status: "done", dueDate: "2026-10-01", completedAt: "2026-10-01T10:00:00.000Z" })]
    expect(sprintReading(tasks, TODAY).overdue).toBe(1)
  })

  it("prints completion as a whole percentage", () => {
    expect(completionPct([])).toBe(0)
    expect(completionPct([task({ status: "done" }), task({ status: "todo" })])).toBe(50)
  })

  it("pays the week's points from the week's ships", () => {
    const week = weeklyShipped([shippedOn("2026-10-06"), shippedOn("2026-09-28")], TODAY)
    expect(week).toHaveLength(1)
    expect(xpFor(week, TODAY)).toBeGreaterThan(0)
  })

  it("windows the ships to the last fourteen days", () => {
    const tasks = [shippedOn("2026-10-06"), shippedOn("2026-09-25"), shippedOn("2026-09-01")]
    expect(shippedInWindow(tasks, TODAY).map((row) => row.completedAt?.slice(0, 10))).toEqual(["2026-10-06", "2026-09-25"])
  })
})

describe("the company leaderboard", () => {
  const companies = [
    { id: "c_northglass", name: "Northglass" },
    { id: "c_helio", name: "Helio" },
    { id: "c_vesper", name: "Vesper" },
  ]

  it("ranks every company, including one with an empty board", () => {
    const tasks = [
      shippedOn("2026-10-06", { companyId: "c_northglass" }),
      shippedOn("2026-10-05", { companyId: "c_northglass" }),
      task({ companyId: "c_helio", status: "blocked", blockedReason: "waiting" }),
    ]
    const rows = leaderboardFor({ tasks, today: TODAY, companies })
    expect(rows).toHaveLength(3)
    expect(rows[0].name).toBe("Northglass")
    expect(rows[0].rank).toBe(1)
    expect(rows.find((row) => row.name === "Vesper")?.completion).toBe(0)
    expect(rows.map((row) => row.rank)).toEqual([1, 2, 3])
  })

  it("never lets a volume of late ships outrank an on-time record", () => {
    const late = Array.from({ length: 8 }, () => shippedOn("2026-10-06", { companyId: "c_helio", dueDate: "2026-09-01" }))
    const onTime = Array.from({ length: 3 }, () => shippedOn("2026-10-06", { companyId: "c_vesper", dueDate: "2026-10-07" }))
    // Helio carries a bigger live queue behind those ships, so it completes less
    // of its board even though it shipped more cards.
    const helioQueue = Array.from({ length: 8 }, () => task({ companyId: "c_helio", status: "doing" }))
    const rows = leaderboardFor({ tasks: [...late, ...onTime, ...helioQueue], today: TODAY, companies })
    const helio = rows.find((row) => row.name === "Helio")
    const vesper = rows.find((row) => row.name === "Vesper")
    expect(helio?.shipped).toBe(8)
    expect(vesper?.completion).toBeGreaterThan(helio?.completion ?? 0)
    expect(vesper?.onTime).toBe(1)
    expect(helio?.onTime).toBe(0)
    expect(vesper?.rank).toBeLessThan(helio?.rank ?? 0)
  })

  it("keeps every reading inside its own bounds", () => {
    const rows = leaderboardFor({ tasks: [shippedOn("2026-10-06"), task({ status: "blocked", blockedReason: "x" })], today: TODAY, companies })
    for (const row of rows) {
      expect(row.completion).toBeGreaterThanOrEqual(0)
      expect(row.completion).toBeLessThanOrEqual(1)
      expect(row.score).toBeGreaterThanOrEqual(0)
      expect(row.score).toBeLessThanOrEqual(100)
      expect(row.velocity).toBeGreaterThanOrEqual(0)
      expect(row.velocity).toBeLessThanOrEqual(100)
      expect(row.blockerUptime).toBeGreaterThanOrEqual(0)
      expect(row.blockerUptime).toBeLessThanOrEqual(1)
    }
  })
})
