"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { safeCategorical } from "@/lib/chart-colors"
import { compactMoneyTick, formatValueFull, type ValueKind } from "@/lib/chart-model"
/**
 * The interactive ring.
 *
 * A thin ring over a dark track, with a gap between slices so the categories never
 * merge into a pie. The centre carries the total, because the total is the figure a
 * reader is actually looking for; the split is the legend's job.
 *
 * The ring and the legend are one control: hovering either one highlights the same
 * slice, and hovering a slice thickens it while the others dim. That two-way sync is
 * why the legend is part of this component rather than something a caller lays out
 * beside it — a legend that does not know what the ring is doing is just a list.
 *
 * Colours come from the palette by index and are sanitised through
 * `safeCategorical`, so a caller cannot hand this a blue slice.
 */

export interface DonutSlice {
  key?: string
  label: string
  value: number
  /** An optional override, still checked against the categorical rule. */
  color?: string
  note?: string
}

export interface TermDonutProps {
  slices: DonutSlice[]
  /** The word above the total in the ring's centre. */
  totalLabel?: string
  kind?: ValueKind
  currency?: string
  height?: number
  thickness?: number
  /** A click on a slice or its legend row. */
  onSelect?: (slice: DonutSlice, index: number) => void
  className?: string
  /** Show the legend. On by default; a caller with its own legend turns it off. */
  legend?: boolean
  emptyLabel?: string
}

/**
 * The eight categorical slots, in the order slices take them: amber, violet, teal,
 * pink, slate, lime, orange, white. No red, green or blue — those are reserved for
 * direction. `lib/charts.test.ts` asserts this list stays identical to the chart
 * theme's `PALETTE`, so the donut can never drift from the rest of the charts.
 */
export const DONUT_PALETTE = [
  "#ffb020",
  "#c4b5fd",
  "#2dd4bf",
  "#f472b6",
  "#93a1b0",
  "#a3e635",
  "#fb923c",
  "#e8edf2",
]

const GAP_DEGREES = 2.2

/** A point on a circle, in the SVG box, measured clockwise from twelve o'clock. */
function polar(cx: number, cy: number, radius: number, degrees: number) {
  const radians = ((degrees - 90) * Math.PI) / 180
  return { x: cx + radius * Math.cos(radians), y: cy + radius * Math.sin(radians) }
}

/** One annular segment from `start` to `end`, drawn as a filled path. */
function arcPath(cx: number, cy: number, outer: number, inner: number, start: number, end: number) {
  const sweep = end - start
  const large = sweep > 180 ? 1 : 0
  const a = polar(cx, cy, outer, start)
  const b = polar(cx, cy, outer, end)
  const c = polar(cx, cy, inner, end)
  const d = polar(cx, cy, inner, start)
  return [
    `M${a.x.toFixed(2)} ${a.y.toFixed(2)}`,
    `A${outer} ${outer} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`,
    `L${c.x.toFixed(2)} ${c.y.toFixed(2)}`,
    `A${inner} ${inner} 0 ${large} 0 ${d.x.toFixed(2)} ${d.y.toFixed(2)}`,
    "Z",
  ].join(" ")
}

/**
 * The slices as arcs.
 *
 * A slice smaller than the gap still gets a hairline arc rather than disappearing:
 * a category that vanishes from a ring looks like a data error, and the legend row
 * beside it would be pointing at nothing. A zero-valued slice is dropped before this
 * is called, so the gaps only ever fall between real slices.
 */
export function donutArcs(values: number[], startAngle = 0) {
  const positive = values.filter((value) => value > 0)
  const total = positive.reduce((sum, value) => sum + value, 0)
  if (total <= 0) return []
  const arcs: { start: number; end: number; share: number }[] = []
  let cursor = startAngle
  values.forEach((value) => {
    if (!(value > 0)) {
      arcs.push({ start: cursor, end: cursor, share: 0 })
      return
    }
    const share = value / total
    const sweep = share * 360
    const gap = positive.length > 1 ? Math.min(GAP_DEGREES, sweep / 2.5) : 0
    arcs.push({ start: cursor + gap / 2, end: cursor + sweep - gap / 2, share })
    cursor += sweep
  })
  return arcs
}

/** `34.6%` — the share a legend row prints, one decimal, never rounded to nothing. */
export function shareText(value: number, total: number) {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return "—"
  const share = (value / total) * 100
  if (share > 0 && share < 0.1) return "<0.1%"
  return `${share.toFixed(1)}%`
}

/**
 * The figure in the middle of the ring, in the unit the slices are counted in.
 *
 * A share count is not money: a cap table that says `$5.5M` in the centre of a ring
 * of shares is wrong by a currency symbol. The compact money tick is only used when
 * the caller said the values are money.
 */
