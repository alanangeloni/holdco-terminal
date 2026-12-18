import { describe, expect, it } from "vitest"
import {
  averageCycleDays,
  capacityRollup,
  conversionFunnel,
  describeRule,
  evaluateRule,
  groupBoard,
  isAtRiskRenewal,
  isOverdue,
  isStaleDeal,
  leaderboard,
  monthlyForecast,
  pipelineTotals,
  probabilityOf,
  stageRollup,
  winRate,
  weightedValue,
} from "./math"
import {
  STAGE_PROBABILITY,
  isStage,
  type Account,
  type ActivityEntry,
  type AutomationRule,
  type BoardItem,
  type Deal,
} from "./model"

/**
 * The CRM's arithmetic, checked without a database.
 *
 * These are the numbers the desk prints, so each test states the reading in plain
 * money and then checks the function agrees. A change to a stage probability or a
 * stale threshold fails here rather than in a screenshot.
 */

const NOW = new Date("2026-10-15T12:00:00Z")

function deal(over: Partial<Deal> & Pick<Deal, "id" | "stage" | "amount">): Deal {
  return {
    companyId: "c_northglass",
    accountId: null,
    accountName: "Mesa Transit",
    name: `Deal ${over.id}`,
    probability: STAGE_PROBABILITY[over.stage],
    ownerActorId: "hm_marcus",
    nextStep: "",
    expectedClose: "2026-11-30",
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    closedAt: null,
    touchedAt: "2026-10-01T00:00:00Z",
    ...over,
  }
}

function boardItem(over: Partial<BoardItem> & Pick<BoardItem, "id" | "status">): BoardItem {
  return {
    companyId: "c_northglass",
    title: `Item ${over.id}`,
    detail: "",
    ownerActorId: "hm_marcus",
    priority: "medium",
    dueDate: null,
    progress: 40,
    blockedSince: null,
    escalatedAt: null,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    completedAt: null,
    ...over,
  }
}

function account(over: Partial<Account> & Pick<Account, "id">): Account {
  return {
    companyId: "c_northglass",
    name: "Mesa Transit",
    segment: "Enterprise",
    lifecycle: "active",
    health: "healthy",
    healthScore: 80,
    acv: 100_000,
    arr: 100_000,
    renewalDate: null,
    ownerActorId: "hm_marcus",
    industry: "",
    notes: "",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    ...over,
  }
}

function rule(over: Partial<AutomationRule> & Pick<AutomationRule, "trigger" | "condition">): AutomationRule {
  return {
    id: "r1",
    companyId: null,
    name: "Rule",
    thresholdDays: 0,
    action: "create_task",
    actionNote: "",
    active: true,
    createdByActorId: null,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
    ...over,
  }
}

describe("the stage table", () => {
  it("rises monotonically through the open stages and ends at certainty and zero", () => {
    expect(STAGE_PROBABILITY.lead).toBeLessThan(STAGE_PROBABILITY.qualified)
    expect(STAGE_PROBABILITY.qualified).toBeLessThan(STAGE_PROBABILITY.discovery)
    expect(STAGE_PROBABILITY.discovery).toBeLessThan(STAGE_PROBABILITY.proposal)
    expect(STAGE_PROBABILITY.proposal).toBeLessThan(STAGE_PROBABILITY.negotiation)
    expect(STAGE_PROBABILITY.won).toBe(1)
    expect(STAGE_PROBABILITY.lost).toBe(0)
  })

  it("guards the stage vocabulary", () => {
    expect(isStage("discovery")).toBe(true)
    expect(isStage("won")).toBe(true)
    expect(isStage("closed_won")).toBe(false)
    expect(isStage(null)).toBe(false)
  })

  it("prefers a deal's own probability and falls back to the stage", () => {
    expect(probabilityOf({ stage: "proposal", probability: 0.9 })).toBe(0.9)
    expect(probabilityOf({ stage: "proposal", probability: -1 })).toBe(STAGE_PROBABILITY.proposal)
    expect(probabilityOf({ stage: "negotiation", probability: 4 })).toBe(STAGE_PROBABILITY.negotiation)
  })
})

