"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { useReducedMotion, useWidth } from "@/components/charts/frame"
import { PALETTE, useChartTheme } from "@/components/charts/theme"
import { formatValue, niceTicks, periodTick } from "@/lib/chart-model"

/**
 * The portfolio desk's own charts.
 *
 * They are built from plain SVG and the design tokens rather than the charting
 * library, for two reasons. First, the portfolio's charts are few and specific — a
 * NAV line with a crosshair, a donut with a click target per slice, a ladder, a
 * Sankey — and each needs an interaction the library does not offer. Second, keeping
 * them here means the parallel pass on `components/charts/*` can move freely: nothing
 * in this folder edits those files, and it only imports `PALETTE`, `ChartFrame` and
 * the theme hook, whose props are stable.
 *
 * Colour rule, unchanged: green for up, red for down, and a categorical series only
 * ever takes a slot from `PALETTE` (amber, violet, teal, pink, slate, lime, orange,
 * white). Nothing here is blue or cyan, and red/green are never used as a category.
 */

/* ------------------------------------------------------------------ */
/* Hero NAV line                                                       */
/* ------------------------------------------------------------------ */

export interface NavPoint {
  date: string
  navCents: number
}

/**
 * The hero NAV chart.
 *
 * A single line, so its colour is the direction of the whole window rather than a
 * category: green when the period closed up, red when it closed down, muted when it
 * is flat. A dashed crosshair follows the pointer and a hollow ring marks the point
 * under it, which is what makes a dense series readable at terminal size.
 */
