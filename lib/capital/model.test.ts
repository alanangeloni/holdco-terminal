import { describe, expect, it } from "vitest"
import {
  amortise,
  annualInterest,
  compoundingScore,
  dividendsIn,
  downstreamOutstanding,
  gradeFor,
  interestIncome,
  irr,
  isSettledIn,
  leagueTable,
  netCashFlow,
  npv,
  poolSummary,
  principalRepaid,
  project,
  projectBucket,
  ruleOf40,
  scoreOperator,
  sweptIn,
  verdict,
  weightedRoic,
} from "./model"
import { BUCKET_DEFAULTS, type OperatorRow } from "./types"

/**
 * The capital arithmetic.
 *
 * Every test here holds a scenario still and checks the answer, because the desk's
 * credibility rests on a reader being able to reproduce any figure by hand. Where a
 * figure is deliberately `null` — a return that never pays back, a ROIC with no
 * capital — the test asserts the null rather than a convenient zero.
 */

function operator(overrides: Partial<OperatorRow> = {}): OperatorRow {
  return {
    id: "c_test",
    companyId: "c_test",
    name: "Test Operator",
    code: "TST",
    arr: 1_000_000,
    yoyGrowth: 0.15,
    nrr: 1.1,
    grossMargin: 0.75,
    cacPaybackMonths: 16,
    monthlyChurn: 0.015,
    headcount: 10,
    fcfMargin: 0.2,
    fcfConversion: 0.5,
    ownerEarnings: 200_000,
    capitalEmployed: 1_000_000,
    model: "saas",
    subscriptionModel: true,
    source: "book",
    ...overrides,
  }
}

describe("IRR", () => {
  it("solves a simple one-year doubling", () => {
    // -100 today, 200 in a year: 100%.
    expect(irr([-100, 200])).toBeCloseTo(1, 6)
  })

  it("solves a two-year stream that is exactly its own discount rate", () => {
    // A 10% return: -1000, 500, 500 + 210 terminal.
    const rate = 0.1
    const flows = [-1000, 500, 500 + 1000 * (1 + rate) ** 2 - 1000]
    const solved = irr(flows)
    expect(solved).not.toBeNull()
    expect(npv(flows, solved as number)).toBeCloseTo(0, 4)
  })

  it("returns null when no rate can make the stream break even", () => {
    // Nothing ever comes back: the net present value is negative at every rate.
    expect(irr([-100, 0, 0, 0])).toBeNull()
    expect(irr([-100, -5, -5])).toBeNull()
  })

  it("returns null for a stream too short to have a rate", () => {
    expect(irr([-100])).toBeNull()
    expect(irr([])).toBeNull()
  })

  it("handles a loss honestly rather than inventing a positive rate", () => {
    // -100, then 90 back: a negative return.
    const solved = irr([-100, 90])
    expect(solved).not.toBeNull()
    expect(solved as number).toBeLessThan(0)
    expect(npv([-100, 90], solved as number)).toBeCloseTo(0, 4)
  })
})

