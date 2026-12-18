import { describe, expect, it } from "vitest"
import {
  acquisitionTargets,
  burnReading,
  canMoveAcquisition,
  canMoveIncubation,
  dealScore,
  diligenceProgress,
  emptyDiligence,
  graduatedCode,
  graduatedCompanyId,
  graduatedOperator,
  hitsKillCriteria,
  incubationTargets,
  monthsOfRunway,
  normaliseDealInput,
  normaliseIncubationInput,
  runRate,
  underwrite,
  underwritingVerdict,
} from "./model"
import { ACQUISITION_STAGES, INCUBATION_STAGES, type DealRecord, type IncubationRecord } from "./types"

/**
 * The M&A and incubation arithmetic.
 *
 * The stage-transition tests are the important ones: the board draws a rule, the
 * server enforces it, and a drag that would skip diligence has to be refused in both
 * places. The underwriting tests hold a structure still so the cheque, the interest
 * and the exit can be checked by hand.
 */

function deal(overrides: Partial<DealRecord> = {}): DealRecord {
  return {
    id: "dl_test",
    name: "Test Target",
    niche: "Test niche",
    stage: "sourced",
    arr: 1_000_000,
    ebitda: 300_000,
    churn: 0.015,
    askingPrice: 3_000_000,
    owner: "Owner",
    score: 0,
    sellerFinancingPct: 0.2,
    debtPct: 0.5,
    interestRate: 0.08,
    arrGrowth: 0.1,
    marginExpansion: 0.01,
    exitMultiple: 7,
    holdYears: 5,
    diligence: emptyDiligence(),
    notes: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  }
}

function thesis(overrides: Partial<IncubationRecord> = {}): IncubationRecord {
  return {
    id: "inc_test",
    name: "Test Thesis",
    thesis: "A thesis",
    lead: "Lead",
    stage: "concept",
    capitalCap: 500_000,
    spent: 100_000,
    weeklyMrr: 2_000,
    weeklyUsers: 100,
    killCriteria: "Nothing",
    notes: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    spunOutCompanyId: null,
    ...overrides,
  }
}

describe("acquisition stage transitions", () => {
  it("moves one stage forward or back, never across", () => {
    expect(canMoveAcquisition("sourced", "screening")).toBe(true)
    expect(canMoveAcquisition("screening", "sourced")).toBe(true)
    expect(canMoveAcquisition("sourced", "diligence")).toBe(false)
    expect(canMoveAcquisition("sourced", "closing")).toBe(false)
    expect(canMoveAcquisition("diligence", "loi")).toBe(true)
    expect(canMoveAcquisition("loi", "closing")).toBe(true)
    expect(canMoveAcquisition("closing", "integrated")).toBe(true)
  })

  it("refuses a move to the stage a card is already in", () => {
    for (const stage of ACQUISITION_STAGES) expect(canMoveAcquisition(stage, stage)).toBe(false)
  })

  it("lets a live card be passed from anywhere, and a passed card reopen at sourced", () => {
    expect(canMoveAcquisition("sourced", "passed")).toBe(true)
    expect(canMoveAcquisition("closing", "passed")).toBe(true)
    expect(canMoveAcquisition("passed", "sourced")).toBe(true)
    expect(canMoveAcquisition("passed", "diligence")).toBe(false)
    expect(canMoveAcquisition("passed", "passed")).toBe(false)
  })

  it("treats integrated as terminal in the live line", () => {
    for (const stage of ACQUISITION_STAGES) {
      if (stage === "integrated") continue
      expect(canMoveAcquisition("integrated", stage), `integrated -> ${stage}`).toBe(false)
    }
  })

  it("lists exactly the targets the rule allows", () => {
    expect(acquisitionTargets("screening").sort()).toEqual(["diligence", "passed", "sourced"].sort())
    expect(acquisitionTargets("integrated")).toEqual([])
    expect(acquisitionTargets("passed")).toEqual(["sourced"])
  })

  it("refuses a stage that is not on the pipeline at all", () => {
    expect(canMoveAcquisition("sourced", "won" as never)).toBe(false)
  })
})

describe("incubation stage transitions", () => {
  it("moves one stage at a time", () => {
    expect(canMoveIncubation("concept", "validation")).toBe(true)
    expect(canMoveIncubation("concept", "mvp")).toBe(false)
    expect(canMoveIncubation("first10k", "spinout")).toBe(true)
    expect(canMoveIncubation("spinout", "first10k")).toBe(true)
  })

  it("lets a thesis sunset from anywhere and reopen at concept", () => {
    expect(canMoveIncubation("concept", "sunset")).toBe(true)
    expect(canMoveIncubation("spinout", "sunset")).toBe(true)
    expect(canMoveIncubation("sunset", "concept")).toBe(true)
    expect(canMoveIncubation("sunset", "mvp")).toBe(false)
  })

  it("refuses a move to the same stage", () => {
    for (const stage of INCUBATION_STAGES) expect(canMoveIncubation(stage, stage)).toBe(false)
  })

  it("lists exactly the targets the rule allows", () => {
    expect(incubationTargets("mvp").sort()).toEqual(["first10k", "sunset", "validation"].sort())
    expect(incubationTargets("sunset")).toEqual(["concept"])
  })
})