describe("weighted pipeline", () => {
  it("weights each deal by its stage probability", () => {
    expect(weightedValue({ stage: "lead", probability: 0.1, amount: 100_000 })).toBe(10_000)
    expect(weightedValue({ stage: "negotiation", probability: 0.75, amount: 200_000 })).toBe(150_000)
    expect(weightedValue({ stage: "won", probability: 1, amount: 120_000 })).toBe(120_000)
    expect(weightedValue({ stage: "lost", probability: 0, amount: 50_000 })).toBe(0)
  })

  it("never weights a negative amount", () => {
    expect(weightedValue({ stage: "proposal", probability: 0.55, amount: -10_000 })).toBe(0)
  })

  it("totals open, won and lost separately", () => {
    const totals = pipelineTotals([
      deal({ id: "a", stage: "lead", amount: 100_000 }),
      deal({ id: "b", stage: "proposal", amount: 100_000 }),
      deal({ id: "c", stage: "won", amount: 120_000 }),
      deal({ id: "d", stage: "lost", amount: 50_000 }),
    ])
    expect(totals.openCount).toBe(2)
    expect(totals.openValue).toBe(200_000)
    // 10% of 100k plus 55% of 100k.
    expect(totals.weightedValue).toBe(65_000)
    expect(totals.wonValue).toBe(120_000)
    expect(totals.lostValue).toBe(50_000)
  })

  it("rolls a stage header up to count, raw value and weighted value", () => {
    const rows = stageRollup([
      deal({ id: "a", stage: "proposal", amount: 96_000 }),
      deal({ id: "b", stage: "proposal", amount: 140_000 }),
    ])
    const proposal = rows.find((row) => row.stage === "proposal")!
    expect(proposal.count).toBe(2)
    expect(proposal.value).toBe(236_000)
    expect(proposal.weighted).toBe(Math.round(96_000 * 0.55) + Math.round(140_000 * 0.55))
    expect(rows).toHaveLength(7)
  })

  it("has no win rate on an empty book and counts only decided deals otherwise", () => {
    expect(winRate([])).toBeNull()
    expect(winRate([deal({ id: "a", stage: "proposal", amount: 1 })])).toBeNull()
    expect(winRate([deal({ id: "a", stage: "won", amount: 1 }), deal({ id: "b", stage: "lost", amount: 1 })])).toBe(0.5)
    expect(
      winRate([
        deal({ id: "a", stage: "won", amount: 1 }),
        deal({ id: "b", stage: "won", amount: 1 }),
        deal({ id: "c", stage: "lost", amount: 1 }),
      ]),
    ).toBeCloseTo(2 / 3)
  })

  it("averages the cycle over closed deals only", () => {
    const closed = deal({
      id: "a",
      stage: "won",
      amount: 1,
      createdAt: "2026-09-01T00:00:00Z",
      closedAt: "2026-09-11T00:00:00Z",
    })
    const stillOpen = deal({ id: "b", stage: "proposal", amount: 1 })
    expect(averageCycleDays([closed, stillOpen])).toBeCloseTo(10)
    expect(averageCycleDays([stillOpen])).toBeNull()
  })
})

describe("the conversion funnel", () => {
  it("counts every deal that reached a stage and converts from the stage above", () => {
    const rows = conversionFunnel([
      deal({ id: "a", stage: "won", amount: 10 }),
      deal({ id: "b", stage: "proposal", amount: 10 }),
      deal({ id: "c", stage: "lead", amount: 10 }),
      deal({ id: "d", stage: "lost", amount: 10 }),
    ])
    const byStage = new Map(rows.map((row) => [row.stage, row]))
    expect(byStage.get("lead")!.count).toBe(3)
    expect(byStage.get("qualified")!.count).toBe(2)
    expect(byStage.get("proposal")!.count).toBe(2)
    expect(byStage.get("lead")!.conversion).toBeNull()
    expect(byStage.get("qualified")!.conversion).toBeCloseTo(2 / 3)
  })

  it("claims no conversion when the stage above is empty", () => {
    const rows = conversionFunnel([])
    expect(rows[0].conversion).toBeNull()
    expect(rows[1].conversion).toBeNull()
    // Nothing above lead, so a lead-only book converts at zero rather than lying.
    const leadOnly = conversionFunnel([deal({ id: "a", stage: "lead", amount: 10 })])
    expect(leadOnly[1].conversion).toBe(0)
  })
})