export function NavHeroChart({
  points,
  height = 260,
  onSelect,
}: {
  points: NavPoint[]
  height?: number
  onSelect?: (point: NavPoint) => void
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const { ref, width } = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)

  const geometry = useMemo(() => {
    if (!points.length) return null
    const padX = 8
    const padTop = 14
    const padBottom = 26
    const innerWidth = Math.max(1, width - padX * 2)
    const innerHeight = Math.max(1, height - padTop - padBottom)
    const values = points.map((point) => point.navCents)
    const low = Math.min(...values)
    const high = Math.max(...values)
    const { domain } = niceTicks(low, high, 4)
    const span = domain[1] - domain[0] || 1
    const x = (index: number) => padX + (points.length <= 1 ? innerWidth / 2 : (index / (points.length - 1)) * innerWidth)
    const y = (value: number) => padTop + innerHeight - ((value - domain[0]) / span) * innerHeight
    const path = points.map((point, index) => `${index === 0 ? "M" : "L"} ${x(index).toFixed(2)} ${y(point.navCents).toFixed(2)}`).join(" ")
    const area = `${path} L ${x(points.length - 1).toFixed(2)} ${(padTop + innerHeight).toFixed(2)} L ${x(0).toFixed(2)} ${(padTop + innerHeight).toFixed(2)} Z`
    return { padX, padTop, padBottom, innerWidth, innerHeight, domain, x, y, path, area, low, high }
  }, [points, width, height])

  const first = points[0]?.navCents ?? 0
  const last = points[points.length - 1]?.navCents ?? 0
  const direction = last === first ? "flat" : last > first ? "up" : "down"
  const stroke = direction === "up" ? theme.up : direction === "down" ? theme.down : theme.muted
  const active = hover === null ? null : points[hover]

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {geometry ? (
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${Math.max(1, width)} ${height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`NAV from ${points[0]?.date ?? ""} to ${points[points.length - 1]?.date ?? ""}`}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            const ratio = Math.max(0, Math.min(1, (event.clientX - box.left - geometry.padX) / geometry.innerWidth))
            setHover(Math.round(ratio * (points.length - 1)))
          }}
          onClick={() => {
            if (active && onSelect) onSelect(active)
          }}
          style={{ cursor: onSelect ? "pointer" : "default" }}
        >
          <defs>
            <linearGradient id="nav-hero-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.22} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0} />
            </linearGradient>
          </defs>

          {geometry.domain.map((tick) => (
            <g key={tick}>
              <line
                x1={geometry.padX}
                x2={geometry.padX + geometry.innerWidth}
                y1={geometry.y(tick)}
                y2={geometry.y(tick)}
                stroke={theme.border}
                strokeDasharray="1 3"
                strokeOpacity={0.6}
              />
              <text
                x={geometry.padX + geometry.innerWidth}
                y={geometry.y(tick) - 3}
                textAnchor="end"
                fill={theme.muted}
                fontFamily={theme.font}
                fontSize={9}
              >
                {formatValue(tick, "money")}
              </text>
            </g>
          ))}

          <path d={geometry.area} fill="url(#nav-hero-fill)" />
          <path
            d={geometry.path}
            fill="none"
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinejoin="round"
            strokeLinecap="round"
            style={reduced ? undefined : { transition: "d 200ms ease-out" }}
          />

          {/* The last point always keeps its marker, so the current mark is visible. */}
          {points.length ? <circle cx={geometry.x(points.length - 1)} cy={geometry.y(last)} r={2.6} fill={stroke} /> : null}

          {hover !== null && active ? (
            <g>
              <line
                x1={geometry.x(hover)}
                x2={geometry.x(hover)}
                y1={geometry.padTop}
                y2={geometry.padTop + geometry.innerHeight}
                stroke={theme.foreground}
                strokeOpacity={0.4}
                strokeDasharray="2 3"
              />
              <circle cx={geometry.x(hover)} cy={geometry.y(active.navCents)} r={5.5} fill={theme.card} stroke={stroke} strokeWidth={1.8} />
            </g>
          ) : null}
        </svg>
      ) : (
        <div className="grid h-full place-items-center font-mono text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
          No snapshots yet
        </div>
      )}

      {active && geometry ? (
        <div
          className="pointer-events-none absolute top-1 z-10 border border-border bg-popover px-1.5 py-1 font-mono text-[9.5px] whitespace-nowrap"
          style={{ left: Math.min(Math.max(0, geometry.x(hover ?? 0) - 40), Math.max(0, width - 120)) }}
        >
          <div className="text-amber">{periodTick(active.date)}</div>
          <div className="tabular-nums">{formatValue(active.navCents, "money")}</div>
        </div>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Sparkline                                                           */
/* ------------------------------------------------------------------ */

/** A tiny inline trend, green or red by direction. No axes, no labels. */
export function InlineSpark({ values, width = 84, height = 20 }: { values: number[]; width?: number; height?: number }) {
  const theme = useChartTheme()
  if (values.length < 2) return <span className="inline-block" style={{ width, height }} />
  const low = Math.min(...values)
  const high = Math.max(...values)
  const span = high - low || 1
  const step = width / (values.length - 1)
  const path = values
    .map((value, index) => `${index === 0 ? "M" : "L"} ${(index * step).toFixed(1)} ${(height - ((value - low) / span) * height).toFixed(1)}`)
    .join(" ")
  const stroke = values[values.length - 1] >= values[0] ? theme.up : theme.down
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="inline-block align-middle">
      <path d={path} fill="none" stroke={stroke} strokeWidth={1.2} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Allocation donut                                                    */
/* ------------------------------------------------------------------ */

export interface DonutSlice {
  id: string
  label: string
  valueCents: number
  weightBps: number
}

/**
 * The allocation donut.
 *
 * A slice is a real button: clicking it opens the sleeve it represents, which is what
 * makes the chart a way into the book rather than a decoration. Colours are taken in
 * `PALETTE` order, so no slice is ever blue and no slice borrows the up/down pair.
 */
export function AllocationDonut({
  slices,
  centerLabel,
  centerValue,
  onSelect,
  size = 148,
}: {
  slices: DonutSlice[]
  centerLabel: string
  centerValue: string
  onSelect?: (id: string) => void
  size?: number
}) {
  const [active, setActive] = useState<string | null>(null)
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.valueCents), 0)
  const radius = size / 2 - 10
  const inner = radius * 0.62
  const center = size / 2
  const arcs = slices
    .filter((slice) => slice.valueCents > 0)
    .map((slice, index) => {
      const fraction = total > 0 ? slice.valueCents / total : 0
      // The start angle is the sum of every earlier fraction, recomputed rather than
      // carried in a mutable accumulator, so a render never mutates a value it read.
      const start = -Math.PI / 2 + slices.filter((row) => row.valueCents > 0).slice(0, index).reduce((sum, row) => sum + row.valueCents / total, 0) * Math.PI * 2
      const end = start + fraction * Math.PI * 2
      const large = end - start > Math.PI ? 1 : 0
      const x1 = center + radius * Math.cos(start)
      const y1 = center + radius * Math.sin(start)
      const x2 = center + radius * Math.cos(end)
      const y2 = center + radius * Math.sin(end)
      const xi1 = center + inner * Math.cos(end)
      const yi1 = center + inner * Math.sin(end)
      const xi2 = center + inner * Math.cos(start)
      const yi2 = center + inner * Math.sin(start)
      const path = `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} L ${xi1} ${yi1} A ${inner} ${inner} 0 ${large} 0 ${xi2} ${yi2} Z`
      return { slice, path, color: PALETTE[index % PALETTE.length], fraction }
    })

  return (
    <div className="flex flex-wrap items-center gap-3">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Allocation by sleeve">
        {arcs.map(({ slice, path, color }) => (
          <path
            key={slice.id}
            d={path}
            fill={color}
            fillOpacity={active === null || active === slice.id ? 0.92 : 0.35}
            stroke="var(--card)"
            strokeWidth={1}
            style={{ cursor: onSelect ? "pointer" : "default", transition: "fill-opacity 140ms ease-out" }}
            onMouseEnter={() => setActive(slice.id)}
            onMouseLeave={() => setActive(null)}
            onClick={() => onSelect?.(slice.id)}
          />
        ))}
        <text x={center} y={center - 5} textAnchor="middle" fill="var(--muted-foreground)" fontFamily="var(--app-font-mono)" fontSize={8} letterSpacing={1.4}>
          {centerLabel}
        </text>
        <text x={center} y={center + 9} textAnchor="middle" fill="var(--foreground)" fontFamily="var(--app-font-mono)" fontSize={13}>
          {centerValue}
        </text>
      </svg>
      <div className="min-w-0 flex-1">
        {slices.map((slice, index) => (
          <button
            key={slice.id}
            type="button"
            onClick={() => onSelect?.(slice.id)}
            onMouseEnter={() => setActive(slice.id)}
            onMouseLeave={() => setActive(null)}
            className={cn(
              "flex w-full items-baseline gap-1.5 py-[1px] text-left transition-opacity",
              active !== null && active !== slice.id ? "opacity-55" : "opacity-100",
            )}
          >
            <span aria-hidden className="inline-block size-2 shrink-0" style={{ background: PALETTE[index % PALETTE.length] }} />
            <span className="min-w-0 flex-1 truncate text-[10.5px] text-muted-foreground">{slice.label}</span>
            <span className="shrink-0 font-mono text-[10px] tabular-nums">{(slice.weightBps / 100).toFixed(1)}%</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Liquidity ladder                                                    */
/* ------------------------------------------------------------------ */

export interface LadderRow {
  id: string
  label: string
  valueCents: number
  weightBps: number
}

/**
 * The liquidity ladder: five buckets on one shared scale.
 *
 * Bars are drawn in the categorical palette by position, never in up/down colours,
 * because a bucket is not a direction. The cover-of-debt reading is printed beside
 * the bars rather than encoded in them.
 */
export function LiquidityLadder({ rows, coverBps }: { rows: LadderRow[]; coverBps: number | null }) {
  const max = Math.max(...rows.map((row) => row.valueCents), 1)
  return (
    <div>
      <div className="flex flex-col gap-1">
        {rows.map((row, index) => (
          <div key={row.id} className="grid grid-cols-[2.4rem_minmax(0,1fr)_auto] items-center gap-2">
            <span className="font-mono text-[10px] tracking-[0.06em] text-muted-foreground">{row.label}</span>
            <span className="relative h-2.5 bg-border/60">
              <span
                className="absolute inset-y-0 left-0"
                style={{ width: `${(row.valueCents / max) * 100}%`, background: PALETTE[index % PALETTE.length] }}
              />
            </span>
            <span className="text-right font-mono text-[10px] tabular-nums">
              {formatValue(row.valueCents, "money")}
              <span className="ml-1 text-muted-foreground">{(row.weightBps / 100).toFixed(0)}%</span>
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-baseline justify-between border-t border-border pt-1.5">
        <span className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Liquid cover of debt</span>
        <span className={cn("font-mono text-[11px] tabular-nums", coverBps === null ? "text-muted-foreground" : coverBps >= 10_000 ? "text-up" : "text-down")}>
          {coverBps === null ? "no debt" : `${(coverBps / 10_000).toFixed(2)}×`}
        </span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Sankey                                                              */
/* ------------------------------------------------------------------ */

export interface SankeyNode {
  id: string
  column: number
  label: string
  valueCents: number
}

export interface SankeyLink {
  from: string
  to: string
  valueCents: number
}

/**
 * A four-column capital allocation flow.
 *
 * Sources (operating cash and income) flow into a single total, then out into the
 * five uses. It is drawn as a stacked band chart rather than a routed Sankey because
 * at this width a routed one is unreadable; the columns and the bands carry the same
 * information, and each band is labelled with its own figure.
 *
 * Every colour is a `PALETTE` slot, so a flow is never mistaken for a gain or a loss.
 */
export function CapitalFlowSankey({ nodes, links }: { nodes: SankeyNode[]; links: SankeyLink[] }) {
  const columns = [...new Set(nodes.map((node) => node.column))].sort((a, b) => a - b)
  const maxColumnValue = Math.max(
    ...columns.map((column) =>
      nodes.filter((node) => node.column === column).reduce((sum, node) => sum + Math.max(0, node.valueCents), 0),
    ),
    1,
  )
  const colorOf = (id: string) => {
    const index = nodes.findIndex((node) => node.id === id)
    return PALETTE[Math.max(0, index) % PALETTE.length]
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {columns.map((column) => {
        const columnNodes = nodes.filter((node) => node.column === column)
        return (
          <div key={column} className="min-w-0">
            {columnNodes.map((node) => {
              const outgoing = links.filter((link) => link.from === node.id)
              const incoming = links.filter((link) => link.to === node.id)
              const heightPercent = Math.max(4, (Math.max(0, node.valueCents) / maxColumnValue) * 100)
              const color = outgoing.length ? colorOf(node.id) : colorOf(incoming[0]?.from ?? node.id)
              return (
                <div key={node.id} className="mb-1.5 min-w-0">
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="truncate text-[10px] text-muted-foreground" title={node.label}>
                      {node.label}
                    </span>
                    <span className="shrink-0 font-mono text-[9.5px] tabular-nums">{formatValue(node.valueCents, "money")}</span>
                  </div>
                  <div className="mt-0.5 h-1.5 w-full bg-border/50">
                    <div style={{ width: `${heightPercent}%`, height: "100%", background: color }} />
                  </div>
                  {outgoing.length ? (
                    <div className="mt-0.5 flex flex-col gap-0.5">
                      {outgoing.map((link) => {
                        const target = nodes.find((row) => row.id === link.to)
                        return (
                          <div key={`${link.from}-${link.to}`} className="flex items-baseline justify-between gap-1 font-mono text-[9px] text-muted-foreground">
                            <span className="truncate">→ {target?.label ?? link.to}</span>
                            <span className="shrink-0 tabular-nums">{formatValue(link.valueCents, "money")}</span>
                          </div>
                        )
                      })}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
