import { monthLabel, pct } from "@/lib/format"
import { seed } from "@/lib/seed"
import type { Book, Company } from "@/lib/types"
import { weightedPipeline } from "@/lib/additions"
import { headcount } from "@/lib/view"
import { chartTable, slug, validateChartSpec, ChartSpecError } from "./chart-spec"
import { findCompany, normaliseName, visibleCompanyIds, type BiContext } from "./context"
import { findMetric, formatMetric, getMetric, listMetrics, metricHref, type MetricDefinition } from "./metrics"
import { colorFor } from "./palette"
import { periodRangeLabel, resolvePoint, resolveWindow } from "./periods"
import type { ChartSpec, ChartSeries, Citation, ResultTable, ToolResult } from "./types"

/**
 * The BI tool layer.
 *
 * Every answer the analyst gives is built from one of these functions. Each takes
 * the caller's `BiContext` (already narrowed to the wall) and returns figures with
 * a citation for each one. A tool never reads a company id from a prompt without
 * resolving it through `findCompany`, and it never invents a figure: when the book
 * has no row, the result says so and the figure is `null`.
 *
 * Server-only.
 */

export interface ToolDefinition<I = Record<string, unknown>> {
  name: string
  description: string
  parameters: Record<string, unknown>
  /** `true` for the tools that can return a chart spec. */
  charts?: boolean
  run: (context: BiContext, input: I) => ToolResult
}

const METRIC_IDS = [
  "revenue",
  "expenses",
  "cogs",
  "opex",
  "payroll",
  "marketing",
  "ga",
  "otherOpex",
  "grossProfit",
  "grossMargin",
  "operatingIncome",
  "netIncome",
  "netMargin",
  "cash",
  "runway",
  "ar",
  "ap",
  "sessions",
  "conversions",
  "convRate",
  "pipeline",
  "headcount",
]

const METRIC_PARAM = {
  type: "string",
  description: `Metric id or plain English name. Known ids: ${METRIC_IDS.join(", ")}.`,
}

const COMPANIES_PARAM = {
  type: "array",
  items: { type: "string" },
  description: "Company names or ids. Omit or pass an empty array for every company the caller may see.",
}

const PERIOD_PARAM = {
  type: "string",
  description: "A window phrase: 'ytd', 'last 6 months', 'this quarter', 'all', '2026-01 to 2026-06', or a single month '2026-08'.",
}

/** The seeded book, used only to recognise a name that exists outside the wall. */
let cachedSeed: Book | null = null
function wholeBook() {
  if (!cachedSeed) cachedSeed = seed()
  return cachedSeed
}

function citationFor(
  context: BiContext,
  company: Company,
  metric: MetricDefinition,
  period: string,
  value: number,
  label?: string,
): Citation {
  return {
    companyId: company.id,
    companyName: company.name,
    metric: metric.id,
    metricLabel: label ?? metric.label,
    period,
    value,
    display: formatMetric(metric, value, context.currency),
    unit: metric.unit,
    href: metricHref(metric, company.id),
  }
}

export interface Resolved {
  companies: Company[]
  missingCompanies: string[]
  refusedCompanies: { companyId: string; reason: string }[]
}

/**
 * Turn requested names into companies the caller may see.
 *
 * A name matching nothing is reported as missing. A name matching a real company
 * outside the wall is reported as refused — as an id and a reason only, never a
 * figure, and never a name the caller could not already see.
 */
export function resolveCompanies(context: BiContext, requested: string[] | undefined): Resolved {
  const visible = new Set(visibleCompanyIds(context))
  const wanted = (requested ?? []).map((name) => name.trim()).filter(Boolean)
  if (wanted.length === 0) return { companies: context.companies, missingCompanies: [], refusedCompanies: [] }

  const companies: Company[] = []
  const missingCompanies: string[] = []
  const refusedCompanies: { companyId: string; reason: string }[] = []
  for (const name of wanted) {
    const own = findCompany(context, name)
    if (own) {
      if (!companies.some((company) => company.id === own.id)) companies.push(own)
      continue
    }
    // Recognise a company that exists but sits outside the wall, so the refusal is
    // accurate. Only the id and a reason leave this function, never a figure.
    const outside = wholeBook().companies.find((company) => {
      const candidate = normaliseName(name)
      return company.id === name || normaliseName(company.name) === candidate || normaliseName(company.legalName) === candidate
    })
    if (outside && !visible.has(outside.id)) {
      refusedCompanies.push({ companyId: outside.id, reason: "outside your access" })
      continue
    }
    missingCompanies.push(name)
  }
  return { companies, missingCompanies, refusedCompanies }
}

/** A trailing sentence when part of the request was walled off. Never a figure. */
function refusalNote(refused: { companyId: string; reason: string }[]) {
  if (refused.length === 0) return ""
  return refused.length === 1
    ? " One company you named is outside your access, so nothing about it is included."
    : ` ${refused.length} companies you named are outside your access, so nothing about them is included.`
}

