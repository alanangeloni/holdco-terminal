"use client"

import { TermBars, TermHBar, useChartTheme, usePalette } from "@/components/charts/charts"

/**
 * The two charts the accounting screens draw, kept in one small client module.
 *
 * They are client components because the chart library measures its container; the
 * figures they plot are computed on the server and passed in, so nothing here reads
 * a row. The colour rule is the terminal's: green for favourable, red for
 * unfavourable, and the amber accent for anything that is neither.
 */

export interface BudgetPoint {
  period: string
  budget: number
  actual: number
  variance: number
}

/**
 * Budget against actual, month by month, as two bars.
 *
 * Budget and actual are the two series a reader compares, so they take the amber
 * accent and the violet slot rather than green and red — a chart of a plan beside
 * its result is not itself a verdict. The variance is where the green/red rule
 * lives, and it is drawn as its own row in the table under the chart.
 */
export function BudgetVarianceChart({ points, height = "h-56" }: { points: BudgetPoint[]; height?: string }) {
  const palette = usePalette()
  const data = points.map((point) => ({
    period: point.period.slice(2),
    Budget: point.budget / 100,
    Actual: point.actual / 100,
  }))
  return (
    <TermBars
      data={data}
      series={[
        { key: "Budget", name: "Budget", color: palette[4] },
        { key: "Actual", name: "Actual", color: palette[0] },
      ]}
      frame={{ title: "Budget versus actual", sub: "Planned net income beside what the ledger did", exportName: "books-budget-variance", height }}
      height={height}
      table={
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
              <th className="border-b border-border px-2 py-1 text-left">Month</th>
              <th className="border-b border-border px-2 py-1 text-right">Budget</th>
              <th className="border-b border-border px-2 py-1 text-right">Actual</th>
              <th className="border-b border-border px-2 py-1 text-right">Variance</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.period} className="border-b border-border/60">
                <td className="px-2 py-1 font-mono text-[10px]">{point.period}</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">{(point.budget / 100).toFixed(2)}</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">{(point.actual / 100).toFixed(2)}</td>
                <td className={`px-2 py-1 text-right font-mono tabular-nums ${point.variance === 0 ? "text-muted-foreground" : point.variance > 0 ? "text-up" : "text-down"}`}>
                  {(point.variance / 100).toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  )
}

/**
 * Net income by class, as horizontal bars in the terminal's up and down tones.
 *
 * The figure is directional — a class either earned or it did not — so it reads in
 * the same green and red the rest of the terminal uses for a signed number, never a
 * categorical colour that would hide which way the bar went.
 */
export function ClassPnlChart({ rows, height = "h-56" }: { rows: { className: string; netIncome: number }[]; height?: string }) {
  const theme = useChartTheme()
  const data = rows.map((row) => ({
    name: row.className,
    value: row.netIncome / 100,
    color: row.netIncome === 0 ? theme.muted : row.netIncome > 0 ? theme.up : theme.down,
  }))
  return (
    <TermHBar
      data={data}
      perPointColors
      height={height}
      frame={{ title: "Net income by class", sub: "What each department earned, off the tagged ledger lines", exportName: "books-pnl-by-class", height }}
    />
  )
}
