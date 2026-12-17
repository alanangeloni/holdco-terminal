"use client"

import { useMemo } from "react"
import { cn } from "cn"
import { money } from "@/lib/format"
import { ENTITY_TYPE_SHORT, METHOD_LABEL, type NodeRollup } from "@/lib/hierarchy"
import type { OwnershipEdge } from "@/lib/types"
import { HEALTH_CLASS, HEALTH_LABEL, healthOf, highlightFor, readingFor, TYPE_COLOR, type Basis } from "@/lib/corporate/view"

/**
 * The ownership tree, drawn.
 *
 * A top-down SVG: one row per tier, a card per entity, and a connector per edge
 * labelled with its direct percentage. A parent is centred over its children, which
 * is what makes two sub-holdcos with three subsidiaries each read as two fans
 * rather than as a list of rows.
 *
 * Two rules the drawing keeps, because they are the difference between a diagram
 * and a screenshot of one:
 *
 *  - a click selects a node, and the selection highlights the whole path down from
 *    the apex plus the node's own subtree, so a reader can see what feeds a number
 *    and what a number feeds;
 *  - a connector is labelled, always. An unlabelled edge in an ownership chart is
 *    the one thing a reader will guess wrong.
 *
 * Colour: the entity type is a categorical hue, never red, green or blue; the
 * status dot is the only green/amber/red, and it is a reading rather than a
 * category.
 */

const CARD_W = 150
const CARD_H = 88
const GAP_X = 18
const GAP_Y = 70
const PAD = 14

interface Placed {
  node: NodeRollup
  x: number
  y: number
  /** Centre of the card, which is where a connector lands. */
  cx: number
}

