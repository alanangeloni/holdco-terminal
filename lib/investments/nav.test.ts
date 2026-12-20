import { describe, expect, it } from "vitest"
import {
  describeMark,
  fundValue,
  hhiOf,
  markOperating,
  periodReturn,
  publicLine,
  rollUp,
  rollUpAt,
  sliceTimeframe,
  snapshotOf,
  trailingReturns,
  ventureMetrics,
  ventureValue,
  TIMEFRAMES,
} from "./nav"
import type {
  CashAccount,
  FundPosition,
  Liability,
  NavSnapshot,
  OperatingPosition,
  Portfolio,
  PublicHolding,
  RealAsset,
  ValuationMark,
  VentureHolding,
} from "./types"

/**
 * The NAV model, asserted to the cent.
 *
 * These are the figures the desk prints, so they are tested against hand-computed
 * arithmetic rather than against each other: a roll-up that agrees with itself can
 * still be wrong, and the point of the suite is that the de-duplication rule and the
 * mark arithmetic are what they claim to be.
 */

const OPERATING: OperatingPosition = {
  id: "op_a",
  name: "Alpha Systems",
  companyId: "c_alpha",
  sector: "Software",
  stage: "operating",
  ownershipBps: 8_000,
  method: "formula",
  formula: "arr_multiple",
  multipleBps: 50_000, // 5.0×
  arrCents: 2_000_000_00,
  ebitdaCents: 0,
  revenueCents: 0,
  bookCents: 0,
  cashCents: 300_000_00,
  debtCents: 200_000_00,
  postMoneyCents: 0,
  investedCents: 1_000_000_00,
  manualMarkCents: 0,
  markedAt: "2026-09-30",
  note: "",
  liquidity: "locked",
}

function basePortfolio(overrides: Partial<Portfolio> = {}): Portfolio {
  return {
    operating: [OPERATING],
    public: [],
    venture: [],
    funds: [],
    realAssets: [],
    cash: [],
    liabilities: [],
    marks: [],
    snapshots: [],
    asOf: "2026-09-30",
    ...overrides,
  }
}

describe("operating marks", () => {
  it("marks an ARR multiple net of debt and gross of cash, then takes the owner's share", () => {
    const mark = markOperating(OPERATING, 8_000)
    // EV = 2,000,000 × 5 = 10,000,000; equity = +300,000 cash - 200,000 debt = 10,100,000.
    expect(mark.enterpriseValueCents).toBe(10_000_000_00)
    expect(mark.equityValueCents).toBe(10_100_000_00)
    // 80% of 10,100,000.
    expect(mark.ownerCents).toBe(8_080_000_00)
    expect(mark.basis).toBe("formula")
    expect(mark.minorityBps).toBe(2_000)
  })

  it("takes the ownership it is given, not the row's fallback", () => {
    const mark = markOperating(OPERATING, 5_000)
    expect(mark.ownerCents).toBe(5_050_000_00)
    expect(mark.ownershipBps).toBe(5_000)
  })

  it("marks a last priced round at post-money × ownership", () => {
    const mark = markOperating({ ...OPERATING, method: "round", postMoneyCents: 40_000_000_00 }, 2_500)
    expect(mark.equityValueCents).toBe(40_000_000_00)
    expect(mark.ownerCents).toBe(10_000_000_00)
    expect(mark.basis).toBe("round")
  })

  it("marks a manual figure at the figure, and never below zero on the owner's side", () => {
    const up = markOperating({ ...OPERATING, method: "manual", manualMarkCents: 12_000_000_00 }, 10_000)
    expect(up.ownerCents).toBe(12_000_000_00)
    const under = markOperating({ ...OPERATING, method: "manual", manualMarkCents: -5_000_00 }, 10_000)
    // The equity is underwater and is reported as such; the stake cannot go below zero.
    expect(under.equityValueCents).toBe(-5_000_00)
    expect(under.ownerCents).toBe(0)
    expect(under.basis).toBe("manual")
  })

  it("reads book as net assets, not as a multiple", () => {
    const mark = markOperating(
      { ...OPERATING, method: "formula", formula: "book", bookCents: 4_000_000_00, multipleBps: 99_999 },
      10_000,
    )
    expect(mark.equityValueCents).toBe(4_000_000_00)
    expect(mark.enterpriseValueCents).toBe(4_000_000_00 + 200_000_00 - 300_000_00)
  })

  it("reads EBITDA and revenue multiples off their own inputs", () => {
    const ebitda = markOperating({ ...OPERATING, formula: "ebitda_multiple", ebitdaCents: 500_000_00, multipleBps: 70_000 }, 10_000)
    expect(ebitda.enterpriseValueCents).toBe(3_500_000_00)
    const revenue = markOperating({ ...OPERATING, formula: "revenue_multiple", revenueCents: 900_000_00, multipleBps: 12_000 }, 10_000)
    expect(revenue.enterpriseValueCents).toBe(1_080_000_00)
  })

  it("describes a mark in words a reader can check against the inputs", () => {
    const mark = markOperating(OPERATING, 8_000)
    expect(describeMark(mark)).toContain("ARR × 5.00×")
    expect(describeMark(mark)).toContain("80.00% owned")
  })
})

