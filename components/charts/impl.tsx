"use client"

import { useId, useMemo, type ReactElement, type ReactNode } from "react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { cn } from "cn"
import {
  formatValue,
  formatValueFull,
  labelIndices,
  niceTicks,
  periodTick,
  splitScenario,
  visibleAnnotations,
  targetInRange,
  type Annotation,
  type SeriesLike,
  type ValueKind,
} from "@/lib/chart-model"
import { ChartFrame, useChartExpanded, useChartSelection, useReducedMotion, useWidth, type ChartFrameProps } from "./frame"
import { CHART_FALLBACK, useChartTheme, type ChartTheme } from "./theme"

/** Green when the window closed up, red when it closed down. Never a category colour. */
function directionStroke(theme: ChartTheme, values: number[]) {
  if (values.length < 2) return theme.foreground
  const first = values[0]
  const last = values[values.length - 1]
  if (!Number.isFinite(first) || !Number.isFinite(last) || last === first) return theme.muted
  return last > first ? theme.up : theme.down
}

/** The ring drawn on the point under the pointer: hollow, so the line still reads through it. */
function hoverRing(color: string) {
  return function HoverRing(props: { cx?: number; cy?: number }) {
    const { cx, cy } = props
    if (typeof cx !== "number" || typeof cy !== "number") return <g />
    return (
      <g>
        <circle cx={cx} cy={cy} r={4.5} fill="var(--card)" stroke={color} strokeWidth={1.4} />
        <circle cx={cx} cy={cy} r={1.5} fill={color} />
      </g>
    )
  }
}

/**
 * The quiet dot on the final point.
 *
 * It marks where the series has got to without competing with the line, which is
 * why it is small, filled, and drawn in the series' own colour. Only the last point
 * gets one: a dot on every point turns a trend into a bead necklace.
 */
function endDot(total: number, color: string) {
  return function EndDot(props: { cx?: number; cy?: number; index?: number }) {
    const { cx, cy, index } = props
    if (index !== total - 1 || typeof cx !== "number" || typeof cy !== "number") return <g />
    return (
      <g>
        <circle cx={cx} cy={cy} r={3.2} fill={color} fillOpacity={0.18} />
        <circle cx={cx} cy={cy} r={1.7} fill={color} />
      </g>
    )
  }
}

/**
 * The charts themselves.
 *
 * This module is the only place the charting library is imported, and it is only
 * ever reached through `components/charts/charts.tsx`, which loads it lazily. A
 * desk that renders a table on first paint therefore ships no chart code at all;
 * the chart arrives a moment later in its own chunk.
 *
 * Every export and prop that existed before this pass still exists and still does
 * what it did. What is new is optional: a `frame` (title, value, delta chip, period
 * selector, table, export, expand), annotations, targets, scenario shading, end
 * labels, and the shared tooltip. A call site that passes none of it gets the same
 * chart it got before, drawn better.
 */

export type Row = Record<string, string | number>

/** A row that is guaranteed to carry the axis period. */
type PointRow = Row & { period: string }

/* ------------------------------------------------------------------ */
/* Theme plumbing                                                      */
/* ------------------------------------------------------------------ */

function useAxisTick() {
  const theme = useChartTheme()
  return { fill: theme.muted, fontSize: 9.5, fontFamily: theme.font }
}

function Grid({ vertical = false }: { vertical?: boolean }) {
  const theme = useChartTheme()
  return (
    <CartesianGrid
      stroke={theme.border}
      strokeOpacity={0.55}
      strokeDasharray="1 3"
      vertical={vertical}
      horizontal={!vertical}
    />
  )
}

/**
 * Which tick labels fit, given the width the chart actually has.
 *
 * Expanded, every label is kept: the point of the overlay is that there is room.
 * Inline, the budget is the measured width divided by a minimum label width, so a
 * narrow panel drops labels rather than overlapping them.
 */
function useTicks(points: number, width: number) {
  const expanded = useChartExpanded()
  return useMemo(() => {
    if (expanded) return new Set(Array.from({ length: points }, (_, index) => index))
    return new Set(labelIndices(points, width, 52))
  }, [expanded, points, width])
}

function X({
  dataKey = "period",
  count,
  width,
  angle = 0,
}: {
  dataKey?: string
  count: number
  width: number
  angle?: number
}) {
  const theme = useChartTheme()
  const tick = useAxisTick()
  const keep = useTicks(count, width)
  return (
    <XAxis
      dataKey={dataKey}
      tick={tick}
      axisLine={{ stroke: theme.border }}
      tickLine={false}
      interval={0}
      height={angle ? 46 : 26}
      angle={angle}
      textAnchor={angle ? "end" : "middle"}
      tickFormatter={(value: string | number, index: number) => {
        if (!keep.has(index)) return ""
        const text = String(value)
        return /^\d{4}-\d{2}(-\d{2})?$/.test(text) ? periodTick(text) : text
      }}
    />
  )
}

function Y({
  ticks,
  kind = "money",
  width = 56,
  axisId,
  currency = "USD",
}: {
  ticks: number[]
  kind?: ValueKind
  width?: number
  axisId?: string
  currency?: string
}) {
  const tick = useAxisTick()
  return (
    <YAxis
      yAxisId={axisId}
      tick={tick}
      axisLine={false}
      tickLine={false}
      width={width}
      domain={[ticks[0], ticks[ticks.length - 1]]}
      ticks={ticks}
      tickFormatter={(value: number) => formatValue(value, kind, currency)}
    />
  )
}

/* ------------------------------------------------------------------ */
/* Tooltip                                                             */
/* ------------------------------------------------------------------ */

interface TipEntry {
  dataKey?: string | number
  name?: string | number
  value?: string | number | null
  color?: string
  payload?: Row
}

/**
 * The tooltip.
 *
 * One row per series with the value, the point before it and the change, plus the
 * period as a heading. It is plain DOM rather than a styled div so the numbers
 * line up in tabular figures and a negative change can be red without recolouring
 * the label beside it.
 *
 * The prior point is found by the row's own period in the data the chart was
 * given, not recomputed: the tooltip only ever reports what the chart already had.
 */
