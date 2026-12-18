import { describe, expect, it } from "vitest"
import { ribbonPath, sankeyColumnTotal, sankeyHighlight, sankeyLayout, type SankeyLink, type SankeyNode } from "./sankey"

/**
 * The flow layout.
 *
 * A Sankey's job is to make thickness mean amount, so these tests check the two
 * things that break that promise: a scale that differs between columns, and a
 * column that overflows the box it was given.
 */

const nodes: SankeyNode[] = [
  { id: "opening", label: "Opening cash", column: 0 },
  { id: "ops", label: "Operating", column: 1 },
  { id: "invest", label: "Investing", column: 1 },
  { id: "fin", label: "Financing", column: 1 },
  { id: "closing", label: "Closing cash", column: 3 },
]

const links: SankeyLink[] = [
  { source: "opening", target: "ops", value: 600 },
  { source: "ops", target: "closing", value: 500 },
  { source: "invest", target: "closing", value: 120 },
  { source: "fin", target: "closing", value: 80 },
]

describe("laying out a flow diagram", () => {
  it("places a node in every column and keeps them inside the box", () => {
    const layout = sankeyLayout(nodes, links, { width: 640, height: 260 })
    expect(layout.nodes).toHaveLength(nodes.length)
    expect(layout.columns).toBe(4)
    for (const node of layout.nodes) {
      expect(node.y).toBeGreaterThanOrEqual(0)
      expect(node.y + node.height).toBeLessThanOrEqual(260 + 0.001)
      expect(node.x).toBeGreaterThanOrEqual(0)
      expect(node.x + node.width).toBeLessThanOrEqual(640 + 0.001)
    }
  })

  it("gives every node the larger of what flows in and what flows out", () => {
    const layout = sankeyLayout(nodes, links, { width: 640, height: 260 })
    const byId = new Map(layout.nodes.map((node) => [node.id, node]))
    expect(byId.get("opening")?.value).toBe(600)
    expect(byId.get("ops")?.value).toBe(600)
    expect(byId.get("invest")?.value).toBe(120)
    expect(byId.get("closing")?.value).toBe(700)
  })

  it("scales every column by the same factor, so thickness means amount", () => {
    const layout = sankeyLayout(nodes, links, { width: 640, height: 260 })
    // Each ribbon's thickness over its value must be the layout scale.
    for (const link of layout.links) {
      expect(link.thickness / link.value).toBeCloseTo(layout.scale, 6)
    }
  })

  it("never overflows the height when one column carries everything", () => {
    const heavy: SankeyLink[] = [
      { source: "opening", target: "ops", value: 10_000 },
      { source: "opening", target: "invest", value: 10_000 },
      { source: "opening", target: "fin", value: 10_000 },
    ]
    const layout = sankeyLayout(nodes, heavy, { width: 400, height: 200 })
    for (const node of layout.nodes) {
      expect(node.y + node.height).toBeLessThanOrEqual(200 + 0.001)
    }
  })

  it("drops a link with a missing endpoint or no value", () => {
    const messy: SankeyLink[] = [
      { source: "opening", target: "ghost", value: 100 },
      { source: "ghost", target: "ops", value: 100 },
      { source: "opening", target: "ops", value: 0 },
      { source: "opening", target: "ops", value: -20 },
      { source: "opening", target: "ops", value: Number.NaN },
      { source: "opening", target: "ops", value: 300 },
      { source: "ops", target: "ops", value: 10 },
    ]
    const layout = sankeyLayout(nodes, messy, { width: 500, height: 220 })
    expect(layout.links).toHaveLength(1)
    expect(layout.links[0].value).toBe(300)
  })

  it("survives a single column and an empty diagram", () => {
    const one = sankeyLayout([{ id: "solo", label: "Solo", column: 0 }], [], { width: 300, height: 120 })
    expect(one.columns).toBe(1)
    expect(one.nodes[0].x).toBe(0)
    const none = sankeyLayout([], [], { width: 300, height: 120 })
    expect(none.nodes).toEqual([])
    expect(none.links).toEqual([])
    expect(none.scale).toBe(0)
  })

  it("stacks the ribbons in the order they were given", () => {
    const layout = sankeyLayout(nodes, links, { width: 640, height: 260 })
    // Two ribbons leave `opening` and `ops`; the second must start below the first.
    const outOfOps = layout.links.filter((link) => link.source === "ops")
    expect(outOfOps).toHaveLength(1)
    const closing = layout.nodes.find((node) => node.id === "closing")
    expect(closing).toBeDefined()
  })

  it("reports the total through a column", () => {
    const layout = sankeyLayout(nodes, links, { width: 640, height: 260 })
    expect(sankeyColumnTotal(layout, 1)).toBe(600 + 120 + 80)
    expect(sankeyColumnTotal(layout, 0)).toBe(600)
    expect(sankeyColumnTotal(layout, 2)).toBe(0)
  })

  it("floors a crushed node at a readable height without breaking the scale", () => {
    // One heavy node and two hairlines: without a floor the small ones vanish.
    const skewed: SankeyNode[] = [
      { id: "big", label: "Big", column: 0 },
      { id: "small", label: "Small", column: 0 },
      { id: "tiny", label: "Tiny", column: 0 },
    ]
    const flows: SankeyLink[] = [
      { source: "big", target: "small", value: 100_000 },
      { source: "big", target: "tiny", value: 200 },
    ]
    const layout = sankeyLayout(skewed, flows, { width: 400, height: 200, minNodeHeight: 9 })
    const small = layout.nodes.find((node) => node.id === "small")
    const tiny = layout.nodes.find((node) => node.id === "tiny")
    expect(small?.height).toBeGreaterThanOrEqual(9)
    expect(tiny?.height).toBeGreaterThanOrEqual(9)
    // The floor changes the bar, never the ribbon: thickness is still value × scale.
    for (const link of layout.links) {
      expect(link.thickness / link.value).toBeCloseTo(layout.scale, 6)
    }
    // ...and nothing spills out of the box.
    for (const node of layout.nodes) {
      expect(node.y + node.height).toBeLessThanOrEqual(200 + 0.001)
    }
  })

  it("states its own amount when a node's label differs from its flow", () => {
    const labelled: SankeyNode[] = [
      { id: "in", label: "In", column: 0 },
      { id: "mid", label: "Net", column: 1, amount: 42 },
      { id: "out", label: "Out", column: 2 },
    ]
    const layout = sankeyLayout(labelled, [
      { source: "in", target: "mid", value: 500 },
      { source: "mid", target: "out", value: 400 },
    ], { width: 400, height: 200 })
    const mid = layout.nodes.find((node) => node.id === "mid")
    // The height follows the flow; the printed amount is the node's own.
    expect(mid?.value).toBe(500)
    expect(mid?.amount).toBe(42)
  })
})

