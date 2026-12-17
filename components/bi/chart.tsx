"use client"

import dynamic from "next/dynamic"
import { useState } from "react"
import { formatChartValue } from "@/lib/bi/chart-spec"
import type { ChartSpec } from "@/lib/bi/types"

/**
 * The BI chart facade.
 *
 * The charting library is the heaviest thing the analyst desk can reach, and most
 * answers are prose and tables. So the frame that draws a spec lives in its own
 * module (`./plot`) and is loaded through `next/dynamic`: a route that renders a
 * table never pays for the charting library, and a chart arrives a moment later in
 * its own chunk with a quiet placeholder holding its box.
 *
 * The legend and the table are plain DOM, so they stay eager. Nothing about the
 * props or the rendering changed — only where the library lives.
 */

export const BiChart = dynamic(() => import("./plot").then((mod) => mod.BiChart), {
  ssr: false,
  loading: () => (
    <div className="grid h-64 w-full place-items-center" aria-hidden>
      <span className="font-mono text-[10px] tracking-[0.18em] text-muted-foreground uppercase">Plotting</span>
    </div>
  ),
})

/** A legend drawn as text chips, for the places the chart's own legend is too tall. */
export function BiLegend({ chart }: { chart: ChartSpec }) {
  // A ranked comparison colours by company, so the legend lists companies rather
  // than pretending the single measure is a series per bar.
  const items = chart.pointColors
    ? chart.periods.map((period, index) => ({ key: `${period}-${index}`, name: period, color: chart.pointColors?.[index] ?? "var(--border)" }))
    : chart.series.map((series) => ({ key: series.key, name: series.name, color: series.color }))
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {items.map((item) => (
        <span key={item.key} className="inline-flex items-center gap-1.5 font-mono text-[9.5px] tracking-[0.08em] uppercase">
          <span className="inline-block size-2" style={{ background: item.color }} aria-hidden />
          <span className="text-muted-foreground">{item.name}</span>
        </span>
      ))}
    </div>
  )
}

/** The chart's figures as a table, for the "show table" toggle. */
export function BiChartTable({ chart }: { chart: ChartSpec }) {
  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(null)
  const rows = chart.periods.map((period, index) => ({ period, index }))
  const ordered = sort
    ? [...rows].sort((left, right) => {
        const series = chart.series.find((row) => row.key === sort.key)
        if (!series) return 0
        const a = series.values[left.index] ?? Number.NEGATIVE_INFINITY
        const b = series.values[right.index] ?? Number.NEGATIVE_INFINITY
        return sort.desc ? Number(b) - Number(a) : Number(a) - Number(b)
      })
    : rows

  return (
    <div className="overflow-x-auto border border-border">
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-card text-[9.5px] tracking-[0.1em] text-amber uppercase">
            <th className="border-b border-border px-2 py-1 text-left font-medium">
              {/^\d{4}-\d{2}$/.test(chart.periods[0] ?? "") ? "Month" : "Company"}
            </th>
            {chart.series.map((series) => (
              <th key={series.key} className="border-b border-border px-2 py-1 text-right font-medium whitespace-nowrap">
                <button
                  type="button"
                  className="hover:text-foreground"
                  onClick={() =>
                    setSort((current) =>
                      current?.key === series.key ? { key: series.key, desc: !current.desc } : { key: series.key, desc: true },
                    )
                  }
                  title="Sort this column"
                >
                  {series.name}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => (
            <tr key={row.period} className="border-b border-border/60 last:border-b-0">
              <td className="px-2 py-1 whitespace-nowrap">{row.period}</td>
              {chart.series.map((series) => (
                <td key={series.key} className="px-2 py-1 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatChartValue(chart.unit, series.values[row.index] ?? null)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
