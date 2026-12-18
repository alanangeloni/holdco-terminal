/**
 * Sankey layout.
 *
 * The flow diagram is arithmetic before it is SVG: every node needs a height, a
 * column, and a vertical offset, and every ribbon needs the two edges it leaves
 * from and arrives at. Doing that here, as pure functions, means the layout can be
 * tested without a DOM and the component only has to draw what it is handed.
 *
 * The rules the layout keeps:
 *
 * - A node is as tall as the larger of what flows into it and what flows out of it,
 *   so a column that adds a category still fits inside the diagram.
 * - Every column is scaled by the same factor, so a ribbon's thickness means the
 *   same amount wherever it appears. A per-column scale would make a small flow in
 *   one column look as heavy as a large one in another, which is the one thing a
 *   flow diagram must never do.
 * - Ribbons stack in the order their links were given, so the drawing is stable
 *   across renders and a hovered ribbon does not move.
 */

export interface SankeyNode {
  id: string
  label: string
  /** Zero-based column, left to right. */
  column: number
  /** An optional colour override; the component sanitises it against the palette. */
  color?: string
  /**
   * The figure the node's label prints, when it differs from the flow through it.
   *
   * A "net movement" node carries the whole opening balance through it, but the
   * number a reader wants there is the change — so a node may state its own amount
   * without changing the height the ribbons need. `null` falls back to the flow.
   */
  amount?: number
}

export interface SankeyLink {
  source: string
  target: string
  value: number
  /** An optional label, e.g. the account the flow came from. */
  label?: string
}

export interface SankeyLayoutOptions {
  width: number
  height: number
  /** The node bar's width in pixels. */
  nodeWidth?: number
  /** Vertical space between two nodes in the same column. */
  nodePadding?: number
  /** Space above and below the tallest column. */
  padding?: number
  /**
   * The smallest height a node may be drawn at, in pixels.
   *
   * A bridge whose opening balance dwarfs its activities would otherwise draw the
   * activities as hairlines too thin to carry a label. The node is floored here; the
   * ribbon that leaves it stays exactly proportional to its value, so thickness
   * still means amount even where the bar had to be propped open to be readable.
   */
  minNodeHeight?: number
}

export interface PlacedNode extends SankeyNode {
  x: number
  y: number
  width: number
  height: number
  /** The amount that flows through the node: the larger of in and out. */
  value: number
}

export interface PlacedLink extends SankeyLink {
  /** The ribbon's thickness in pixels. */
  thickness: number
  /** The y of the ribbon's top edge where it leaves the source. */
  sourceY: number
  /** The y of the ribbon's top edge where it arrives at the target. */
  targetY: number
  sourceX: number
  targetX: number
}

export interface SankeyLayout {
  nodes: PlacedNode[]
  links: PlacedLink[]
  columns: number
  /** The scale factor, in pixels per unit of value. Zero when there is nothing to draw. */
  scale: number
}

/**
 * Lay out a flow diagram.
 *
 * A link whose endpoints are missing, or which carries no positive value, is
 * dropped rather than drawn: a ribbon to nowhere is worse than a missing one. The
 * scale is the tightest of every column's demand, so nothing overflows the height
 * the caller asked for.
 */