describe("public equities", () => {
  const holding: PublicHolding = {
    id: "pub_a",
    ticker: "AAAA",
    name: "Alpha Corp",
    sharesMilli: 1_500, // 1.5 shares
    avgCostCents: 10_000, // $100.00
    markCents: 12_000, // $120.00
    markAt: "2026-09-30",
    markSource: "Close",
    dividendPerShareCents: 200, // $2.00
    custodian: "Bank",
    account: "1",
    liquidity: "t1",
  }

  it("values shares at the mark and cost at the average cost", () => {
    const line = publicLine(holding)
    expect(line.marketValueCents).toBe(18_000)
    expect(line.costCents).toBe(15_000)
    expect(line.gainCents).toBe(3_000)
    expect(line.gainPct).toBeCloseTo(0.2)
    expect(line.annualIncomeCents).toBe(300)
  })

  it("claims no percentage when there is no cost to compare against", () => {
    expect(publicLine({ ...holding, avgCostCents: 0 }).gainPct).toBeNull()
  })
})

describe("venture", () => {
  function holding(overrides: Partial<VentureHolding>): VentureHolding {
    return {
      id: "ven_a",
      name: "A",
      instrument: "safe",
      stage: "seed",
      status: "active",
      checkSizeCents: 100_000_00,
      postMoneyCents: 0,
      valuationCapCents: 0,
      ownershipBps: 500,
      proRataRights: false,
      currentMarkCents: 200_000_00,
      exitProceedsCents: 0,
      leadInvestor: "",
      vintageYear: 2024,
      notes: "",
      markedAt: "2026-09-30",
      markBasis: "manual",
      ...overrides,
    }
  }

  it("contributes the mark for an active company and nothing for a write-off", () => {
    expect(ventureValue(holding({}))).toBe(200_000_00)
    expect(ventureValue(holding({ status: "written_off", currentMarkCents: 50_000_00 }))).toBe(0)
  })

  it("contributes only cash actually received for an exit", () => {
    expect(ventureValue(holding({ status: "exited", currentMarkCents: 999_000_00, exitProceedsCents: 300_000_00 }))).toBe(300_000_00)
  })

  it("computes MOIC, DPI, RVPI and TVPI so that TVPI is DPI plus RVPI", () => {
    const metrics = ventureMetrics([
      holding({ id: "a", checkSizeCents: 100_000_00, currentMarkCents: 250_000_00 }),
      holding({ id: "b", checkSizeCents: 100_000_00, status: "exited", currentMarkCents: 0, exitProceedsCents: 150_000_00 }),
      holding({ id: "c", checkSizeCents: 50_000_00, status: "written_off", currentMarkCents: 0 }),
    ])
    expect(metrics.deployedCents).toBe(250_000_00)
    expect(metrics.markedCents).toBe(250_000_00)
    expect(metrics.distributedCents).toBe(150_000_00)
    // Total value 400,000 over 250,000 deployed = 1.6×.
    expect(metrics.moic).toBeCloseTo(1.6)
    expect(metrics.dpi).toBeCloseTo(0.6)
    expect(metrics.rvpi).toBeCloseTo(1.0)
    expect(metrics.tvpi).toBeCloseTo(1.6)
    expect(metrics.tvpi).toBeCloseTo((metrics.dpi ?? 0) + (metrics.rvpi ?? 0))
    expect(metrics.active).toBe(1)
    expect(metrics.exited).toBe(1)
    expect(metrics.writtenOff).toBe(1)
  })

  it("reports no multiple at all when nothing has been deployed", () => {
    const metrics = ventureMetrics([holding({ checkSizeCents: 0, currentMarkCents: 0 })])
    expect(metrics.moic).toBeNull()
    expect(metrics.dpi).toBeNull()
    expect(metrics.rvpi).toBeNull()
    expect(metrics.tvpi).toBeNull()
  })
})

