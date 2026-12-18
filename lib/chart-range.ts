/**
 * The timeframe model behind the hero chart header.
 *
 * A hero chart is a figure, the change over the window the reader picked, and a
 * row of range buttons. Everything about that window is arithmetic — which points
 * survive the cut, where the window starts, what the change was — so it lives here
 * as pure functions and the header component only draws the result.
 *
 * The windows are honest about the grain of the data. A monthly series cannot
 * answer "one day" with thirty points, so `1D` and `1W` collapse to the latest
 * close, while a daily series gets the real day and week. Nothing is interpolated
 * to make a range button look busy.
 */

import { formatValueFull, type ValueKind } from "./chart-model"

export type Timeframe = "1D" | "1W" | "1M" | "3M" | "6M" | "YTD" | "1Y" | "3Y" | "5Y" | "ALL"

/** The range bar, in reading order: shortest first, `ALL` last. */
export const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "ALL"]

/** A year of months: the window a hero chart opens on. */
export const DEFAULT_TIMEFRAME: Timeframe = "1Y"

const MONTHLY = /^\d{4}-\d{2}$/
const DAILY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

export function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === "string" && (TIMEFRAMES as string[]).includes(value)
}

/** The button label, and the sentence a reader gets on hover. */
const LABEL: Record<Timeframe, string> = {
  "1D": "1D",
  "1W": "1W",
  "1M": "1M",
  "3M": "3M",
  "6M": "6M",
  YTD: "YTD",
  "1Y": "1Y",
  "3Y": "3Y",
  "5Y": "5Y",
  ALL: "ALL",
}

const NOTE: Record<Timeframe, string> = {
  "1D": "the latest close",
  "1W": "the last week",
  "1M": "the last month",
  "3M": "the last three months",
  "6M": "the last six months",
  YTD: "the year to date",
  "1Y": "the last twelve months",
  "3Y": "the last three years",
  "5Y": "the last five years",
  ALL: "every month on the book",
}

export function timeframeLabel(timeframe: Timeframe) {
  return LABEL[timeframe]
}

/** `the last twelve months` — used under a hero figure and in a range button's title. */
export function timeframeNote(timeframe: Timeframe) {
  return NOTE[timeframe]
}

/** A period as a UTC timestamp. Months read as the first of the month. */
export function periodTimestamp(period: string): number | null {
  const text = String(period)
  if (MONTHLY.test(text)) {
    const [year, month] = text.split("-").map(Number)
    return Date.UTC(year, month - 1, 1)
  }
  if (DAILY.test(text)) {
    const [year, month, day] = text.split("-").map(Number)
    return Date.UTC(year, month - 1, day)
  }
  return null
}

/** True when every period is a `YYYY-MM` month, which is how the book is kept. */
export function isMonthlySeries(periods: string[]) {
  return periods.length > 0 && periods.every((period) => MONTHLY.test(period))
}

/** True when every period is a `YYYY-MM-DD` day, which is how a 1M span is drawn. */
export function isDailySeries(periods: string[]) {
  return periods.length > 0 && periods.every((period) => DAILY.test(period))
}

/** How many months a range button asks for on a monthly series. */
const MONTH_COUNTS: Partial<Record<Timeframe, number>> = {
  "1D": 1,
  "1W": 1,
  "1M": 1,
  "3M": 3,
  "6M": 6,
  "1Y": 12,
  "3Y": 36,
  "5Y": 60,
}

/** The first instant inside the window that ends at `end`. */
function windowStart(end: number, timeframe: Timeframe): number {
  if (timeframe === "ALL") return Number.NEGATIVE_INFINITY
  if (timeframe === "1D") return end
  if (timeframe === "1W") return end - 6 * DAY_MS
  const cursor = new Date(end)
  if (timeframe === "YTD") return Date.UTC(cursor.getUTCFullYear(), 0, 1)
  const months = timeframe === "1M" ? 1 : timeframe === "3M" ? 3 : timeframe === "6M" ? 6 : timeframe === "1Y" ? 12 : timeframe === "3Y" ? 36 : 60
  cursor.setUTCMonth(cursor.getUTCMonth() - months)
  return cursor.getTime()
}

export interface TimeframeWindow {
  /** Inclusive index of the first point inside the window. */
  start: number
  /** Inclusive index of the last point inside the window, or -1 for no points. */
  end: number
}

/**
 * Which slice of a period axis a range button selects.
 *
 * `asOf` is the close the reader is looking at: points after it are dropped before
 * the window is measured, so a book that carries a future month cannot pull the
 * window forward. The end index is therefore always the last point at or before
 * `asOf`, which is what makes the hero figure the figure the desk is reporting.
 */
