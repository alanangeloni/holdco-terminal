import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { filterBook } from "./narrow"
import {
  agentsOnline,
  deltaChip,
  feedFor,
  inScope,
  layoutNodes,
  levelFor,
  nodesFor,
  pulseFor,
  healthFor,
  holdcoNavFor,
  visibleCompanies,
  type OpsSlice,
} from "./hud"

/**
 * The HUD readings are pure over the book and the walled board, so they are pinned
 * here: a level that means something, a radar that never shows a company outside
 * the wall, and a feed that only carries real records.
 */

const NOW = Date.parse("2026-10-06T12:00:00Z")

function ops(): OpsSlice {
  return {
    tasks: [
      {
        id: "tk_a",
        title: "Sign the paper",
        status: "blocked",
        priority: "urgent",
        companyId: "c_vesper",
        assigneeActorId: "hm_ruth",
        dueDate: "2026-10-01",
        blockedReason: "Waiting on the counterparty.",
        completedAt: null,
      },
      {
        id: "tk_b",
        title: "Tie the cash",
        status: "doing",
        priority: "normal",
        companyId: "c_helio",
        assigneeActorId: "ag_collect",
        dueDate: "2026-10-20",
        blockedReason: "",
        completedAt: null,
      },
    ],
    actors: [
      { id: "hm_ruth", name: "Ruth", kind: "human", status: "active", companyIds: ["c_vesper"], lastCheckinAt: "2026-10-06T09:00:00.000Z" },
      { id: "hm_owen", name: "Owen", kind: "human", status: "offline", companyIds: ["c_kite"], lastCheckinAt: "2026-09-01T09:00:00.000Z" },
      { id: "ag_collect", name: "Collections", kind: "agent", status: "active", companyIds: ["c_helio"], lastCheckinAt: "2026-10-06T08:00:00.000Z" },
      { id: "ag_close", name: "Close Bot", kind: "agent", status: "idle", companyIds: ["c_kite"], lastCheckinAt: "2026-09-02T08:00:00.000Z" },
    ],
  }
}