describe("funds and real assets", () => {
  it("values a fund at its NAV, not at its commitment", () => {
    const fund: FundPosition = {
      id: "f",
      name: "Fund",
      manager: "M",
      kind: "buyout",
      commitmentCents: 10_000_000_00,
      calledCents: 8_000_000_00,
      navCents: 9_000_000_00,
      distributionsCents: 1_000_000_00,
      vintageYear: 2022,
      liquidity: "locked",
      markedAt: "2026-09-30",
    }
    expect(fundValue(fund)).toBe(9_000_000_00)
  })
})

describe("the roll-up", () => {
  const cash: CashAccount = { id: "cash_a", name: "Operating", institution: "Bank", balanceCents: 1_000_000_00, liquidity: "t0" }
  const liability: Liability = {
    id: "l",
    name: "Term",
    lender: "Bank",
    principalCents: 2_000_000_00,
    outstandingCents: 1_500_000_00,
    rateBps: 700,
    maturity: "2029-01-01",
    kind: "term_loan",
  }
  const asset: RealAsset = { id: "ra", name: "Building", kind: "real_estate", valueCents: 2_000_000_00, annualIncomeCents: 100_000_00, liquidity: "locked", markedAt: "2026-09-30" }

  it("adds the sleeves and subtracts only the holdco's own debt", () => {
    const result = rollUp(basePortfolio({ cash: [cash], liabilities: [liability], realAssets: [asset] }), {
      ownershipFor: () => 8_000,
    })
    expect(result.operatingCents).toBe(8_080_000_00)
    expect(result.cashCents).toBe(1_000_000_00)
    expect(result.realAssetsCents).toBe(2_000_000_00)
    expect(result.assetsCents).toBe(8_080_000_00 + 1_000_000_00 + 2_000_000_00)
    expect(result.debtCents).toBe(1_500_000_00)
    expect(result.navCents).toBe(result.assetsCents - 1_500_000_00)
  })

  it("does not add an operating company's own cash or debt a second time", () => {
    const result = rollUp(basePortfolio(), { ownershipFor: () => 8_000 })
    // The cash sleeve is empty even though the company holds 300,000 of cash: that
    // cash is already inside the 8,080,000 mark. Same for its 200,000 of debt.
    expect(result.cashCents).toBe(0)
    expect(result.debtCents).toBe(0)
    expect(result.operatingCents).toBe(8_080_000_00)
    // The amounts are reported as excluded rather than silently dropped.
    expect(result.operatingCashExcludedCents).toBe(240_000_00)
    expect(result.operatingDebtExcludedCents).toBe(160_000_00)
  })

  it("weighs every sleeve against total assets", () => {
    const result = rollUp(basePortfolio({ cash: [cash], liabilities: [liability] }), { ownershipFor: () => 8_000 })
    const total = result.lines.reduce((sum, line) => sum + line.weightBps, 0)
    // Rounding can drift a basis point or two, never a percent.
    expect(Math.abs(total - 10_000)).toBeLessThanOrEqual(3)
    expect(result.lines.find((line) => line.id === "operating")?.weightBps).toBeGreaterThan(8_000)
  })

  it("counts T+0 and T+1 as liquid and covers debt with them", () => {
    const result = rollUp(basePortfolio({ cash: [cash], liabilities: [liability] }), { ownershipFor: () => 8_000 })
    expect(result.liquidCents).toBe(1_000_000_00)
    expect(result.liquidAssetsNetOfDebtCents).toBe(1_000_000_00 - 1_500_000_00)
    expect(result.liquidCoverBps).toBe(Math.round((1_000_000_00 / 1_500_000_00) * 10_000))
  })

  it("reports no cover ratio when there is no debt to cover", () => {
    const result = rollUp(basePortfolio({ cash: [cash] }), { ownershipFor: () => 8_000 })
    expect(result.liquidCoverBps).toBeNull()
  })

  it("computes leverage, unrealised gain and MOIC from cost", () => {
    const result = rollUp(basePortfolio({ liabilities: [liability] }), { ownershipFor: () => 8_000 })
    expect(result.leverageBps).toBe(Math.round((1_500_000_00 / result.assetsCents) * 10_000))
    // Cost is the 1,000,000 invested; the marked value is the 8,080,000 stake.
    expect(result.costCents).toBe(1_000_000_00)
    expect(result.unrealizedCents).toBe(8_080_000_00 - 1_000_000_00)
    expect(result.moicBps).toBe(Math.round((8_080_000_00 / 1_000_000_00) * 10_000))
  })

  it("computes an HHI on the position weights", () => {
    // Two equal positions is the textbook 5,000 on the 0–10,000 scale.
    expect(hhiOf([100, 100])).toBe(5_000)
    // One position is a complete concentration.
    expect(hhiOf([500])).toBe(10_000)
    // Four equal positions is 2,500.
    expect(hhiOf([25, 25, 25, 25])).toBe(2_500)
    expect(hhiOf([])).toBe(0)
  })

  it("counts annual income from dividends and real-asset yield", () => {
    const result = rollUp(
      basePortfolio({
        realAssets: [asset],
        public: [
          {
            id: "pub_a",
            ticker: "AAAA",
            name: "Alpha",
            sharesMilli: 1_000,
            avgCostCents: 10_000,
            markCents: 10_000,
            markAt: "2026-09-30",
            markSource: "Close",
            dividendPerShareCents: 500,
            custodian: "",
            account: "",
            liquidity: "t1",
          },
        ],
      }),
      { ownershipFor: () => 8_000 },
    )
    expect(result.incomeCents).toBe(100_000_00 + 500)
  })

  it("falls back to the row's own ownership when the resolver declines", () => {
    const result = rollUp(basePortfolio(), { ownershipFor: () => null })
    expect(result.operatingCents).toBe(8_080_000_00)
    const none = rollUp(basePortfolio())
    expect(none.operatingCents).toBe(8_080_000_00)
  })
})

