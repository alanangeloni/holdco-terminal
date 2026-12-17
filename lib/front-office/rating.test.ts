import { describe, expect, it } from "vitest"
import { seededSubjects, subjectById, buildSubjects, profileForRole, departmentFor } from "./subjects"
import { eventsFor, WINDOW_DAYS, planFor } from "./events"
import { rateSubject, ovrFor, anchor, formFor, FORM_SPLIT, PROVISIONAL_EVENTS, clampScore } from "./rating"
import { ROLE_PROFILES, weightsSumTo, weightRows } from "./roles"
import { pointsLedger, awardedFor, clawbackFor, SMALL_TASK_DAILY_CAP, TIER_BASE, tierForMagnitude } from "./points"
import { snapshotsFor, weeklySnapshotsFor, latestMove, extremes, biggestMover, trajectoryRows, historyPeriods } from "./history"
import { squadBoard, valueRows, valueEfficiency, weightedOvr } from "./squad"
import { subScoreBreakdown, verdict } from "./explain"
import { SUB_SCORE_KEYS, tierFor, TIER_LABEL, type RoleProfileId, type VerifiedEvent } from "./types"

/**
 * The rating engine.
 *
 * These cases are the guard on the two promises the feature makes: a reading is a pure
 * function of verified output, and the calibration cannot inflate. Everything here runs
 * off the seeded book, so a change to a plan that pushes the squad into the nineties
 * fails here rather than on a screenshot.
 */

describe("role weight profiles", () => {
  it("sums to exactly one for every profile, so an OVR is comparable across seats", () => {
    for (const id of Object.keys(ROLE_PROFILES) as RoleProfileId[]) {
      expect(weightsSumTo(id), id).toBeCloseTo(1, 6)
    }
  })

  it("gives every profile all six sub-scores with a positive weight", () => {
    for (const id of Object.keys(ROLE_PROFILES) as RoleProfileId[]) {
      const rows = weightRows(id)
      expect(rows).toHaveLength(SUB_SCORE_KEYS.length)
      for (const row of rows) expect(row.weight, `${id}.${row.key}`).toBeGreaterThan(0)
    }
  })

  it("weights impact highest for sales and reliability highest for finance", () => {
    expect(ROLE_PROFILES.sales.weights.impact).toBeGreaterThan(ROLE_PROFILES.sales.weights.velocity)
    expect(ROLE_PROFILES.finance.weights.reliability).toBeGreaterThan(ROLE_PROFILES.finance.weights.velocity)
  })
})

describe("the subject register links to the existing people register", () => {
  it("reads every seat off the book rather than inventing one", () => {
    const subjects = seededSubjects()
    expect(subjects.length).toBeGreaterThan(10)
    for (const subject of subjects) {
      expect(subject.homeCompanyId).toMatch(/^c_/)
      expect(subject.name.length).toBeGreaterThan(2)
    }
  })

  it("links a seat to its roster profile when the name matches exactly", () => {
    const elena = subjectById("p_elena")
    expect(elena?.actorId).toBe("hm_elena")
    const ledger = subjectById("a_ledger")
    expect(ledger?.actorId).toBe("ag_ledger")
  })

  it("carries the agent spend on the human seat above it", () => {
    const elena = subjectById("p_elena")
    // Ledger Clerk reports to Jonah in the register, not Elena, so Elena carries none.
    expect(elena?.agentSpend).toBe(0)
    const jonah = subjectById("p_jonah")
    expect(jonah?.agentSpend).toBeGreaterThan(0)
  })

  it("maps a role to a profile and a department without a second table", () => {
    expect(profileForRole("Chief Revenue Officer", "person")).toBe("sales")
    expect(profileForRole("Controller", "person")).toBe("finance")
    expect(profileForRole("Close assistant", "agent")).toBe("finance")
    expect(departmentFor("sales", "person")).toBe("revenue")
    expect(departmentFor("engineering", "person")).toBe("tech-agents")
    expect(departmentFor("operations", "agent")).toBe("tech-agents")
  })

  it("partitions the book across exactly three departments", () => {
    const subjects = seededSubjects()
    const departments = new Set(subjects.map((subject) => subject.department))
    expect([...departments].sort()).toEqual(["operations", "revenue", "tech-agents"])
  })
})