/** The one message a tool gives when every company it was asked about is walled. */
function nothingVisible(resolved: Resolved): ToolResult {
  if (resolved.refusedCompanies.length === 0) {
    return {
      ok: false,
      summary: "I could not match a company you may see from that request.",
      missing: resolved.missingCompanies,
      refused: resolved.refusedCompanies,
      error: "no_company",
    }
  }
  const walled = resolved.refusedCompanies.length === 1 ? "The company you named is" : "Every company you named is"
  const notOnBook = resolved.missingCompanies.length ? ` ${resolved.missingCompanies.join(", ")} is not on the book.` : ""
  return {
    ok: false,
    summary: `${walled} outside your access, so nothing about ${resolved.refusedCompanies.length === 1 ? "it" : "them"} is included.${notOnBook}`,
    missing: resolved.missingCompanies,
    refused: resolved.refusedCompanies,
    error: "no_company",
  }
}

function kindFor(requested: string | undefined, multiple: boolean): ChartSpec["kind"] {
  const value = (requested ?? "").toLowerCase()
  if (value === "line" || value === "bar" || value === "stacked" || value === "area") return value
  return multiple ? "line" : "bar"
}

/* ------------------------------------------------------------------ */
/* metric_series — plot, compare and trend share this engine          */
/* ------------------------------------------------------------------ */

interface SeriesInput {
  metric: string
  companies?: string[]
  period?: string
  kind?: string
  title?: string
}

function seriesResult(context: BiContext, input: SeriesInput): ToolResult {
  const metric = findMetric(input.metric)
  if (!metric) {
    return {
      ok: false,
      summary: `There is no metric called “${input.metric}” in the book. I can read ${listMetrics().map((row) => row.label).join(", ")}.`,
      error: "unknown_metric",
    }
  }
  const resolved = resolveCompanies(context, input.companies)
  if (resolved.companies.length === 0) return nothingVisible(resolved)
  const window = resolveWindow(context, input.period)
  if (window.periods.length === 0) {
    return {
      ok: false,
      summary: `The book has no closed month in ${window.label}. Closed months run to ${monthLabel(context.asOf)}.`,
      error: "no_period",
    }
  }
  // A point-in-time metric is read once at the close rather than summed across a
  // window, so a chart of runway or headcount stays honest.
  const periods = metric.pointInTime ? [resolvePoint(context, input.period)] : window.periods
  const series: ChartSeries[] = []
  const citations: Citation[] = []
  const gaps: string[] = []
  resolved.companies.forEach((company, index) => {
    const values = periods.map((period) => metric.read(context, company, period))
    const lastIndex = values.reduce<number>((found, value, at) => (value !== null ? at : found), -1)
    if (lastIndex >= 0) citations.push(citationFor(context, company, metric, periods[lastIndex], values[lastIndex] as number))
    else gaps.push(company.name)
    series.push({ key: slug(`${company.id}-${metric.id}`), name: company.name, companyId: company.id, color: colorFor(index), values })
  })

  let chart: ChartSpec
  try {
    chart = validateChartSpec({
      id: `chart_${slug(`${metric.id}-${periods[0]}-${periods[periods.length - 1]}`)}`,
      title: input.title?.trim() || `${metric.label} · ${series.length === 1 ? series[0].name : `${series.length} companies`}`,
      kind: kindFor(input.kind, series.length > 1),
      unit: metric.unit,
      periods,
      series,
      note: `${window.label}. ${metric.definition}`,
      citations,
    })
  } catch (error) {
    if (error instanceof ChartSpecError) return { ok: false, summary: error.message, error: "bad_chart" }
    throw error
  }

  return {
    ok: true,
    summary: describeSeries(metric, chart, context, gaps) + refusalNote(resolved.refusedCompanies),
    data: { metric: metric.id, periods, series: chart.series.map((row) => ({ name: row.name, values: row.values })) },
    chart,
    table: chartTable(chart),
    citations,
    missing: [...resolved.missingCompanies, ...gaps.map((name) => `${name}: no ${metric.label} in this window`)],
    refused: resolved.refusedCompanies,
  }
}

function describeSeries(metric: MetricDefinition, chart: ChartSpec, context: BiContext, gaps: string[]) {
  const window = periodRangeLabel(chart.periods)
  const ratioLike = metric.unit === "percent" || metric.unit === "months"
  const moves: number[] = []
  const lines = chart.series.map((row) => {
    const pairs = row.values
      .map((value, index) => ({ value, period: chart.periods[index] }))
      .filter((pair): pair is { value: number; period: string } => pair.value !== null)
    if (pairs.length === 0) return `${row.name} has no ${metric.label.toLowerCase()} in ${window}.`
    const first = pairs[0]
    const last = pairs[pairs.length - 1]
    const base = `${row.name} ${metric.label.toLowerCase()} ran ${formatMetric(metric, first.value, context.currency)} in ${monthLabel(first.period)} to ${formatMetric(metric, last.value, context.currency)} in ${monthLabel(last.period)}`
    if (pairs.length < 2) return `${base}.`
    if (ratioLike) {
      const delta = last.value - first.value
      const size = `${Math.abs(delta * (metric.unit === "percent" ? 100 : 1)).toFixed(1)}${metric.unit === "percent" ? " points" : " months"}`
      moves.push(delta)
      return `${base}, a ${delta >= 0 ? "rise" : "fall"} of ${size}.`
    }
    const change = first.value === 0 ? null : (last.value - first.value) / Math.abs(first.value)
    if (change === null) return `${base}.`
    moves.push(change)
    return `${base}, ${change >= 0 ? "up" : "down"} ${pct(Math.abs(change))}.`
  })
  if (gaps.length) lines.push(`No ${metric.label.toLowerCase()} is on the book for ${gaps.join(", ")} in that window.`)
  // One verdict for the group reads better than repeating it after every series.
  const summary = directionSummary(metric, moves)
  return [...lines, summary].filter(Boolean).join(" ")
}

