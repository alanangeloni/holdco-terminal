"use client"

import { useMemo } from "react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { cn } from "cn"
import { formatChartValue } from "@/lib/bi/chart-spec"
import type { ChartSpec, ChartUnit } from "@/lib/bi/types"

/**
 * The BI chart frame.
 *
 * It draws one validated chart spec with the terminal's own chart furniture, so a
 * BI chart sits beside a desk chart without looking foreign. The categorical
 * colours come from the spec, which the server has already constrained to the
 * amber/violet/teal/green/red/slate/white palette: nothing here is ever blue.
 */
export function BiChart({
  chart,
  height = "h-64",
  accent,
}: {
  chart: ChartSpec
  height?: string
  /** `true` when the chart is expanded in a dialog, so every tick is shown. */
  accent?: boolean
}) {
  const rows = useMemo(() => {
    return chart.periods.map((period, index) => {
      const row: Record<string, string | number | null> = { period }
      for (const series of chart.series) row[series.key] = series.values[index] ?? null
      return row
    })
  }, [chart])

  const money = chart.unit === "currency"
  const percent = chart.unit === "percent"
  const months = chart.unit === "months"
  const tickFormatter = (value: number) => formatChartValue(chart.unit, value)
  // A ranked comparison carries company names on the axis, which need the angle.
  const categorical = !/^\d{4}-\d{2}$/.test(chart.periods[0] ?? "")

  const xLabel = (value: string) => {
    // Ranked comparisons carry company names on the axis; months stay as months.
    if (/^\d{4}-\d{2}$/.test(value)) {
      const [, month] = value.split("-")
      return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(month) - 1]} ${value.slice(2, 4)}`
    }
    return value
  }

  if (chart.periods.length === 0 || chart.series.length === 0) {
    return <p className="px-1 py-6 text-xs text-muted-foreground">This chart has no figures to draw.</p>
  }

  return (
    <div className={cn(height, "w-full")} data-bi-chart={chart.id}>
      <ResponsiveContainer width="100%" height="100%">
        {chart.kind === "bar" ? (
          <BarChart data={rows} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
            <XAxis
              dataKey="period"
              tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--app-font-mono)" }}
              axisLine={{ stroke: "var(--border)" }}
              tickLine={false}
              interval={categorical ? 0 : "preserveStartEnd"}
              tickFormatter={xLabel}
              angle={categorical ? -16 : 0}
              textAnchor={categorical ? "end" : "middle"}
              height={categorical ? 56 : 30}
            />
            <YAxis
              tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--app-font-mono)" }}
              axisLine={false}
              tickLine={false}
              width={money ? 56 : 44}
              tickFormatter={tickFormatter}
            />
            <Tooltip {...tooltipStyle(chart.unit)} />
            {chart.pointColors ? null : <Legend {...legendStyle} />}
            {chart.series.map((series) => (
              <Bar key={series.key} dataKey={series.key} name={series.name} fill={series.color} maxBarSize={22}>
                {/* A ranked comparison colours each bar by its company. */}
                {chart.pointColors ? chart.pointColors.map((color, index) => <Cell key={index} fill={color} />) : null}
              </Bar>
            ))}
          </BarChart>
        ) : chart.kind === "stacked" ? (
          <BarChart data={rows} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
            <XAxis
              dataKey="period"
              tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--app-font-mono)" }}
              axisLine={{ stroke: "var(--border)" }}
              tickLine={false}
              interval={accent ? 0 : "preserveStartEnd"}
              tickFormatter={xLabel}
            />
            <YAxis
              tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--app-font-mono)" }}
              axisLine={false}
              tickLine={false}
              width={money ? 56 : 44}
              tickFormatter={tickFormatter}
            />
            <Tooltip {...tooltipStyle(chart.unit)} />
            <Legend {...legendStyle} />
            {chart.series.map((series) => (
              <Bar key={series.key} dataKey={series.key} name={series.name} stackId="bi" fill={series.color} maxBarSize={26} />
            ))}
          </BarChart>
        ) : chart.kind === "area" ? (
          <AreaChart data={rows} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
            <XAxis
              dataKey="period"
              tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--app-font-mono)" }}
              axisLine={{ stroke: "var(--border)" }}
              tickLine={false}
              interval={accent ? 0 : "preserveStartEnd"}
              tickFormatter={xLabel}
            />
            <YAxis
              tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--app-font-mono)" }}
              axisLine={false}
              tickLine={false}
              width={money ? 56 : 44}
              tickFormatter={tickFormatter}
            />
            <Tooltip {...tooltipStyle(chart.unit)} />
            <Legend {...legendStyle} />
            {chart.series.map((series) => (
              <Area
                key={series.key}
                type="monotone"
                dataKey={series.key}
                name={series.name}
                stroke={series.color}
                fill={series.color}
                fillOpacity={0.16}
                strokeWidth={1.6}
                connectNulls={false}
              />
            ))}
          </AreaChart>
        ) : (
          <LineChart data={rows} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
            <XAxis
              dataKey="period"
              tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--app-font-mono)" }}
              axisLine={{ stroke: "var(--border)" }}
              tickLine={false}
              interval={accent ? 0 : "preserveStartEnd"}
              tickFormatter={xLabel}
            />
            <YAxis
              tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--app-font-mono)" }}
              axisLine={false}
              tickLine={false}
              width={money ? 56 : 44}
              tickFormatter={tickFormatter}
              domain={percent || months ? ["auto", "auto"] : undefined}
            />
            <Tooltip {...tooltipStyle(chart.unit)} />
            <Legend {...legendStyle} />
            {chart.series.map((series) => (
              <Line
                key={series.key}
                type="monotone"
                dataKey={series.key}
                name={series.name}
                stroke={series.color}
                strokeWidth={1.7}
                dot={false}
                activeDot={{ r: 3, strokeWidth: 0, fill: series.color }}
                connectNulls={false}
              />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  )
}

function tooltipStyle(unit: ChartUnit) {
  return {
    contentStyle: {
      background: "var(--card)",
      border: "1px solid var(--border)",
      borderRadius: "0px",
      fontSize: 11,
      color: "var(--foreground)",
      fontFamily: "var(--app-font-mono)",
      padding: "4px 8px",
      boxShadow: "0 6px 18px rgba(0,0,0,0.35)",
    },
    labelStyle: { color: "var(--amber)", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase" as const },
    itemStyle: { color: "var(--foreground)", fontVariantNumeric: "tabular-nums" },
    formatter: (value: unknown) => formatChartValue(unit, typeof value === "number" ? value : Number(value)),
  }
}

const legendStyle = {
  verticalAlign: "top" as const,
  height: 22,
  iconType: "plainline" as const,
  wrapperStyle: {
    fontSize: 10,
    color: "var(--muted-foreground)",
    fontFamily: "var(--app-font-mono)",
    textTransform: "uppercase" as const,
    letterSpacing: "0.08em",
  },
}