export function sankeyLayout(
  nodes: SankeyNode[],
  links: SankeyLink[],
  options: SankeyLayoutOptions,
): SankeyLayout {
  const { width, height } = options
  const nodeWidth = options.nodeWidth ?? 11
  const nodePadding = options.nodePadding ?? 10
  const padding = options.padding ?? 8
  const minNodeHeight = options.minNodeHeight ?? 0

  const byId = new Map(nodes.map((node) => [node.id, node]))
  const columns = nodes.length ? Math.max(...nodes.map((node) => node.column)) + 1 : 0
  const usable = Math.max(0, height - padding * 2)

  const clean = links.filter((link) => {
    if (!byId.has(link.source) || !byId.has(link.target)) return false
    if (!Number.isFinite(link.value) || link.value <= 0) return false
    return link.source !== link.target
  })

  const inflow = new Map<string, number>()
  const outflow = new Map<string, number>()
  for (const link of clean) {
    outflow.set(link.source, (outflow.get(link.source) ?? 0) + link.value)
    inflow.set(link.target, (inflow.get(link.target) ?? 0) + link.value)
  }

  const valueOf = (id: string) => Math.max(inflow.get(id) ?? 0, outflow.get(id) ?? 0)

  /**
   * The scale: the tightest that keeps every column inside the box.
   *
   * Node heights are floored at `minNodeHeight` so a small activity stays legible,
   * and that floor changes how much room a column needs — so the fit is measured
   * with the floor applied rather than from raw values, and the scale is solved in a
   * few passes until it stops shrinking.
   */
  const columnOf = new Map<number, SankeyNode[]>()
  for (const node of nodes) {
    const list = columnOf.get(node.column) ?? []
    list.push(node)
    columnOf.set(node.column, list)
  }

  const fits = (candidate: number) => {
    for (const list of columnOf.values()) {
      const heights = list.map((node) => Math.max(minNodeHeight, valueOf(node.id) * candidate))
      const total = heights.reduce((sum, value) => sum + value, 0)
      const gaps = Math.max(0, list.length - 1) * nodePadding
      if (total + gaps > usable + 0.001) return false
    }
    return true
  }

  let scale = Number.POSITIVE_INFINITY
  for (const [, list] of columnOf) {
    const total = list.reduce((sum, node) => sum + valueOf(node.id), 0)
    if (total > 0) {
      const gaps = Math.max(0, list.length - 1) * nodePadding
      scale = Math.min(scale, Math.max(0, usable - gaps) / total)
    }
  }
  if (!Number.isFinite(scale) || scale <= 0) scale = 0
  // Shrink until the pixel floor is satisfied too. Ten passes is far more than the
  // monotone sequence needs; the guard is there so a pathological input terminates.
  for (let pass = 0; pass < 10 && scale > 0 && !fits(scale); pass += 1) scale *= 0.92
  if (!fits(scale)) scale = 0

  const span = Math.max(1, columns - 1)
  const xOf = (column: number) => (columns <= 1 ? 0 : (column / span) * (width - nodeWidth))

  const placed: PlacedNode[] = []
  for (let column = 0; column < columns; column += 1) {
    const inColumn = columnOf.get(column) ?? []
    const heights = inColumn.map((node) => Math.max(minNodeHeight, valueOf(node.id) * scale))
    const totalHeight = heights.reduce((sum, value) => sum + value, 0)
    const gaps = Math.max(0, inColumn.length - 1) * nodePadding
    // Centre each column inside the usable band, so a short column sits level with
    // a tall one rather than hugging the top edge.
    let cursor = padding + Math.max(0, (usable - totalHeight - gaps) / 2)
    inColumn.forEach((node, index) => {
      const height = heights[index]
      placed.push({
        ...node,
        x: xOf(column),
        y: cursor,
        width: nodeWidth,
        height,
        value: valueOf(node.id),
      })
      cursor += height + nodePadding
    })
  }

  const placedById = new Map(placed.map((node) => [node.id, node]))
  const sourceCursor = new Map<string, number>()
  const targetCursor = new Map<string, number>()

  const placedLinks: PlacedLink[] = []
  for (const link of clean) {
    const source = placedById.get(link.source)
    const target = placedById.get(link.target)
    if (!source || !target) continue
    const thickness = link.value * scale
    const sourceY = (sourceCursor.get(source.id) ?? source.y) + thickness / 2
    const targetY = (targetCursor.get(target.id) ?? target.y) + thickness / 2
    sourceCursor.set(source.id, sourceY + thickness / 2)
    targetCursor.set(target.id, targetY + thickness / 2)
    placedLinks.push({
      ...link,
      thickness,
      sourceY,
      targetY,
      sourceX: source.x + source.width,
      targetX: target.x,
    })
  }

  return { nodes: placed, links: placedLinks, columns, scale }
}

/**
 * A ribbon as an SVG path: two horizontal edges joined by cubic Béziers.
 *
 * The control points sit at the horizontal midpoint of the gap, which is what gives
 * a flow diagram its S-curve. A steeper curve reads as a longer journey, so the
 * midpoint is the right place for the handles rather than the edges.
 */
export function ribbonPath(link: Pick<PlacedLink, "sourceX" | "targetX" | "sourceY" | "targetY" | "thickness">) {
  const { sourceX, targetX, sourceY, targetY, thickness } = link
  const half = thickness / 2
  const mid = (sourceX + targetX) / 2
  const top = sourceY - half
  const bottom = sourceY + half
  const targetTop = targetY - half
  const targetBottom = targetY + half
  return [
    `M${sourceX.toFixed(2)} ${top.toFixed(2)}`,
    `C${mid.toFixed(2)} ${top.toFixed(2)} ${mid.toFixed(2)} ${targetTop.toFixed(2)} ${targetX.toFixed(2)} ${targetTop.toFixed(2)}`,
    `L${targetX.toFixed(2)} ${targetBottom.toFixed(2)}`,
    `C${mid.toFixed(2)} ${targetBottom.toFixed(2)} ${mid.toFixed(2)} ${bottom.toFixed(2)} ${sourceX.toFixed(2)} ${bottom.toFixed(2)}`,
    "Z",
  ].join(" ")
}

/**
 * Everything connected to a node or a ribbon, for the hover highlight.
 *
 * Hovering a node lights the ribbons that touch it and dims the rest; hovering a
 * ribbon lights its two endpoints and the ribbons that share them. The returned set
 * is what stays at full opacity — the component dims everything outside it.
 */
export function sankeyHighlight(layout: SankeyLayout, focus: { nodeId?: string; linkIndex?: number } | null) {
  if (!focus) return null
  const nodes = new Set<string>()
  const links = new Set<number>()
  if (focus.linkIndex !== undefined) {
    const link = layout.links[focus.linkIndex]
    if (!link) return null
    links.add(focus.linkIndex)
    nodes.add(link.source)
    nodes.add(link.target)
    layout.links.forEach((candidate, index) => {
      if (candidate.source === link.source || candidate.target === link.target || candidate.source === link.target || candidate.target === link.source) {
        links.add(index)
        nodes.add(candidate.source)
        nodes.add(candidate.target)
      }
    })
    return { nodes, links }
  }
  if (focus.nodeId) {
    nodes.add(focus.nodeId)
    layout.links.forEach((link, index) => {
      if (link.source === focus.nodeId || link.target === focus.nodeId) {
        links.add(index)
        nodes.add(link.source)
        nodes.add(link.target)
      }
    })
    return { nodes, links }
  }
  return null
}

/** The total that flows through a column, for the column's caption. */
export function sankeyColumnTotal(layout: SankeyLayout, column: number) {
  return layout.nodes.filter((node) => node.column === column).reduce((sum, node) => sum + node.value, 0)
}