describe("the stale rule", () => {
  it("flags an open deal untouched past the threshold", () => {
    expect(isStaleDeal({ stage: "proposal", touchedAt: "2026-09-25T12:00:00Z" }, NOW)).toBe(true)
    expect(isStaleDeal({ stage: "proposal", touchedAt: "2026-10-10T12:00:00Z" }, NOW)).toBe(false)
  })

  it("never flags a closed deal", () => {
    expect(isStaleDeal({ stage: "won", touchedAt: "2026-01-01T00:00:00Z" }, NOW)).toBe(false)
    expect(isStaleDeal({ stage: "lost", touchedAt: "2026-01-01T00:00:00Z" }, NOW)).toBe(false)
  })

  it("honours a rule's own threshold", () => {
    const touched = "2026-09-20T12:00:00Z"
    expect(isStaleDeal({ stage: "proposal", touchedAt: touched }, NOW, 7)).toBe(true)
    expect(isStaleDeal({ stage: "proposal", touchedAt: touched }, NOW, 30)).toBe(false)
  })
})

describe("the overdue rule", () => {
  it("is late only after the end of the due day", () => {
    expect(isOverdue("2026-10-14", NOW)).toBe(true)
    expect(isOverdue("2026-10-15", NOW)).toBe(false)
    expect(isOverdue("2026-10-16", NOW)).toBe(false)
    expect(isOverdue(null, NOW)).toBe(false)
  })

  it("never calls a finished item overdue", () => {
    expect(isOverdue("2026-01-01", NOW, "done")).toBe(false)
  })
})

describe("at-risk renewals", () => {
  it("counts an at-risk account and one renewing inside the window", () => {
    expect(isAtRiskRenewal({ renewalDate: null, health: "at_risk" }, NOW)).toBe(true)
    expect(isAtRiskRenewal({ renewalDate: "2026-11-20", health: "healthy" }, NOW)).toBe(true)
    expect(isAtRiskRenewal({ renewalDate: "2027-06-01", health: "healthy" }, NOW)).toBe(false)
    expect(isAtRiskRenewal({ renewalDate: null, health: "healthy" }, NOW)).toBe(false)
  })
})

describe("the monthly forecast", () => {
  it("buckets by expected close month and weights the open months", () => {
    const rows = monthlyForecast([
      deal({ id: "a", stage: "proposal", amount: 100_000, expectedClose: "2026-11-15" }),
      deal({ id: "b", stage: "negotiation", amount: 200_000, expectedClose: "2026-11-20" }),
      deal({ id: "c", stage: "won", amount: 50_000, expectedClose: "2026-10-02" }),
    ])
    expect(rows.map((row) => row.month)).toEqual(["2026-10", "2026-11"])
    expect(rows[0].won).toBe(50_000)
    expect(rows[1].deals).toBe(2)
    expect(rows[1].open).toBe(300_000)
    expect(rows[1].weighted).toBe(Math.round(100_000 * 0.55) + Math.round(200_000 * 0.75))
  })

  it("ignores a deal with no expected close", () => {
    expect(monthlyForecast([deal({ id: "a", stage: "proposal", amount: 1, expectedClose: null })])).toEqual([])
  })
})

