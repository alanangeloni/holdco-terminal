/**
 * The chart model: everything about a chart that is not React.
 *
 * Ticks, labels, value chips, the table view behind a chart, the actual/forecast
 * split and the categorical palette all live here as pure functions, so they can
 * be tested without a DOM and shared by every chart in `components/charts`.
 *
 * Colour rule, applied here and nowhere else: change reads green for up and red
 * for down, and no categorical series is ever blue. The categorical palette is
 * checked by `lib/charts.test.ts`.
 */

export type ValueKind = "money" | "percent" | "number" | "months"

export type DeltaTone = "up" | "down" | "flat"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/* ------------------------------------------------------------------ */
/* Tick formatting                                                     */
/* ------------------------------------------------------------------ */

function signFor(value: number) {
  return value < 0 ? "-" : ""
}

/** `$1.2M`, `-$340k`, `$0`. Compact by design: an axis has no room for cents. */
export function compactMoneyTick(value: number, currency = "USD") {
  if (!Number.isFinite(value)) return "—"
  const abs = Math.abs(value)
  const symbol = currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : ""
  // The magnitude is scaled, never the signed value, so the sign is written once.
  const scale = (suffix: string, divisor: number) => {
    const scaled = abs / divisor
    const rounded = scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1).replace(/\.0$/, "")
    return `${signFor(value)}${symbol}${rounded}${suffix}`
  }
  if (abs >= 1_000_000_000) return scale("B", 1_000_000_000)
  if (abs >= 1_000_000) return scale("M", 1_000_000)
  if (abs >= 10_000) return scale("k", 1_000)
  if (abs >= 1_000) return `${signFor(value)}${symbol}${Math.round(abs / 100) / 10}k`
  return `${signFor(value)}${symbol}${Math.round(abs).toLocaleString("en-US")}`
}

/** A rate stored 0..1 read as a percentage, with no decimals until it needs them. */
export function percentTick(value: number, digits = 0) {
  if (!Number.isFinite(value)) return "—"
  const scaled = value * 100
  const text = Math.abs(scaled) >= 100 || Number.isInteger(scaled) ? scaled.toFixed(0) : scaled.toFixed(digits || 1)
  return `${text}%`
}

export function numberTick(value: number) {
  if (!Number.isFinite(value)) return "—"
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `${signFor(value)}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`
  if (abs >= 10_000) return `${signFor(value)}${Math.round(abs / 100) / 10}k`
  if (abs >= 1_000) return `${signFor(value)}${abs.toLocaleString("en-US")}`
  return `${signFor(value)}${Number.isInteger(value) ? value : value.toFixed(1)}`
}

/** `Sep 26` from `2026-09`, and `Sep 14` from a daily grain period. */
export function periodTick(period: string) {
  const text = String(period)
  const [year, month, day] = text.split("-")
  const name = MONTHS[Number(month) - 1]
  if (!year || !name) return text
  if (day) return `${name} ${Number(day)}`
  return `${name} ${year.slice(2)}`
}

export function formatValue(value: number, kind: ValueKind = "money", currency = "USD") {
  if (!Number.isFinite(value)) return "—"
  if (kind === "percent") return percentTick(value, 1)
  if (kind === "months") return `${value.toFixed(1)} mo`
  if (kind === "number") return numberTick(value)
  return compactMoneyTick(value, currency)
}

/** The long form for a tooltip, where there is room for the whole number. */
export function formatValueFull(value: number, kind: ValueKind = "money", currency = "USD") {
  if (!Number.isFinite(value)) return "—"
  if (kind === "percent") return percentTick(value, 1)
  if (kind === "months") return `${value.toFixed(1)} months`
  if (kind === "number") return Math.round(value).toLocaleString("en-US")
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2,
  }).format(value)
}

/* ------------------------------------------------------------------ */
/* Axis ticks                                                          */
/* ------------------------------------------------------------------ */

/**
 * A tidy numeric domain and the ticks across it.
 *
 * Recharts will happily print `$1,237,412.84` four times across an axis; this
 * rounds the top of the axis up to something a person can read at a glance and
 * puts the ticks on round numbers inside it.
 */
export function niceTicks(min: number, max: number, count = 4): { domain: [number, number]; ticks: number[] } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { domain: [0, 1], ticks: [0, 1] }
  let low = Math.min(min, max)
  let high = Math.max(min, max)
  if (low === high) {
    if (low === 0) return { domain: [0, 1], ticks: [0, 0.5, 1] }
    low = Math.min(0, low)
    high = Math.max(0, high)
  }
  const span = high - low
  const rawStep = span / Math.max(1, count)
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const normalised = rawStep / magnitude
  const step = (normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 2.5 ? 2.5 : normalised <= 5 ? 5 : 10) * magnitude
  const start = Math.floor(low / step) * step
  const end = Math.ceil(high / step) * step
  const ticks: number[] = []
  // A float step accumulates error, so each tick is recomputed rather than added.
  for (let index = 0; start + index * step <= end + step * 1e-9; index += 1) {
    ticks.push(Number((start + index * step).toPrecision(12)))
    if (ticks.length > 40) break
  }
  return { domain: [start, end], ticks }
}