describe("the event history is deterministic", () => {
  it("produces the same events on every read", () => {
    const subject = subjectById("p_elena")!
    const first = eventsFor(subject)
    const second = eventsFor(subject)
    expect(first).toEqual(second)
  })

  it("never changes when the clock moves", () => {
    const subject = subjectById("p_marcus")!
    const before = eventsFor(subject)
    const realNow = Date.now
    Date.now = () => realNow() + 86_400_000 * 400
    try {
      expect(eventsFor(subject)).toEqual(before)
    } finally {
      Date.now = realNow
    }
  })

  it("lands every event inside the window", () => {
    const subject = subjectById("p_imani")!
    const events = eventsFor(subject)
    const end = Date.parse("2026-12-12T18:00:00.000Z")
    for (const event of events) {
      const at = Date.parse(event.occurredAt)
      expect(at).toBeLessThanOrEqual(end)
      expect(at).toBeGreaterThan(end - (WINDOW_DAYS + 10) * 86_400_000)
    }
  })

  it("hits the plan's verification, on-time, rework and agent shares exactly", () => {
    const subject = subjectById("p_helen")!
    const plan = planFor(subject.id)!
    const events = eventsFor(subject)
    const verified = events.filter((event) => event.verified)
    expect(verified).toHaveLength(Math.round(plan.attempts * plan.verifyRate))
    expect(verified.filter((event) => event.onTime)).toHaveLength(Math.round(verified.length * plan.onTimeRate))
    expect(verified.filter((event) => event.rework)).toHaveLength(Math.round(verified.length * plan.reworkRate))
    expect(verified.filter((event) => event.agentAssisted)).toHaveLength(Math.round(verified.length * plan.agentShare))
  })

  it("gives a seat with no plan no events rather than a made-up history", () => {
    const subjects = buildSubjects({
      people: [{ id: "p_new", name: "New Seat", kind: "person", role: "Analyst", status: "active", reportsToId: null, annualCost: 100000, homeCompanyId: "c_kite", runtime: "", monthlyRuns: 0 }],
      roster: [],
    })
    expect(eventsFor(subjects[0])).toEqual([])
  })
})