describe("the leaderboard", () => {
  const seats = [
    { actorId: "hm_marcus", name: "Marcus", kind: "human" as const, quota: 300_000 },
    { actorId: "ag_roster", name: "Roster Scout", kind: "agent" as const, quota: 100_000 },
  ]

  it("ranks by quota attainment and keeps humans and agents on one board", () => {
    const rows = leaderboard(
      [
        deal({ id: "a", stage: "won", amount: 300_000, ownerActorId: "hm_marcus" }),
        deal({ id: "b", stage: "won", amount: 100_000, ownerActorId: "ag_roster" }),
      ],
      seats,
    )
    expect(rows).toHaveLength(2)
    expect(new Set(rows.map((row) => row.kind))).toEqual(new Set(["human", "agent"]))
    for (const row of rows) expect(row.attainment).toBeCloseTo(1)
  })

  it("ranks a full-attainment agent above a half-attainment human", () => {
    const rows = leaderboard(
      [
        deal({ id: "a", stage: "won", amount: 150_000, ownerActorId: "hm_marcus" }),
        deal({ id: "b", stage: "won", amount: 100_000, ownerActorId: "ag_roster" }),
      ],
      seats,
    )
    expect(rows[0].actorId).toBe("ag_roster")
    expect(rows[1].attainment).toBeCloseTo(0.5)
  })

  it("measures response speed from creation to the first logged touch", () => {
    const activity: ActivityEntry[] = [
      {
        id: "x1",
        companyId: "c_northglass",
        accountId: null,
        dealId: "a",
        kind: "call",
        subject: "",
        body: "",
        actorActorId: "hm_marcus",
        at: "2026-09-01T04:00:00Z",
        createdAt: "2026-09-01T04:00:00Z",
      },
    ]
    const rows = leaderboard([deal({ id: "a", stage: "proposal", amount: 1, ownerActorId: "hm_marcus" })], seats, activity)
    const marcus = rows.find((row) => row.actorId === "hm_marcus")!
    expect(marcus.responseHours).toBeCloseTo(4)
    const agent = rows.find((row) => row.actorId === "ag_roster")!
    expect(agent.responseHours).toBeNull()
  })

  it("has no attainment when a seat carries no quota", () => {
    const rows = leaderboard([deal({ id: "a", stage: "won", amount: 1, ownerActorId: "hm_x" })], [
      { actorId: "hm_x", name: "X", kind: "human", quota: 0 },
    ])
    expect(rows[0].attainment).toBeNull()
  })
})

describe("capacity and SLA", () => {
  const seats = [
    { actorId: "hm_marcus", name: "Marcus", kind: "human" as const, companyId: "c_northglass" },
    { actorId: "ag_ledger", name: "Ledger", kind: "agent" as const, companyId: "c_northglass" },
  ]

  it("counts the load, the blocks and the overdue work per seat", () => {
    const rows = capacityRollup(
      [
        boardItem({ id: "1", status: "in_progress" }),
        boardItem({ id: "2", status: "blocked", blockedSince: "2026-10-12T12:00:00Z" }),
        boardItem({ id: "3", status: "in_progress", dueDate: "2026-10-01" }),
        boardItem({ id: "4", status: "done", completedAt: "2026-10-14T12:00:00Z", ownerActorId: "ag_ledger" }),
      ],
      seats,
      NOW,
    )
    const marcus = rows.find((row) => row.actorId === "hm_marcus")!
    expect(marcus.activeLoad).toBe(3)
    expect(marcus.blocked).toBe(1)
    expect(marcus.overdue).toBe(1)
    // One blocked item is past the 48h escalation window, so the seat breaches.
    expect(marcus.slaHealth).toBe("breach")
    const ledger = rows.find((row) => row.actorId === "ag_ledger")!
    expect(ledger.activeLoad).toBe(0)
    expect(ledger.velocity7d).toBe(1)
    expect(ledger.slaHealth).toBe("healthy")
  })

  it("puts an overloaded seat on watch without a block", () => {
    const items = Array.from({ length: 8 }, (_, index) => boardItem({ id: `i${index}`, status: "in_progress" }))
    const rows = capacityRollup(items, seats, NOW)
    expect(rows.find((row) => row.actorId === "hm_marcus")!.slaHealth).toBe("watch")
  })

  it("averages progress across the open items only", () => {
    const rows = capacityRollup(
      [
        boardItem({ id: "1", status: "in_progress", progress: 20 }),
        boardItem({ id: "2", status: "on_track", progress: 80 }),
        boardItem({ id: "3", status: "done", progress: 100 }),
      ],
      seats,
      NOW,
    )
    expect(rows.find((row) => row.actorId === "hm_marcus")!.progress).toBe(50)
  })
})