export function windowIndices(periods: string[], timeframe: Timeframe, asOf?: string): TimeframeWindow {
  if (!periods.length) return { start: 0, end: -1 }
  let end = periods.length - 1
  if (asOf) {
    end = -1
    for (let index = periods.length - 1; index >= 0; index -= 1) {
      if (periods[index] <= asOf) {
        end = index
        break
      }
    }
  }
  if (end < 0) return { start: 0, end: -1 }
  if (timeframe === "ALL") return { start: 0, end }
  if (timeframe === "YTD") {
    const year = periods[end].slice(0, 4)
    const start = periods.findIndex((period) => period.slice(0, 4) === year)
    return { start: start < 0 ? 0 : start, end }
  }
  if (isMonthlySeries(periods)) {
    const count = MONTH_COUNTS[timeframe] ?? 1
    return { start: Math.max(0, end - count + 1), end }
  }
  const endAt = periodTimestamp(periods[end])
  if (endAt === null) return { start: 0, end }
  const from = windowStart(endAt, timeframe)
  let start = 0
  for (let index = end; index >= 0; index -= 1) {
    const at = periodTimestamp(periods[index])
    if (at === null || at < from) {
      start = index + 1
      break
    }
  }
  return { start: Math.min(start, end), end }
}

/** The points a range button selects, in order. */
export function sliceTimeframe<T extends { period: string }>(points: T[], timeframe: Timeframe, asOf?: string): T[] {
  const { start, end } = windowIndices(
    points.map((point) => point.period),
    timeframe,
    asOf,
  )
  if (end < start) return []
  return points.slice(start, end + 1)
}

export interface RangeDelta {
  first: number
  last: number
  /** `last - first`, in the series' own unit. */
  change: number
  /** `change / |first|`, or null when the window opened at zero. */
  changePct: number | null
  direction: "up" | "down" | "flat"
}

/** The change across the window a hero chart is showing. */
export function rangeDelta(points: Record<string, string | number>[], key: string): RangeDelta | null {
  const values = points
    .map((point) => Number(point[key]))
    .filter((value) => Number.isFinite(value))
  if (!values.length) return null
  const first = values[0]
  const last = values[values.length - 1]
  const change = last - first
  return {
    first,
    last,
    change,
    changePct: first === 0 ? null : change / Math.abs(first),
    direction: change > 0 ? "up" : change < 0 ? "down" : "flat",
  }
}

/** Green for up, red for down, muted for flat. Never a categorical colour. */
export function directionVar(direction: RangeDelta["direction"] | null | undefined) {
  if (direction === "up") return "var(--up)"
  if (direction === "down") return "var(--down)"
  return "var(--muted-foreground)"
}

/** The hero figure: the whole number, grouped, never abbreviated. */
export function heroFigure(value: number, kind: ValueKind = "money", currency = "USD") {
  return formatValueFull(value, kind, currency)
}

/**
 * `+$12,480,000 (+3.20%)` — the change over the window, signed once.
 *
 * The money part uses the true sign, the percentage part is written against the
 * absolute opening figure so a window that opened negative still reads forwards.
 */
export function heroDeltaText(delta: RangeDelta | null | undefined, kind: ValueKind = "money", currency = "USD") {
  if (!delta) return null
  const sign = delta.change > 0 ? "+" : delta.change < 0 ? "−" : ""
  const amount = `${sign}${formatValueFull(Math.abs(delta.change), kind, currency)}`
  if (delta.changePct === null) return amount
  const pctSign = delta.changePct > 0 ? "+" : delta.changePct < 0 ? "−" : ""
  return `${amount} (${pctSign}${(Math.abs(delta.changePct) * 100).toFixed(2)}%)`
}

/**
 * A chart spec narrowed to a window.
 *
 * The BI desk validates a spec on the server and the card slices it for display;
 * slicing here keeps the period axis, every series and the per-point colours in
 * step, which is the one thing a hand-written `.slice()` per array gets wrong.
 */
export function sliceChartSpec<
  T extends { periods: string[]; series: { values: (number | null)[] }[]; pointColors?: string[] },
>(spec: T, timeframe: Timeframe, asOf?: string): T {
  const { start, end } = windowIndices(spec.periods, timeframe, asOf)
  if (end < start) return { ...spec, periods: [], series: spec.series.map((series) => ({ ...series, values: [] })), ...(spec.pointColors ? { pointColors: [] } : {}) }
  return {
    ...spec,
    periods: spec.periods.slice(start, end + 1),
    series: spec.series.map((series) => ({ ...series, values: series.values.slice(start, end + 1) })),
    ...(spec.pointColors ? { pointColors: spec.pointColors.slice(start, end + 1) } : {}),
  }
}

/** A sparkline series from the points a hero chart is showing. */
export function sparkValues(points: Record<string, string | number>[], key: string) {
  return points.map((point) => Number(point[key])).filter((value) => Number.isFinite(value))
}
