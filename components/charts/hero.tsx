"use client"

import { useId, useMemo, type ReactNode } from "react"
import { cn } from "cn"
import {
  DEFAULT_TIMEFRAME,
  TIMEFRAMES,
  directionVar,
  heroDeltaText,
  heroFigure,
  timeframeLabel,
  timeframeNote,
  type RangeDelta,
  type Timeframe,
} from "@/lib/chart-range"
import { formatValue, type ValueKind } from "@/lib/chart-model"

/**
 * The hero chart header.
 *
 * The figure is the largest thing in the panel because it is the answer; the
 * change across the window sits beside it in green or red; the range bar sits at
 * the far edge where the hand already is. Everything under it is the chart.
 *
 * Nothing here imports the charting library. The header is a figure, a chip, a
 * sparkline and ten buttons, so it stays eager and cheap, and a chart that has not
 * arrived yet still opens with its headline readable.
 */

/* ------------------------------------------------------------------ */
/* Spark                                                              */
/* ------------------------------------------------------------------ */

/**
 * A sparkline drawn by hand rather than by the charting library.
 *
 * The header renders before the chart chunk lands, so its sparkline cannot be a
 * chart. Fifty points of polyline is all this needs, and drawing it here keeps the
 * hero figure and its trend in the same paint.
 */