/** Where the data crosses zero, so a diverging bar chart keeps its baseline. */
export function zeroBaseline(ticks: number[]) {
  return ticks.includes(0)
}

/**
 * Which labels to keep on a crowded axis.
 *
 * Recharts' own `minTickGap` works on measured widths, which is why a resized
 * chart sometimes drops a label it did not need to. This picks indices on a fixed
 * budget so the label set is stable for a given width and never overlaps.
 */
export function labelIndices(total: number, width: number, minLabelWidth = 46) {
  if (total <= 0) return []
  const room = Math.max(1, Math.floor(width / minLabelWidth))
  if (total <= room) return Array.from({ length: total }, (_, index) => index)
  const stride = Math.ceil(total / room)
  const out: number[] = []
  for (let index = 0; index < total; index += stride) out.push(index)
  // Always keep the last point: it is the month the reader came for.
  if (out[out.length - 1] !== total - 1) {
    out.pop()
    out.push(total - 1)
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Deltas and chips                                                    */
/* ------------------------------------------------------------------ */

export function deltaOf(current: number, prior: number | null | undefined) {
  if (prior === null || prior === undefined || !Number.isFinite(prior) || prior === 0) return null
  return (current - prior) / Math.abs(prior)
}

export function deltaTone(delta: number | null, betterWhen: "up" | "down" = "up"): DeltaTone {
  if (delta === null || !Number.isFinite(delta) || Math.abs(delta) < 0.0005) return "flat"
  const good = betterWhen === "up" ? delta > 0 : delta < 0
  return good ? "up" : "down"
}

/** The chip beside a chart title: `+4.2%` in green, `-1.8%` in red. */
export function deltaChip(delta: number | null, betterWhen: "up" | "down" = "up") {
  if (delta === null || !Number.isFinite(delta)) return { text: "no prior period", tone: "flat" as DeltaTone }
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : ""
  return { text: `${sign}${percentTick(Math.abs(delta), 1)}`, tone: deltaTone(delta, betterWhen) }
}

/* ------------------------------------------------------------------ */
/* Series, palette and legend state                                    */
/* ------------------------------------------------------------------ */

export interface SeriesLike {
  key: string
  name: string
  color?: string
}

/**
 * The categorical palette, in the order series take it: amber, violet, teal,
 * slate, white, orange, pink, lime.
 *
 * Red and green are deliberately absent: those two are reserved for direction, so
 * a category can never be mistaken for "worse". Nothing here is blue either.
 */
export const CATEGORICAL = [
  { name: "amber", fallback: "#f5a524" },
  { name: "violet", fallback: "#a78bfa" },
  { name: "teal", fallback: "#2dd4bf" },
  { name: "slate", fallback: "#94a3b8" },
  { name: "white", fallback: "#e6e8eb" },
  { name: "orange", fallback: "#fb923c" },
  { name: "pink", fallback: "#f472b6" },
  { name: "lime", fallback: "#bef264" },
] as const

/** The CSS custom property each categorical slot reads, so a style can retune it. */
export const CATEGORICAL_VAR = CATEGORICAL.map((entry, index) => `--cat-${index + 1}-${entry.name}`)

/** A series colour by index. Wraps, so a ninth series is an amber series again. */
export function categoricalColor(palette: string[], index: number) {
  return palette[index % palette.length]
}

/** Toggle a series off a chart without dropping its colour from the legend. */
export function toggleSeries(hidden: string[], key: string) {
  return hidden.includes(key) ? hidden.filter((entry) => entry !== key) : [...hidden, key]
}

/** The legend's hover state: one highlighted key, or none. */
export function legendOpacity(key: string, highlighted: string | null, hidden: string[]) {
  if (hidden.includes(key)) return 0.18
  if (!highlighted) return 1
  return highlighted === key ? 1 : 0.32
}

/* ------------------------------------------------------------------ */
/* The table behind a chart                                            */
/* ------------------------------------------------------------------ */

export interface TableCell {
  period: string
  values: { key: string; name: string; value: number; text: string }[]
}

/** The same rows the chart drew, for the "table" toggle and the CSV export. */
export function tableRows(
  data: Record<string, string | number>[],
  series: SeriesLike[],
  kind: ValueKind = "money",
  currency = "USD",
): TableCell[] {
  return data.map((row) => ({
    period: String(row.period ?? ""),
    values: series.map((item) => {
      const value = Number(row[item.key] ?? 0)
      return { key: item.key, name: item.name, value, text: formatValueFull(value, kind, currency) }
    }),
  }))
}

export function csvOfTable(rows: TableCell[]) {
  const headers = ["Period", ...(rows[0]?.values.map((value) => value.name) ?? [])]
  const escape = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
  return [
    headers.join(","),
    ...rows.map((row) => [row.period, ...row.values.map((value) => escape(value.text))].join(",")),
  ].join("\n")
}

/* ------------------------------------------------------------------ */
/* Scenarios, forecasts and annotations                                */
/* ------------------------------------------------------------------ */

/**
 * Split a series into the part that happened and the part that is a scenario.
 *
 * The join point is duplicated into both halves so the dashed continuation starts
 * exactly where the solid line stops rather than a month later.
 */
export function splitScenario<T extends { period: string }>(points: T[], from: string | null | undefined) {
  if (!from) return { actual: points, scenario: [] as T[], join: null as T | null }
  const cut = points.findIndex((point) => point.period >= from)
  if (cut < 0) return { actual: points, scenario: [] as T[], join: null as T | null }
  const actual = points.slice(0, cut + 1)
  const scenario = points.slice(cut)
  return { actual, scenario, join: points[cut] ?? null }
}

export interface Annotation {
  period: string
  label: string
  tone?: "up" | "down" | "warn" | "neutral"
}

/** Annotations whose period is actually on the chart; anything else is dropped. */
export function visibleAnnotations(points: { period: string }[], annotations: Annotation[] | undefined) {
  if (!annotations?.length || !points.length) return []
  const present = new Set(points.map((point) => point.period))
  return annotations.filter((annotation) => present.has(annotation.period))
}

/** A target line is only drawn when it sits inside the plotted range. */
export function targetInRange(ticks: number[], target: number | null | undefined) {
  if (target === null || target === undefined || !Number.isFinite(target)) return false
  const low = Math.min(...ticks)
  const high = Math.max(...ticks)
  return target >= low && target <= high
}

/* ------------------------------------------------------------------ */
/* Bullet and gauge                                                    */
/* ------------------------------------------------------------------ */

export interface BulletModel {
  /** Where the reading sits on a 0..100 track. */
  percent: number
  /** Where the target sits on the same track. */
  targetPercent: number
  /** Better than the target, on the side the KPI says is good. */
  onTarget: boolean
  gap: number
  /** `+12`, `−8`, in the KPI's own unit. */
  gapText: string
}

/**
 * A KPI as a bullet: the reading against the target, on a track that always
 * contains both, so a bar can never run off the end of its own scale.
 */
export function bulletModel(actual: number, target: number, unit = "", direction: "up" | "down" = "up"): BulletModel {
  const gap = actual - target
  const onTarget = direction === "up" ? actual >= target : actual <= target
  const top = Math.max(Math.abs(actual), Math.abs(target), 1) * 1.15
  const percent = Math.max(0, Math.min(100, (Math.abs(actual) / top) * 100))
  const targetPercent = Math.max(0, Math.min(100, (Math.abs(target) / top) * 100))
  const sign = gap > 0 ? "+" : gap < 0 ? "−" : ""
  return {
    percent,
    targetPercent,
    onTarget,
    gap,
    gapText: gap === 0 ? "on target" : `${sign}${Math.abs(gap).toFixed(Math.abs(gap) < 10 ? 1 : 0).replace(/\.0$/, "")}${unit ? ` ${unit}` : ""}`,
  }
}

/* ------------------------------------------------------------------ */
/* Small multiples                                                     */
/* ------------------------------------------------------------------ */

/**
 * A shared domain across small multiples.
 *
 * Each panel is a separate chart, but if each also has its own y-axis the reader
 * cannot compare the panels. This takes the union of the plotted values and hands
 * every panel the same domain.
 */
export function sharedDomain(panels: { values: number[] }[]) {
  const all = panels.flatMap((panel) => panel.values.filter((value) => Number.isFinite(value)))
  if (!all.length) return { domain: [0, 1] as [number, number], ticks: [0, 1] }
  return niceTicks(Math.min(0, ...all), Math.max(...all), 3)
}

/* ------------------------------------------------------------------ */
/* Period selector                                                     */
/* ------------------------------------------------------------------ */

export type ChartSpan = "3M" | "6M" | "12M" | "YTD" | "ALL"

export const CHART_SPANS: ChartSpan[] = ["3M", "6M", "12M", "YTD", "ALL"]

/** The last N points of a series, or every point from the start of the as-of year. */
export function sliceSpan<T extends { period: string }>(points: T[], span: ChartSpan, asOf?: string) {
  if (span === "ALL") return points
  if (span === "YTD") {
    const year = (asOf ?? points[points.length - 1]?.period ?? "").slice(0, 4)
    const from = points.findIndex((point) => point.period.slice(0, 4) === year)
    return from < 0 ? points : points.slice(from)
  }
  const months = span === "3M" ? 3 : span === "6M" ? 6 : 12
  return points.slice(Math.max(0, points.length - months))
}