/**
 * A plain-English reading of the moves together, using the metric's own good
 * direction. It is prose only: no figure is ever recoloured by it, so green and
 * red keep meaning "up" and "down" rather than "good" and "bad".
 */
function directionSummary(metric: MetricDefinition, moves: number[]) {
  if (!metric.goodDirection || moves.length === 0) return ""
  const counted = moves.filter((move) => move !== 0)
  if (counted.length === 0) return ""
  const good = counted.filter((move) => (metric.goodDirection === "up" ? move > 0 : move < 0)).length
  const total = counted.length
  if (good === total) return total === 1 ? "That is the right direction." : `All ${total} moved the right way for this metric.`
  if (good === 0) return total === 1 ? "That is the wrong direction." : `All ${total} moved the wrong way for this metric.`
  return `${good} of ${total} moved the right way.`
}

const seriesTool: ToolDefinition<SeriesInput> = {
  name: "metric_series",
  charts: true,
  description:
    "Return one metric for one or more companies across a window of closed months, plus a chart. Use for 'plot revenue for X, Y, Z', 'compare expenses YTD', 'margin trend X vs Y'.",
  parameters: {
    type: "object",
    properties: {
      metric: METRIC_PARAM,
      companies: COMPANIES_PARAM,
      period: PERIOD_PARAM,
      kind: {
        type: "string",
        enum: ["line", "bar", "stacked", "area"],
        description: "Chart shape. Defaults to a line for several companies and a bar for one.",
      },
      title: { type: "string", description: "Optional chart title." },
    },
    required: ["metric"],
  },
  run: seriesResult,
}

/* ------------------------------------------------------------------ */
/* compare_companies — a ranked bar for one month or one window       */
/* ------------------------------------------------------------------ */

interface CompareInput {
  metric: string
  companies?: string[]
  period?: string
}

function compareResult(context: BiContext, input: CompareInput): ToolResult {
  const metric = findMetric(input.metric)
  if (!metric) {
    return { ok: false, summary: `There is no metric called “${input.metric}” in the book.`, error: "unknown_metric" }
  }
  const resolved = resolveCompanies(context, input.companies)
  if (resolved.companies.length === 0) return nothingVisible(resolved)
  const window = resolveWindow(context, input.period)
  const periods = metric.pointInTime ? [resolvePoint(context, input.period)] : window.periods
  if (periods.length === 0) return { ok: false, summary: `The book has no closed month in ${window.label}.`, error: "no_period" }

  const rows = resolved.companies.map((company) => {
    const values = periods.map((period) => metric.read(context, company, period))
    const usable = values.filter((value): value is number => value !== null)
    const total =
      usable.length === 0 ? null : metric.accumulation === "flow" ? usable.reduce((sum, value) => sum + value, 0) : usable[usable.length - 1]
    return { company, total }
  })
  const ranked = [...rows].sort((left, right) => (right.total ?? Number.NEGATIVE_INFINITY) - (left.total ?? Number.NEGATIVE_INFINITY))
  const range = periodRangeLabel(periods)
  const citations = ranked
    .filter((row) => row.total !== null)
    .map((row) => citationFor(context, row.company, metric, periods[periods.length - 1], row.total as number, `${metric.label} · ${range}`))

  const table: ResultTable = {
    title: `${metric.label} · ${range}`,
    columns: [
      { key: "company", label: "Company", align: "left" },
      { key: "value", label: metric.accumulation === "flow" ? `${metric.label} (window)` : metric.label, align: "right" },
    ],
    rows: ranked.map((row) => ({ company: row.company.name, value: row.total === null ? null : Math.round(row.total * 1000) / 1000 })),
    note: `${range}. ${metric.definition}`,
  }

  // A ranked comparison is one bar per company, so the axis carries the company
  // names and a single series carries the figures. Each bar takes its own colour
  // from the palette, which keeps the legend honest: one measure, many companies.
  let chart: ChartSpec | undefined
  try {
    chart = validateChartSpec({
      id: `chart_compare_${slug(`${metric.id}-${periods[0]}-${periods[periods.length - 1]}`)}`,
      title: `${metric.label} · ${range}`,
      kind: "bar",
      unit: metric.unit,
      periods: ranked.map((row) => row.company.name),
      series: [
        {
          key: slug(metric.id),
          name: metric.accumulation === "flow" ? `${metric.label} (window)` : metric.label,
          companyId: null,
          values: ranked.map((row) => row.total),
        },
      ],
      pointColors: ranked.map((_, index) => colorFor(index)),
      note: table.note,
      citations,
    })
  } catch (error) {
    if (!(error instanceof ChartSpecError)) throw error
    chart = undefined
  }

  const head = ranked[0]
  const tail = ranked[ranked.length - 1]
  const summary =
    ranked.length === 1 && head
      ? `${head.company.name} ${metric.label.toLowerCase()} was ${head.total === null ? "not on the book" : formatMetric(metric, head.total, context.currency)} for ${range}.`
      : [
          `For ${range}, ${head?.company.name ?? "—"} is highest on ${metric.label.toLowerCase()} at ${head?.total === null ? "no figure" : formatMetric(metric, head?.total ?? null, context.currency)}`,
          ranked.length > 1 && tail ? `${tail.company.name} is lowest at ${tail.total === null ? "no figure" : formatMetric(metric, tail.total, context.currency)}` : "",
        ]
          .filter(Boolean)
          .join("; ") + "."

  return {
    ok: true,
    summary,
    data: { metric: metric.id, periods, rows: ranked.map((row) => ({ companyId: row.company.id, value: row.total })) },
    chart,
    table,
    citations,
    missing: resolved.missingCompanies,
    refused: resolved.refusedCompanies,
  }
}