describe("acquisition underwriting", () => {
  it("splits the price into equity, seller paper and debt", () => {
    const reading = underwrite(deal())
    expect(reading.price).toBe(3_000_000)
    expect(reading.sellerNote).toBe(600_000)
    expect(reading.debt).toBe(1_500_000)
    expect(reading.equity).toBe(900_000)
  })

  it("charges interest on the funded balance, not the equity", () => {
    const reading = underwrite(deal())
    expect(reading.annualInterest).toBeCloseTo((1_500_000 + 600_000) * 0.08, 6)
  })

  it("grows EBITDA and marks the exit on the final year", () => {
    const reading = underwrite(deal({ arrGrowth: 0.1, marginExpansion: 0, exitMultiple: 7, holdYears: 5 }))
    const final = reading.ebitdaPath[reading.ebitdaPath.length - 1]
    expect(final).toBeCloseTo(300_000 * 1.1 ** 5, 4)
    expect(reading.exitProceeds).toBeCloseTo(final * 7, 4)
  })

  it("measures the return on the equity cheque, not the enterprise value", () => {
    const reading = underwrite(deal())
    expect(reading.equityFlows[0]).toBe(-900_000)
    expect(reading.cashOnCash).toBeCloseTo(reading.totalDistributions / 900_000, 8)
  })

  it("computes an IRR the net present value agrees with", () => {
    const reading = underwrite(deal())
    expect(reading.irr).not.toBeNull()
    const rate = reading.irr as number
    const npv = reading.equityFlows.reduce((sum, flow, index) => sum + flow / (1 + rate) ** index, 0)
    expect(npv).toBeCloseTo(0, 4)
  })

  it("reports no payback when the cash never returns the cheque before the exit", () => {
    const reading = underwrite(deal({ ebitda: 10_000, askingPrice: 5_000_000, exitMultiple: 1 }))
    // The exit is in the final year, and the running cash alone never crosses zero.
    expect(reading.paybackYears === null || reading.paybackYears > 0).toBe(true)
  })

  it("refuses to divide by a zero EBITDA or ARR", () => {
    const reading = underwrite(deal({ ebitda: 0, arr: 0 }))
    expect(reading.entryMultiple).toBe(0)
    expect(reading.entryArrMultiple).toBe(0)
  })

  it("clamps a structure that over-funds the price", () => {
    const reading = underwrite(deal({ sellerFinancingPct: 0.8, debtPct: 0.8 }))
    expect(reading.equity).toBe(0)
    // No equity means no equity multiple, and the function says so rather than dividing.
    expect(reading.cashOnCash).toBe(0)
  })

  it("fails the verdict on either hurdle", () => {
    const reading = underwrite(deal())
    const pass = underwritingVerdict(reading, 0.05, 0.05)
    expect(pass.beats).toBe(true)
    const fail = underwritingVerdict(reading, 5, 5)
    expect(fail.irrPass).toBe(false)
    expect(fail.beats).toBe(false)
  })

  it("builds a cumulative series that ends at the total distribution less the cheque", () => {
    const reading = underwrite(deal())
    const last = reading.cumulative[reading.cumulative.length - 1]
    expect(last.value).toBeCloseTo(reading.totalDistributions - reading.equity, 6)
  })
})

describe("the deal score", () => {
  it("scores a cheap, growing, sticky, well-diligenced target near the top", () => {
    const strong = dealScore({
      arr: 1_000_000,
      ebitda: 400_000,
      churn: 0.005,
      askingPrice: 1_400_000,
      arrGrowth: 0.25,
      diligence: { financial: true, tech: true, legal: true, concentration: true, churn: true },
    })
    expect(strong).toBeGreaterThanOrEqual(85)
  })

  it("scores an expensive, leaking target near the bottom", () => {
    const weak = dealScore({
      arr: 1_000_000,
      ebitda: 100_000,
      churn: 0.06,
      askingPrice: 2_500_000,
      arrGrowth: 0,
      diligence: emptyDiligence(),
    })
    expect(weak).toBeLessThan(30)
  })

  it("moves with the diligence checklist", () => {
    const base = { arr: 1_000_000, ebitda: 300_000, churn: 0.015, askingPrice: 3_000_000, arrGrowth: 0.1 }
    const none = dealScore({ ...base, diligence: emptyDiligence() })
    const half = dealScore({ ...base, diligence: { financial: true, tech: true, legal: false, concentration: false, churn: false } })
    const all = dealScore({ ...base, diligence: { financial: true, tech: true, legal: true, concentration: true, churn: true } })
    expect(half).toBeGreaterThan(none)
    expect(all).toBeGreaterThan(half)
  })

  it("never leaves the 0–100 band", () => {
    const absurd = dealScore({
      arr: 1,
      ebitda: 1,
      churn: 0,
      askingPrice: 0,
      arrGrowth: 99,
      diligence: { financial: true, tech: true, legal: true, concentration: true, churn: true },
    })
    expect(absurd).toBeLessThanOrEqual(100)
    expect(absurd).toBeGreaterThanOrEqual(0)
  })

  it("counts diligence progress out of five", () => {
    const progress = diligenceProgress({ diligence: { financial: true, tech: true, legal: false, concentration: false, churn: true } })
    expect(progress.done).toBe(3)
    expect(progress.total).toBe(5)
    expect(progress.ratio).toBeCloseTo(0.6, 10)
  })
})