describe("the deployment simulator", () => {
  it("charges the cheque at year zero and returns the terminal value at the end", () => {
    const reading = project({ bucket: "acquire", amount: 1_000_000, cashYield: 0.1, growth: 0, multiple: 2, holdYears: 5 })
    expect(reading.cashFlows[0]).toBe(-1_000_000)
    // Five years of 100k, then a 2x terminal.
    expect(reading.cashFlows.slice(1, 5)).toEqual([100_000, 100_000, 100_000, 100_000])
    expect(reading.cashFlows[5]).toBe(100_000 + 2_000_000)
    expect(reading.terminal).toBe(2_000_000)
    expect(reading.netValueCreated).toBe(1_500_000)
  })

  it("grows the cash it pays and the terminal it marks", () => {
    const flat = project({ bucket: "acquire", amount: 1_000_000, cashYield: 0.1, growth: 0, multiple: 2, holdYears: 3 })
    const growing = project({ bucket: "acquire", amount: 1_000_000, cashYield: 0.1, growth: 0.2, multiple: 2, holdYears: 3 })
    // The first year's payout is the opening yield in both; the growth shows from year two.
    expect(growing.cashFlows[1]).toBe(flat.cashFlows[1])
    expect(growing.cashFlows[2]).toBeGreaterThan(flat.cashFlows[2])
    expect(growing.terminal).toBeGreaterThan(flat.terminal)
    expect(growing.irr as number).toBeGreaterThan(flat.irr as number)
  })

  it("computes ROIC as the cash yield plus the growth rate", () => {
    const reading = project({ bucket: "reinvest", amount: 500_000, cashYield: 0.14, growth: 0.12, multiple: 2, holdYears: 5 })
    expect(reading.roic).toBeCloseTo(0.26, 10)
  })

  it("interpolates payback inside the year it crosses", () => {
    // 1M in, 250k a year flat: payback is exactly four years.
    const reading = project({ bucket: "public", amount: 1_000_000, cashYield: 0.25, growth: 0, multiple: 1, holdYears: 6 })
    expect(reading.paybackYears).toBeCloseTo(4, 6)
  })

  it("reports no payback when the cash never returns the cheque", () => {
    const reading = project({ bucket: "incubate", amount: 1_000_000, cashYield: 0, growth: 0, multiple: 1, holdYears: 5 })
    expect(reading.paybackYears).toBeNull()
  })

  it("refuses a zero cheque without dividing by it", () => {
    const reading = project({ bucket: "acquire", amount: 0, cashYield: 0.1, growth: 0.1, multiple: 2, holdYears: 5 })
    expect(reading.multipleOnCapital).toBe(0)
    expect(Number.isFinite(reading.navImpact)).toBe(true)
  })

  it("builds a cumulative series that ends at the same place as the flows", () => {
    const reading = project({ bucket: "acquire", amount: 1_000_000, cashYield: 0.1, growth: 0.05, multiple: 2.5, holdYears: 4 })
    const last = reading.cumulative[reading.cumulative.length - 1]
    const sum = reading.cashFlows.reduce((total, flow) => total + flow, 0)
    expect(last.value).toBeCloseTo(sum, 6)
  })

  it("uses each bucket's own opening assumption", () => {
    const reading = projectBucket("debt", 1_000_000)
    expect(reading.roic).toBeCloseTo(BUCKET_DEFAULTS.debt.cashYield + BUCKET_DEFAULTS.debt.growth, 10)
    expect(reading.cashFlows).toHaveLength(BUCKET_DEFAULTS.debt.holdYears + 1)
  })
})

describe("the hurdle verdict", () => {
  it("needs both the IRR and the ROIC to clear", () => {
    const reading = project({ bucket: "acquire", amount: 1_000_000, cashYield: 0.1, growth: 0.1, multiple: 2, holdYears: 5 })
    // 20% ROIC, IRR comfortably above 25%.
    const pass = verdict(reading, 0.25, 0.2)
    expect(pass.roicPass).toBe(true)
    expect(pass.beats).toBe(pass.irrPass)
    // Raise the ROIC hurdle past the return: the verdict flips even though the IRR is fine.
    const fail = verdict(reading, 0.25, 0.35)
    expect(fail.irrPass).toBe(true)
    expect(fail.roicPass).toBe(false)
    expect(fail.beats).toBe(false)
  })

  it("fails a deployment that never returns its money", () => {
    const reading = project({ bucket: "incubate", amount: 1_000_000, cashYield: 0, growth: 0, multiple: 0, holdYears: 3 })
    expect(reading.irr).toBeNull()
    expect(verdict(reading, 0.25, 0.2).beats).toBe(false)
  })

  it("reports a negative IRR when a little of the money comes back", () => {
    const reading = project({ bucket: "incubate", amount: 1_000_000, cashYield: 0, growth: 0, multiple: 0.5, holdYears: 3 })
    expect(reading.irr).not.toBeNull()
    expect(reading.irr as number).toBeLessThan(0)
    expect(verdict(reading, 0.25, 0.2).beats).toBe(false)
  })

  it("reports the spread over the ROIC hurdle", () => {
    const reading = project({ bucket: "acquire", amount: 1, cashYield: 0.1, growth: 0.15, multiple: 1, holdYears: 5 })
    expect(verdict(reading, 0.25, 0.2).spread).toBeCloseTo(0.05, 10)
  })
})

