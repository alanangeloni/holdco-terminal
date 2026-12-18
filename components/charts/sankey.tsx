"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import { safeCategorical } from "@/lib/chart-colors"
import { formatValueFull, type ValueKind } from "@/lib/chart-model"
import { ribbonPath, sankeyHighlight, sankeyLayout, type SankeyLink, type SankeyNode } from "@/lib/sankey"
import { PALETTE } from "./theme"

/**
 * The four-column flow diagram.
 *
 * Pure SVG, measured with a `ResizeObserver`, and deliberately not built on the
 * charting library: a Sankey is nodes and ribbons, and the library's version of it
 * brings a layout engine and a bundle for something this component draws in sixty
 * lines.
 *
 * The resting state is quiet — ribbons at about a fifth opacity — because a flow
 * diagram at full strength is a wall of colour. Hovering a node or a ribbon is what
 * makes it legible: the connected flows come up to about a half, everything else
 * falls away, and a dark tooltip names the amount.
 */

export interface TermSankeyProps {
  nodes: SankeyNode[]
  links: SankeyLink[]
  height?: number
  kind?: ValueKind
  currency?: string
  /** The caption under each column, e.g. `Sources`, `Uses`. */
  columnLabels?: string[]
  /** A click on a node. */
  onSelect?: (node: SankeyNode) => void
  className?: string
  emptyLabel?: string
  /** The resting ribbon opacity. */
  restingOpacity?: number
}

const HIGHLIGHT = 0.5
const DIM = 0.06

interface Hover {
  nodeId?: string
  linkIndex?: number
  x: number
  y: number
  title: string
  body: string
}