const compareTool: ToolDefinition<CompareInput> = {
  name: "compare_companies",
  charts: true,
  description:
    "Rank the companies in scope on one metric for a single month or a window. Use for 'compare expenses YTD', 'who has the best margin', 'rank cash by company'.",
  parameters: {
    type: "object",
    properties: { metric: METRIC_PARAM, companies: COMPANIES_PARAM, period: PERIOD_PARAM },
    required: ["metric"],
  },
  run: compareResult,
}

/* ------------------------------------------------------------------ */
/* metric_trend — the direction, in prose                             */
/* ------------------------------------------------------------------ */

const trendTool: ToolDefinition<SeriesInput> = {
  name: "metric_trend",
  charts: true,
  description:
    "Summarise a metric's direction over a window: first month, last month, the change for each company, and whether it moved the right way. Use for 'is margin improving', 'how did revenue trend'.",
  parameters: {
    type: "object",
    properties: { metric: METRIC_PARAM, companies: COMPANIES_PARAM, period: PERIOD_PARAM },
    required: ["metric"],
  },
  // The series engine already states the first and last month, the size of the
  // move, and its verdict. A trend answer is that sentence drawn as a line, not a
  // second summary saying it again.
  run: (context, input) => seriesResult(context, { ...input, kind: "line" }),
}

/* ------------------------------------------------------------------ */
/* metric_value — one figure, one company, one month                  */
/* ------------------------------------------------------------------ */

interface MetricInput {
  metric: string
  company: string
  period?: string
}

const metricTool: ToolDefinition<MetricInput> = {
  name: "metric_value",
  description:
    "Read one metric for one company in one closed month. Use for a simple lookup like 'what was Northglass revenue in August'.",
  parameters: {
    type: "object",
    properties: {
      metric: METRIC_PARAM,
      company: { type: "string", description: "Company name or id." },
      period: { type: "string", description: "A month (`YYYY-MM`) or a window phrase. Defaults to the latest close." },
    },
    required: ["metric", "company"],
  },
  run: (context, input) => {
    const metric = findMetric(input.metric)
    if (!metric) return { ok: false, summary: `There is no metric called “${input.metric}” in the book.`, error: "unknown_metric" }
    const resolved = resolveCompanies(context, [input.company])
    if (resolved.companies.length === 0) {
      const refused = resolved.refusedCompanies
      return {
        ok: false,
        summary: refused.length
          ? `That company is outside your access, so I cannot read its ${metric.label.toLowerCase()}.`
          : `I could not find “${input.company}” among the companies you may see.`,
        missing: resolved.missingCompanies,
        refused,
        error: "no_company",
      }
    }
    const company = resolved.companies[0]
    const period = resolvePoint(context, input.period)
    const value = metric.read(context, company, period)
    if (value === null) {
      return {
        ok: false,
        summary: `The book has no ${metric.label.toLowerCase()} for ${company.name} in ${monthLabel(period)}.`,
        missing: [`${company.name}: no ${metric.label} in ${monthLabel(period)}`],
        error: "no_value",
      }
    }
    const citation = citationFor(context, company, metric, period, value)
    return {
      ok: true,
      summary: `${company.name} ${metric.label.toLowerCase()} was ${citation.display} in ${monthLabel(period)}.`,
      data: { companyId: company.id, metric: metric.id, period, value },
      citations: [citation],
    }
  },
}

/* ------------------------------------------------------------------ */
/* portfolio, alerts, scorecard, work, people, pipeline, runway        */
/* ------------------------------------------------------------------ */

const companiesTool: ToolDefinition<Record<string, never>> = {
  name: "list_companies",
  description: "List the companies the caller may see, with status, health and industry.",
  parameters: { type: "object", properties: {} },
  run: (context) => {
    const table: ResultTable = {
      title: "Companies in scope",
      columns: [
        { key: "name", label: "Company", align: "left" },
        { key: "industry", label: "Industry", align: "left" },
        { key: "status", label: "Status", align: "left" },
        { key: "health", label: "Health", align: "left" },
      ],
      rows: context.companies.map((company) => ({
        name: company.name,
        industry: company.industry,
        status: company.status,
        health: company.health,
      })),
    }
    return {
      ok: true,
      summary: context.companies.length
        ? `${context.companies.length} companies are in your scope: ${context.companies.map((company) => `${company.name} (${company.industry}, ${company.health})`).join("; ")}.`
        : "No companies are on your book.",
      data: { companies: context.companies.map((company) => ({ id: company.id, name: company.name, status: company.status, health: company.health })) },
      table,
      citations: [],
    }
  },
}