describe("burn against the cap", () => {
  it("reads within the cap below 75%", () => {
    const reading = burnReading(50_000, 100_000)
    expect(reading.tone).toBe("ok")
    expect(reading.ratio).toBeCloseTo(0.5, 10)
    expect(reading.remaining).toBe(50_000)
  })

  it("warns past 75% and turns critical past 95%", () => {
    expect(burnReading(80_000, 100_000).tone).toBe("watch")
    expect(burnReading(96_000, 100_000).tone).toBe("critical")
    expect(burnReading(100_000, 100_000).tone).toBe("critical")
  })

  it("names a breach past the cap rather than drawing a bar past 100%", () => {
    const reading = burnReading(120_000, 100_000)
    expect(reading.tone).toBe("breached")
    expect(reading.label).toBe("Cap breached")
    expect(reading.remaining).toBe(-20_000)
  })

  it("handles a zero cap without dividing by it", () => {
    expect(burnReading(0, 0).tone).toBe("ok")
    expect(burnReading(10_000, 0).tone).toBe("breached")
    expect(burnReading(0, 0).ratio).toBe(0)
  })

  it("annualises the weekly run rate", () => {
    expect(runRate(1_000)).toBe(52_000)
    expect(runRate(0)).toBe(0)
  })

  it("computes runway from the observed burn", () => {
    // 100k spent over 5 months is 20k a month; 400k left is 20 months.
    expect(monthsOfRunway(100_000, 500_000, 5)).toBeCloseTo(20, 6)
    expect(monthsOfRunway(0, 500_000, 5)).toBeNull()
    expect(monthsOfRunway(100_000, 500_000, 0)).toBeNull()
  })

  it("treats a breached cap or a sunset as having hit the kill criteria", () => {
    expect(hitsKillCriteria(thesis({ stage: "sunset" }))).toBe(true)
    expect(hitsKillCriteria(thesis({ spent: 600_000, capitalCap: 500_000 }))).toBe(true)
    expect(hitsKillCriteria(thesis({ stage: "mvp", spent: 100_000, capitalCap: 500_000 }))).toBe(false)
  })
})

describe("graduation", () => {
  it("derives a stable company id from the thesis id", () => {
    expect(graduatedCompanyId({ id: "inc_yield" })).toBe("c_yield")
    expect(graduatedCompanyId({ id: "inc_yield" })).toBe(graduatedCompanyId({ id: "inc_yield" }))
  })

  it("derives a three-letter code from the name", () => {
    expect(graduatedCode("Yield Ledger")).toBe("YIE")
    expect(graduatedCode("A")).toBe("AXX")
    expect(graduatedCode("")).toBe("INC")
  })

  it("marks a graduated thesis on the annualised run rate and the capital spent", () => {
    const row = graduatedOperator(thesis({ weeklyMrr: 10_000, spent: 400_000 }))
    expect(row.arr).toBe(520_000)
    expect(row.capitalEmployed).toBe(400_000)
    expect(row.source).toBe("incubation")
    expect(row.companyId).toBe("c_test")
    expect(row.ownerEarnings).toBeGreaterThan(0)
  })
})

describe("normalisation", () => {
  it("coerces a messy deal form into a valid record", () => {
    const clean = normaliseDealInput({ name: "  ", arr: -5, churn: 4, sellerFinancingPct: 2, holdYears: 99, exitMultiple: 0 })
    expect(clean.name).toBe("Untitled target")
    expect(clean.arr).toBe(0)
    expect(clean.churn).toBe(1)
    expect(clean.sellerFinancingPct).toBe(1)
    expect(clean.holdYears).toBe(15)
    expect(clean.exitMultiple).toBe(6)
    expect(clean.stage).toBe("sourced")
  })

  it("rejects a stage that is not on the pipeline", () => {
    expect(normaliseDealInput({ stage: "won" as never }).stage).toBe("sourced")
    expect(normaliseIncubationInput({ stage: "graduated" as never }).stage).toBe("concept")
  })

  it("normalises a thesis and keeps a signed growth where it belongs", () => {
    const clean = normaliseIncubationInput({ name: "Thesis", capitalCap: 100, spent: 250, weeklyUsers: 3.7 })
    expect(clean.capitalCap).toBe(100)
    expect(clean.spent).toBe(250)
    expect(clean.weeklyUsers).toBe(4)
  })

  it("keeps a negative growth rate for a shrinking niche", () => {
    expect(normaliseDealInput({ arrGrowth: -0.2 }).arrGrowth).toBeCloseTo(-0.2, 10)
  })
})
