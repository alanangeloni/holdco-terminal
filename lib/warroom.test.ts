import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { filterBook } from "./scope"
import { deploymentStatus, rankedUnits, threatBoard, tickerFor, unitsFor } from "./warroom"

/**
 * The situation room reads the book the session was handed, so a company-scoped
 * session is already narrowed by `filterBook`. These tests pin two things: the
 * readings are stable and derived only from the close, and a scoped session never
 * gets holdco-level capital figures through the war room.
 */
describe("war room readings", () => {
  const book = seed()

  it("builds one unit per company with only closed-month figures", () => {
    const units = unitsFor(book)
    expect(units).toHaveLength(book.companies.length)
    for (const unit of units) {
      const statement = book.statements.find((row) => row.companyId === unit.company.id && row.period === book.asOf)
      // Every company in the seed has a statement for the as-of month, and the
      // unit must read it rather than invent a figure.
      expect(statement).toBeDefined()
      expect(unit.revenue).not.toBeNull()
      expect(unit.cash).toBe(statement?.cash ?? null)
    }
  })

  it("ranks the units with the most elevated alerts first", () => {
    const ranked = rankedUnits(unitsFor(book))
    const highs = ranked.map((unit) => unit.highAlerts)
    expect([...highs].sort((a, b) => b - a)).toEqual(highs)
  })

  it("reads deployment pressure off the real ask book", () => {
    const status = deploymentStatus(book)
    expect(status.deployable).toBe(book.capital.deployableCash)
    expect(status.openAsks).toBe(book.asks.filter((ask) => ask.status === "open").length)
    // The priority name is the book's own name for the company, never a guess.
    expect(status.priorityName).toBe(book.companies.find((company) => company.id === book.capital.priorityCompanyId)?.name)
    expect(status.priorityName).toBeTruthy()
  })

  it("never reports a pressure ratio when there is no dry powder", () => {
    const broke = { ...book, capital: { ...book.capital, deployableCash: 0 } }
    expect(deploymentStatus(broke).pressure).toBeNull()
  })

  it("prints the tape from real closes only", () => {
    const items = tickerFor(book, unitsFor(book), "USD")
    expect(items.some((item) => item.label === "CLOSE" && item.text === book.asOf)).toBe(true)
    expect(items.some((item) => item.label === "DRY")).toBe(true)
    expect(items.every((item) => item.text.length > 0)).toBe(true)
  })

  it("raises the same alerts the alert desk raises", () => {
    const threats = threatBoard(book)
    expect(threats.length).toBeGreaterThan(0)
    expect(threats[0].severity).toBe("high")
    expect(threats.every((threat) => threat.href.startsWith("/"))).toBe(true)
  })
})

describe("a company-scoped session on the war room", () => {
  const book = seed()
  const scoped = filterBook(book, ["c_vesper"])

  it("keeps the wall: one company, no holdco capital", () => {
    const units = unitsFor(scoped, undefined, { includeCapital: false })
    expect(units.map((unit) => unit.company.id)).toEqual(["c_vesper"])
    for (const unit of units) {
      expect(unit.openAsks).toBe(0)
      expect(unit.openAskCash).toBe(0)
      expect(unit.flagship).toBe(false)
    }
  })

  it("drops the dry powder and the ask count from the tape", () => {
    const labels = tickerFor(scoped, unitsFor(scoped, undefined, { includeCapital: false }), "USD", false).map((item) => item.label)
    expect(labels).not.toContain("DRY")
    expect(labels).not.toContain("ASKS")
    expect(labels).toContain("UNITS")
  })

  it("still reports the close for the company the session may see", () => {
    const units = unitsFor(scoped, undefined, { includeCapital: false })
    expect(units).toHaveLength(1)
    expect(units[0].revenue).not.toBeNull()
  })
})