describe("history from the mark ledger", () => {
  const marks: ValuationMark[] = [
    { id: "m1", holdingKind: "operating", holdingId: "op_a", at: "2026-07-31", basis: "formula", valueCents: 6_000_000_00, note: "", actorName: "" },
    { id: "m2", holdingKind: "operating", holdingId: "op_a", at: "2026-09-30", basis: "formula", valueCents: 8_080_000_00, note: "", actorName: "" },
  ]

  it("uses the latest mark at or before the date, not a later one", () => {
    const portfolio = basePortfolio({ marks })
    const july = rollUpAt(portfolio, "2026-07-31", { ownershipFor: () => 8_000 })
    expect(july.operatingCents).toBe(6_000_000_00)
    const august = rollUpAt(portfolio, "2026-08-15", { ownershipFor: () => 8_000 })
    // No August mark, so the July one still stands.
    expect(august.operatingCents).toBe(6_000_000_00)
    const october = rollUpAt(portfolio, "2026-10-15", { ownershipFor: () => 8_000 })
    expect(october.operatingCents).toBe(8_080_000_00)
  })

  it("reproduces today's roll-up exactly at the newest mark", () => {
    const portfolio = basePortfolio({ marks })
    const live = rollUp(portfolio, { ownershipFor: () => 8_000 })
    const historic = rollUpAt(portfolio, "2026-09-30", { ownershipFor: () => 8_000 })
    expect(historic.navCents).toBe(live.navCents)
    expect(historic.assetsCents).toBe(live.assetsCents)
  })

  it("leaves a holding at its stored figure when it has no mark yet", () => {
    const portfolio = basePortfolio({ marks: [] })
    expect(rollUpAt(portfolio, "2026-01-01").operatingCents).toBe(rollUp(portfolio).operatingCents)
  })

  it("writes a snapshot that carries the roll-up's own figures", () => {
    const result = rollUp(basePortfolio({ marks }), { ownershipFor: () => 8_000 })
    const snapshot = snapshotOf(result, "2026-09-30", "2026-09-30T21:00:00Z", "manual")
    expect(snapshot.navCents).toBe(result.navCents)
    expect(snapshot.assetsCents).toBe(result.assetsCents)
    expect(snapshot.lines.operating).toBe(result.operatingCents)
    expect(Object.keys(snapshot.lines)).toHaveLength(result.lines.length)
  })
})