const alertsTool: ToolDefinition<{ company?: string }> = {
  name: "list_alerts",
  description: "List the derived alerts (runway, margin, revenue, receivables, covenants, filings, KPIs, risks) the caller may see.",
  parameters: {
    type: "object",
    properties: { company: { type: "string", description: "Optional company name or id." } },
  },
  run: (context, input) => {
    let alerts = context.alerts
    if (input.company) {
      const resolved = resolveCompanies(context, [input.company])
      if (resolved.companies.length === 0) {
        return {
          ok: false,
          summary: resolved.refusedCompanies.length
            ? "That company is outside your access, so I cannot read its alerts."
            : `I could not find “${input.company}” among the companies you may see.`,
          refused: resolved.refusedCompanies,
          error: "no_company",
        }
      }
      alerts = alerts.filter((alert) => alert.companyId === resolved.companies[0].id)
    }
    const table: ResultTable = {
      title: "Alerts",
      columns: [
        { key: "severity", label: "Severity", align: "left" },
        { key: "company", label: "Company", align: "left" },
        { key: "title", label: "Alert", align: "left" },
        { key: "detail", label: "Detail", align: "left" },
      ],
      rows: alerts.map((alert) => ({ severity: alert.severity, company: alert.companyName, title: alert.title, detail: alert.detail })),
    }
    const high = alerts.filter((alert) => alert.severity === "high").length
    return {
      ok: true,
      summary: alerts.length
        ? `${alerts.length} alerts are on the board, ${high} elevated: ${alerts.slice(0, 5).map((alert) => `${alert.companyName} — ${alert.title}`).join("; ")}.`
        : "No alerts are on the board for the companies in your scope.",
      data: { alerts: alerts.map((alert) => ({ companyId: alert.companyId, severity: alert.severity, title: alert.title })) },
      table,
      citations: [],
    }
  },
}

const kpisTool: ToolDefinition<{ company?: string }> = {
  name: "list_kpis",
  description: "Read the scorecard: each KPI's actual, target, and whether it is off target.",
  parameters: {
    type: "object",
    properties: { company: { type: "string", description: "Optional company name or id." } },
  },
  run: (context, input) => {
    let kpis = context.kpis
    if (input.company) {
      const resolved = resolveCompanies(context, [input.company])
      if (resolved.companies.length === 0) {
        return {
          ok: false,
          summary: resolved.refusedCompanies.length ? "That company is outside your access." : "I could not match that company.",
          refused: resolved.refusedCompanies,
          error: "no_company",
        }
      }
      kpis = kpis.filter((kpi) => kpi.companyId === resolved.companies[0].id)
    }
    const nameOf = (id: string) => context.companies.find((company) => company.id === id)?.name ?? "Company"
    const off = kpis.filter((kpi) => (kpi.direction === "up" ? kpi.actual < kpi.target : kpi.actual > kpi.target))
    const table: ResultTable = {
      title: "Scorecard",
      columns: [
        { key: "company", label: "Company", align: "left" },
        { key: "name", label: "KPI", align: "left" },
        { key: "actual", label: "Actual", align: "right" },
        { key: "target", label: "Target", align: "right" },
        { key: "direction", label: "Direction", align: "left" },
      ],
      rows: kpis.map((kpi) => ({
        company: nameOf(kpi.companyId),
        name: `${kpi.name} (${kpi.unit})`,
        actual: kpi.actual,
        target: kpi.target,
        direction: kpi.direction,
      })),
    }
    return {
      ok: true,
      summary: kpis.length
        ? `${kpis.length} KPIs are on the scorecard; ${off.length} are off target${off.length ? ` (${off.map((kpi) => `${nameOf(kpi.companyId)} ${kpi.name}`).join(", ")})` : ""}.`
        : "No KPIs are on the scorecard for your scope.",
      data: { kpis: kpis.map((kpi) => ({ companyId: kpi.companyId, name: kpi.name, actual: kpi.actual, target: kpi.target })) },
      table,
      citations: [],
    }
  },
}

const workTool: ToolDefinition<{ company?: string }> = {
  name: "list_work",
  description: "List open work items (doing, blocked, or due) from the book.",
  parameters: {
    type: "object",
    properties: { company: { type: "string", description: "Optional company name or id." } },
  },
  run: (context, input) => {
    const scope = new Set(context.companies.map((company) => company.id))
    let work = wholeBook().work.filter((item) => scope.has(item.companyId))
    if (input.company) {
      const resolved = resolveCompanies(context, [input.company])
      if (resolved.companies.length === 0) {
        return {
          ok: false,
          summary: resolved.refusedCompanies.length ? "That company is outside your access." : "I could not match that company.",
          refused: resolved.refusedCompanies,
          error: "no_company",
        }
      }
      work = work.filter((item) => item.companyId === resolved.companies[0].id)
    }
    const nameOf = (id: string) => context.companies.find((company) => company.id === id)?.name ?? "Company"
    const open = work.filter((item) => item.status !== "done")
    const blocked = open.filter((item) => item.status === "blocked").length
    const table: ResultTable = {
      title: "Open work",
      columns: [
        { key: "company", label: "Company", align: "left" },
        { key: "title", label: "Work", align: "left" },
        { key: "status", label: "Status", align: "left" },
        { key: "due", label: "Due", align: "left" },
      ],
      rows: open.slice(0, 40).map((item) => ({ company: nameOf(item.companyId), title: item.title, status: item.status, due: item.due ?? "—" })),
    }
    return {
      ok: true,
      summary: open.length
        ? `${open.length} work items are open across your companies, ${blocked} of them blocked.`
        : "No open work is on the book for your companies.",
      data: { work: open.map((item) => ({ id: item.id, companyId: item.companyId, title: item.title, status: item.status, due: item.due })) },
      table,
      citations: [],
    }
  },
}