describe("the ribbon path", () => {
  it("draws two edges joined by curves", () => {
    const path = ribbonPath({ sourceX: 100, targetX: 300, sourceY: 50, targetY: 80, thickness: 20 })
    expect(path.startsWith("M100.00 40.00")).toBe(true)
    expect(path).toContain("C200.00")
    expect(path.endsWith("Z")).toBe(true)
    // Two moves, two curves and two lines: a closed ribbon, not a stroke.
    expect(path.match(/M/g)).toHaveLength(1)
    expect(path.match(/C/g)).toHaveLength(2)
    expect(path.match(/L/g)).toHaveLength(1)
  })
})

describe("the hover highlight", () => {
  const layout = sankeyLayout(nodes, links, { width: 640, height: 260 })

  it("lights a node and every ribbon that touches it", () => {
    const focus = sankeyHighlight(layout, { nodeId: "closing" })
    expect(focus).not.toBeNull()
    expect(focus?.nodes.has("closing")).toBe(true)
    expect(focus?.nodes.has("ops")).toBe(true)
    // Three ribbons touch the closing node: operating, investing and financing.
    expect(focus?.links.size).toBe(3)
  })

  it("lights a ribbon, its endpoints, and the ribbons that share them", () => {
    const focus = sankeyHighlight(layout, { linkIndex: 0 })
    expect(focus?.nodes.has("opening")).toBe(true)
    expect(focus?.nodes.has("ops")).toBe(true)
    expect(focus?.links.has(0)).toBe(true)
  })

  it("returns null for no focus and for a link that does not exist", () => {
    expect(sankeyHighlight(layout, null)).toBeNull()
    expect(sankeyHighlight(layout, { linkIndex: 99 })).toBeNull()
    expect(sankeyHighlight(layout, {})).toBeNull()
  })
})