describe("Rule of 40 and the operator scorecard", () => {
  it("adds growth and free cash flow margin", () => {
    expect(ruleOf40(0.25, 0.2)).toBeCloseTo(0.45, 10)
    expect(ruleOf40(-0.1, 0.15)).toBeCloseTo(0.05, 10)
  })

  it("grades a strong operator at the top of the scale", () => {
    const strong = scoreOperator(
      operator({ nrr: 1.2, grossMargin: 0.85, yoyGrowth: 0.3, fcfMargin: 0.25, cacPaybackMonths: 10, monthlyChurn: 0.005, headcount: 4, fcfConversion: 0.8 }),
    )
    expect(strong.score).toBeGreaterThanOrEqual(80)
    expect(strong.grade).toBe("S")
    expect(strong.factors.reduce((sum, factor) => sum + factor.max, 0)).toBe(100)
  })

  it("grades a leaking operator at the bottom, whatever its growth", () => {
    const weak = scoreOperator(
      operator({ nrr: 0.85, grossMargin: 0.5, yoyGrowth: 0.3, fcfMargin: -0.1, cacPaybackMonths: 48, monthlyChurn: 0.06, headcount: 40, fcfConversion: 0.1 }),
    )
    expect(weak.grade).toBe("C")
    // Growth still scores, but retention, margin and churn cannot be carried by it.
    expect(weak.score).toBeLessThan(50)
  })

  it("computes revenue per employee and refuses to divide by zero", () => {
    expect(scoreOperator(operator({ headcount: 10, arr: 2_000_000 })).revenuePerEmployee).toBe(200_000)
    expect(scoreOperator(operator({ headcount: 0 })).revenuePerEmployee).toBeNull()
  })

  it("maps a score to a grade at the band edges", () => {
    expect(gradeFor(80)).toBe("S")
    expect(gradeFor(79)).toBe("A")
    expect(gradeFor(65)).toBe("A")
    expect(gradeFor(64)).toBe("B")
    expect(gradeFor(48)).toBe("B")
    expect(gradeFor(47)).toBe("C")
    expect(gradeFor(0)).toBe("C")
  })

  it("never returns a score outside 0 to 100", () => {
    const absurd = scoreOperator(
      operator({ nrr: 9, grossMargin: 9, yoyGrowth: 9, fcfMargin: 9, cacPaybackMonths: 0, monthlyChurn: 0, headcount: 1, fcfConversion: 9 }),
    )
    expect(absurd.score).toBeLessThanOrEqual(100)
    expect(absurd.score).toBeGreaterThanOrEqual(0)
  })

  it("ranks the league table best first, breaking ties on ARR then name", () => {
    const a = operator({ id: "a", name: "Alpha", arr: 1_000_000 })
    const b = operator({ id: "b", name: "Beta", arr: 5_000_000 })
    const c = operator({ id: "c", name: "Charlie", arr: 2_000_000 })
    const table = leagueTable([a, b, c])
    expect(table.map((row) => row.id)).toEqual(["b", "c", "a"])
  })
})

