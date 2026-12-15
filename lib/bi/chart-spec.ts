import { colorFor, isPaletteColor } from "./palette"
import type { ChartKind, ChartSeries, ChartSpec, ChartUnit, Citation } from "./types"
import { CHART_KINDS, CHART_UNITS } from "./types"

/**
 * Chart specs are validated on the server and again on the client before anything
 * is drawn. A spec is only accepted when every series carries one value per aligned
 * period and every colour sits on the categorical palette, so the UI never has to
 * cope with a ragged shape or an off-brand colour.
 */

export class ChartSpecError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ChartSpecError"
  }
}

const PERIOD = /^\d{4}-\d{2}$/

export function isPeriod(value: unknown): value is string {
  return typeof value === "string" && PERIOD.test(value)
}

export function isChartKind(value: unknown): value is ChartKind {
  return CHART_KINDS.includes(value as ChartKind)
}

export function isChartUnit(value: unknown): value is ChartUnit {
  return CHART_UNITS.includes(value as ChartUnit)
}

/** A line or an area is a time series, so its axis must be months. */
export function isTimeSeries(kind: ChartKind) {
  return kind === "line" || kind === "area"
}

function asFinite(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Validate an unknown payload into a `ChartSpec`, throwing a readable error.
 *
 * Rules:
 * - at least one series, and every series has exactly one slot per axis point
 * - a line or an area is a time series, so its axis is `YYYY-MM` months, unique
 *   and ascending
 * - a bar or a stacked chart may carry months or category labels (a ranked
 *   comparison uses company names), unique and non-empty
 * - stacked charts need at least two series (a stack of one is a bar)
 * - a supplied colour is kept only when it is a usable categorical colour: not
 *   blue, and not the red or green that mean up and down elsewhere in the
 *   terminal. An unusable one is replaced from the palette.
 */
export function validateChartSpec(input: unknown): ChartSpec {
  if (!input || typeof input !== "object") throw new ChartSpecError("A chart spec must be an object.")
  const raw = input as Record<string, unknown>

  const title = typeof raw.title === "string" ? raw.title.trim() : ""
  if (!title) throw new ChartSpecError("A chart needs a title.")

  if (!isChartKind(raw.kind)) throw new ChartSpecError(`Unknown chart kind: ${String(raw.kind)}.`)
  const kind = raw.kind

  if (!isChartUnit(raw.unit)) throw new ChartSpecError(`Unknown chart unit: ${String(raw.unit)}.`)
  const unit = raw.unit

  if (!Array.isArray(raw.periods) || raw.periods.length === 0) throw new ChartSpecError("A chart needs at least one period.")
  const periods = raw.periods.map((period, index) => {
    if (typeof period !== "string" || !period.trim()) throw new ChartSpecError(`Axis point ${index + 1} is empty.`)
    if (isTimeSeries(kind) && !isPeriod(period)) {
      throw new ChartSpecError(`Axis point ${index + 1} is not a YYYY-MM month, which a ${kind} chart needs.`)
    }
    return period
  })
  if (new Set(periods).size !== periods.length) throw new ChartSpecError("Axis points must not repeat.")
  // A time axis has to read forwards; a category axis may carry any order the
  // caller ranked it in.
  if (isTimeSeries(kind)) {
    const sorted = [...periods].sort()
    if (sorted.some((period, index) => period !== periods[index])) throw new ChartSpecError("Months must be in ascending order.")
  }

  if (!Array.isArray(raw.series) || raw.series.length === 0) throw new ChartSpecError("A chart needs at least one series.")
  const series: ChartSeries[] = raw.series.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new ChartSpecError(`Series ${index + 1} is not an object.`)
    const row = entry as Record<string, unknown>
    const name = typeof row.name === "string" ? row.name.trim() : ""
    if (!name) throw new ChartSpecError(`Series ${index + 1} needs a name.`)
    const values = Array.isArray(row.values) ? row.values.map(asFinite) : null
    if (!values) throw new ChartSpecError(`Series ${name} needs a values array.`)
    if (values.length !== periods.length) {
      throw new ChartSpecError(`Series ${name} has ${values.length} values for ${periods.length} periods.`)
    }
    const supplied = typeof row.color === "string" && /^#[0-9a-f]{6}$/i.test(row.color) ? row.color : null
    const color = supplied && isPaletteColor(supplied) ? supplied : colorFor(index)
    return {
      key: typeof row.key === "string" && row.key.trim() ? row.key.trim() : slug(name),
      name,
      companyId: typeof row.companyId === "string" ? row.companyId : null,
      color,
      values,
    }
  })
  if (new Set(series.map((row) => row.key)).size !== series.length) throw new ChartSpecError("Series keys must be unique.")
  if (kind === "stacked" && series.length < 2) throw new ChartSpecError("A stacked chart needs at least two series.")

  const citations = Array.isArray(raw.citations) ? raw.citations.filter(isCitation) : []
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `chart_${slug(title)}`
  const note = typeof raw.note === "string" && raw.note.trim() ? raw.note.trim() : undefined

  // Per-point colours are optional, one per axis point, and always categorical.
  const pointColors = Array.isArray(raw.pointColors)
    ? raw.pointColors.map((color, index) => {
        const supplied = typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : null
        return supplied && isPaletteColor(supplied) ? supplied : colorFor(index)
      })
    : undefined
  if (pointColors && pointColors.length !== periods.length) {
    throw new ChartSpecError(`A chart has ${periods.length} axis points and ${pointColors.length} point colours.`)
  }

  return { id, title, kind, unit, periods, series, pointColors, note, citations }
}

function isCitation(value: unknown): value is Citation {
  if (!value || typeof value !== "object") return false
  const row = value as Record<string, unknown>
  return typeof row.companyName === "string" && typeof row.metric === "string" && typeof row.href === "string"
}

export function slug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 48) || "chart"
}

/** The chart is only drawable when every series has a non-null value somewhere. */
export function chartHasData(chart: ChartSpec) {
  return chart.series.some((series) => series.values.some((value) => value !== null))
}

/** Flatten a chart to the table a reader can open under it. */
export function chartTable(chart: ChartSpec) {
  return {
    title: chart.title,
    columns: [
      { key: "period", label: "Month", align: "left" as const },
      ...chart.series.map((series) => ({ key: series.key, label: series.name, align: "right" as const })),
    ],
    rows: chart.periods.map((period, index) => {
      const row: Record<string, string | number | null> = { period }
      for (const series of chart.series) row[series.key] = series.values[index] ?? null
      return row
    }),
    note: chart.note,
  }
}

/** Serialise a chart to CSV for the export button. */
export function chartCsv(chart: ChartSpec) {
  const header = ["period", ...chart.series.map((series) => csvCell(series.name))]
  const lines = [header.join(",")]
  chart.periods.forEach((period, index) => {
    const cells = [period, ...chart.series.map((series) => (series.values[index] === null ? "" : String(series.values[index])))]
    lines.push(cells.join(","))
  })
  return lines.join("\n")
}

function csvCell(value: string) {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function formatChartValue(unit: ChartUnit, value: number | null) {
  if (value === null || !Number.isFinite(value)) return "—"
  if (unit === "percent") return `${(value * 100).toFixed(1)}%`
  if (unit === "months") return `${value.toFixed(1)} mo`
  if (unit === "count") return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value)
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: Math.abs(value) >= 10000 ? "compact" : "standard",
    maximumFractionDigits: Math.abs(value) >= 10000 ? 1 : 0,
  }).format(value)
}
