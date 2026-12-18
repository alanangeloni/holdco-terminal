"use client"

import dynamic from "next/dynamic"
import { pct } from "@/lib/format"
import { PALETTE } from "./theme"
import type { Series } from "./impl"

/**
 * The chart facade.
 *
 * Every desk keeps importing `@/components/charts/charts` and keeps using the
 * same names and props. What changed underneath is that the charting library is
 * now in its own chunk: this module re-exports the theme helpers and the frame
 * eagerly (they are plain DOM) and wraps each chart in `next/dynamic`, so the
 * library is only fetched when a chart is actually rendered.
 *
 * The heatmap is not a chart at all — it is a table — so it stays eager and costs
 * nothing. So do the frame, the bullet and the gauge, which let a desk show a KPI
 * against its target without pulling the charting library in at all.
 */

export { PALETTE, usePalette, useChartTheme, readChartTheme, CHART_FALLBACK, toneColor } from "./theme"
export type { ChartTheme } from "./theme"
export type { Series } from "./impl"

/**
 * The hero header, the donut, the bar list, the flow diagram and the KPI tile.
 *
 * These are the terminal's own drawing primitives: plain DOM and hand-rolled SVG,
 * with no charting library behind them. They are re-exported eagerly because a desk
 * that wants a hero figure or a liquidity ladder should not have to fetch the chart
 * chunk to get one, and because the header of a chart has to paint before the chart
 * does.
 */
export { HeroChartHeader, HeroSpark, TimeframeRangeBar, heroDeltaFor, compactHeroFigure, DEFAULT_TIMEFRAME } from "./hero"
export { HeroChartPanel, heroValueText } from "./hero-panel"
export type { HeroChartPanelProps, HeroSeries } from "./hero-panel"
export { TermDonut, donutArcs, shareText, DONUT_PALETTE } from "./donut"
export type { DonutSlice, TermDonutProps } from "./donut"
export { BarList as TermBarList, barShareText } from "./bar-list"
export type { BarListRow, BarListProps } from "./bar-list"
export { TermSankey } from "./sankey"
export type { TermSankeyProps } from "./sankey"
export { TerminalKpiTile, TerminalKpiStrip } from "./kpi"
export type { TerminalKpiTileProps, KpiAccent } from "./kpi"
export type { Timeframe, RangeDelta } from "@/lib/chart-range"
export { TIMEFRAMES, sliceTimeframe, rangeDelta, windowIndices } from "@/lib/chart-range"

/**
 * The frame, the bullet and the gauge are NOT re-exported here on purpose.
 *
 * This module is imported by `components/desks/firm-desks.tsx`, which is one of the
 * modules a chart-free route such as the Wiki pulls in. Re-exporting the frame from
 * here would put its code in that route's first payload for a chart the route never
 * draws. They live in `./frame` and a desk imports them from there; the dynamic
 * chart components above are the only thing this facade adds to a page.
 */

/** A quiet placeholder with the same box the chart will occupy, so nothing jumps. */
function ChartSkeleton({ height = "h-56" }: { height?: string }) {
  return (
    <div className={`${height} grid place-items-center`} aria-hidden>
      <span className="font-mono text-[10px] tracking-[0.18em] text-muted-foreground uppercase">Plotting</span>
    </div>
  )
}

/** `ssr: false` because a chart measures its container; there is nothing to paint on the server. */
const loading = () => <ChartSkeleton />

export const TermLine = dynamic(() => import("./impl").then((mod) => mod.TermLine), { ssr: false, loading })
export const TermArea = dynamic(() => import("./impl").then((mod) => mod.TermArea), { ssr: false, loading })
export const TermBars = dynamic(() => import("./impl").then((mod) => mod.TermBars), { ssr: false, loading })
export const TermStacked = dynamic(() => import("./impl").then((mod) => mod.TermStacked), { ssr: false, loading })
export const TermHBar = dynamic(() => import("./impl").then((mod) => mod.TermHBar), { ssr: false, loading })
export const TermWaterfall = dynamic(() => import("./impl").then((mod) => mod.TermWaterfall), { ssr: false, loading })
export const TermCombo = dynamic(() => import("./impl").then((mod) => mod.TermCombo), { ssr: false, loading })
export const TermSmallMultiples = dynamic(() => import("./impl").then((mod) => mod.TermSmallMultiples), { ssr: false, loading })
export const TermScenarioFan = dynamic(() => import("./impl").then((mod) => mod.TermScenarioFan), { ssr: false, loading })
export const TermMiniTrend = dynamic(() => import("./impl").then((mod) => mod.TermMiniTrend), { ssr: false, loading })
export const Spark = dynamic(() => import("./impl").then((mod) => mod.Spark), {
  ssr: false,
  loading: () => <span className="inline-block h-7 w-24" />,
})

/**
 * Heatmap of period-over-period change. Green for up, red for down, scaled by
 * magnitude, with the value printed in the cell.
 */
export function TermHeatmap({
  rows,
  columns,
  format = (value) => pct(value, 1),
}: {
  rows: { label: string; values: (number | null)[] }[]
  columns: string[]
  format?: (value: number) => string
}) {
  const max = Math.max(0.0001, ...rows.flatMap((row) => row.values.map((value) => Math.abs(value ?? 0))))
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[10px]">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 border-b border-border bg-card px-2 py-1 text-left font-medium text-amber uppercase">Company</th>
            {columns.map((column) => (
              <th key={column} className="border-b border-border px-1 py-1 text-right font-medium whitespace-nowrap text-amber uppercase">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td className="sticky left-0 z-[1] border-b border-border/50 bg-card px-2 py-1 whitespace-nowrap">{row.label}</td>
              {row.values.map((value, index) => {
                const alpha = value === null ? 0 : Math.min(0.8, 0.06 + (Math.abs(value) / max) * 0.62)
                const background =
                  value === null
                    ? "transparent"
                    : value >= 0
                      ? `color-mix(in srgb, var(--up) ${alpha * 100}%, transparent)`
                      : `color-mix(in srgb, var(--down) ${alpha * 100}%, transparent)`
                return (
                  <td
                    key={index}
                    className="border-b border-border/50 px-1 py-1 text-right font-mono tabular-nums"
                    style={{ background }}
                    title={`${row.label} · ${columns[index]} · ${value === null ? "no data" : format(value)}`}
                  >
                    {value === null ? "—" : format(value)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * The order identity series take from the palette.
 *
 * The categorical order is the palette itself — amber, violet, teal, pink, slate,
 * lime, orange, white — because none of those eight reads as up, down or blue, so
 * there is nothing to dodge. `CATEGORICAL_SLOTS` stays exported so an existing call
 * site that indexes through it keeps compiling, and it now maps one to one.
 */
export const CATEGORICAL_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7] as const

export function categoricalColor(palette: string[], index: number) {
  return palette[CATEGORICAL_SLOTS[index % CATEGORICAL_SLOTS.length] % palette.length]
}

export function seriesForNames(palette: string[], names: string[]): Series[] {
  return names.map((name, index) => ({ key: name, name, color: categoricalColor(palette, index) }))
}

export { ChartSkeleton }
export { PALETTE as CATEGORICAL_PALETTE }
