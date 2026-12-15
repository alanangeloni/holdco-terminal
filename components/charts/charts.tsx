"use client"

import dynamic from "next/dynamic"
import { pct } from "@/lib/format"
import type { Series } from "./impl"

/**
 * The chart facade.
 *
 * Every desk keeps importing `@/components/charts/charts` and keeps using the
 * same names and props. What changed underneath is that the charting library is
 * now in its own chunk: this module re-exports the theme helpers eagerly (they
 * are plain DOM) and wraps each chart in `next/dynamic`, so the library is only
 * fetched when a chart is actually rendered.
 *
 * The heatmap is not a chart at all - it is a table - so it stays eager and costs
 * nothing.
 */

export { PALETTE, usePalette, useChartTheme, readChartTheme, CHART_FALLBACK } from "./theme"
export type { ChartTheme } from "./theme"
export type { Series } from "./impl"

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
 * The order identity series take from the palette. The up/green and down/red
 * slots stay out of the middle of the cycle so two companies are never confused
 * with a directional colour, and no slot is ever blue.
 */
export const CATEGORICAL_SLOTS = [0, 3, 1, 6, 5, 2, 4] as const

export function categoricalColor(palette: string[], index: number) {
  return palette[CATEGORICAL_SLOTS[index % CATEGORICAL_SLOTS.length]]
}

export function seriesForNames(palette: string[], names: string[]): Series[] {
  return names.map((name, index) => ({ key: name, name, color: categoricalColor(palette, index) }))
}

export { ChartSkeleton }