export function StructureTree({
  nodes,
  edges,
  apexId,
  basis,
  selected,
  onSelect,
}: {
  nodes: NodeRollup[]
  edges: OwnershipEdge[]
  apexId: string | null
  basis: Basis
  selected: string | null
  onSelect: (id: string) => void
}) {
  const { placed, width, height, positions } = useMemo(() => layout(nodes, edges, apexId), [nodes, edges, apexId])
  const highlight = useMemo(() => highlightFor(edges, nodes, selected), [edges, nodes, selected])
  const currency = "USD"

  return (
    <div className="overflow-x-auto">
      <svg
        role="img"
        aria-label="Ownership tree from the apex holding company down through each sub-holding company to its subsidiaries"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block"
        style={{ width: "100%", maxWidth: width, height: "auto" }}
      >
        {/* Connectors first, so a card always paints over its own line. */}
        <g>
          {edges.map((edge) => {
            const parent = positions.get(edge.parentId)
            const child = positions.get(edge.childId)
            if (!parent || !child) return null
            const from = { x: parent.cx, y: parent.y + CARD_H }
            const to = { x: child.cx, y: child.y }
            const mid = (from.y + to.y) / 2
            const onPath = highlight.path.has(edge.parentId) && highlight.path.has(edge.childId)
            const inSubtree = highlight.subtree.has(edge.parentId) && highlight.subtree.has(edge.childId)
            const stroke = onPath ? "var(--amber)" : inSubtree ? "color-mix(in srgb, var(--foreground) 34%, transparent)" : "color-mix(in srgb, var(--foreground) 14%, transparent)"
            const label = `${formatPct(edge.ownershipPct)}`
            const labelX = (from.x + to.x) / 2
            return (
              <g key={edge.id} opacity={selected && !onPath && !inSubtree ? 0.45 : 1}>
                <path
                  d={`M ${from.x} ${from.y} L ${from.x} ${mid} L ${to.x} ${mid} L ${to.x} ${to.y}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={onPath ? 1.8 : 1.1}
                  strokeLinejoin="round"
                />
                {/* A tick at the child end, so a reader can tell which card the line lands on. */}
                <circle cx={to.x} cy={to.y} r={2.2} fill={stroke} />
                <g transform={`translate(${labelX} ${mid})`}>
                  <rect x={-20} y={-8} width={40} height={15} fill="var(--card)" stroke={stroke} strokeWidth={0.9} />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    className="fill-foreground font-mono"
                    style={{ fontSize: 9.5, letterSpacing: "0.04em" }}
                  >
                    {label}
                  </text>
                </g>
              </g>
            )
          })}
        </g>

        {placed.map(({ node, x, y }) => {
          const reading = readingFor(node, basis)
          const health = healthOf(node)
          const isSelected = highlight.selected === node.id
          const onPath = highlight.path.has(node.id)
          const inSubtree = highlight.subtree.has(node.id)
          const dim = Boolean(selected) && !onPath && !inSubtree
          const accent = TYPE_COLOR[node.entityType]
          return (
            <g
              key={node.id}
              transform={`translate(${x} ${y})`}
              opacity={dim ? 0.42 : 1}
              className="cursor-pointer"
              onClick={() => onSelect(node.id)}
              role="button"
              tabIndex={0}
              aria-label={`${node.name}, ${node.entityType}, ${node.effectiveKnown ? `${formatPct(node.effectivePct)} effective ownership` : "effective ownership outside the wall"}`}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault()
                  onSelect(node.id)
                }
              }}
            >
              <rect
                width={CARD_W}
                height={CARD_H}
                fill="var(--card)"
                stroke={isSelected ? "var(--amber)" : onPath ? "color-mix(in srgb, var(--amber) 55%, transparent)" : "var(--border)"}
                strokeWidth={isSelected ? 2 : 1}
              />
              {/* The type stripe: a categorical hue, never red, green or blue. */}
              <rect width={3} height={CARD_H} fill={accent} />
              <text x={10} y={15} className="fill-muted-foreground font-mono" style={{ fontSize: 8, letterSpacing: "0.16em" }}>
                {ENTITY_TYPE_SHORT[node.entityType]}
              </text>
              <text x={CARD_W - 10} y={15} textAnchor="end" className="fill-muted-foreground font-mono" style={{ fontSize: 8, letterSpacing: "0.12em" }}>
                {node.code}
              </text>
              <text x={10} y={32} className="fill-foreground" style={{ fontSize: 11.5, fontWeight: 500 }}>
                {trim(node.name, 22)}
              </text>
              <circle cx={12} cy={42} r={2.6} className={HEALTH_CLASS[health]}>
                <title>{HEALTH_LABEL[health]}</title>
              </circle>
              <text x={20} y={45} className="fill-muted-foreground font-mono" style={{ fontSize: 8.5 }}>
                {node.effectiveKnown
                  ? `${node.directPct === null ? "apex" : `${formatPct(node.directPct)} direct`} · ${formatPct(node.effectivePct)} eff`
                  : "group above is outside the wall"}
              </text>
              <line x1={10} y1={54} x2={CARD_W - 10} y2={54} stroke="var(--border)" strokeWidth={0.8} />
              <text x={10} y={66} className="fill-muted-foreground font-mono" style={{ fontSize: 8 }}>
                REV
              </text>
              <text x={CARD_W - 10} y={66} textAnchor="end" className="fill-foreground font-mono tabular-nums" style={{ fontSize: 9.5 }}>
                {compact(reading.revenue, currency)}
              </text>
              <text x={10} y={77} className="fill-muted-foreground font-mono" style={{ fontSize: 8 }}>
                NI
              </text>
              <text
                x={CARD_W - 10}
                y={77}
                textAnchor="end"
                className={cn("font-mono tabular-nums", reading.netIncome < 0 ? "fill-down" : "fill-up")}
                style={{ fontSize: 9.5 }}
              >
                {compact(reading.netIncome, currency)}
              </text>
              <text x={10} y={88} className="fill-muted-foreground font-mono" style={{ fontSize: 8 }}>
                CASH
              </text>
              <text x={CARD_W - 10} y={88} textAnchor="end" className="fill-foreground font-mono tabular-nums" style={{ fontSize: 9.5 }}>
                {compact(reading.cash, currency)}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** A top-down layout: one row per tier, a card per entity, parent centred over children. */
function layout(nodes: NodeRollup[], edges: OwnershipEdge[], apexId: string | null) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const children = new Map<string, string[]>()
  for (const edge of edges) children.set(edge.parentId, [...(children.get(edge.parentId) ?? []), edge.childId])
  const placed: Placed[] = []
  let leafCursor = 0
  let deepest = 0

  const place = (id: string, tier: number): number => {
    deepest = Math.max(deepest, tier)
    const node = byId.get(id)
    if (!node) return 0
    const kids = (children.get(id) ?? []).filter((childId) => byId.has(childId))
    let slot: number
    if (!kids.length) {
      slot = leafCursor
      leafCursor += 1
    } else {
      const slots = kids.map((childId) => place(childId, tier + 1))
      slot = (slots[0] + slots[slots.length - 1]) / 2
    }
    const x = PAD + slot * (CARD_W + GAP_X)
    const y = PAD + tier * (CARD_H + GAP_Y)
    placed.push({ node, x, y, cx: x + CARD_W / 2 })
    return slot
  }

  if (apexId) place(apexId, 0)
  // A node outside the apex's tree is drawn on its own row rather than dropped.
  for (const node of nodes) {
    if (placed.some((row) => row.node.id === node.id)) continue
    const slot = leafCursor
    leafCursor += 1
    placed.push({ node, x: PAD + slot * (CARD_W + GAP_X), y: PAD, cx: PAD + slot * (CARD_W + GAP_X) + CARD_W / 2 })
  }

  const width = Math.max(PAD * 2 + CARD_W, PAD * 2 + Math.max(1, leafCursor) * (CARD_W + GAP_X) - GAP_X)
  const height = PAD * 2 + (deepest + 1) * CARD_H + deepest * GAP_Y
  const positions = new Map(placed.map((row) => [row.node.id, row]))
  return { placed, width, height, positions }
}

function formatPct(value: number) {
  // Whole percentages print as "85%", a fractional one keeps two decimals so 29.75
  // reads as 29.75 and not as 30.
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(2)}%`
}

function compact(value: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number.isFinite(value) ? value : 0)
}

function trim(text: string, max: number) {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}

/** The legend, so a reader does not have to guess what a stripe or a dot means. */
export function TreeLegend({ methodLabel }: { methodLabel?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-2 py-1.5 font-mono text-[9.5px] text-muted-foreground">
      <span className="flex items-center gap-1">
        <span className="size-2" style={{ background: TYPE_COLOR.APEX_HOLDCO }} /> Apex
      </span>
      <span className="flex items-center gap-1">
        <span className="size-2" style={{ background: TYPE_COLOR.SUB_HOLDCO }} /> Sub-HoldCo
      </span>
      <span className="flex items-center gap-1">
        <span className="size-2" style={{ background: TYPE_COLOR.OPERATING_CO }} /> Operating
      </span>
      <span className="flex items-center gap-1">
        <span className="size-2" style={{ background: TYPE_COLOR.SPV }} /> SPV
      </span>
      <span className="flex items-center gap-1">
        <span className={cn("size-1.5 rounded-full", HEALTH_CLASS.up)} /> Profitable
      </span>
      <span className="flex items-center gap-1">
        <span className={cn("size-1.5 rounded-full", HEALTH_CLASS.warn)} /> Watch
      </span>
      <span className="flex items-center gap-1">
        <span className={cn("size-1.5 rounded-full", HEALTH_CLASS.down)} /> Loss
      </span>
      {methodLabel ? <span>Labels on the connectors are direct ownership.</span> : null}
      <span className="ml-auto">{METHOD_LABEL.FULL} &gt; 50% · {METHOD_LABEL.EQUITY_METHOD} 20–50% · {METHOD_LABEL.COST} &lt; 20%</span>
    </div>
  )
}

/** A single node's headline, for the inspector's header. */
export function nodeHeadline(node: NodeRollup) {
  return `${node.name} · ${node.code} · ${money(node.consolidated.revenue)}`
}