const peopleTool: ToolDefinition<{ company?: string }> = {
  name: "list_people",
  description: "List the people and agents allocated to the companies in scope, with their role and the companies they cover.",
  parameters: {
    type: "object",
    properties: { company: { type: "string", description: "Optional company name or id." } },
  },
  run: (context, input) => {
    const book = wholeBook()
    const companyIds = input.company ? resolveCompanies(context, [input.company]).companies.map((company) => company.id) : context.companies.map((company) => company.id)
    if (companyIds.length === 0) {
      return {
        ok: false,
        summary: input.company ? "That company is outside your access." : "No companies are in scope.",
        refused: input.company ? resolveCompanies(context, [input.company]).refusedCompanies : [],
        error: "no_company",
      }
    }
    const set = new Set(companyIds)
    const names = new Map(context.companies.map((company) => [company.id, company.name]))
    const people = book.people
      .map((person) => {
        const allocated = book.allocations.filter((row) => row.personId === person.id && set.has(row.companyId) && row.percent > 0)
        return { person, allocated }
      })
      .filter((entry) => entry.allocated.length > 0)
      .map((entry) => ({
        name: entry.person.name,
        kind: entry.person.kind,
        role: entry.person.role,
        companies: entry.allocated.map((row) => names.get(row.companyId) ?? row.companyId),
      }))
      .sort((left, right) => left.name.localeCompare(right.name))
    const agents = people.filter((person) => person.kind === "agent").length
    const table: ResultTable = {
      title: "People and agents",
      columns: [
        { key: "name", label: "Name", align: "left" },
        { key: "kind", label: "Kind", align: "left" },
        { key: "role", label: "Role", align: "left" },
        { key: "companies", label: "Companies", align: "left" },
      ],
      rows: people.map((person) => ({ name: person.name, kind: person.kind, role: person.role, companies: person.companies.join(", ") })),
    }
    return {
      ok: true,
      summary: people.length
        ? `${people.length} people and agents are allocated across your companies, ${agents} of them agents.`
        : "Nobody is allocated to your companies on the book.",
      data: { people },
      table,
      citations: [],
    }
  },
}

const pipelineTool: ToolDefinition<{ company?: string }> = {
  name: "pipeline_summary",
  description: "Read the weighted pipeline for the companies in scope at the close.",
  parameters: {
    type: "object",
    properties: { company: { type: "string", description: "Optional company name or id." } },
  },
  run: (context, input) => {
    const metric = getMetric("pipeline")
    if (!metric) return { ok: false, summary: "The pipeline metric is not registered.", error: "unknown_metric" }
    const resolved = resolveCompanies(context, input.company ? [input.company] : undefined)
    if (resolved.companies.length === 0) {
      return {
        ok: false,
        summary: resolved.refusedCompanies.length ? "That company is outside your access." : "I could not match that company.",
        refused: resolved.refusedCompanies,
        error: "no_company",
      }
    }
    // The book is narrowed once here so the weighted figure can only ever come
    // from deals on companies the caller may read.
    const scoped = {
      ...wholeBook(),
      companies: context.companies,
      deals: wholeBook().deals.filter((deal) => context.companies.some((company) => company.id === deal.companyId)),
    }
    const rows = resolved.companies.map((company) => ({ company, value: weightedPipeline(scoped, company.id) }))
    const citations = rows
      .filter((row) => row.value !== null)
      .map((row) => citationFor(context, row.company, metric, context.asOf, row.value as number))
    const table: ResultTable = {
      title: `Weighted pipeline · ${monthLabel(context.asOf)}`,
      columns: [
        { key: "company", label: "Company", align: "left" },
        { key: "value", label: "Weighted pipeline", align: "right" },
      ],
      rows: rows.map((row) => ({ company: row.company.name, value: Math.round(row.value) })),
    }
    return {
      ok: true,
      summary: citations.length
        ? `Weighted pipeline at the ${monthLabel(context.asOf)} close: ${citations.map((citation) => `${citation.companyName} ${citation.display}`).join(", ")}.`
        : "No open deals are on the book for your companies.",
      data: { rows: rows.map((row) => ({ companyId: row.company.id, value: row.value })) },
      table,
      citations,
      missing: resolved.missingCompanies,
      refused: resolved.refusedCompanies,
    }
  },
}