describe("the points engine", () => {
  it("pays the tier base on verified output", () => {
    expect(awardedFor({ tier: "S", basePoints: 10, awarded: 10, verified: true })).toBe(10)
    expect(awardedFor({ tier: "M", basePoints: 30, awarded: 30, verified: true })).toBe(30)
    expect(awardedFor({ tier: "L", basePoints: 100, awarded: 100, verified: true })).toBe(100)
    expect(TIER_BASE.XL).toBe(250)
  })

  it("pays nothing for unverified work", () => {
    expect(awardedFor({ tier: "L", basePoints: 100, awarded: 100, verified: false })).toBe(0)
    expect(clawbackFor({ tier: "L", basePoints: 100, awarded: 100, rework: true, verified: false })).toBe(0)
  })

  it("claws back half of an award when the work came back", () => {
    expect(clawbackFor({ tier: "L", basePoints: 100, awarded: 100, rework: true, verified: true })).toBe(50)
    expect(clawbackFor({ tier: "L", basePoints: 100, awarded: 100, rework: false, verified: true })).toBe(0)
  })

  it("caps the small tasks a seat can bank in a day", () => {
    const day = "2026-11-02T09:00:00.000Z"
    const events: VerifiedEvent[] = Array.from({ length: 5 }, (_, index) => ({
      id: `e${index}`,
      subjectId: "x",
      companyId: "c_kite",
      kind: "task",
      tier: "S",
      basePoints: 10,
      awarded: 10,
      clawback: 0,
      verified: true,
      onTime: true,
      rework: false,
      agentAssisted: false,
      cycleHours: 4,
      occurredAt: day,
    }))
    const { ledger } = pointsLedger(events)
    expect(ledger.solo.points).toBe(SMALL_TASK_DAILY_CAP * 10)
    expect(ledger.capped).toBe((5 - SMALL_TASK_DAILY_CAP) * 10)
  })

  it("does not cap large work", () => {
    const events: VerifiedEvent[] = Array.from({ length: 4 }, (_, index) => ({
      id: `l${index}`,
      subjectId: "x",
      companyId: "c_kite",
      kind: "release",
      tier: "L",
      basePoints: 100,
      awarded: 100,
      clawback: 0,
      verified: true,
      onTime: true,
      rework: false,
      agentAssisted: false,
      cycleHours: 20,
      occurredAt: "2026-11-02T09:00:00.000Z",
    }))
    expect(pointsLedger(events).ledger.net).toBe(400)
    expect(pointsLedger(events).ledger.capped).toBe(0)
  })

  it("splits the ledger by who shipped the work", () => {
    const base: VerifiedEvent = {
      id: "a",
      subjectId: "x",
      companyId: "c_kite",
      kind: "task",
      tier: "M",
      basePoints: 30,
      awarded: 30,
      clawback: 0,
      verified: true,
      onTime: true,
      rework: false,
      agentAssisted: false,
      cycleHours: 8,
      occurredAt: "2026-11-02T09:00:00.000Z",
    }
    const { ledger } = pointsLedger([base, { ...base, id: "b", agentAssisted: true }])
    expect(ledger.solo).toEqual({ points: 30, events: 1 })
    expect(ledger.agent).toEqual({ points: 30, events: 1 })
    expect(ledger.net).toBe(60)
  })

  it("reads a magnitude into the right tier", () => {
    expect(tierForMagnitude(10)).toBe("S")
    expect(tierForMagnitude(30)).toBe("M")
    expect(tierForMagnitude(100)).toBe("L")
    expect(tierForMagnitude(300)).toBe("XL")
  })
})

