"use client"

import { useMemo, useState, type ReactNode } from "react"
import { cn } from "cn"
import { csvOfTable, formatValue, tableRows, type ValueKind } from "@/lib/chart-model"
import {
  DEFAULT_TIMEFRAME,
  rangeDelta,
  sliceTimeframe,
  sparkValues,
  timeframeLabel,
  timeframeNote,
  type Timeframe,
} from "@/lib/chart-range"
import { HeroChartHeader } from "./hero"
import { ChartFrame, type ChartFrameProps } from "./frame"

/**
 * A hero chart: the frame, the header, and the window, wired once.
 *
 * Every executive panel that leads with a figure has the same four jobs — show the
 * reading, show the change across the window the reader picked, let them pick a
 * different window, and keep the export/table/fullscreen furniture working. This is
 * that wiring in one place, so three desks cannot drift into three behaviours.
 *
 * The window is state here rather than in the chart, because the header, the plot
 * and the table all have to show the same slice. Slicing once and passing the result
 * down is what makes that true.
 */

export interface HeroSeries {
  key: string
  name: string
  color: string
}

export interface HeroChartPanelProps {
  data: ({ period: string } & Record<string, string | number>)[]
  /** The series the hero figure is read from. */
  dataKey: string
  name: string
  series?: HeroSeries[]
  title: ReactNode
  code?: string
  kind?: ValueKind
  currency?: string
  /** The window the panel opens on. */
  initialTimeframe?: Timeframe
  /** The close the book is reporting; points after it are dropped from every window. */
  asOf?: string
  /** Draw the plot. It receives the sliced rows and the selected window. */
  children: (points: ({ period: string } & Record<string, string | number>)[], timeframe: Timeframe) => ReactNode
  /** A caption under the hero figure. */
  sub?: ReactNode
  height?: string
  className?: string
  /** A note drawn above the plot. */
  note?: ReactNode
  /** Extra controls beside the range bar. */
  toolbar?: ReactNode
  exportName?: string
  emptyLabel?: string
  /** Hide the range bar, e.g. on a panel whose data is a single month. */
  range?: boolean
  /** A delta measured over the whole slice instead of the selected window. */
  frameDelta?: number | null
  betterWhen?: "up" | "down"
}

export function HeroChartPanel({
  data,
  dataKey,
  name,
  series,
  title,
  code,
  kind = "money",
  currency = "USD",
  initialTimeframe = DEFAULT_TIMEFRAME,
  asOf,
  children,
  sub,
  height = "h-44",
  className,
  note,
  toolbar,
  exportName,
  emptyLabel = "No closed months in this window.",
  range = true,
  frameDelta,
  betterWhen = "up",
}: HeroChartPanelProps) {
  const [timeframe, setTimeframe] = useState<Timeframe>(initialTimeframe)
  const points = useMemo(() => (range ? sliceTimeframe(data, timeframe, asOf) : data), [data, timeframe, asOf, range])
  const delta = useMemo(() => rangeDelta(points, dataKey), [points, dataKey])
  const last = points.length ? Number(points[points.length - 1][dataKey]) : 0
  const spark = useMemo(() => sparkValues(points, dataKey), [points, dataKey])
  const legend: HeroSeries[] = useMemo(
    () => series ?? [{ key: dataKey, name, color: "var(--amber)" }],
    [series, dataKey, name],
  )
  const rows = useMemo(() => tableRows(points, legend, kind, currency), [points, legend, kind, currency])

  const header = (
    <HeroChartHeader
      value={Number.isFinite(last) ? last : 0}
      kind={kind}
      currency={currency}
      delta={delta}
      deltaLabel={range ? `${timeframeLabel(timeframe)} change` : undefined}
      spark={spark}
      range={range ? timeframe : undefined}
      onRange={range ? setTimeframe : undefined}
      sub={sub ?? (range ? `${points.length} points · ${timeframeNote(timeframe)}` : undefined)}
    />
  )

  const frame: Omit<ChartFrameProps, "children"> = {
    title,
    code,
    hero: header,
    series: legend,
    table: (
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="text-[9px] tracking-[0.1em] text-amber uppercase">
            <th className="border-b border-border px-2 py-1 text-left font-medium">Period</th>
            {legend.map((item) => (
              <th key={item.key} className="border-b border-border px-2 py-1 text-right font-medium">
                {item.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.period} className="border-b border-border/60 last:border-0">
              <td className="px-2 py-1 font-mono">{row.period}</td>
              {row.values.map((value) => (
                <td key={value.key} className="px-2 py-1 text-right font-mono tabular-nums">
                  {value.text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    ),
    csv: csvOfTable(rows),
    exportName: exportName ?? String(code ?? "hero").toLowerCase(),
    state: points.length ? "ready" : "empty",
    emptyLabel,
    note,
    toolbar,
    height,
    // The frame's own delta chip is redundant beside the hero figure, so it is
    // only used when a caller explicitly asks for a whole-slice delta.
    delta: frameDelta ?? null,
    betterWhen,
  }

  return (
    <ChartFrame {...frame} className={cn("min-w-0", className)}>
      {children(points, timeframe)}
    </ChartFrame>
  )
}

/** The hero figure as a plain string, for a caller that wants it outside the panel. */
export function heroValueText(value: number, kind: ValueKind = "money", currency = "USD") {
  return formatValue(value, kind, currency)
}