const runwayTool: ToolDefinition<{ companies?: string[] }> = {
  name: "runway_summary",
  description: "Read cash and runway by company at the latest close, and name the companies inside a year of runway.",
  parameters: {
    type: "object",
    properties: { companies: COMPANIES_PARAM },
  },
  run: (context, input) => {
    const runway = getMetric("runway")
    const cash = getMetric("cash")
    if (!runway || !cash) return { ok: false, summary: "Cash and runway are not registered.", error: "unknown_metric" }
    const resolved = resolveCompanies(context, input.companies)
    if (resolved.companies.length === 0) {
      return { ok: false, summary: "I could not match a company you may see.", refused: resolved.refusedCompanies, error: "no_company" }
    }
    const rows = resolved.companies.map((company) => ({
      company,
      cash: cash.read(context, company, context.asOf),
      runway: runway.read(context, company, context.asOf),
    }))
    const citations = resolved.companies.flatMap((company) => {
      const out: Citation[] = []
      const cashValue = cash.read(context, company, context.asOf)
      const runwayValue = runway.read(context, company, context.asOf)
      if (cashValue !== null) out.push(citationFor(context, company, cash, context.asOf, cashValue))
      if (runwayValue !== null) out.push(citationFor(context, company, runway, context.asOf, runwayValue))
      return out
    })
    const table: ResultTable = {
      title: `Cash and runway · ${monthLabel(context.asOf)}`,
      columns: [
        { key: "company", label: "Company", align: "left" },
        { key: "cash", label: "Cash", align: "right" },
        { key: "runway", label: "Runway (months)", align: "right" },
      ],
      rows: rows.map((row) => ({
        company: row.company.name,
        cash: row.cash === null ? null : Math.round(row.cash),
        runway: row.runway === null ? null : Math.round(row.runway * 10) / 10,
      })),
      note: "Runway is cash divided by the trailing three-month burn; a company that is not burning shows no runway.",
    }
    const tight = rows.filter((row) => row.runway !== null && (row.runway as number) < 12)
    return {
      ok: true,
      summary: tight.length
        ? `${tight.length === 1 ? "One" : tight.length} of the ${rows.length} compan${rows.length === 1 ? "y" : "ies"} ${tight.length === 1 ? "is" : "are"} inside twelve months of runway: ${tight.map((row) => `${row.company.name} ${(row.runway as number).toFixed(1)} mo`).join(", ")}.`
        : rows.length
          ? `Every company in scope has more than a year of runway at the ${monthLabel(context.asOf)} close.`
          : "No companies are in scope.",
      data: { rows: rows.map((row) => ({ companyId: row.company.id, cash: row.cash, runway: row.runway })) },
      table,
      citations,
      missing: resolved.missingCompanies,
      refused: resolved.refusedCompanies,
    }
  },
}

const headcountTool: ToolDefinition<{ companies?: string[] }> = {
  name: "headcount_summary",
  description: "Read headcount by company: active people and agents with a positive allocation.",
  parameters: { type: "object", properties: { companies: COMPANIES_PARAM } },
  run: (context, input) => {
    const metric = getMetric("headcount")
    if (!metric) return { ok: false, summary: "Headcount is not registered.", error: "unknown_metric" }
    const resolved = resolveCompanies(context, input.companies)
    if (resolved.companies.length === 0) {
      return { ok: false, summary: "I could not match a company you may see.", refused: resolved.refusedCompanies, error: "no_company" }
    }
    const scoped = {
      ...wholeBook(),
      companies: context.companies,
      statements: wholeBook().statements.filter((row) => context.companies.some((company) => company.id === row.companyId)),
      allocations: wholeBook().allocations.filter((row) => context.companies.some((company) => company.id === row.companyId)),
      people: wholeBook().people,
    }
    const rows = resolved.companies.map((company) => ({ company, value: headcount(scoped, company.id) }))
    const citations = rows.map((row) => citationFor(context, row.company, metric, context.asOf, row.value))
    const table: ResultTable = {
      title: `Headcount · ${monthLabel(context.asOf)}`,
      columns: [
        { key: "company", label: "Company", align: "left" },
        { key: "value", label: "Headcount", align: "right" },
      ],
      rows: rows.map((row) => ({ company: row.company.name, value: row.value })),
    }
    // A person allocated across two companies counts once in each column, so the
    // distinct total is counted separately rather than by adding the rows up.
    const allowed = new Set(resolved.companies.map((company) => company.id))
    const distinct = new Set<string>()
    for (const allocation of scoped.allocations) {
      if (allocation.percent <= 0 || !allowed.has(allocation.companyId)) continue
      const person = scoped.people.find((row) => row.id === allocation.personId)
      if (person?.status === "active") distinct.add(person.id)
    }
    const total = distinct.size
    return {
      ok: true,
      summary: `${total} ${total === 1 ? "person or agent is" : "people and agents are"} allocated across ${rows.length} compan${rows.length === 1 ? "y" : "ies"}, counted once even where someone covers more than one: ${rows.map((row) => `${row.company.name} ${row.value}`).join(", ")}.`,
      data: { total, rows: rows.map((row) => ({ companyId: row.company.id, value: row.value })) },
      table,
      citations,
      missing: resolved.missingCompanies,
      refused: resolved.refusedCompanies,
    }
  },
}

/* ------------------------------------------------------------------ */
/* company_snapshot — "how is X doing" in one answer                  */
/* ------------------------------------------------------------------ */

const SNAPSHOT_METRICS = ["revenue", "grossMargin", "netIncome", "cash", "runway", "headcount"]