describe("the rating engine", () => {
  it("is a pure function of the subject and its events", () => {
    const subject = subjectById("p_ruth")!
    const events = eventsFor(subject)
    expect(rateSubject(subject, events)).toEqual(rateSubject(subject, events))
  })

  it("returns a whole OVR between 0 and 99", () => {
    for (const subject of seededSubjects()) {
      const rating = rateSubject(subject, eventsFor(subject))
      expect(Number.isInteger(rating.ovr)).toBe(true)
      expect(rating.ovr).toBeGreaterThanOrEqual(0)
      expect(rating.ovr).toBeLessThanOrEqual(99)
    }
  })

  it("places the OVR in the tier its band names", () => {
    for (const subject of seededSubjects()) {
      const rating = rateSubject(subject, eventsFor(subject))
      expect(rating.tier).toBe(tierFor(rating.ovr))
      if (rating.ovr >= 95) expect(TIER_LABEL[rating.tier]).toBe("Franchise")
      if (rating.ovr < 65) expect(TIER_LABEL[rating.tier]).toBe("Watch / Cut Risk")
    }
  })

  it("marks a card provisional below ten verified events", () => {
    const subject = subjectById("a_close")!
    const rating = rateSubject(subject, eventsFor(subject))
    expect(rating.verifiedEvents).toBeLessThan(PROVISIONAL_EVENTS)
    expect(rating.provisional).toBe(true)
  })

  it("does not mark a card provisional once the sample is real", () => {
    const subject = subjectById("p_imani")!
    const rating = rateSubject(subject, eventsFor(subject))
    expect(rating.verifiedEvents).toBeGreaterThanOrEqual(PROVISIONAL_EVENTS)
    expect(rating.provisional).toBe(false)
  })

  it("never lets a seat with no events read as a star", () => {
    const subject = subjectById("p_elena")!
    const rating = rateSubject(subject, [])
    expect(rating.ovr).toBeLessThan(50)
    expect(rating.verifiedEvents).toBe(0)
    expect(rating.provisional).toBe(true)
  })

  it("does not inflate: the median seat sits in the 70s or low 80s", () => {
    const ratings = seededSubjects().map((subject) => rateSubject(subject, eventsFor(subject)))
    const sorted = [...ratings].sort((left, right) => left.ovr - right.ovr)
    const median = sorted[Math.floor(sorted.length / 2)].ovr
    expect(median).toBeGreaterThanOrEqual(70)
    expect(median).toBeLessThanOrEqual(85)
  })

  it("keeps most of the book between 70 and 89", () => {
    const ratings = seededSubjects().map((subject) => rateSubject(subject, eventsFor(subject)))
    const middle = ratings.filter((rating) => rating.ovr >= 70 && rating.ovr <= 89).length
    expect(middle / ratings.length).toBeGreaterThan(0.7)
  })

  it("reserves the 90s for the standout seat", () => {
    const ratings = seededSubjects().map((subject) => rateSubject(subject, eventsFor(subject)))
    const nineties = ratings.filter((rating) => rating.ovr >= 90)
    expect(nineties.length).toBeLessThanOrEqual(2)
  })

  it("puts a couple of seats on the watch list", () => {
    const ratings = seededSubjects().map((subject) => rateSubject(subject, eventsFor(subject)))
    const watch = ratings.filter((rating) => rating.tier === "watch")
    expect(watch.length).toBeGreaterThanOrEqual(1)
    expect(watch.length).toBeLessThanOrEqual(3)
  })

  it("reads every seat's six sub-scores inside 0–100", () => {
    for (const subject of seededSubjects()) {
      const rating = rateSubject(subject, eventsFor(subject))
      for (const key of SUB_SCORE_KEYS) {
        expect(rating.subScores[key], `${subject.id}.${key}`).toBeGreaterThanOrEqual(0)
        expect(rating.subScores[key], `${subject.id}.${key}`).toBeLessThanOrEqual(100)
      }
    }
  })

  it("moves the OVR with the sub-scores and the profile's weights", () => {
    const subject = subjectById("p_elena")!
    const flat = { execution: 50, velocity: 50, reliability: 50, agentLeverage: 50, impact: 50, consistency: 50 }
    const high = { ...flat, impact: 100 }
    expect(ovrFor(subject, high)).toBeGreaterThan(ovrFor(subject, flat))
  })

  it("clamps a score rather than letting it run past 100", () => {
    expect(clampScore(140)).toBe(100)
    expect(clampScore(-10)).toBe(0)
    expect(clampScore(Number.NaN)).toBe(0)
  })

  it("maps an anchor monotonically", () => {
    const anchors = { low: 10, mid: 50, high: 90 }
    expect(anchor(5, anchors)).toBeLessThan(anchor(50, anchors))
    expect(anchor(50, anchors)).toBeLessThan(anchor(90, anchors))
    expect(anchor(90, anchors)).toBeLessThanOrEqual(anchor(400, anchors))
  })
})

describe("the form diagnostic", () => {
  it("splits the four quadrants at the mid lines", () => {
    expect(formFor(FORM_SPLIT.load + 10, FORM_SPLIT.efficiency + 10)).toBe("hot-streak")
    expect(formFor(FORM_SPLIT.load - 10, FORM_SPLIT.efficiency + 10)).toBe("underutilized")
    expect(formFor(FORM_SPLIT.load + 10, FORM_SPLIT.efficiency - 10)).toBe("in-a-rut")
    expect(formFor(FORM_SPLIT.load - 10, FORM_SPLIT.efficiency - 10)).toBe("coasting")
  })

  it("puts every seat in exactly one quadrant", () => {
    for (const subject of seededSubjects()) {
      const rating = rateSubject(subject, eventsFor(subject))
      expect(["hot-streak", "underutilized", "in-a-rut", "coasting"]).toContain(rating.form)
    }
  })

  it("finds an underutilized seat and a seat in a rut in the seeded book", () => {
    const ratings = seededSubjects().map((subject) => rateSubject(subject, eventsFor(subject)))
    expect(ratings.some((rating) => rating.form === "underutilized")).toBe(true)
    expect(ratings.some((rating) => rating.form === "in-a-rut")).toBe(true)
  })
})