export function totalText(total: number, kind: ValueKind, currency: string) {
  if (!Number.isFinite(total)) return "—"
  if (kind === "money") return compactMoneyTick(total, currency)
  if (kind === "percent") return `${(total * 100).toFixed(1)}%`
  if (kind === "months") return `${total.toFixed(1)} mo`
  if (Math.abs(total) >= 1_000_000) return `${(total / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`
  if (Math.abs(total) >= 10_000) return `${Math.round(total / 100) / 10}k`
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(total)
}

/** The colour a slice is drawn in: the caller's, if it is a usable category, else the palette slot. */
export function sliceColor(slice: DonutSlice, index: number) {
  const slot = DONUT_PALETTE[index % DONUT_PALETTE.length]
  if (!slice.color) return safeCategorical(DONUT_PALETTE, index)
  const candidate = safeCategorical([slice.color], 0)
  return candidate === slice.color ? slice.color : slot
}

export function TermDonut({
  slices,
  totalLabel = "Total",
  kind = "money",
  currency = "USD",
  height = 168,
  thickness = 13,
  onSelect,
  className,
  legend = true,
  emptyLabel = "Nothing allocated yet.",
}: TermDonutProps) {
  const [hovered, setHovered] = useState<string | null>(null)
  const live = useMemo(() => slices.filter((slice) => Number.isFinite(slice.value) && slice.value > 0), [slices])
  const total = useMemo(() => live.reduce((sum, slice) => sum + slice.value, 0), [live])
  const keyOf = (slice: DonutSlice, index: number) => slice.key ?? `${slice.label}-${index}`
  const arcs = useMemo(() => donutArcs(live.map((slice) => slice.value)), [live])

  const box = 160
  const cx = box / 2
  const cy = box / 2
  const outer = box / 2 - 3
  const inner = outer - thickness

  if (!live.length || total <= 0) {
    return (
      <div className={cn("grid place-items-center px-2 py-6 text-center", className)}>
        <p className="text-xs text-muted-foreground">{emptyLabel}</p>
      </div>
    )
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="relative shrink-0" style={{ width: height, height }}>
          <svg
            viewBox={`0 0 ${box} ${box}`}
            width={height}
            height={height}
            role="img"
            aria-label={`${totalLabel} ${formatValueFull(total, kind, currency)} across ${live.length} categories`}
          >
            {/* The track: the ring's empty share, so a thin split still reads as a ring. */}
            <circle cx={cx} cy={cy} r={(outer + inner) / 2} fill="none" stroke="var(--border)" strokeWidth={thickness} strokeOpacity={0.55} />
            {arcs.map((arc, index) => {
              const slice = live[index]
              const key = keyOf(slice, index)
              const dim = hovered !== null && hovered !== key
              const active = hovered === key
              if (arc.share <= 0) return null
              return (
                <path
                  key={key}
                  d={arcPath(cx, cy, outer, inner, arc.start, arc.end)}
                  fill={sliceColor(slice, index)}
                  fillOpacity={dim ? 0.28 : 1}
                  style={{
                    transition: "fill-opacity 140ms ease-out",
                    transform: active ? "scale(1.035)" : undefined,
                    transformOrigin: `${cx}px ${cy}px`,
                    cursor: onSelect ? "pointer" : undefined,
                  }}
                  onMouseEnter={() => setHovered(key)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(key)}
                  onBlur={() => setHovered(null)}
                  onClick={onSelect ? () => onSelect(slice, index) : undefined}
                  tabIndex={onSelect ? 0 : undefined}
                  role={onSelect ? "button" : undefined}
                  aria-label={`${slice.label} ${formatValueFull(slice.value, kind, currency)}`}
                />
              )
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <div className="font-mono text-[8.5px] tracking-[0.16em] text-muted-foreground uppercase">{totalLabel}</div>
              <div className="font-mono text-[13px] leading-tight tabular-nums">{totalText(total, kind, currency)}</div>
            </div>
          </div>
        </div>

        {legend ? (
          <ul className="min-w-0 flex-1">
            {live.map((slice, index) => {
              const key = keyOf(slice, index)
              const dim = hovered !== null && hovered !== key
              return (
                <li key={key}>
                  <button
                    type="button"
                    onMouseEnter={() => setHovered(key)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(key)}
                    onBlur={() => setHovered(null)}
                    onClick={onSelect ? () => onSelect(slice, index) : undefined}
                    className={cn(
                      "grid w-full grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2 border-b border-border/40 py-0.5 text-left transition-opacity last:border-b-0",
                      dim ? "opacity-45" : "opacity-100",
                      onSelect ? "hover:text-amber" : "cursor-default",
                    )}
                    title={slice.note}
                  >
                    <span className="inline-block size-2 shrink-0" style={{ background: sliceColor(slice, index) }} aria-hidden />
                    <span className="truncate text-[10.5px] text-muted-foreground">{slice.label}</span>
                    <span className="font-mono text-[10px] tabular-nums">{formatValueFull(slice.value, kind, currency)}</span>
                    <span className="w-11 text-right font-mono text-[9.5px] tabular-nums text-muted-foreground">{shareText(slice.value, total)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
    </div>
  )
}