const snapshotTool: ToolDefinition<{ company: string; period?: string }> = {
  name: "company_snapshot",
  charts: true,
  description:
    "A one-company check-in: revenue, gross margin, net income, cash, runway and headcount at the latest close, with the revenue trend drawn. Use for 'how is X doing'.",
  parameters: {
    type: "object",
    properties: {
      company: { type: "string", description: "Company name or id." },
      period: { type: "string", description: "Optional window for the trend chart. Defaults to the last 6 months." },
    },
    required: ["company"],
  },
  run: (context, input) => {
    const resolved = resolveCompanies(context, [input.company])
    if (resolved.companies.length === 0) return nothingVisible(resolved)
    const company = resolved.companies[0]
    const metrics = SNAPSHOT_METRICS.map((id) => getMetric(id)).filter((metric): metric is MetricDefinition => Boolean(metric))
    if (metrics.length === 0) return { ok: false, summary: "The snapshot metrics are not registered.", error: "unknown_metric" }

    const readings = metrics.map((metric) => {
      const period = metric.pointInTime ? context.asOf : context.asOf
      return { metric, value: metric.read(context, company, period), period }
    })
    const citations = readings
      .filter((row) => row.value !== null)
      .map((row) => citationFor(context, company, row.metric, row.period, row.value as number))
    const named = (id: string) => readings.find((row) => row.metric.id === id)
    const revenue = named("revenue")
    const margin = named("grossMargin")
    const net = named("netIncome")
    const cash = named("cash")
    const runway = named("runway")

    const table: ResultTable = {
      title: `${company.name} · ${monthLabel(context.asOf)}`,
      columns: [
        { key: "metric", label: "Metric", align: "left" },
        { key: "value", label: "Figure", align: "right" },
        { key: "page", label: "Page", align: "left" },
      ],
      rows: readings.map((row) => ({
        metric: row.metric.label,
        value: row.value === null ? null : formatMetricForTable(row.metric, row.value),
        page: metricHref(row.metric, company.id),
      })),
      note: "Every figure is the closed-month value the company page shows.",
    }

    // The trend is the same series tool the charts use, so the numbers agree.
    const trend = seriesResult(context, { metric: "revenue", companies: [company.name], period: input.period })

    const sentences = [
      revenue && revenue.value !== null
        ? `${company.name} revenue was ${formatMetric(revenue.metric, revenue.value, context.currency)} in ${monthLabel(context.asOf)}`
        : `${company.name} has no revenue on the ${monthLabel(context.asOf)} close`,
      margin && margin.value !== null ? `at a ${formatMetric(margin.metric, margin.value, context.currency)} gross margin` : "",
      net && net.value !== null ? `and ${formatMetric(net.metric, net.value, context.currency)} of net income` : "",
    ].filter(Boolean)
    const close = [
      cash && cash.value !== null ? `${formatMetric(cash.metric, cash.value, context.currency)} of cash` : "",
      runway && runway.value !== null
        ? `${formatMetric(runway.metric, runway.value, context.currency)} of runway`
        : "no runway figure, because it is not burning",
    ].filter(Boolean)

    return {
      ok: true,
      summary: `${sentences.join(", ")}. Against that it holds ${close.join(" and ")}.${refusalNote(resolved.refusedCompanies)}`,
      data: { companyId: company.id, readings: readings.map((row) => ({ metric: row.metric.id, value: row.value })) },
      chart: trend.chart,
      table,
      citations,
      missing: trend.missing,
      refused: resolved.refusedCompanies,
    }
  },
}

function formatMetricForTable(metric: MetricDefinition, value: number) {
  if (metric.unit === "percent") return `${(value * 100).toFixed(1)}%`
  if (metric.unit === "months") return `${value.toFixed(1)} mo`
  if (metric.unit === "count") return Math.round(value)
  return Math.round(value)
}

/* ------------------------------------------------------------------ */
/* the registry                                                       */
/* ------------------------------------------------------------------ */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTool = ToolDefinition<any>

const BUILTIN: AnyTool[] = [
  seriesTool,
  compareTool,
  trendTool,
  metricTool,
  snapshotTool,
  companiesTool,
  alertsTool,
  kpisTool,
  workTool,
  peopleTool,
  pipelineTool,
  runwayTool,
  headcountTool,
]

/** Mutable so another module can register a tool; seeded from the built-ins. */
const TOOLS: AnyTool[] = [...BUILTIN]

const TOOL_INDEX = new Map<string, AnyTool>(TOOLS.map((tool) => [tool.name, tool]))

export function listTools() {
  return TOOLS.map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters }))
}

export function getTool(name: string): AnyTool | null {
  return TOOL_INDEX.get(name) ?? null
}

/**
 * Register a tool from another module, such as the Books queries later. Existing
 * names are never shadowed, so a later module cannot quietly redefine a core tool.
 */
export function registerTool(definition: AnyTool) {
  const existing = TOOL_INDEX.get(definition.name)
  if (existing) return existing
  TOOLS.push(definition)
  TOOL_INDEX.set(definition.name, definition)
  return definition
}

/** Reset the registry to its built-ins. Used by the test suite. */
export function __resetToolsForTests() {
  TOOLS.length = 0
  TOOLS.push(...BUILTIN)
  TOOL_INDEX.clear()
  for (const tool of TOOLS) TOOL_INDEX.set(tool.name, tool)
  cachedSeed = null
}

/** Run a tool by name. The tool layer, never the model, decides what is readable. */
export function runTool(name: string, context: BiContext, input: unknown): ToolResult & { name: string } {
  const tool = TOOL_INDEX.get(name)
  if (!tool) return { name, ok: false, summary: `There is no tool called ${name}.`, error: "unknown_tool" }
  try {
    const result = tool.run(context, input ?? {})
    return { ...result, name }
  } catch (error) {
    const message = error instanceof Error ? error.message : "The tool failed."
    return { name, ok: false, summary: `The ${name} tool failed: ${message}`, error: "tool_failed" }
  }
}

export function toolNames() {
  return TOOLS.map((tool) => tool.name)
}

export { seriesTool, compareTool, trendTool, metricTool, citationFor }