describe("badges are earned from the readings", () => {
  it("gives the standout seat a leverage badge and a rework-free badge", () => {
    const subject = subjectById("p_imani")!
    const rating = rateSubject(subject, eventsFor(subject))
    expect(rating.badges).toContain("zero-rework")
    expect(rating.badges).toContain("high-leverage")
    expect(rating.badges).toContain("agent-multiplier")
  })

  it("gives a seat in a rut the bottleneck badge", () => {
    const subject = subjectById("p_samir")!
    const rating = rateSubject(subject, eventsFor(subject))
    expect(rating.form).toBe("in-a-rut")
    expect(rating.badges).toContain("bottleneck")
  })

  it("gives an underutilized seat the underutilized badge", () => {
    const subject = subjectById("p_nora")!
    const rating = rateSubject(subject, eventsFor(subject))
    expect(rating.form).toBe("underutilized")
    expect(rating.badges).toContain("underutilized")
  })

  it("never gives a watch-list seat an achievement badge", () => {
    const ratings = seededSubjects().map((subject) => rateSubject(subject, eventsFor(subject)))
    for (const rating of ratings.filter((row) => row.tier === "watch")) {
      for (const badge of rating.badges) expect(["bottleneck", "underutilized"]).toContain(badge)
    }
  })
})

describe("score over time", () => {
  const subject = subjectById("p_imani")!
  const events = eventsFor(subject)

  it("reads the same OVR on the last snapshot as the card", () => {
    const monthly = snapshotsFor(subject, events)
    const latest = monthly[monthly.length - 1]
    expect(latest.ovr).toBe(rateSubject(subject, events).ovr)
  })

  it("only moves forward in time", () => {
    const monthly = snapshotsFor(subject, events)
    for (let index = 1; index < monthly.length; index += 1) {
      expect(monthly[index].period > monthly[index - 1].period).toBe(true)
    }
  })

  it("never reads a snapshot before the seat's first event", () => {
    const monthly = snapshotsFor(subject, events)
    expect(monthly.length).toBeGreaterThan(0)
    expect(monthly[0].ovr).toBeGreaterThan(0)
  })

  it("builds a weekly trajectory for the trailing quarter", () => {
    const weekly = weeklySnapshotsFor(subject, events)
    expect(weekly.length).toBeGreaterThan(2)
    expect(weekly.every((snapshot) => snapshot.grain === "week")).toBe(true)
  })

  it("reports a signed delta against the prior close", () => {
    const monthly = snapshotsFor(subject, events)
    const move = latestMove(monthly)
    expect(move).not.toBeNull()
    expect(["up", "down", "flat"]).toContain(move?.tone)
  })

  it("finds the peak and the slump in the window", () => {
    const monthly = snapshotsFor(subject, events)
    const span = extremes(monthly)
    expect(span).not.toBeNull()
    expect(span!.peak.ovr).toBeGreaterThanOrEqual(span!.slump.ovr)
    expect(span!.latest.period).toBe(monthly[monthly.length - 1].period)
  })

  it("names the biggest mover among the six readings", () => {
    const monthly = snapshotsFor(subject, events)
    const mover = biggestMover(monthly)
    expect(mover).not.toBeNull()
    expect(SUB_SCORE_KEYS).toContain(mover!.key)
  })

  it("renders trajectory rows the chart frame can draw", () => {
    const monthly = snapshotsFor(subject, events)
    const rows = trajectoryRows(monthly, ["ovr", "impact"])
    expect(rows[0]).toHaveProperty("period")
    expect(rows[0]).toHaveProperty("ovr")
    expect(rows[0]).toHaveProperty("impact")
  })

  it("names twelve months, oldest first", () => {
    const periods = historyPeriods()
    expect(periods).toHaveLength(12)
    expect(periods[0] < periods[periods.length - 1]).toBe(true)
  })
})