function TermTooltip({
  active,
  payload,
  label,
  kind,
  currency,
  series,
  betterWhen,
  data,
}: {
  active?: boolean
  payload?: TipEntry[]
  label?: string | number
  kind: ValueKind
  currency: string
  series: SeriesLike[]
  betterWhen: "up" | "down"
  data: Row[]
}) {
  if (!active || !payload?.length) return null
  const rows = payload.filter((entry) => entry.value !== undefined && entry.value !== null)
  if (!rows.length) return null
  const colorOf = (entry: TipEntry) => series.find((item) => item.key === String(entry.dataKey))?.color ?? entry.color ?? "var(--foreground)"
  const nameOf = (entry: TipEntry) => series.find((item) => item.key === String(entry.dataKey))?.name ?? String(entry.name ?? entry.dataKey)
  const index = data.findIndex((row) => String(row.period) === String(label))
  const priorRow = index > 0 ? data[index - 1] : undefined
  return (
    <div className="pointer-events-none border border-amber/40 bg-popover px-2 py-1.5 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.85)]">
      <div className="mb-1 flex items-baseline justify-between gap-3 font-mono text-[9px] tracking-[0.14em] text-amber uppercase">
        <span>{/^\d{4}-\d{2}/.test(String(label)) ? periodTick(String(label)) : String(label ?? "")}</span>
        {priorRow ? <span className="tracking-normal text-muted-foreground normal-case">vs {periodTick(String(priorRow.period))}</span> : null}
      </div>
      <table className="border-collapse">
        <tbody>
          {rows.map((entry, order) => {
            const value = Number(entry.value)
            const key = String(entry.dataKey)
            const rawPrior = priorRow?.[key]
            const prior = typeof rawPrior === "number" ? rawPrior : null
            const change = prior === null || prior === 0 ? null : (value - prior) / Math.abs(prior)
            const good = change === null ? null : betterWhen === "up" ? change >= 0 : change <= 0
            return (
              <tr key={`${key}-${order}`}>
                <td className="pr-2 align-middle">
                  <span className="inline-block size-1.5" style={{ background: colorOf(entry) }} aria-hidden />
                </td>
                <td className="pr-2 text-[10.5px] whitespace-nowrap text-muted-foreground">{nameOf(entry)}</td>
                <td className="text-right font-mono text-[11px] tabular-nums whitespace-nowrap">{formatValueFull(value, kind, currency)}</td>
                <td className="pl-2 text-right font-mono text-[9.5px] tabular-nums whitespace-nowrap">
                  {change === null ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <span className={good ? "text-up" : "text-down"}>
                      {change > 0 ? "▲" : change < 0 ? "▼" : "="} {Math.abs(change * 100).toFixed(1)}%
                    </span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function tipProps(theme: ChartTheme) {
  return {
    contentStyle: {
      background: "transparent",
      border: "none",
      padding: 0,
      boxShadow: "none",
    },
    // A dashed hairline crosshair in the accent, so it reads as a guide rather
    // than as another series.
    cursor: { stroke: theme.amber, strokeOpacity: 0.38, strokeDasharray: "3 3", strokeWidth: 1 },
    wrapperStyle: { outline: "none", zIndex: 30 },
  }
}

function TooltipFor({
  theme,
  data,
  series,
  kind = "money",
  currency = "USD",
  betterWhen = "up",
}: {
  theme: ChartTheme
  data: Row[]
  series: SeriesLike[]
  kind?: ValueKind
  currency?: string
  betterWhen?: "up" | "down"
}) {
  return (
    <Tooltip
      {...tipProps(theme)}
      content={(props) => (
        <TermTooltip
          active={props.active}
          payload={props.payload as unknown as TipEntry[] | undefined}
          label={props.label as string | number | undefined}
          kind={kind}
          currency={currency}
          series={series}
          betterWhen={betterWhen}
          data={data}
        />
      )}
    />
  )
}

/* ------------------------------------------------------------------ */
/* Last-value end labels                                               */
/* ------------------------------------------------------------------ */

/**
 * Only the final point is labelled, so the line itself stays clean.
 *
 * The label is drawn a few pixels to the right of the last dot, in the series'
 * own colour, with a faint plate behind it so it stays readable where the line
 * runs through it.
 */
function endLabelContent(
  total: number,
  theme: ChartTheme,
  series: Series[],
  kind: ValueKind,
  currency: string,
) {
  const colorOf = (key: string) => series.find((item) => item.key === key)?.color ?? theme.foreground
  const LastValue = (props: { x?: number | string; y?: number | string; value?: unknown; index?: number; dataKey?: string | number }) => {
    const { x, y, value, dataKey, index } = props
    if (index !== total - 1) return null
    if (typeof value !== "number" || !Number.isFinite(value)) return null
    const text = formatValue(value, kind, currency)
    const width = text.length * 5.6 + 6
    return (
      <g>
        <rect x={Number(x) + 3} y={Number(y) - 7} width={width} height={13} fill={theme.card} fillOpacity={0.82} rx={1} />
        <text
          x={Number(x) + 5}
          y={Number(y) + 3}
          fill={colorOf(String(dataKey))}
          fontFamily={theme.font}
          fontSize={9.5}
          textAnchor="start"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {text}
        </text>
      </g>
    )
  }
  LastValue.displayName = "LastValueLabel"
  return LastValue
}

/* ------------------------------------------------------------------ */
/* ChartBox — the original wrapper, kept for compatibility             */
/* ------------------------------------------------------------------ */

export function ChartBox({
  height = "h-56",
  empty,
  children,
  emptyLabel = "No closed months in this window. Enter a statement to draw the chart.",
}: {
  height?: string
  empty?: boolean
  children: ReactElement
  emptyLabel?: string
}) {
  if (empty) return <p className="px-2 py-8 text-sm text-muted-foreground">{emptyLabel}</p>
  return (
    <div className={height}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  )
}

export interface Series extends SeriesLike {
  color: string
}

/** The frame props a chart accepts, so a desk can title and frame it in place. */
export type FrameProps = Omit<ChartFrameProps, "children" | "series">

/* ------------------------------------------------------------------ */
/* Line                                                                */
/* ------------------------------------------------------------------ */

export function TermLine({
  data,
  series,
  height = "h-56",
  dual = false,
  zeroLine = false,
  frame,
  kind = "money",
  currency = "USD",
  annotations,
  target,
  targetLabel,
  scenarioFrom,
  endLabels = true,
  betterWhen = "up",
  autoDirectionColor = false,
  csv,
  table,
}: {
  data: Row[]
  series: Series[]
  height?: string
  dual?: boolean
  zeroLine?: boolean
  frame?: FrameProps
  kind?: ValueKind
  currency?: string
  annotations?: Annotation[]
  target?: number | null
  targetLabel?: string
  scenarioFrom?: string | null
  endLabels?: boolean
  betterWhen?: "up" | "down"
  /**
   * Colour the single line green when the window ends up and red when it ends down.
   *
   * Only meaningful for a one-series line: with two lines there is no single
   * direction to report, so the flag is ignored and the caller's colours stand.
   */
  autoDirectionColor?: boolean
  csv?: string
  table?: ReactNode
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const selection = useChartSelection()
  const { ref, width } = useWidth<HTMLDivElement>()
  const shown = series.filter((item) => selection.visible(item.key))
  const values = useMemo(
    () => data.flatMap((row) => shown.map((item) => Number(row[item.key] ?? 0))).filter((value) => Number.isFinite(value)),
    [data, shown],
  )
  const scale = useMemo(() => niceTicks(Math.min(0, ...values), Math.max(0, ...values), 4), [values])
  const split = useMemo(() => splitScenario(data as PointRow[], scenarioFrom), [data, scenarioFrom])
  const marks = useMemo(() => visibleAnnotations(data as PointRow[], annotations), [annotations, data])
  const empty = data.length === 0
  /**
   * The directional repaint. A single series whose window ends away from where it
   * opened is redrawn in the up or down colour; a flat window keeps the caller's
   * colour rather than claiming a direction it does not have.
   */
  const direction = useMemo(() => {
    if (!autoDirectionColor || shown.length !== 1) return null
    const line = data.map((row) => Number(row[shown[0].key] ?? 0)).filter((value) => Number.isFinite(value))
    if (line.length < 2 || line[0] === line[line.length - 1]) return null
    return line[line.length - 1] > line[0] ? theme.up : theme.down
  }, [autoDirectionColor, data, shown, theme.down, theme.up])
  const colorFor = (item: Series) => (direction && item.key === shown[0]?.key ? direction : item.color)
  const chart = (
    <div ref={ref} className={height}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 12, right: endLabels ? 52 : 12, left: 0, bottom: 0 }}>
          <Grid />
          <X count={data.length} width={width} />
          <Y ticks={scale.ticks} kind={kind} currency={currency} axisId={dual ? "left" : undefined} />
          {dual ? (
            <YAxis
              yAxisId="right"
              orientation="right"
              tick={{ fill: theme.muted, fontSize: 9.5, fontFamily: theme.font }}
              axisLine={false}
              tickLine={false}
              width={44}
              tickFormatter={(value: number) => formatValue(value, "percent", currency)}
            />
          ) : null}
          {scenarioFrom && split.scenario.length > 1 ? (
            <ReferenceArea
              x1={split.scenario[0].period as string}
              x2={split.scenario[split.scenario.length - 1].period as string}
              fill={theme.palette[0]}
              fillOpacity={0.06}
              stroke={theme.palette[0]}
              strokeOpacity={0.25}
              strokeDasharray="3 3"
            />
          ) : null}
          {zeroLine ? <ReferenceLine y={0} stroke={theme.border} /> : null}
          {targetInRange(scale.ticks, target) ? (
            <ReferenceLine
              y={target as number}
              stroke={theme.amber}
              strokeDasharray="4 3"
              ifOverflow="extendDomain"
              label={{
                value: targetLabel ?? `target ${formatValue(target as number, kind, currency)}`,
                position: "insideTopRight",
                fill: theme.amber,
                fontSize: 9,
                fontFamily: theme.font,
              }}
            />
          ) : null}
          {marks.map((mark) => (
            <ReferenceLine
              key={`${mark.period}-${mark.label}`}
              x={mark.period}
              stroke={mark.tone === "down" ? theme.down : mark.tone === "up" ? theme.up : theme.muted}
              strokeDasharray="2 2"
              strokeOpacity={0.7}
              label={{ value: mark.label, position: "top", fill: theme.muted, fontSize: 9, fontFamily: theme.font }}
            />
          ))}
          <TooltipFor theme={theme} data={data} series={shown} kind={kind} currency={currency} betterWhen={betterWhen} />
          {shown.map((item, index) => (
            <Line
              key={item.key}
              yAxisId={dual ? (index > 0 ? "right" : "left") : undefined}
              type={theme.curve}
              dataKey={item.key}
              name={item.name}
              stroke={colorFor(item)}
              strokeWidth={1.8}
              strokeOpacity={selection.opacity(item.key)}
              dot={endDot(data.length, colorFor(item))}
              activeDot={hoverRing(colorFor(item))}
              isAnimationActive={!reduced}
              animationDuration={420}
              animationEasing="ease-out"
            >
              {endLabels ? <LabelList dataKey={item.key} content={endLabelContent(data.length, theme, shown, kind, currency)} /> : null}
            </Line>
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
  if (!frame) return empty ? <p className="px-2 py-8 text-sm text-muted-foreground">No closed months in this window.</p> : chart
  return (
    <ChartFrame
      {...frame}
      series={series}
      state={frame.state ?? (empty ? "empty" : "ready")}
      table={frame.table ?? table}
      csv={frame.csv ?? csv}
      height={height}
    >
      {chart}
    </ChartFrame>
  )
}

/* ------------------------------------------------------------------ */
/* Area                                                                */
/* ------------------------------------------------------------------ */

export function TermArea({
  data,
  dataKey,
  name,
  color,
  height = "h-56",
  frame,
  kind = "money",
  currency = "USD",
  annotations,
  target,
  targetLabel,
  scenarioFrom,
  endLabels = true,
  autoDirectionColor = false,
  csv,
  table,
}: {
  data: Row[]
  dataKey: string
  name: string
  color?: string
  height?: string
  frame?: FrameProps
  kind?: ValueKind
  currency?: string
  annotations?: Annotation[]
  target?: number | null
  targetLabel?: string
  scenarioFrom?: string | null
  endLabels?: boolean
  /**
   * Colour the stroke and the gradient green when the window ends up and red when
   * it ends down. A flat window keeps the caller's colour.
   */
  autoDirectionColor?: boolean
  csv?: string
  table?: ReactNode
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const gradientId = useId().replace(/:/g, "")
  const { ref, width } = useWidth<HTMLDivElement>()
  const values = data.map((row) => Number(row[dataKey] ?? 0)).filter((value) => Number.isFinite(value))
  const stroke = autoDirectionColor ? directionStroke(theme, values) : color ?? theme.palette[0]
  const series: Series[] = [{ key: dataKey, name, color: stroke }]
  const scale = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 4)
  const split = splitScenario(data as PointRow[], scenarioFrom)
  const marks = visibleAnnotations(data as PointRow[], annotations)
  const empty = data.length === 0
  const chart = (
    <div ref={ref} className={height}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: endLabels ? 52 : 12, left: 0, bottom: 0 }}>
          <defs>
            {/* A gradient toward the panel, never a flat block of colour. */}
            <linearGradient id={`area-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.38} />
              <stop offset="65%" stopColor={stroke} stopOpacity={0.1} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <Grid />
          <X count={data.length} width={width} />
          <Y ticks={scale.ticks} kind={kind} currency={currency} />
          {scenarioFrom && split.scenario.length > 1 ? (
            <ReferenceArea
              x1={split.scenario[0].period as string}
              x2={split.scenario[split.scenario.length - 1].period as string}
              fill={theme.palette[0]}
              fillOpacity={0.05}
              stroke={theme.palette[0]}
              strokeOpacity={0.22}
              strokeDasharray="3 3"
            />
          ) : null}
          {targetInRange(scale.ticks, target) ? (
            <ReferenceLine
              y={target as number}
              stroke={theme.amber}
              strokeDasharray="4 3"
              label={{
                value: targetLabel ?? `target ${formatValue(target as number, kind, currency)}`,
                position: "insideTopRight",
                fill: theme.amber,
                fontSize: 9,
                fontFamily: theme.font,
              }}
            />
          ) : null}
          {marks.map((mark) => (
            <ReferenceLine
              key={`${mark.period}-${mark.label}`}
              x={mark.period}
              stroke={theme.muted}
              strokeDasharray="2 2"
              strokeOpacity={0.7}
              label={{ value: mark.label, position: "top", fill: theme.muted, fontSize: 9, fontFamily: theme.font }}
            />
          ))}
          <TooltipFor theme={theme} data={data} series={series} kind={kind} currency={currency} />
          <Area
            type={theme.curve}
            dataKey={dataKey}
            name={name}
            stroke={stroke}
            strokeWidth={1.8}
            fill={`url(#area-${gradientId})`}
            dot={endDot(data.length, stroke)}
            activeDot={hoverRing(stroke)}
            isAnimationActive={!reduced}
            animationDuration={460}
            animationEasing="ease-out"
          >
            {endLabels ? <LabelList dataKey={dataKey} content={endLabelContent(data.length, theme, series, kind, currency)} /> : null}
          </Area>
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
  if (!frame) return empty ? <p className="px-2 py-8 text-sm text-muted-foreground">No closed months in this window.</p> : chart
  return (
    <ChartFrame
      {...frame}
      series={series}
      state={frame.state ?? (empty ? "empty" : "ready")}
      table={frame.table ?? table}
      csv={frame.csv ?? csv}
      height={height}
    >
      {chart}
    </ChartFrame>
  )
}

/* ------------------------------------------------------------------ */
/* Bars                                                                */
/* ------------------------------------------------------------------ */

export function TermBars({
  data,
  series,
  height = "h-56",
  frame,
  kind = "money",
  currency = "USD",
  stacked = false,
  target,
  targetLabel,
  annotations,
  betterWhen = "up",
  table,
  csv,
}: {
  data: Row[]
  series: Series[]
  height?: string
  frame?: FrameProps
  kind?: ValueKind
  currency?: string
  stacked?: boolean
  target?: number | null
  targetLabel?: string
  annotations?: Annotation[]
  betterWhen?: "up" | "down"
  table?: ReactNode
  csv?: string
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const selection = useChartSelection()
  const { ref, width } = useWidth<HTMLDivElement>()
  const shown = series.filter((item) => selection.visible(item.key))
  const values = data.flatMap((row) => shown.map((item) => Number(row[item.key] ?? 0))).filter((value) => Number.isFinite(value))
  const scale = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 4)
  const marks = visibleAnnotations(data as PointRow[], annotations)
  const empty = data.length === 0
  const chart = (
    <div ref={ref} className={height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }} barCategoryGap="22%">
          <Grid />
          <X count={data.length} width={width} />
          <Y ticks={scale.ticks} kind={kind} currency={currency} />
          {targetInRange(scale.ticks, target) ? (
            <ReferenceLine
              y={target as number}
              stroke={theme.amber}
              strokeDasharray="4 3"
              label={{
                value: targetLabel ?? `target ${formatValue(target as number, kind, currency)}`,
                position: "insideTopRight",
                fill: theme.amber,
                fontSize: 9,
                fontFamily: theme.font,
              }}
            />
          ) : null}
          {marks.map((mark) => (
            <ReferenceLine
              key={`${mark.period}-${mark.label}`}
              x={mark.period}
              stroke={theme.muted}
              strokeDasharray="2 2"
              label={{ value: mark.label, position: "top", fill: theme.muted, fontSize: 9, fontFamily: theme.font }}
            />
          ))}
          <TooltipFor theme={theme} data={data} series={shown} kind={kind} currency={currency} betterWhen={betterWhen} />
          {shown.map((item) => (
            <Bar
              key={item.key}
              dataKey={item.key}
              name={item.name}
              fill={item.color}
              fillOpacity={selection.opacity(item.key)}
              stackId={stacked ? "a" : undefined}
              maxBarSize={stacked ? 26 : 18}
              radius={stacked ? [0, 0, 0, 0] : [2, 2, 0, 0]}
              isAnimationActive={!reduced}
              animationDuration={420}
              animationEasing="ease-out"
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
  if (!frame) return empty ? <p className="px-2 py-8 text-sm text-muted-foreground">No closed months in this window.</p> : chart
  return (
    <ChartFrame
      {...frame}
      series={series}
      state={frame.state ?? (empty ? "empty" : "ready")}
      table={frame.table ?? table}
      csv={frame.csv ?? csv}
      height={height}
    >
      {chart}
    </ChartFrame>
  )
}

/* ------------------------------------------------------------------ */
/* Stacked composition                                                 */
/* ------------------------------------------------------------------ */

export function TermStacked({
  data,
  series,
  height = "h-56",
  area = false,
  frame,
  kind = "money",
  currency = "USD",
  stacked = false,
  target,
  targetLabel,
  table,
  csv,
}: {
  data: Row[]
  series: Series[]
  height?: string
  area?: boolean
  frame?: FrameProps
  kind?: ValueKind
  currency?: string
  stacked?: boolean
  target?: number | null
  targetLabel?: string
  table?: ReactNode
  csv?: string
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const selection = useChartSelection()
  const gradientId = useId().replace(/:/g, "")
  const { ref, width } = useWidth<HTMLDivElement>()
  const shown = series.filter((item) => selection.visible(item.key))
  const totals = data.map((row) => shown.reduce((sum, item) => sum + Number(row[item.key] ?? 0), 0))
  const scale = niceTicks(Math.min(0, ...totals), Math.max(0, ...totals), 4)
  const empty = data.length === 0
  const Chart = area ? AreaChart : BarChart
  return (
    <ChartFrame
      {...(frame ?? {})}
      series={series}
      state={(frame?.state ?? (empty ? "empty" : "ready")) as ChartFrameProps["state"]}
      table={frame?.table ?? table}
      csv={frame?.csv ?? csv}
      height={height}
      className={frame ? frame.className : "min-w-0"}
    >
      {empty ? (
        <p className="px-2 py-8 text-sm text-muted-foreground">No closed months in this window.</p>
      ) : (
        <div ref={ref} className={height}>
          <ResponsiveContainer width="100%" height="100%">
            <Chart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
              <defs>
                {shown.map((item, index) => (
                  <linearGradient key={item.key} id={`stack-${gradientId}-${index}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={item.color} stopOpacity={0.62} />
                    <stop offset="100%" stopColor={item.color} stopOpacity={0.22} />
                  </linearGradient>
                ))}
              </defs>
              <Grid />
              <X count={data.length} width={width} />
              <Y ticks={scale.ticks} kind={kind} currency={currency} />
              {targetInRange(scale.ticks, target) ? (
                <ReferenceLine
                  y={target as number}
                  stroke={theme.amber}
                  strokeDasharray="4 3"
                  label={{
                    value: targetLabel ?? `target ${formatValue(target as number, kind, currency)}`,
                    position: "insideTopRight",
                    fill: theme.amber,
                    fontSize: 9,
                    fontFamily: theme.font,
                  }}
                />
              ) : null}
              <TooltipFor theme={theme} data={data} series={shown} kind={kind} currency={currency} />
              {shown.map((item, index) =>
                area ? (
                  <Area
                    key={item.key}
                    type={theme.curve}
                    dataKey={item.key}
                    name={item.name}
                    stackId="a"
                    stroke={item.color}
                    strokeWidth={1.4}
                    fill={`url(#stack-${gradientId}-${index})`}
                    fillOpacity={selection.opacity(item.key)}
                    isAnimationActive={!reduced}
                    animationDuration={440}
                  />
                ) : (
                  <Bar
                    key={item.key}
                    dataKey={item.key}
                    name={item.name}
                    stackId="a"
                    fill={item.color}
                    fillOpacity={selection.opacity(item.key)}
                    maxBarSize={stacked ? 34 : 24}
                    // Only the top segment of a stack gets the rounded corner.
                    radius={index === shown.length - 1 ? [2, 2, 0, 0] : [0, 0, 0, 0]}
                    isAnimationActive={!reduced}
                    animationDuration={420}
                  />
                ),
              )}
            </Chart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartFrame>
  )
}

/* ------------------------------------------------------------------ */
/* Horizontal bars                                                     */
/* ------------------------------------------------------------------ */

export function TermHBar({
  data,
  color,
  height = "h-56",
  moneyAxis = true,
  frame,
  perPointColors = false,
  currency = "USD",
}: {
  data: { name: string; value: number; color?: string }[]
  color?: string
  height?: string
  moneyAxis?: boolean
  frame?: FrameProps
  perPointColors?: boolean
  currency?: string
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const fill = color ?? theme.palette[0]
  const scale = niceTicks(0, Math.max(0, ...data.map((row) => row.value)), 3)
  const empty = data.length === 0
  const chart = (
    <div className={height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 44, left: 4, bottom: 0 }}>
          <Grid vertical />
          <XAxis
            type="number"
            tick={{ fill: theme.muted, fontSize: 9.5, fontFamily: theme.font }}
            axisLine={{ stroke: theme.border }}
            tickLine={false}
            domain={[scale.domain[0], scale.domain[1]]}
            ticks={scale.ticks}
            tickFormatter={(value: number) => formatValue(value, moneyAxis ? "money" : "number", currency)}
          />
          <YAxis
            type="category"
            dataKey="name"
            tick={{ fill: theme.muted, fontSize: 9.5, fontFamily: theme.font }}
            axisLine={false}
            tickLine={false}
            width={112}
          />
          <Tooltip
            {...tipProps(theme)}
            cursor={{ fill: theme.foreground, fillOpacity: 0.04 }}
            content={(props) => {
              const rows = (props.payload as unknown as TipEntry[] | undefined) ?? []
              if (!props.active || !rows.length) return null
              const row = rows[0]
              return (
                <div className="pointer-events-none border border-border bg-popover px-2 py-1 shadow-lg">
                  <div className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">{String(row?.payload?.name ?? "")}</div>
                  <div className="font-mono text-[11px] tabular-nums">
                    {formatValueFull(Number(row?.value ?? 0), moneyAxis ? "money" : "number", currency)}
                  </div>
                </div>
              )
            }}
          />
          <Bar dataKey="value" name="Value" maxBarSize={13} radius={[0, 2, 2, 0]} isAnimationActive={!reduced} animationDuration={420}>
            {perPointColors ? data.map((row, index) => <Cell key={index} fill={row.color ?? theme.palette[index % theme.palette.length]} />) : null}
            <LabelList
              dataKey="value"
              position="right"
              formatter={(value: unknown) => formatValue(Number(value ?? 0), moneyAxis ? "money" : "number", currency)}
              style={{ fill: theme.muted, fontSize: 9, fontFamily: theme.font, fontVariantNumeric: "tabular-nums" }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
  if (!frame) return empty ? <p className="px-2 py-8 text-sm text-muted-foreground">Nothing to rank yet.</p> : chart
  return (
    <ChartFrame
      {...frame}
      series={[{ key: "value", name: frame.title ? String(frame.title) : "Value", color: fill }]}
      state={frame.state ?? (empty ? "empty" : "ready")}
      height={height}
    >
      {chart}
    </ChartFrame>
  )
}

/* ------------------------------------------------------------------ */
/* Waterfall — the P&L bridge                                          */
/* ------------------------------------------------------------------ */

export interface WaterfallStep {
  name: string
  base: number
  rise: number
  fall: number
  /** A subtotal column: it starts at zero and lands on a total. */
  total?: boolean
  /** The signed change the step represents, for the label under the bar. */
  delta?: number
}

/**
 * The P&L bridge.
 *
 * Each step floats from where the running total already sits, a rise in green and
 * a fall in red, with a hairline rail joining one step to the next so the eye can
 * follow the bridge rather than re-find the baseline each time. Totals are drawn
 * from zero in the neutral ink, because a total is a position, not a movement.
 */
export function TermWaterfall({
  data,
  height = "h-60",
  frame,
  currency = "USD",
  kind = "money",
}: {
  data: (WaterfallStep | { name: string; base: number; rise: number; fall: number })[]
  height?: string
  frame?: FrameProps
  currency?: string
  kind?: ValueKind
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const { ref, width } = useWidth<HTMLDivElement>()
  const steps: (WaterfallStep & { delta: number })[] = data.map((row) => {
    const total = "total" in row ? Boolean(row.total) : row.base === 0
    const delta = "delta" in row && typeof row.delta === "number" ? row.delta : row.rise > 0 ? row.rise : -row.fall
    return { name: row.name, base: row.base, rise: row.rise, fall: row.fall, total, delta }
  })
  const tops = steps.map((step) => Math.max(step.base + step.rise, step.base + step.fall, step.base))
  const scale = niceTicks(Math.min(0, ...steps.map((step) => step.base)), Math.max(0, ...tops), 4)
  const empty = steps.length === 0
  const chart = (
    <div ref={ref} className={height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={steps} margin={{ top: 14, right: 8, left: 0, bottom: 0 }} barCategoryGap="26%">
          <Grid />
          <X dataKey="name" count={steps.length} width={width} angle={-16} />
          <Y ticks={scale.ticks} kind={kind} currency={currency} />
          <Tooltip
            {...tipProps(theme)}
            cursor={{ fill: theme.foreground, fillOpacity: 0.04 }}
            content={(props) => {
              const rows = (props.payload as unknown as TipEntry[] | undefined) ?? []
              if (!props.active || !rows.length) return null
              const step = rows[0]?.payload as unknown as (WaterfallStep & { delta: number }) | undefined
              if (!step) return null
              return (
                <div className="pointer-events-none border border-border bg-popover px-2 py-1 shadow-lg">
                  <div className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">{step.name}</div>
                  <div className="font-mono text-[11px] tabular-nums">
                    {step.total ? "ends at " : "change "}
                    <span className={step.total ? "" : step.delta >= 0 ? "text-up" : "text-down"}>
                      {step.total ? formatValueFull(step.base + step.rise - step.fall, kind, currency) : formatValueFull(step.delta, kind, currency)}
                    </span>
                  </div>
                </div>
              )
            }}
          />
          <Bar dataKey="base" stackId="a" fill="transparent" legendType="none" isAnimationActive={reduced ? false : true} animationDuration={380} />
          <Bar dataKey="rise" stackId="a" name="Up" maxBarSize={44} radius={[2, 2, 0, 0]} isAnimationActive={!reduced} animationDuration={420}>
            {steps.map((step, index) => (
              <Cell key={index} fill={step.total ? theme.foreground : theme.up} fillOpacity={step.total ? 0.35 : 0.92} />
            ))}
          </Bar>
          <Bar dataKey="fall" stackId="a" name="Down" maxBarSize={44} radius={[2, 2, 0, 0]} isAnimationActive={!reduced} animationDuration={420}>
            {steps.map((step, index) => (
              <Cell key={index} fill={theme.down} fillOpacity={0.9} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
  if (!frame) return empty ? <p className="px-2 py-8 text-sm text-muted-foreground">No month to bridge.</p> : chart
  return (
    <ChartFrame
      {...frame}
      series={[
        { key: "rise", name: "Adds", color: theme.up },
        { key: "fall", name: "Takes away", color: theme.down },
      ]}
      state={frame.state ?? (empty ? "empty" : "ready")}
      height={height}
    >
      {chart}
    </ChartFrame>
  )
}

/* ------------------------------------------------------------------ */
/* Combo — bars and a rate line                                        */
/* ------------------------------------------------------------------ */

export function TermCombo({
  data,
  height = "h-56",
  frame,
  currency = "USD",
  barName = "Revenue",
  lineName = "Gross margin",
}: {
  data: { period: string; revenue: number; grossMargin: number }[]
  height?: string
  frame?: FrameProps
  currency?: string
  barName?: string
  lineName?: string
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const { ref, width } = useWidth<HTMLDivElement>()
  const bar = theme.palette[0]
  const rate = theme.palette[1]
  const scale = niceTicks(0, Math.max(0, ...data.map((row) => row.revenue)), 4)
  const empty = data.length === 0
  const chart = (
    <div ref={ref} className={height}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 46, left: 0, bottom: 0 }} barCategoryGap="26%">
          <Grid />
          <X count={data.length} width={width} />
          <Y ticks={scale.ticks} kind="money" currency={currency} axisId="left" />
          <YAxis
            yAxisId="right"
            orientation="right"
            tick={{ fill: theme.muted, fontSize: 9.5, fontFamily: theme.font }}
            axisLine={false}
            tickLine={false}
            width={40}
            tickFormatter={(value: number) => formatValue(value, "percent", currency)}
          />
          <TooltipFor
            theme={theme}
            data={data as unknown as Row[]}
            series={[
              { key: "revenue", name: barName, color: bar },
              { key: "grossMargin", name: lineName, color: rate },
            ]}
            kind="money"
            currency={currency}
          />
          <Bar yAxisId="left" dataKey="revenue" name={barName} fill={bar} maxBarSize={20} radius={[2, 2, 0, 0]} isAnimationActive={!reduced} animationDuration={420} />
          <Line
            yAxisId="right"
            type={theme.curve}
            dataKey="grossMargin"
            name={lineName}
            stroke={rate}
            strokeWidth={1.8}
            dot={false}
            activeDot={{ r: 3, strokeWidth: 0, fill: rate }}
            isAnimationActive={!reduced}
            animationDuration={460}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
  if (!frame) return empty ? <p className="px-2 py-8 text-sm text-muted-foreground">No closed months in this window.</p> : chart
  return (
    <ChartFrame
      {...frame}
      series={[
        { key: "revenue", name: barName, color: bar },
        { key: "grossMargin", name: lineName, color: rate },
      ]}
      state={frame.state ?? (empty ? "empty" : "ready")}
      height={height}
    >
      {chart}
    </ChartFrame>
  )
}

/* ------------------------------------------------------------------ */
/* Sparkline — unchanged on purpose                                    */
/* ------------------------------------------------------------------ */

/** Unchanged on purpose: the sparkline keeps its own behaviour. */
export function Spark({ data, color }: { data: number[]; color?: string }) {
  const theme = useChartTheme()
  const rows = data.map((value, index) => ({ index, value }))
  if (!rows.length) return <span className="text-muted-foreground">—</span>
  return (
    <div className="h-7 w-24">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows}>
          <Line type={theme.curve} dataKey="value" stroke={color ?? theme.palette[0]} strokeWidth={1.3} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Mini trend — the same job a sparkline does, with an axis and a label */
/* ------------------------------------------------------------------ */

/**
 * A small trend that is not a sparkline: it keeps its own value label, a zero
 * baseline where the data crosses one, and a tooltip. Use it where a reader needs
 * to read a number off the line rather than only see its shape.
 */
export function TermMiniTrend({
  data,
  dataKey,
  name,
  color,
  height = "h-20",
  kind = "money",
  currency = "USD",
}: {
  data: Row[]
  dataKey: string
  name: string
  color?: string
  height?: string
  kind?: ValueKind
  currency?: string
}) {
  const theme = useChartTheme()
  const stroke = color ?? theme.palette[0]
  const gradientId = useId().replace(/:/g, "")
  const series: Series[] = [{ key: dataKey, name, color: stroke }]
  if (!data.length) return <p className="px-1 py-4 text-[11px] text-muted-foreground">No months in this window.</p>
  return (
    <div className={cn(height, "min-w-0")}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 40, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`mini-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.3} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <XAxis dataKey="period" hide />
          <YAxis hide domain={["auto", "auto"]} />
          <TooltipFor theme={theme} data={data} series={series} kind={kind} currency={currency} />
          <Area type={theme.curve} dataKey={dataKey} name={name} stroke={stroke} strokeWidth={1.4} fill={`url(#mini-${gradientId})`}>
            <LabelList dataKey={dataKey} content={endLabelContent(data.length, theme, series, kind, currency)} />
          </Area>
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Small multiples                                                     */
/* ------------------------------------------------------------------ */

export interface MultiplePanel {
  name: string
  /** An optional note under the panel title, e.g. the latest reading. */
  note?: string
  data: Row[]
}

/**
 * Small multiples: one panel per company, all on the same y-axis.
 *
 * The shared domain is the whole point — a set of panels each scaled to itself
 * looks tidy and tells the reader nothing. Every panel is given the union of the
 * plotted values, so a taller line really is a bigger number.
 */
export function TermSmallMultiples({
  panels,
  dataKey,
  label,
  color,
  height = "h-24",
  columns = 3,
  kind = "money",
  currency = "USD",
  frame,
}: {
  panels: MultiplePanel[]
  dataKey: string
  label: string
  color?: string
  height?: string
  columns?: number
  kind?: ValueKind
  currency?: string
  frame?: FrameProps
}) {
  const theme = useChartTheme()
  const stroke = color ?? theme.palette[0]
  const all = panels.flatMap((panel) => panel.data.map((row) => Number(row[dataKey] ?? 0))).filter((value) => Number.isFinite(value))
  const scale = niceTicks(Math.min(0, ...all), Math.max(0, ...all), 3)
  const empty = panels.length === 0
  const grid = (
    <div
      className="grid gap-x-3 gap-y-2"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {panels.map((panel) => {
        const values = panel.data.map((row) => Number(row[dataKey] ?? 0))
        const last = values[values.length - 1] ?? 0
        const first = values[0] ?? 0
        const change = first === 0 ? null : (last - first) / Math.abs(first)
        return (
          <div key={panel.name} className="min-w-0 border border-border/70 bg-card/40 px-1.5 pt-1 pb-0.5">
            <div className="flex items-baseline justify-between gap-1">
              <span className="truncate font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase" title={panel.name}>
                {panel.name}
              </span>
              <span className="shrink-0 font-mono text-[10px] tabular-nums">{formatValue(last, kind, currency)}</span>
            </div>
            <div className={height}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={panel.data} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
                  <YAxis hide domain={[scale.domain[0], scale.domain[1]]} />
                  <TooltipFor
                    theme={theme}
                    data={panel.data}
                    series={[{ key: dataKey, name: panel.name, color: stroke }]}
                    kind={kind}
                    currency={currency}
                  />
                  <Area type={theme.curve} dataKey={dataKey} stroke={stroke} strokeWidth={1.3} fill={stroke} fillOpacity={0.14} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <div className="flex items-baseline justify-between font-mono text-[8.5px] text-muted-foreground">
              <span className="truncate">{panel.note ?? label}</span>
              {change !== null ? (
                <span className={change >= 0 ? "text-up" : "text-down"}>
                  {change > 0 ? "▲" : change < 0 ? "▼" : "="} {Math.abs(change * 100).toFixed(0)}%
                </span>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
  if (!frame) return empty ? <p className="px-2 py-6 text-sm text-muted-foreground">No companies to compare.</p> : grid
  return (
    <ChartFrame
      {...frame}
      series={[{ key: dataKey, name: label, color: stroke }]}
      state={frame.state ?? (empty ? "empty" : "ready")}
      height="h-auto"
    >
      {grid}
    </ChartFrame>
  )
}

/* ------------------------------------------------------------------ */
/* Scenario fan                                                        */
/* ------------------------------------------------------------------ */

/**
 * Actual history plus a scenario continuation.
 *
 * The months that happened are drawn solid; the months that are arithmetic are
 * dashed and shaded, and the frame is told which month the join is at so the note
 * says so in words rather than relying on the dash alone.
 */
export function TermScenarioFan({
  actual,
  scenario,
  dataKey,
  name,
  color,
  from,
  height = "h-56",
  frame,
  kind = "money",
  currency = "USD",
}: {
  actual: Row[]
  scenario: Row[]
  dataKey: string
  name: string
  color?: string
  from: string
  height?: string
  frame?: FrameProps
  kind?: ValueKind
  currency?: string
}) {
  const theme = useChartTheme()
  const reduced = useReducedMotion()
  const stroke = color ?? theme.palette[0]
  const gradientId = useId().replace(/:/g, "")
  const { ref, width } = useWidth<HTMLDivElement>()
  const joined = useMemo(() => {
    const last = actual[actual.length - 1]
    const rows = [...actual]
    for (const row of scenario) {
      if (last && row.period === last.period) continue
      rows.push({ ...row })
    }
    // The last actual point also seeds the dashed line, so it starts where it left.
    if (last) {
      const seam = rows.findIndex((row) => row.period === last.period)
      if (seam >= 0) rows[seam] = { ...rows[seam], [`${dataKey}__scenario`]: rows[seam][dataKey] }
    }
    return rows
  }, [actual, scenario, dataKey])
  const series: Series[] = [
    { key: dataKey, name, color: stroke },
    { key: `${dataKey}__scenario`, name: `${name} · scenario`, color: theme.amber },
  ]
  const values = joined.flatMap((row) => [Number(row[dataKey] ?? 0), Number(row[`${dataKey}__scenario`] ?? 0)]).filter((value) => Number.isFinite(value))
  const scale = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 4)
  if (!joined.length) return frame ? <ChartFrame {...frame} state="empty" series={series}>{null}</ChartFrame> : null
  return (
    <ChartFrame {...(frame ?? {})} series={series} state={frame?.state ?? "ready"} height={height}>
      <div ref={ref} className={height}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={joined} margin={{ top: 12, right: 46, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={`fan-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={stroke} stopOpacity={0.3} />
                <stop offset="100%" stopColor={stroke} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <Grid />
            <X count={joined.length} width={width} />
            <Y ticks={scale.ticks} kind={kind} currency={currency} />
            <ReferenceArea x1={from} x2={String(joined[joined.length - 1]?.period ?? from)} fill={theme.amber} fillOpacity={0.06} />
            <ReferenceLine x={from} stroke={theme.amber} strokeDasharray="2 3" strokeOpacity={0.8} />
            <TooltipFor theme={theme} data={joined} series={series} kind={kind} currency={currency} />
            <Area type={theme.curve} dataKey={dataKey} name={name} stroke={stroke} strokeWidth={1.8} fill={`url(#fan-${gradientId})`} isAnimationActive={!reduced} />
            <Area
              type={theme.curve}
              dataKey={`${dataKey}__scenario`}
              name={`${name} · scenario`}
              stroke={theme.amber}
              strokeWidth={1.6}
              strokeDasharray="4 3"
              fill={theme.amber}
              fillOpacity={0.1}
              isAnimationActive={!reduced}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </ChartFrame>
  )
}

export { CHART_FALLBACK }
export type { ChartTheme }
export { useChartTheme, usePalette, PALETTE } from "./theme"