describe("automation evaluation", () => {
  const accounts = [
    account({ id: "a1", name: "Arcadia Parts", health: "at_risk", healthScore: 38 }),
    account({ id: "a2", name: "Mesa Transit", health: "healthy" }),
  ]
  const deals = [
    deal({ id: "d1", stage: "won", amount: 120_000 }),
    deal({ id: "d2", stage: "proposal", amount: 96_000, touchedAt: "2026-09-25T12:00:00Z" }),
    deal({ id: "d3", stage: "proposal", amount: 48_000, touchedAt: "2026-10-14T12:00:00Z" }),
  ]
  const boardItems = [
    boardItem({ id: "b1", status: "blocked", blockedSince: "2026-10-12T12:00:00Z", title: "Fuel collar" }),
    boardItem({ id: "b2", status: "blocked", blockedSince: "2026-10-15T06:00:00Z", title: "Fresh block" }),
    boardItem({ id: "b3", status: "in_progress" }),
  ]
  const context = { accounts, deals, boardItems, now: NOW }

  it("matches a won-deal rule to every won deal", () => {
    const hits = evaluateRule(rule({ trigger: "deal_stage", condition: "won" }), context)
    expect(hits.map((hit) => hit.targetId)).toEqual(["d1"])
  })

  it("matches a stale rule only past the threshold", () => {
    const hits = evaluateRule(rule({ trigger: "deal_stale", condition: "proposal", thresholdDays: 7 }), context)
    expect(hits.map((hit) => hit.targetId)).toEqual(["d2"])
  })

  it("matches a block only past the window when a window is set", () => {
    const all = evaluateRule(rule({ trigger: "board_blocked", condition: "blocked" }), context)
    expect(all.map((hit) => hit.targetId)).toEqual(["b1", "b2"])
    const aged = evaluateRule(rule({ trigger: "board_blocked", condition: "blocked", thresholdDays: 2 }), context)
    expect(aged.map((hit) => hit.targetId)).toEqual(["b1"])
  })

  it("matches an at-risk account", () => {
    const hits = evaluateRule(rule({ trigger: "account_health", condition: "at_risk" }), context)
    expect(hits.map((hit) => hit.targetId)).toEqual(["a1"])
  })

  it("matches nothing rather than throwing on a malformed rule", () => {
    expect(evaluateRule(rule({ trigger: "deal_stage", condition: "not-a-stage" }), context)).toEqual([])
    expect(evaluateRule(rule({ trigger: "account_health", condition: "not-a-health" }), context)).toEqual([])
  })

  it("describes a rule in the desk's own words", () => {
    expect(describeRule(rule({ trigger: "deal_stage", condition: "won", action: "create_task" }))).toBe(
      "When a deal moves to Closed Won → Create a work item",
    )
    expect(describeRule(rule({ trigger: "deal_stale", condition: "proposal", thresholdDays: 7, action: "mark_stale" }))).toContain(
      "longer than 7 days",
    )
  })
})

describe("board grouping", () => {
  const labels = { company: (id: string) => id, owner: (id: string | null) => id ?? "Unassigned" }
  const items = [
    boardItem({ id: "1", status: "blocked", priority: "critical", companyId: "c_a", ownerActorId: "u1", blockedSince: "2026-10-13T12:00:00Z" }),
    boardItem({ id: "2", status: "in_progress", priority: "high", companyId: "c_a", ownerActorId: "u2", dueDate: "2026-10-01", updatedAt: "2026-10-15T06:00:00Z" }),
    boardItem({ id: "3", status: "on_track", priority: "medium", companyId: "c_b", ownerActorId: "u1" }),
    boardItem({ id: "4", status: "done", priority: "low", companyId: "c_b", ownerActorId: null }),
  ]

  it("groups by company, owner and status", () => {
    expect(groupBoard(items, "company", labels, NOW).map((group) => group.key).sort()).toEqual(["c_a", "c_b"])
    expect(groupBoard(items, "owner", labels, NOW).map((group) => group.key).sort()).toEqual(["u1", "u2", "unassigned"])
    expect(groupBoard(items, "status", labels, NOW).map((group) => group.key).sort()).toEqual(["blocked", "done", "in_progress", "on_track"])
  })

  it("shows only blocked and overdue work in the attention view", () => {
    const groups = groupBoard(items, "attention", labels, NOW)
    expect(groups).toHaveLength(1)
    expect(groups[0].items.map((item) => item.id).sort()).toEqual(["1", "2"])
  })

  it("returns no group rather than an empty one", () => {
    expect(groupBoard([boardItem({ id: "x", status: "on_track" })], "attention", labels, NOW)).toEqual([])
  })

  it("puts the oldest block first in the attention view", () => {
    const groups = groupBoard(items, "attention", labels, NOW)
    expect(groups[0].items[0].id).toBe("1")
  })
})