export function TermSankey({
  nodes,
  links,
  height = 260,
  kind = "money",
  currency = "USD",
  columnLabels,
  onSelect,
  className,
  emptyLabel = "No flows to draw in this window.",
  restingOpacity = 0.22,
}: TermSankeyProps) {
  const wrap = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(640)
  const [hover, setHover] = useState<Hover | null>(null)

  useEffect(() => {
    const element = wrap.current
    if (!element || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width
      if (next && Math.abs(next - width) > 8) setWidth(next)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [width])

  const layout = useMemo(
    () => sankeyLayout(nodes, links, { width, height, nodeWidth: 11, nodePadding: 9, padding: 6, minNodeHeight: 9 }),
    [nodes, links, width, height],
  )
  const focus = useMemo(() => (hover ? sankeyHighlight(layout, { nodeId: hover.nodeId, linkIndex: hover.linkIndex }) : null), [hover, layout])

  const nodeColour = useMemo(() => {
    const map = new Map<string, string>()
    nodes.forEach((node, index) => {
      const override = node.color && safeCategorical([node.color], 0) === node.color ? node.color : null
      map.set(node.id, override ?? safeCategorical(PALETTE, index))
    })
    return map
  }, [nodes])

  if (!layout.nodes.length) {
    return (
      <div className={cn("grid place-items-center px-2 py-6 text-center", className)} style={{ height }}>
        <p className="text-xs text-muted-foreground">{emptyLabel}</p>
      </div>
    )
  }

  const ribbonState = (index: number) => {
    if (!focus) return restingOpacity
    return focus.links.has(index) ? HIGHLIGHT : DIM
  }
  const nodeState = (id: string) => {
    if (!focus) return 1
    return focus.nodes.has(id) ? 1 : 0.22
  }

  return (
    <div ref={wrap} className={cn("relative w-full", className)} style={{ height }}>
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${Math.max(1, Math.round(width))} ${height}`}
        role="img"
        aria-label={`Flow diagram across ${layout.columns} columns and ${layout.nodes.length} nodes`}
        onMouseLeave={() => setHover(null)}
      >
        {layout.links.map((link, index) => {
          const source = layout.nodes.find((node) => node.id === link.source)
          const target = layout.nodes.find((node) => node.id === link.target)
          const colour = nodeColour.get(link.source) ?? PALETTE[0]
          return (
            <path
              key={`${link.source}-${link.target}-${index}`}
              d={ribbonPath(link)}
              fill={colour}
              fillOpacity={ribbonState(index)}
              style={{ transition: "fill-opacity 160ms ease-out", cursor: "pointer" }}
              onMouseMove={(event) => {
                const box = wrap.current?.getBoundingClientRect()
                setHover({
                  linkIndex: index,
                  x: box ? event.clientX - box.left : 0,
                  y: box ? event.clientY - box.top : 0,
                  title: `${source?.label ?? link.source} → ${target?.label ?? link.target}`,
                  body: formatValueFull(link.value, kind, currency),
                })
              }}
              aria-label={`${source?.label ?? link.source} to ${target?.label ?? link.target}: ${formatValueFull(link.value, kind, currency)}`}
            />
          )
        })}

        {layout.nodes.map((node) => {
          const colour = nodeColour.get(node.id) ?? PALETTE[0]
          const labelRight = node.column === layout.columns - 1
          const mid = node.y + Math.max(6, node.height / 2)
          // A node may state its own figure — a net-movement node prints the change,
          // not the balance flowing through it.
          const amount = node.amount ?? node.value
          return (
            <g
              key={node.id}
              style={{ transition: "opacity 160ms ease-out", opacity: nodeState(node.id), cursor: onSelect ? "pointer" : undefined }}
              onMouseMove={(event) => {
                const box = wrap.current?.getBoundingClientRect()
                setHover({
                  nodeId: node.id,
                  x: box ? event.clientX - box.left : 0,
                  y: box ? event.clientY - box.top : 0,
                  title: node.label,
                  body: formatValueFull(amount, kind, currency),
                })
              }}
              onClick={onSelect ? () => onSelect(node) : undefined}
              tabIndex={onSelect ? 0 : undefined}
              role={onSelect ? "button" : undefined}
              aria-label={`${node.label}: ${formatValueFull(amount, kind, currency)}`}
            >
              <rect x={node.x} y={node.y} width={node.width} height={Math.max(1, node.height)} fill={colour} rx={1} />
              <text
                x={labelRight ? node.x - 5 : node.x + node.width + 5}
                y={mid}
                textAnchor={labelRight ? "end" : "start"}
                dominantBaseline="middle"
                style={{ fill: "var(--foreground)", fontFamily: "var(--app-font-mono)", fontSize: 9.5, letterSpacing: "0.04em", pointerEvents: "none" }}
              >
                {node.label}
              </text>
              <text
                x={labelRight ? node.x - 5 : node.x + node.width + 5}
                y={mid + 10}
                textAnchor={labelRight ? "end" : "start"}
                dominantBaseline="middle"
                style={{ fill: "var(--muted-foreground)", fontFamily: "var(--app-font-mono)", fontSize: 8.5, pointerEvents: "none" }}
              >
                {formatValueFull(amount, kind, currency)}
              </text>
            </g>
          )
        })}
      </svg>

      {columnLabels?.length ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-0">
          {columnLabels.slice(0, layout.columns).map((label, index) => (
            <span
              key={`${label}-${index}`}
              className="absolute font-mono text-[8.5px] tracking-[0.18em] whitespace-nowrap text-muted-foreground/70 uppercase"
              style={{
                left: `${(index / Math.max(1, layout.columns - 1)) * 100}%`,
                transform: index === 0 ? undefined : index === layout.columns - 1 ? "translateX(-100%)" : "translateX(-50%)",
              }}
            >
              {label}
            </span>
          ))}
        </div>
      ) : null}

      {hover ? (
        <div
          className="pointer-events-none absolute z-10 max-w-[220px] border border-amber/40 bg-popover px-2 py-1 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.85)]"
          style={{ left: Math.min(hover.x + 10, Math.max(0, width - 170)), top: Math.max(0, hover.y - 12) }}
        >
          <div className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">{hover.title}</div>
          <div className="font-mono text-[11px] tabular-nums">{hover.body}</div>
        </div>
      ) : null}
    </div>
  )
}
