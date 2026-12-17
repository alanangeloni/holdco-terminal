"use client"

import { useMemo, useState } from "react"
import { TermLine, TermScenarioFan, TermWaterfall, usePalette } from "@/components/charts/charts"
import { ChartFrame, TermBullet } from "@/components/charts/frame"
import { csvOfTable, deltaOf, formatValue, tableRows, sliceSpan, type Annotation, type ChartSpan, type ValueKind } from "@/lib/chart-model"

/**
 * The overview's charts, framed once.
 *
 * Each one is the shared chart frame with a title, the current reading, a delta
 * chip against the prior point, a period selector, a table toggle and the two
 * exports — so the overview gets the same chart furniture as every desk without
 * repeating the wiring three times.
 */

/** A row of the trend series: a period and any number of numeric readings. */
type Point = { period: string } & Record<string, string | number>

function TrendTable({ data, series, kind }: { data: Point[]; series: { key: string; name: string }[]; kind: ValueKind }) {
  const rows = tableRows(data, series, kind)
  return (
    <table className="w-full border-collapse text-[11px]">
      <thead>
        <tr className="text-[9px] tracking-[0.1em] text-amber uppercase">
          <th className="border-b border-border px-2 py-1 text-left font-medium">Month</th>
          {series.map((item) => (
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
  )
}

export function ChartLine({
  title,
  code,
  data,
  series,
  kind,
  betterWhen = "up",
  exportName,
  emptyLabel,
  span: initialSpan = "12M",
  annotations,
}: {
  title: string
  code?: string
  data: Point[]
  series: { key: string; name: string }[]
  kind: ValueKind
  betterWhen?: "up" | "down"
  exportName: string
  emptyLabel: string
  span?: ChartSpan
  /** Notable periods, e.g. the month a decision was taken. */
  annotations?: Annotation[]
}) {
  const [span, setSpan] = useState<ChartSpan>(initialSpan)
  const palette = usePalette()
  const points = useMemo(() => sliceSpan(data, span), [data, span])
  const key = series[0].key
  const values = points.map((point) => Number(point[key] ?? 0))
  const last = values[values.length - 1] ?? 0
  const prior = values[values.length - 2] ?? null
  const delta = deltaOf(last, prior)
  const rows = useMemo(() => tableRows(points, series, kind), [points, series, kind])

  return (
    <ChartFrame
      title={title}
      code={code}
      value={formatValue(last, kind)}
      delta={delta}
      betterWhen={betterWhen}
      deltaNote="vs the prior month"
      series={series.map((item, index) => ({ ...item, color: palette[index % palette.length] }))}
      span={span}
      onSpan={setSpan}
      table={<TrendTable data={points} series={series} kind={kind} />}
      csv={csvOfTable(rows)}
      exportName={exportName}
      state={points.length ? "ready" : "empty"}
      emptyLabel={emptyLabel}
      height="h-40"
    >
      <TermLine
        data={points}
        series={series.map((item, index) => ({ ...item, color: palette[index % palette.length] }))}
        height="h-40"
        kind={kind}
        betterWhen={betterWhen}
        annotations={annotations}
      />
    </ChartFrame>
  )
}

export function ChartWaterfall({ data, exportName }: { data: { name: string; base: number; rise: number; fall: number }[]; exportName: string }) {
  const csv = useMemo(
    () => ["Step,Base,Adds,Takes away", ...data.map((row) => `${row.name},${row.base},${row.rise},${row.fall}`)].join("\n"),
    [data],
  )
  return (
    <TermWaterfall
      data={data}
      height="h-44"
      frame={{
        csv,
        exportName,
        height: "h-44",
        table: (
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="text-[9px] tracking-[0.1em] text-amber uppercase">
                <th className="border-b border-border px-2 py-1 text-left font-medium">Step</th>
                <th className="border-b border-border px-2 py-1 text-right font-medium">Adds</th>
                <th className="border-b border-border px-2 py-1 text-right font-medium">Takes away</th>
                <th className="border-b border-border px-2 py-1 text-right font-medium">Ends at</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.name} className="border-b border-border/60 last:border-0">
                  <td className="px-2 py-1">{row.name}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums text-up">{row.rise ? formatValue(row.rise, "money") : "—"}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums text-down">{row.fall ? formatValue(row.fall, "money") : "—"}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{formatValue(row.base + row.rise - row.fall, "money")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ),
      }}
    />
  )
}

export function ChartBullet({
  label,
  actual,
  target,
  unit,
  direction,
}: {
  label: string
  actual: number
  target: number
  unit: string
  direction: "up" | "down"
}) {
  return <TermBullet label={label} actual={actual} target={target} unit={unit} direction={direction} format={(value) => `${value}${unit}`} />
}

/**
 * A scenario, drawn against the months that actually happened.
 *
 * The solid line is the closed revenue. The dashed line from the join is the
 * scenario's own arithmetic, shaded and labelled, so it can never be read as a
 * forecast that landed.
 */
export function ChartScenarioFan({
  history,
  scenario,
  join,
  exportName,
}: {
  history: { period: string; revenue: number }[]
  scenario: { period: string; revenue: number }[]
  join: string
  exportName: string
}) {
  const palette = usePalette()
  const last = scenario[scenario.length - 1]
  return (
    <TermScenarioFan
      actual={history.map((row) => ({ period: row.period, revenue: row.revenue }))}
      scenario={scenario.map((row) => ({ period: row.period, revenue: row.revenue }))}
      dataKey="revenue"
      name="Revenue"
      color={palette[0]}
      from={join}
      height="h-44"
      frame={{
        title: "Closed revenue, then the scenario",
        value: last ? formatValue(last.revenue, "money") : undefined,
        sub: `Solid through ${join}; dashed and shaded months are the scenario's own arithmetic, not a forecast.`,
        exportName,
        height: "h-44",
        csv: [
          "Month,Revenue",
          ...history.map((row) => `${row.period},${row.revenue}`),
          ...scenario.filter((row) => row.period > join).map((row) => `${row.period},${row.revenue} (scenario)`),
        ].join("\n"),
      }}
    />
  )
}
