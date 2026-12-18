import { describe, expect, it } from "vitest"
import { DEFAULT_POOL } from "./types"
import { SEED_DEALS, SEED_INCUBATIONS, SEED_LEDGER, SEED_POOL_ID } from "./seed"
import { dealScore, burnReading } from "@/lib/deals/model"

/**
 * The demo seed.
 *
 * The seed is the thing a reviewer reads first, so it is checked like copy: every
 * stage is represented, every figure is positive where a positive figure is the point,
 * and nothing in it names a real company, fund or price. The seed is also the fixture
 * the route tests run against, so a change here is a change to what every screen shows.
 */

describe("the seeded pipeline", () => {
  it("covers every stage on the acquisition board", () => {
    const stages = new Set(SEED_DEALS.map((deal) => deal.stage))
    for (const stage of ["sourced", "screening", "diligence", "loi", "closing", "integrated", "passed"]) {
      expect(stages.has(stage as never), stage).toBe(true)
    }
  })

  it("gives every target a niche, an owner and a price above its EBITDA", () => {
    for (const deal of SEED_DEALS) {
      expect(deal.name.length).toBeGreaterThan(3)
      expect(deal.niche.length).toBeGreaterThan(5)
      expect(deal.owner.length).toBeGreaterThan(3)
      expect(deal.askingPrice).toBeGreaterThan(deal.ebitda)
      expect(deal.arr).toBeGreaterThan(0)
    }
  })

  it("scores every target inside the band and keeps the passed deal at the bottom", () => {
    const scores = SEED_DEALS.map((deal) => ({
      id: deal.id,
      score: dealScore({
        arr: deal.arr,
        ebitda: deal.ebitda,
        churn: deal.churnBps / 10_000,
        askingPrice: deal.askingPrice,
        arrGrowth: deal.arrGrowthBps / 10_000,
        diligence: deal.diligence,
      }),
    }))
    for (const row of scores) {
      expect(row.score).toBeGreaterThanOrEqual(0)
      expect(row.score).toBeLessThanOrEqual(100)
    }
    const passed = scores.find((row) => row.id === "dl_parlor")
    const closing = scores.find((row) => row.id === "dl_slate")
    expect(passed).toBeDefined()
    expect(closing).toBeDefined()
    expect(passed!.score).toBeLessThan(closing!.score)
  })

  it("keeps a structure that adds up on every target", () => {
    for (const deal of SEED_DEALS) {
      expect(deal.sellerFinancingBps + deal.debtBps).toBeLessThanOrEqual(10_000)
      expect(deal.exitMultipleBps).toBeGreaterThan(0)
      expect(deal.holdYears).toBeGreaterThanOrEqual(1)
    }
  })

  it("covers every stage in the incubation lab", () => {
    const stages = new Set(SEED_INCUBATIONS.map((row) => row.stage))
    for (const stage of ["concept", "validation", "mvp", "first10k", "spinout", "sunset"]) {
      expect(stages.has(stage as never), stage).toBe(true)
    }
  })

  it("gives every thesis a cap, a lead and a kill criterion", () => {
    for (const row of SEED_INCUBATIONS) {
      expect(row.capitalCap).toBeGreaterThan(0)
      expect(row.lead.length).toBeGreaterThan(3)
      expect(row.killCriteria.length).toBeGreaterThan(10)
      expect(row.spent).toBeLessThanOrEqual(row.capitalCap)
    }
  })

  it("shows the burn gauge in more than one tone, so a reviewer sees it work", () => {
    const tones = new Set(SEED_INCUBATIONS.map((row) => burnReading(row.spent, row.capitalCap).tone))
    expect(tones.has("ok")).toBe(true)
    expect(tones.has("watch") || tones.has("critical")).toBe(true)
  })
})

describe("the seeded ledger", () => {
  it("moves money in both directions", () => {
    const directions = new Set(SEED_LEDGER.map((row) => row.direction))
    expect(directions.has("upstream")).toBe(true)
    expect(directions.has("downstream")).toBe(true)
  })

  it("keeps every loan inside its own principal", () => {
    for (const row of SEED_LEDGER) {
      if (row.kind === "loan" || row.kind === "injection") expect(row.balance).toBeLessThanOrEqual(row.principal)
      else expect(row.balance).toBe(0)
    }
  })

  it("dates every entry and leaves one scheduled, so the desk has something pending", () => {
    for (const row of SEED_LEDGER) expect(row.effectiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(SEED_LEDGER.some((row) => row.status === "scheduled")).toBe(true)
  })

  it("charges a rate on every downstream loan", () => {
    for (const row of SEED_LEDGER) {
      if (row.kind === "loan") expect(row.rateBps).toBeGreaterThan(0)
    }
  })
})

describe("the seeded pool", () => {
  it("uses the documented default and a stable id", () => {
    expect(SEED_POOL_ID).toBe("pool")
    expect(DEFAULT_POOL.deployableCash).toBeGreaterThan(0)
    expect(DEFAULT_POOL.targetRoic).toBeGreaterThan(0)
    expect(DEFAULT_POOL.targetIrr).toBeGreaterThan(DEFAULT_POOL.targetRoic)
  })
})