export function HeroSpark({
  values,
  color,
  width = 96,
  height = 26,
  className,
}: {
  values: number[]
  color?: string
  width?: number
  height?: number
  className?: string
}) {
  const gradientId = useId().replace(/:/g, "")
  const model = useMemo(() => {
    const clean = values.filter((value) => Number.isFinite(value))
    if (clean.length < 2) return null
    const low = Math.min(...clean)
    const high = Math.max(...clean)
    const span = high - low || Math.abs(high) || 1
    const pad = 2
    const usable = height - pad * 2
    const points = clean.map((value, index) => {
      const x = clean.length === 1 ? 0 : (index / (clean.length - 1)) * width
      const y = pad + (1 - (value - low) / span) * usable
      return [Number(x.toFixed(2)), Number(y.toFixed(2))] as const
    })
    const line = points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`).join(" ")
    const area = `${line} L${width} ${height} L0 ${height} Z`
    const last = points[points.length - 1]
    const up = clean[clean.length - 1] >= clean[0]
    return { line, area, last, up }
  }, [height, values, width])

  if (!model) return <span className={cn("inline-block", className)} style={{ width, height }} aria-hidden />
  const stroke = color ?? (model.up ? "var(--up)" : "var(--down)")
  return (
    <svg
      className={cn("shrink-0 overflow-visible", className)}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      role="presentation"
    >
      <defs>
        <linearGradient id={`hero-spark-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity={0.22} />
          <stop offset="100%" stopColor={stroke} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={model.area} fill={`url(#hero-spark-${gradientId})`} />
      <path d={model.line} fill="none" stroke={stroke} strokeWidth={1.2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={model.last[0]} cy={model.last[1]} r={1.6} fill={stroke} />
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Range bar                                                          */
/* ------------------------------------------------------------------ */

/**
 * The timeframe buttons: 1D through ALL, compact, amber when active.
 *
 * Ten buttons is a lot for a narrow panel, so the bar wraps rather than scrolling:
 * a reader never has to swipe a control to reach `ALL`. The active button is the
 * only amber thing in the row, which is what makes the current window obvious at a
 * glance.
 */
export function TimeframeRangeBar({
  value,
  onChange,
  timeframes = TIMEFRAMES,
  className,
  size = "sm",
  label = "Chart range",
}: {
  value: Timeframe
  onChange: (timeframe: Timeframe) => void
  timeframes?: Timeframe[]
  className?: string
  size?: "sm" | "xs"
  label?: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex flex-wrap items-stretch border border-border", className)}
    >
      {timeframes.map((timeframe) => {
        const active = timeframe === value
        return (
          <button
            key={timeframe}
            type="button"
            onClick={() => onChange(timeframe)}
            aria-pressed={active}
            title={`${timeframeLabel(timeframe)} · ${timeframeNote(timeframe)}`}
            className={cn(
              "border-r border-border/70 font-mono tracking-[0.08em] uppercase transition-colors last:border-r-0",
              size === "xs" ? "px-1 py-px text-[8.5px]" : "px-1.5 py-0.5 text-[9px]",
              active
                ? "bg-amber text-primary-foreground"
                : "text-muted-foreground hover:bg-amber/10 hover:text-amber",
            )}
          >
            {timeframeLabel(timeframe)}
          </button>
        )
      })}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Hero header                                                        */
/* ------------------------------------------------------------------ */

/**
 * The headline block of a hero chart.
 *
 * `value` is the reading at the end of the selected window and `delta` is the
 * change across it, so the two always describe the same slice — a header that
 * reported today's figure against the year's change is the classic way a terminal
 * lies to its reader.
 */
export function HeroChartHeader({
  value,
  kind = "money",
  currency = "USD",
  delta,
  deltaLabel,
  spark,
  range,
  onRange,
  timeframes,
  sub,
  controls,
  className,
  size = "hero",
}: {
  /** The reading, already a number. Formatted here so every hero figure matches. */
  value: number
  kind?: ValueKind
  currency?: string
  /** The change across the selected window. */
  delta?: RangeDelta | null
  /** What the change is measured against, e.g. `1Y change`. */
  deltaLabel?: ReactNode
  spark?: number[]
  range?: Timeframe
  onRange?: (timeframe: Timeframe) => void
  timeframes?: Timeframe[]
  sub?: ReactNode
  /** Extra chrome beside the range bar, e.g. an export or a table toggle. */
  controls?: ReactNode
  className?: string
  size?: "hero" | "compact"
}) {
  const text = heroDeltaText(delta, kind, currency)
  const tone = delta?.direction ?? null
  const note = deltaLabel ?? (range ? `${timeframeLabel(range)} change` : null)
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2", className)}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span
            className={cn(
              "font-mono leading-none tabular-nums tracking-tight text-foreground",
              size === "compact" ? "text-[22px]" : "text-[30px]",
            )}
          >
            {heroFigure(value, kind, currency)}
          </span>
          {text ? (
            <span
              className="font-mono text-[11px] tabular-nums"
              style={{ color: directionVar(tone) }}
              title={delta ? `Opened at ${heroFigure(delta.first, kind, currency)}` : undefined}
            >
              {text}
            </span>
          ) : null}
          {note ? (
            <span className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">{note}</span>
          ) : null}
          {spark && spark.length > 1 ? <HeroSpark values={spark} width={size === "compact" ? 72 : 96} /> : null}
        </div>
        {sub ? <div className="mt-1 truncate font-mono text-[9.5px] text-muted-foreground">{sub}</div> : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {controls}
        {range && onRange ? <TimeframeRangeBar value={range} onChange={onRange} timeframes={timeframes} /> : null}
      </div>
    </div>
  )
}

/**
 * The change a hero header reports, for a caller that would otherwise recompute it.
 *
 * A convenience over `rangeDelta` that also names the window, so a chart panel can
 * hand the header a delta and a label from one call.
 */
export function heroDeltaFor(delta: RangeDelta | null, range: Timeframe) {
  return { delta, label: `${timeframeLabel(range)} change`, note: timeframeNote(range) }
}

/** The range a hero chart opens on unless the caller says otherwise. */
export { DEFAULT_TIMEFRAME }
export type { Timeframe, RangeDelta }

/** `$1.2M` — the compact form, for a header that has no room for the whole number. */
export function compactHeroFigure(value: number, kind: ValueKind = "money", currency = "USD") {
  return formatValue(value, kind, currency)
}