describe("the portfolio health reading", () => {
  const book = seed()

  it("is a level between one and five with a stable score", () => {
    const reading = healthFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    expect(reading.level).toBeGreaterThanOrEqual(1)
    expect(reading.level).toBeLessThanOrEqual(5)
    expect(reading.score).toBe(100 - reading.factors.reduce((sum, row) => sum + row.demerit, 0))
    expect(reading.label).toBeTruthy()
    expect(reading.factors.length).toBe(7)
  })

  it("names every factor behind the number, with the record it counted", () => {
    const reading = healthFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    for (const factor of reading.factors) {
      expect(factor.detail.length).toBeGreaterThan(10)
      expect(factor.href.startsWith("/")).toBe(true)
      expect(factor.demerit).toBeLessThanOrEqual(factor.count * factor.weight)
    }
  })

  it("caps each factor so one noisy input cannot run the score to zero", () => {
    const loud = { ...book, kpis: Array.from({ length: 60 }, (_, index) => ({ ...book.kpis[0], id: `kpi_${index}` })) }
    const reading = healthFor({ book: loud, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    const kpis = reading.factors.find((row) => row.id === "kpis")
    expect(kpis?.demerit).toBeLessThanOrEqual(3)
  })

  it("scores a worse picture lower than a clean one", () => {
    const clean = { ...book, checks: book.checks.map((check) => ({ ...check, done: true })) }
    const cleanReading = healthFor({ book: clean, ops: { tasks: [], actors: [] }, scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    const loaded = healthFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    expect(cleanReading.score).toBeGreaterThanOrEqual(loaded.score)
  })

  it("maps a score onto the documented bands", () => {
    expect(levelFor(100)).toBe(5)
    expect(levelFor(92)).toBe(5)
    expect(levelFor(91)).toBe(4)
    expect(levelFor(78)).toBe(4)
    expect(levelFor(60)).toBe(3)
    expect(levelFor(38)).toBe(2)
    expect(levelFor(0)).toBe(1)
  })

  it("is marked partial until the board is linked", () => {
    expect(healthFor({ book, ops: null, scope: null, holdcoWide: true, today: "2026-10-06", now: NOW }).partial).toBe(true)
    expect(healthFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06", now: NOW }).partial).toBe(false)
  })
})

describe("a company-scoped session on the HUD", () => {
  const book = seed()
  const scoped = filterBook(book, ["c_vesper"])

  it("narrows the radar to the companies in scope", () => {
    const nodes = nodesFor({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: "2026-10-06" })
    expect(nodes).toHaveLength(1)
    expect(nodes[0].id).toBe("c_vesper")
    // The #1 priority is a holdco-level record, so a member never sees the flag.
    expect(nodes[0].flagship).toBe(false)
  })

  it("only counts the operators on the member's own company", () => {
    const nodes = nodesFor({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: "2026-10-06" })
    expect(nodes[0].humans).toBe(1)
    expect(nodes[0].agents).toBe(0)
    expect(nodes[0].agentNames).toEqual([])
  })

  it("never counts another company's alerts toward health", () => {
    const wide = healthFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    const narrow = healthFor({ book: scoped, ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: "2026-10-06", now: NOW })
    const wideAlerts = wide.factors.find((row) => row.id === "alerts")?.count ?? 0
    const narrowAlerts = narrow.factors.find((row) => row.id === "alerts")?.count ?? 0
    expect(narrowAlerts).toBeLessThanOrEqual(wideAlerts)
    // Close checks are holdco-level: a member reads none of them.
    expect(narrow.factors.find((row) => row.id === "checks")?.count).toBe(0)
  })

  it("reads the pulse off the scoped companies only", () => {
    const wide = pulseFor(book, null)
    const narrow = pulseFor(scoped, ["c_vesper"])
    expect(narrow.bookEquity).not.toBe(wide.bookEquity)
    expect(narrow.cash).toBeLessThan(wide.cash)
    expect(narrow.bookEquity).toBeGreaterThan(0)
    // A book pulse never claims a holdco NAV: that figure is attached from the
    // portfolio's own mark series, by the server, and only for a holdco scope.
    expect(wide.holdcoNav).toBeNull()
    expect(narrow.holdcoNav).toBeNull()
  })

  it("keeps the feed to the member's own records", () => {
    const feed = feedFor({
      book: scoped,
      ops: ops(),
      activity: [
        { id: "ac_1", actorId: "hm_ruth", kind: "task.completed", companyId: "c_vesper", message: "Closed the wholesale letter.", createdAt: "2026-10-05T10:00:00.000Z" },
        { id: "ac_2", actorId: "hm_owen", kind: "task.completed", companyId: "c_kite", message: "Kite work.", createdAt: "2026-10-05T11:00:00.000Z" },
      ],
      scope: ["c_vesper"],
      holdcoWide: false,
      today: "2026-10-06",
      acked: new Set(),
    })
    expect(feed.every((line) => line.companyId === "c_vesper" || line.companyId === null)).toBe(true)
    expect(feed.some((line) => line.id === "act:ac_2")).toBe(false)
    expect(feed.some((line) => line.code === "CLS")).toBe(false)
  })
})

describe("the radar layout", () => {
  const book = seed()

  it("puts every node inside the view box, trouble on the outer ring", () => {
    const nodes = nodesFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06" })
    expect(nodes).toHaveLength(book.companies.length)
    for (const node of nodes) {
      expect(node.x).toBeGreaterThanOrEqual(10)
      expect(node.x).toBeLessThanOrEqual(90)
      expect(node.y).toBeGreaterThanOrEqual(10)
      expect(node.y).toBeLessThanOrEqual(90)
    }
    const ranked = [...nodes].sort((a, b) => b.highAlerts - a.highAlerts)
    expect(ranked[0].ring).toBe(0)
  })

  it("is deterministic, so the map does not jump between renders", () => {
    const first = nodesFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06" })
    const second = nodesFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06" })
    expect(first.map((node) => [node.id, node.x, node.y])).toEqual(second.map((node) => [node.id, node.x, node.y]))
  })

  it("centres a single company rather than putting it on a ring", () => {
    const single = nodesFor({ book: filterBook(book, ["c_vesper"]), ops: ops(), scope: ["c_vesper"], holdcoWide: false, today: "2026-10-06" })
    expect(single[0].x).toBe(50)
    expect(single[0].y).toBe(50)
    expect(layoutNodes([])).toEqual([])
  })
})

describe("small HUD helpers", () => {
  it("counts live agents and people separately", () => {
    expect(agentsOnline(ops())).toBe(1)
    expect(agentsOnline(null)).toBe(0)
  })

  it("reads Total HoldCo NAV off the newest persisted mark, and its step from the prior one", () => {
    const nav = holdcoNavFor([
      { date: "2026-07-31", navCents: 100_000_00 },
      { date: "2026-08-31", navCents: 110_000_00 },
      { date: "2026-09-30", navCents: 121_000_00 },
    ])
    expect(nav?.navCents).toBe(121_000_00)
    expect(nav?.deltaCents).toBe(11_000_00)
    expect(nav?.deltaPct).toBeCloseTo(0.1)
    expect(nav?.asOf).toBe("2026-09-30")
    // The series is sorted, so an out-of-order read is the same reading.
    const shuffled = holdcoNavFor([
      { date: "2026-09-30", navCents: 121_000_00 },
      { date: "2026-07-31", navCents: 100_000_00 },
      { date: "2026-08-31", navCents: 110_000_00 },
    ])
    expect(shuffled).toEqual(nav)
  })

  it("reports no holdco NAV for an empty series rather than a zero", () => {
    expect(holdcoNavFor([])).toBeNull()
    // One point is a real reading with no step behind it.
    expect(holdcoNavFor([{ date: "2026-09-30", navCents: 50_000_00 }])).toEqual({
      navCents: 50_000_00,
      deltaCents: 0,
      deltaPct: null,
      asOf: "2026-09-30",
    })
  })

  it("never treats a holdco-level row as inside a company scope", () => {
    expect(inScope(null, null)).toBe(true)
    expect(inScope(["c_vesper"], null)).toBe(false)
    expect(inScope(["c_vesper"], "c_vesper")).toBe(true)
    expect(inScope(["c_vesper"], "c_helio")).toBe(false)
  })

  it("prints a delta chip in the up/down language, never a third colour", () => {
    expect(deltaChip(0.12).tone).toBe("up")
    expect(deltaChip(-0.12).tone).toBe("down")
    expect(deltaChip(null).text).toBe("—")
    expect(deltaChip(0).tone).toBe("neutral")
  })

  it("filters the book through the wall", () => {
    const book = seed()
    expect(visibleCompanies(book, null)).toHaveLength(book.companies.length)
    expect(visibleCompanies(book, ["c_kite"]).map((company) => company.id)).toEqual(["c_kite"])
  })
})

describe("health has to be earned, not just totalled", () => {
  const book = seed()

  it("never reads STRONG while an elevated alert is open", () => {
    // A close with every other factor clean but a high alert still standing.
    const clean = {
      ...book,
      checks: book.checks.map((check) => ({ ...check, done: true })),
      routines: book.routines.map((routine) => ({ ...routine, nextDue: "2026-12-01" })),
      kpis: book.kpis.map((kpi) => ({ ...kpi, actual: kpi.direction === "up" ? kpi.target + 1 : kpi.target - 1 })),
      events: book.events.map((event) => ({ ...event, status: "done" as const })),
    }
    const reading = healthFor({ book: clean, ops: { tasks: [], actors: [] }, scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    if (reading.elevated > 0) expect(reading.level).toBeLessThan(5)
  })

  it("never reads STEADY or better with five or more elevated alerts", () => {
    const reading = healthFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    if (reading.elevated >= 5) expect(reading.level).toBeLessThanOrEqual(3)
  })

  it("applies the documented cap to whatever band the score landed in", () => {
    const reading = healthFor({ book, ops: ops(), scope: null, holdcoWide: true, today: "2026-10-06", now: NOW })
    const cap = reading.elevated >= 5 ? 3 : reading.elevated > 0 ? 4 : 5
    expect(reading.level).toBe(Math.min(levelFor(reading.score), cap))
  })
})