describe("timeframes", () => {
  const points: NavSnapshot[] = Array.from({ length: 400 }, (_, index) => {
    const date = new Date(Date.UTC(2024, 0, 1) + index * 86_400_000).toISOString().slice(0, 10)
    return {
      date,
      at: `${date}T21:00:00Z`,
      navCents: 100_000_00 + index * 100_00,
      assetsCents: 0,
      debtCents: 0,
      cashCents: 0,
      liquidCents: 0,
      source: "test",
      lines: {},
    }
  })

  it("slices every timeframe the bar offers", () => {
    const asOf = points[points.length - 1].date
    for (const timeframe of TIMEFRAMES) {
      const window = sliceTimeframe(points, timeframe, asOf)
      expect(window.length).toBeGreaterThan(0)
      expect(window[window.length - 1].date).toBe(asOf)
    }
  })

  it("takes one day for 1D, a week for 1W, and everything for ALL", () => {
    const asOf = points[points.length - 1].date
    // 1D is the prior close and today, which is what a day change needs to exist.
    expect(sliceTimeframe(points, "1D", asOf).length).toBe(2)
    expect(sliceTimeframe(points, "1W", asOf).length).toBe(8)
    expect(sliceTimeframe(points, "ALL", asOf).length).toBe(points.length)
  })

  it("reads 1D as the change since the prior mark, even when marks are monthly", () => {
    // A snapshot series is often monthly, so a literal one-day window would be empty.
    // 1D takes the last two marks, and the desk prints their dates so the gap is visible.
    const monthly = points.filter((point) => point.date.endsWith("-01")).slice(-4)
    const window = sliceTimeframe(monthly, "1D", monthly[monthly.length - 1].date)
    expect(window).toHaveLength(2)
    expect(window[1].date).toBe(monthly[monthly.length - 1].date)
    expect(window[0].date).toBe(monthly[monthly.length - 2].date)
    expect(periodReturn(window)).not.toBeNull()
  })

  it("starts YTD at the January of the as-of year", () => {
    const asOf = "2025-03-15"
    const window = sliceTimeframe(points, "YTD", asOf)
    expect(window[0].date.startsWith("2025-01")).toBe(true)
  })

  it("never returns a point after the as-of date", () => {
    const asOf = "2024-06-01"
    const window = sliceTimeframe(points, "ALL", asOf)
    expect(window.every((point) => point.date <= asOf)).toBe(true)
  })

  it("keeps the single newest point when the window holds nothing", () => {
    const sparse = [points[0], points[points.length - 1]]
    const window = sliceTimeframe(sparse, "1M", points[points.length - 1].date)
    expect(window).toHaveLength(1)
    expect(window[0].date).toBe(points[points.length - 1].date)
  })

  it("measures a return from the window's own ends", () => {
    const window = sliceTimeframe(points, "1M", points[points.length - 1].date)
    const value = periodReturn(window)
    expect(value).not.toBeNull()
    expect(value as number).toBeGreaterThan(0)
  })

  it("reports a return for every trailing timeframe the desk prints", () => {
    const asOf = points[points.length - 1].date
    const rows = trailingReturns(points, asOf)
    expect(rows.map((row) => row.timeframe)).toEqual(TIMEFRAMES)
    for (const row of rows) {
      expect(row.to).toBe(asOf)
      expect(row.from).not.toBeNull()
    }
  })

  it("claims no return when there is only one point to measure from", () => {
    expect(periodReturn([points[0]])).toBeNull()
    expect(periodReturn([])).toBeNull()
  })
})