describe("the squad board and the moneyball maths", () => {
  const subjects = seededSubjects()
  const ratings = new Map(subjects.map((subject) => [subject.id, rateSubject(subject, eventsFor(subject))]))

  it("rolls the book up into exactly three departments", () => {
    const board = squadBoard(subjects, ratings)
    expect(board.departments).toHaveLength(3)
    expect(board.departments.reduce((sum, row) => sum + row.seats, 0)).toBe(subjects.length)
  })

  it("reads a squad OVR between 0 and 99", () => {
    const board = squadBoard(subjects, ratings)
    expect(board.ovr).toBeGreaterThan(0)
    expect(board.ovr).toBeLessThanOrEqual(99)
  })

  it("weights the squad OVR by verified output rather than by seat count", () => {
    const heavy = weightedOvr([
      { ovr: 90, weight: 100 },
      { ovr: 50, weight: 1 },
    ])
    const even = weightedOvr([
      { ovr: 90, weight: 1 },
      { ovr: 50, weight: 1 },
    ])
    expect(heavy).toBeGreaterThan(even)
  })

  it("computes OVR per $100k, and refuses to divide by nothing", () => {
    expect(valueEfficiency(80, 200_000)).toBe(40)
    expect(valueEfficiency(80, 400_000)).toBe(20)
    expect(valueEfficiency(80, 0)).toBe(0)
  })

  it("ranks every seat on value efficiency and flags an expensive underperformer", () => {
    const rows = valueRows(subjects, ratings)
    expect(rows.length).toBe(subjects.length)
    expect(rows[0].rank).toBe(1)
    for (let index = 1; index < rows.length; index += 1) {
      expect(rows[index - 1].valueEfficiency).toBeGreaterThanOrEqual(rows[index].valueEfficiency)
    }
    for (const row of rows) expect(["high-value", "fair", "overpaid"]).toContain(row.verdict)
  })

  it("uses the register's cost, not a second table", () => {
    const rows = valueRows(subjects, ratings)
    const imani = rows.find((row) => row.subject.id === "p_imani")!
    expect(imani.totalCost).toBe((imani.subject.annualCost ?? 0) + imani.subject.agentSpend)
  })
})

describe("the card explains itself", () => {
  const subject = subjectById("p_elena")!
  const rating = rateSubject(subject, eventsFor(subject))

  it("gives every sub-score a weight and a contribution that add up", () => {
    const lines = subScoreBreakdown(subject, rating)
    expect(lines).toHaveLength(6)
    const total = lines.reduce((sum, line) => sum + line.contribution, 0)
    const expected = SUB_SCORE_KEYS.reduce((sum, key) => sum + rating.subScores[key] * ROLE_PROFILES[subject.profile].weights[key], 0)
    expect(total).toBeCloseTo(expected, 0)
  })

  it("writes a verdict that names the strongest reading and the drag", () => {
    const text = verdict(subject, rating)
    expect(text).toContain(subject.name)
    expect(text.length).toBeGreaterThan(40)
  })
})

describe("a rating never invents a number", () => {
  it("reads the OVR off the same events the card shows", () => {
    const subject = subjectById("p_dana")!
    const events = eventsFor(subject)
    const rating = rateSubject(subject, events)
    expect(rating.attempted).toBe(events.length)
    expect(rating.points.gross).toBe(events.filter((event) => event.verified).reduce((sum, event) => sum + awardedFor(event), 0))
  })

  it("reports zero, not a guess, when there is nothing to read", () => {
    const subject = subjectById("p_owen")!
    const rating = rateSubject(subject, [])
    expect(rating.points.net).toBe(0)
    expect(rating.onTimeRate).toBe(0)
    expect(rating.agentShare).toBe(0)
  })
})
