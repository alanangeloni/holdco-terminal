import { describe, expect, it } from "vitest"
import { allocationOptions, allocationTotals, convictionFor, decisionFor, optionFor, paybackSentence } from "./alloc"
import { ownerEarnings } from "./additions"
import { seed } from "./seed"
import { statementAt } from "./metrics"

/**
 * The cockpit only ever divides figures the book already holds. These tests pin
 * that down so a future edit cannot quietly introduce a made-up number.
 */
describe("allocation cockpit", () => {
  const book = seed()

  it("builds one option per open ask, and never invents a figure", () => {
    const options = allocationOptions(book)
    expect(options.map((option) => option.ask.id).sort()).toEqual(["ask_atlas_push", "ask_northglass_squad", "ask_vesper_bridge"])

    const vesper = options.find((option) => option.ask.id === "ask_vesper_bridge")!
    const statement = statementAt(book.statements, "c_vesper", book.asOf)!
    expect(vesper.monthlyOwnerEarnings).toBe(ownerEarnings(statement))
    expect(vesper.annualOwnerEarnings).toBe(ownerEarnings(statement) * 12)
    expect(vesper.ask.cashAmount).toBe(75000)
  })

  it("derives payback and yield only from the real ask amount", () => {
    const vesper = optionFor(book, book.asks.find((ask) => ask.id === "ask_vesper_bridge")!)
    if (vesper.monthlyOwnerEarnings !== null && vesper.monthlyOwnerEarnings > 0) {
      expect(vesper.paybackMonths).toBeCloseTo(75000 / vesper.monthlyOwnerEarnings)
      expect(vesper.yieldOnDollar).toBeCloseTo((vesper.monthlyOwnerEarnings * 12) / 75000)
    } else {
      expect(vesper.paybackMonths).toBeNull()
    }
  })

  it("leaves an attention ask with no cash yield at all", () => {
    const atlas = optionFor(book, book.asks.find((ask) => ask.id === "ask_atlas_push")!)
    expect(atlas.ask.kind).toBe("attention")
    expect(atlas.yieldOnDollar).toBeNull()
    expect(atlas.paybackMonths).toBeNull()
    expect(paybackSentence(atlas, (value) => String(value))).toBe("Attention only. No cash leaves the door.")
  })

  it("ranks by conviction and reads dry powder against the open cash asks", () => {
    const options = allocationOptions(book)
    const scores = options.map((option) => option.conviction)
    expect([...scores].sort((a, b) => b - a)).toEqual(scores)
    const totals = allocationTotals(book, options)
    expect(totals.options).toBe(3)
    expect(totals.cashAsks).toBe(1)
    expect(totals.attentionAsks).toBe(2)
    expect(totals.requested).toBe(75000)
    expect(totals.deployable).toBe(250000)
    expect(totals.coverage).toBeCloseTo(75000 / 250000)
  })

  it("scores conviction inside its bounds", () => {
    const low = convictionFor({ confidence: "low", recommendation: "dont", clearsHurdle: false, amount: 999, deployable: 1, stealsFocus: true })
    const high = convictionFor({ confidence: "high", recommendation: "do", clearsHurdle: true, amount: 10, deployable: 100, stealsFocus: false })
    expect(low).toBe(0)
    expect(high).toBe(100)
    expect(high).toBeGreaterThan(low)
  })

  it("maps kill, park, and double-down onto the existing capital record", () => {
    expect(decisionFor("kill")).toEqual({ recommendation: "dont", status: "decided" })
    expect(decisionFor("park")).toEqual({ recommendation: "park", status: "parked" })
    expect(decisionFor("double")).toEqual({ recommendation: "do", status: "decided" })
  })

  it("survives a book with no open asks and no dry powder", () => {
    const empty = { ...book, asks: book.asks.map((ask) => ({ ...ask, status: "decided" as const })), capital: { ...book.capital, deployableCash: 0 } }
    expect(allocationOptions(empty)).toEqual([])
    const totals = allocationTotals(empty, [])
    expect(totals.coverage).toBeNull()
    expect(totals.requested).toBe(0)
  })
})