describe("the pool readings", () => {
  it("weights ROIC by capital, not by a column average", () => {
    const big = operator({ ownerEarnings: 100_000, capitalEmployed: 10_000_000 })
    const small = operator({ ownerEarnings: 300_000, capitalEmployed: 500_000 })
    const { roic, earnings, capital } = weightedRoic([big, small])
    expect(earnings).toBe(400_000)
    expect(capital).toBe(10_500_000)
    expect(roic).toBeCloseTo(400_000 / 10_500_000, 10)
    // The naive average would be far higher, which is exactly what the weighting avoids.
    const naive = (100_000 / 10_000_000 + 300_000 / 500_000) / 2
    expect(roic as number).toBeLessThan(naive)
  })

  it("reports a null ROIC rather than a division by zero", () => {
    expect(weightedRoic([operator({ capitalEmployed: 0 })]).roic).toBeNull()
    expect(weightedRoic([]).roic).toBeNull()
  })

  it("computes the spread over the hurdle and grades the pool", () => {
    const summary = poolSummary({
      capital: [operator({ ownerEarnings: 300_000, capitalEmployed: 1_000_000 })],
      operators: [operator()],
      deployableCash: 5_000_000,
      targetRoic: 0.2,
      targetIrr: 0.25,
      sweptYtd: 2_000_000,
      dividendsYtd: 500_000,
      downstreamOutstanding: 0,
      year: 2026,
    })
    expect(summary.roic).toBeCloseTo(0.3, 10)
    expect(summary.hurdleSpread).toBeCloseTo(0.1, 10)
    expect(summary.compoundingScore).toBeGreaterThan(50)
    expect(["S", "A", "B", "C"]).toContain(summary.grade)
  })

  it("caps every factor so one strong reading cannot carry the score", () => {
    const { factors } = compoundingScore({
      capital: [operator({ ownerEarnings: 9_000_000, capitalEmployed: 1_000_000 })],
      operators: [operator()],
      deployableCash: 50_000_000,
      targetRoic: 0.2,
      targetIrr: 0.25,
      sweptYtd: 90_000_000,
      dividendsYtd: 90_000_000,
      downstreamOutstanding: 0,
      year: 2026,
    })
    for (const factor of factors) expect(factor.points).toBeLessThanOrEqual(factor.max)
  })

  it("scores a pool that is below its hurdle no return points", () => {
    const { factors } = compoundingScore({
      capital: [operator({ ownerEarnings: 10_000, capitalEmployed: 1_000_000 })],
      operators: [operator()],
      deployableCash: 0,
      targetRoic: 0.2,
      targetIrr: 0.25,
      sweptYtd: 0,
      dividendsYtd: 0,
      downstreamOutstanding: 0,
      year: 2026,
    })
    expect(factors[0].points).toBe(0)
  })
})

describe("the cash ledger", () => {
  const entries = [
    { kind: "sweep" as const, direction: "upstream" as const, principal: 500_000, rate: 0, balance: 0, status: "settled" as const, effectiveDate: "2026-03-31" },
    { kind: "dividend" as const, direction: "upstream" as const, principal: 200_000, rate: 0, balance: 0, status: "settled" as const, effectiveDate: "2026-06-30" },
    { kind: "sweep" as const, direction: "upstream" as const, principal: 900_000, rate: 0, balance: 0, status: "scheduled" as const, effectiveDate: "2026-12-31" },
    { kind: "sweep" as const, direction: "upstream" as const, principal: 750_000, rate: 0, balance: 0, status: "settled" as const, effectiveDate: "2025-12-31" },
    { kind: "loan" as const, direction: "downstream" as const, principal: 400_000, rate: 0.065, balance: 250_000, status: "active" as const, effectiveDate: "2026-02-01" },
  ]

  it("counts only settled money in the year asked for", () => {
    expect(sweptIn(entries, 2026)).toBe(500_000)
    expect(sweptIn(entries, 2025)).toBe(750_000)
    expect(dividendsIn(entries, 2026)).toBe(200_000)
    expect(dividendsIn(entries, 2025)).toBe(0)
  })

  it("treats a scheduled entry as not yet moved", () => {
    expect(isSettledIn(entries[2], 2026)).toBe(false)
    expect(netCashFlow(entries, 2026)).toBe(500_000 + 200_000 - 400_000)
  })

  it("sums only the outstanding balance of active downstream money", () => {
    expect(downstreamOutstanding(entries)).toBe(250_000)
    expect(downstreamOutstanding(entries.map((entry) => ({ ...entry, status: "settled" as const })))).toBe(0)
  })

  it("charges interest on the balance, not the principal", () => {
    expect(annualInterest(entries[4])).toBeCloseTo(250_000 * 0.065, 10)
    // An upstream entry owes nothing: the holdco is not lending to itself.
    expect(annualInterest(entries[0])).toBe(0)
    expect(interestIncome(entries, 2026)).toBeCloseTo(250_000 * 0.065, 10)
  })

  it("reports how much principal has come back", () => {
    expect(principalRepaid(entries[4])).toBe(150_000)
    expect(principalRepaid({ ...entries[4], balance: 400_000 })).toBe(0)
    expect(principalRepaid({ ...entries[4], balance: 500_000 })).toBe(0)
  })

  it("amortises straight-line and never returns a negative balance", () => {
    expect(amortise(100_000, 0.05, 4)).toBe(25_000)
    expect(amortise(100_000, 0.05, 0)).toBe(0)
    expect(amortise(100_000, 0.05, -1)).toBe(0)
  })
})
