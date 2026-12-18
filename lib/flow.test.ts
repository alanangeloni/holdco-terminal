import { describe, expect, it } from "vitest"
import { allocationSlices, cashBridge, cashBridgeFromStatement, liquidityLadder } from "./flow"

/**
 * The adapters between a statement and a picture.
 *
 * The rule these guard is the one a flow diagram lives or dies by: the picture has
 * to balance. A bridge that silently drops a flow, or draws a ribbon to a node it
 * invented, is worse than no bridge at all.
 */

const statement = {
  openingCash: 1_000_000,
  operatingTotal: 300_000,
  investingTotal: -120_000,
  financingTotal: 40_000,
  closingCash: 1_220_000,
  ties: true,
}

describe("the cash bridge", () => {
  it("opens, moves, and closes in four columns", () => {
    const bridge = cashBridge(statement)
    expect(bridge.nodes.find((node) => node.id === "opening")?.column).toBe(0)
    expect(bridge.nodes.find((node) => node.id === "operating")?.column).toBe(1)
    expect(bridge.nodes.find((node) => node.id === "movement")?.column).toBe(2)
    expect(bridge.nodes.find((node) => node.id === "closing")?.column).toBe(3)
  })

  it("draws only activities that actually moved cash", () => {
    const bridge = cashBridge({ ...statement, investingTotal: 0, financingTotal: 0 })
    const middle = bridge.nodes.filter((node) => node.column === 1).map((node) => node.id)
    expect(middle).toEqual(["operating"])
  })

  it("balances when the closing balance is the opening plus the movements", () => {
    const bridge = cashBridge(statement)
    expect(bridge.balanced).toBe(true)
    expect(bridge.gap).toBe(0)
  })

  it("reports a gap rather than pretending the bridge ties", () => {
    const bridge = cashBridge({ ...statement, closingCash: 1_300_000 })
    expect(bridge.balanced).toBe(false)
    expect(bridge.gap).toBeCloseTo(80_000)
  })

  it("never links a node it did not create", () => {
    const bridge = cashBridge(statement)
    const ids = new Set(bridge.nodes.map((node) => node.id))
    for (const link of bridge.links) {
      expect(ids.has(link.source), link.source).toBe(true)
      expect(ids.has(link.target), link.target).toBe(true)
      expect(link.value).toBeGreaterThan(0)
    }
  })

  it("draws a negative activity as a ribbon leaving the movement node", () => {
    const bridge = cashBridge(statement)
    const investing = bridge.links.filter((link) => link.label === "Investing")
    // Investing is negative, so the ribbon runs movement -> investing.
    expect(investing).toHaveLength(1)
    expect(investing[0].source).toBe("movement")
    expect(investing[0].target).toBe("investing")
    expect(investing[0].value).toBeCloseTo(120_000)
  })

  it("draws a positive activity as a ribbon arriving at the movement node", () => {
    const bridge = cashBridge(statement)
    const operating = bridge.links.filter((link) => link.label === "Operating")
    expect(operating[0].source).toBe("operating")
    expect(operating[0].target).toBe("movement")
    expect(operating[0].value).toBeCloseTo(300_000)
  })

  it("balances the middle column in and out for a tying statement", () => {
    const bridge = cashBridge(statement)
    const inflow = bridge.links.filter((link) => link.target === "movement").reduce((sum, link) => sum + link.value, 0)
    const outflow = bridge.links.filter((link) => link.source === "movement").reduce((sum, link) => sum + link.value, 0)
    // What arrives (opening + positive activities) equals what leaves (negative
    // activities + closing), which is what a flow diagram needs to be readable.
    expect(inflow).toBeCloseTo(outflow, 0)
  })

  it("survives an opening of zero and a closing of zero", () => {
    const empty = cashBridge({ openingCash: 0, operatingTotal: 0, investingTotal: 0, financingTotal: 0, closingCash: 0 })
    expect(empty.nodes.map((node) => node.id)).toContain("closing")
    expect(empty.links).toEqual([])
    expect(empty.balanced).toBe(true)
  })

  it("carries the statement's own tie flag through the adapter", () => {
    expect(cashBridgeFromStatement(statement).balanced).toBe(true)
    expect(cashBridgeFromStatement({ ...statement, closingCash: 9 }).balanced).toBe(false)
  })
})

describe("allocation slices", () => {
  it("keeps positive rows in the order they were given", () => {
    const slices = allocationSlices([
      { label: "Equity", value: 400 },
      { label: "Venture", value: 250 },
    ])
    expect(slices.map((slice) => slice.label)).toEqual(["Equity", "Venture"])
    expect(slices.every((slice) => slice.key.length > 0)).toBe(true)
  })

  it("drops a negative or non-finite row a ring cannot draw", () => {
    const slices = allocationSlices([
      { label: "Equity", value: 400 },
      { label: "Bad", value: -10 },
      { label: "Worse", value: Number.NaN },
      { label: "Zero", value: 0 },
    ])
    expect(slices.map((slice) => slice.label)).toEqual(["Equity"])
  })
})

describe("the liquidity ladder", () => {
  it("orders the buckets by how soon the money can move", () => {
    const rows = liquidityLadder({ available: 500, next: 200, month: 100, quarter: 50, locked: 400 })
    expect(rows.map((row) => row.label.split(" ")[0])).toEqual(["T+0", "T+1", "T+30", "T+90", "Locked"])
  })

  it("drops a bucket with nothing in it", () => {
    const rows = liquidityLadder({ available: 500, next: 0, month: 100, quarter: 0, locked: 400 })
    expect(rows.map((row) => row.label.split(" ")[0])).toEqual(["T+0", "T+30", "Locked"])
  })
})
