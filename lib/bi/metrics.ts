import { weightedPipeline } from "@/lib/additions"
import { compactMoney, monthLabel, num, pct } from "@/lib/format"
import { derivePnl, runway, statementAt } from "@/lib/metrics"
import { seed } from "@/lib/seed"
import { headcount } from "@/lib/view"
import type { Book, Company } from "@/lib/types"
import type { BiContext } from "./context"
import { companyHref, normaliseName } from "./context"
import type { ChartUnit } from "./types"

/**
 * The metric registry.
 *
 * Every figure the analyst may quote is declared exactly once here: what it is
 * called, what unit it is in, which page carries it, and how to read it for one
 * company and one month. A tool never computes a number on its own — it asks the
 * registry — so "never invent a number" is a property of the code, not the prompt.
 *
 * Books registers its own queries with `registerMetric` later; the registry is the
 * seam, so nothing in this file needs to know about that module.
 *
 * Server-only: it reads the seed and is never imported by a client component.
 */

export type MetricGroup = "pnl" | "cash" | "growth" | "people" | "pipeline"

export interface MetricDefinition {
  id: string
  label: string
  group: MetricGroup
  unit: ChartUnit
  /** Aliases the fallback parser and the model both match against. */
  aliases: string[]
  /** The company page tab that carries this figure. */
  page: "statements" | "treasury" | "scorecard" | "corporate" | "overview"
  /** Short prose definition, so a model can describe the metric without guessing. */
  definition: string
  /** How the figure accumulates over the window: a flow sums, a stock averages. */
  accumulation: "flow" | "stock" | "ratio"
  /**
   * Which way is good. Used only for a plain-English verdict on a trend, never to
   * recolour a figure: green and red stay reserved for the value's own sign.
   */
  goodDirection?: "up" | "down"
  read: (context: BiContext, company: Company, period: string) => number | null
  /** `true` when the metric is a snapshot rather than a series. */
  pointInTime?: boolean
}

const REGISTRY = new Map<string, MetricDefinition>()
const ALIAS_INDEX = new Map<string, string>()

function aliasKey(value: string) {
  return normaliseName(value)
}

export function registerMetric(definition: MetricDefinition) {
  const existing = REGISTRY.get(definition.id)
  if (existing) return existing
  REGISTRY.set(definition.id, definition)
  for (const alias of [definition.id, definition.label, ...definition.aliases]) {
    const key = aliasKey(alias)
    if (key && !ALIAS_INDEX.has(key)) ALIAS_INDEX.set(key, definition.id)
  }
  return definition
}

export function listMetrics(): MetricDefinition[] {
  return [...REGISTRY.values()]
}

export function getMetric(id: string): MetricDefinition | null {
  return REGISTRY.get(id) ?? null
}

/** Words that carry no metric meaning, so a phrase can still resolve through them. */
const NOISE_WORDS = new Set([
  "a",
  "across",
  "all",
  "and",
  "are",
  "best",
  "biggest",
  "by",
  "chart",
  "companies",
  "company",
  "compare",
  "do",
  "does",
  "each",
  "every",
  "for",
  "from",
  "get",
  "give",
  "graph",
  "highest",
  "how",
  "improve",
  "improving",
  "in",
  "is",
  "last",
  "largest",
  "lowest",
  "many",
  "me",
  "month",
  "months",
  "moving",
  "of",
  "on",
  "our",
  "over",
  "per",
  "plot",
  "please",
  "quarter",
  "rank",
  "ranked",
  "show",
  "smallest",
  "the",
  "their",
  "this",
  "through",
  "to",
  "top",
  "trend",
  "trending",
  "up",
  "us",
  "versus",
  "vs",
  "was",
  "were",
  "what",
  "whats",
  "which",
  "who",
  "window",
  "with",
  "worst",
  "year",
  "ytd",
])

/**
 * Every registered metric named in a phrase, in the order the words appear. A
 * question may name two ("revenue and margin"), and the desk answers the first
 * while saying which one it read rather than plotting a chart of mixed units.
 */
export function findMetrics(text: string): { metric: MetricDefinition; at: number }[] {
  const key = aliasKey(text)
  if (!key) return []
  const hits = new Map<string, number>()
  for (const [alias, id] of ALIAS_INDEX) {
    if (alias.length < 3) continue
    const at = key.indexOf(alias)
    if (at < 0) continue
    const existing = hits.get(id)
    if (existing === undefined || at < existing) hits.set(id, at)
  }
  return [...hits.entries()]
    .map(([id, at]) => ({ metric: REGISTRY.get(id) as MetricDefinition, at }))
    .filter((row) => Boolean(row.metric))
    .sort((left, right) => left.at - right.at)
}

/**
 * Resolve free text to one registered metric.
 *
 * An exact alias always wins. Otherwise filler words are dropped and the longest
 * registered alias left in the phrase must account for every remaining word — so
 * "gross margin trend" resolves, while "ebitda margin magic" does not. Guessing
 * here would put the wrong figure under a right-looking label, which is the one
 * failure this desk must never have.
 */
export function findMetric(text: string): MetricDefinition | null {
  const key = aliasKey(text)
  if (!key) return null
  const direct = ALIAS_INDEX.get(key)
  if (direct) return REGISTRY.get(direct) ?? null

  const meaningful = key
    .split(" ")
    .filter((word) => word.length > 0 && !NOISE_WORDS.has(word))
    .join(" ")
  if (!meaningful) return null

  const exact = ALIAS_INDEX.get(meaningful)
  if (exact) return REGISTRY.get(exact) ?? null

  const candidates = [...ALIAS_INDEX.entries()]
    .filter(([alias]) => alias.length >= 3 && meaningful.includes(alias))
    .sort((left, right) => right[0].length - left[0].length)
  for (const [alias, id] of candidates) {
    const leftover = meaningful.replace(alias, " ").split(" ").filter(Boolean)
    if (leftover.length === 0) return REGISTRY.get(id) ?? null
  }
  return null
}

function pnlOf(context: BiContext, company: Company, period: string) {
  const row = statementAt(context.statements, company.id, period)
  return row ? derivePnl(row) : null
}

function statement(context: BiContext, company: Company, period: string) {
  return statementAt(context.statements, company.id, period) ?? null
}

function ratio(numerator: number | null, denominator: number | null) {
  if (numerator === null || denominator === null || denominator === 0) return null
  return numerator / denominator
}

let cachedSeed: Book | null = null

/** The seeded book, narrowed to the context's companies. Cached for the process. */
function scopedBook(context: BiContext): Book {
  if (!cachedSeed) cachedSeed = seed()
  const book = cachedSeed
  const allowed = new Set(context.companies.map((company) => company.id))
  return {
    ...book,
    companies: book.companies.filter((company) => allowed.has(company.id)),
    statements: book.statements.filter((row) => allowed.has(row.companyId)),
    deals: book.deals.filter((row) => allowed.has(row.companyId)),
    people: book.people.filter(
      (person) =>
        allowed.has(person.homeCompanyId) ||
        book.allocations.some((row) => row.personId === person.id && allowed.has(row.companyId) && row.percent > 0),
    ),
    allocations: book.allocations.filter((row) => allowed.has(row.companyId)),
  }
}

registerMetric({
  id: "revenue",
  label: "Revenue",
  group: "pnl",
  unit: "currency",
  aliases: ["top line", "sales", "turnover", "revs", "topline"],
  page: "statements",
  definition: "Revenue recognised in the closed month.",
  accumulation: "flow",
  goodDirection: "up",
  read: (context, company, period) => pnlOf(context, company, period)?.revenue ?? null,
})

registerMetric({
  id: "expenses",
  label: "Total expenses",
  group: "pnl",
  unit: "currency",
  aliases: ["expenses", "costs", "total cost", "total costs", "spend", "cost base", "expense"],
  page: "statements",
  definition: "Cost of revenue plus every operating line, interest and tax.",
  accumulation: "flow",
  goodDirection: "down",
  read: (context, company, period) => pnlOf(context, company, period)?.totalCosts ?? null,
})

registerMetric({
  id: "opex",
  label: "Operating expense",
  group: "pnl",
  unit: "currency",
  aliases: ["opex", "operating expenses", "operating expense", "overhead"],
  page: "statements",
  definition: "Payroll, marketing, G&A and other operating cost, before interest and tax.",
  accumulation: "flow",
  goodDirection: "down",
  read: (context, company, period) => pnlOf(context, company, period)?.opex ?? null,
})

registerMetric({
  id: "cogs",
  label: "Cost of revenue",
  group: "pnl",
  unit: "currency",
  aliases: ["cogs", "cost of goods", "cost of sales", "cost of revenue", "direct cost"],
  page: "statements",
  definition: "The direct cost of delivering the month's revenue.",
  accumulation: "flow",
  goodDirection: "down",
  read: (context, company, period) => pnlOf(context, company, period)?.cogs ?? null,
})

registerMetric({
  id: "payroll",
  label: "Payroll",
  group: "pnl",
  unit: "currency",
  aliases: ["salaries", "wages", "people cost", "staff cost"],
  page: "statements",
  definition: "Salary and payroll cost booked in the month.",
  accumulation: "flow",
  goodDirection: "down",
  read: (context, company, period) => pnlOf(context, company, period)?.payroll ?? null,
})

registerMetric({
  id: "marketing",
  label: "Marketing",
  group: "pnl",
  unit: "currency",
  aliases: ["ad spend", "ads", "acquisition spend", "demand spend"],
  page: "statements",
  definition: "Marketing and acquisition cost booked in the month.",
  accumulation: "flow",
  goodDirection: "down",
  read: (context, company, period) => pnlOf(context, company, period)?.marketing ?? null,
})

registerMetric({
  id: "ga",
  label: "G&A",
  group: "pnl",
  unit: "currency",
  aliases: ["general and administrative", "general administrative", "admin", "administrative"],
  page: "statements",
  definition: "General and administrative cost booked in the month.",
  accumulation: "flow",
  goodDirection: "down",
  read: (context, company, period) => pnlOf(context, company, period)?.ga ?? null,
})

registerMetric({
  id: "otherOpex",
  label: "Other operating cost",
  group: "pnl",
  unit: "currency",
  aliases: ["other opex", "other operating expense", "other cost"],
  page: "statements",
  definition: "Every operating cost that is not payroll, marketing or G&A.",
  accumulation: "flow",
  goodDirection: "down",
  read: (context, company, period) => pnlOf(context, company, period)?.otherOpex ?? null,
})

registerMetric({
  id: "grossProfit",
  label: "Gross profit",
  group: "pnl",
  unit: "currency",
  aliases: ["gross profit", "gp", "contribution"],
  page: "statements",
  definition: "Revenue less cost of revenue.",
  accumulation: "flow",
  goodDirection: "up",
  read: (context, company, period) => pnlOf(context, company, period)?.grossProfit ?? null,
})

registerMetric({
  id: "grossMargin",
  label: "Gross margin",
  group: "pnl",
  unit: "percent",
  aliases: ["margin", "gross margin", "gm", "gm%", "margin percent", "gross margin percent"],
  page: "statements",
  definition: "Gross profit divided by revenue.",
  accumulation: "ratio",
  goodDirection: "up",
  read: (context, company, period) => pnlOf(context, company, period)?.grossMargin ?? null,
})

registerMetric({
  id: "operatingIncome",
  label: "Operating income",
  group: "pnl",
  unit: "currency",
  aliases: ["operating income", "operating profit", "ebit", "op income"],
  page: "statements",
  definition: "Gross profit less operating expense.",
  accumulation: "flow",
  goodDirection: "up",
  read: (context, company, period) => pnlOf(context, company, period)?.operatingIncome ?? null,
})

registerMetric({
  id: "netIncome",
  label: "Net income",
  group: "pnl",
  unit: "currency",
  aliases: ["net income", "net profit", "profit", "earnings", "bottom line", "ni"],
  page: "statements",
  definition: "Operating income less interest and tax.",
  accumulation: "flow",
  goodDirection: "up",
  read: (context, company, period) => pnlOf(context, company, period)?.netIncome ?? null,
})

registerMetric({
  id: "netMargin",
  label: "Net margin",
  group: "pnl",
  unit: "percent",
  aliases: ["net margin", "profit margin", "nm"],
  page: "statements",
  definition: "Net income divided by revenue.",
  accumulation: "ratio",
  goodDirection: "up",
  read: (context, company, period) => pnlOf(context, company, period)?.netMargin ?? null,
})

registerMetric({
  id: "cash",
  label: "Cash",
  group: "cash",
  unit: "currency",
  aliases: ["cash", "bank balance", "closing cash", "liquidity"],
  page: "treasury",
  definition: "Closing cash on the balance sheet at the month end.",
  accumulation: "stock",
  goodDirection: "up",
  read: (context, company, period) => statement(context, company, period)?.cash ?? null,
})

registerMetric({
  id: "runway",
  label: "Runway",
  group: "cash",
  unit: "months",
  aliases: ["runway", "months of cash", "burn runway"],
  page: "treasury",
  definition: "Closing cash divided by the trailing three-month burn. Null when the company is not burning.",
  accumulation: "ratio",
  goodDirection: "up",
  pointInTime: true,
  read: (context, company, period) => runway(context.statements, company.id, period),
})

registerMetric({
  id: "ar",
  label: "Receivables",
  group: "cash",
  unit: "currency",
  aliases: ["receivables", "ar", "accounts receivable", "debtors"],
  page: "corporate",
  definition: "Trade receivables at the month end.",
  accumulation: "stock",
  read: (context, company, period) => statement(context, company, period)?.ar ?? null,
})

registerMetric({
  id: "ap",
  label: "Payables",
  group: "cash",
  unit: "currency",
  aliases: ["payables", "ap", "accounts payable", "creditors"],
  page: "corporate",
  definition: "Trade payables at the month end.",
  accumulation: "stock",
  read: (context, company, period) => statement(context, company, period)?.ap ?? null,
})

registerMetric({
  id: "sessions",
  label: "Sessions",
  group: "growth",
  unit: "count",
  aliases: ["sessions", "traffic", "visits"],
  page: "statements",
  definition: "Site sessions in the month.",
  accumulation: "flow",
  goodDirection: "up",
  read: (context, company, period) => statement(context, company, period)?.sessions ?? null,
})

registerMetric({
  id: "conversions",
  label: "Conversions",
  group: "growth",
  unit: "count",
  aliases: ["conversions", "goals", "signups"],
  page: "statements",
  definition: "Goal completions in the month.",
  accumulation: "flow",
  goodDirection: "up",
  read: (context, company, period) => statement(context, company, period)?.conversions ?? null,
})

registerMetric({
  id: "convRate",
  label: "Conversion rate",
  group: "growth",
  unit: "percent",
  aliases: ["conversion rate", "conv rate", "conversion percent"],
  page: "statements",
  definition: "Conversions divided by sessions.",
  accumulation: "ratio",
  goodDirection: "up",
  read: (context, company, period) => {
    const row = statement(context, company, period)
    return row ? ratio(row.conversions, row.sessions) : null
  },
})

registerMetric({
  id: "pipeline",
  label: "Weighted pipeline",
  group: "pipeline",
  unit: "currency",
  aliases: ["pipeline", "weighted pipeline", "open pipeline", "deals"],
  page: "overview",
  definition: "Open deals weighted by their stage probability. A point-in-time figure, read at the close.",
  accumulation: "ratio",
  goodDirection: "up",
  pointInTime: true,
  read: (context, company) => weightedPipeline(scopedBook(context), company.id),
})

registerMetric({
  id: "headcount",
  label: "Headcount",
  group: "people",
  unit: "count",
  aliases: ["headcount", "staff", "team size", "hc", "people count"],
  page: "overview",
  definition: "Active people and agents with a positive allocation to the company. A point-in-time figure.",
  accumulation: "ratio",
  goodDirection: "up",
  pointInTime: true,
  read: (context, company) => headcount(scopedBook(context), company.id),
})

export function formatMetric(metric: MetricDefinition, value: number | null, currency = "USD") {
  if (value === null || !Number.isFinite(value)) return "—"
  if (metric.unit === "percent") return pct(value, 1)
  if (metric.unit === "months") return `${value.toFixed(1)} mo`
  if (metric.unit === "count") return num(value, 1)
  return compactMoney(value, currency)
}

export function metricHref(metric: MetricDefinition, companyId: string) {
  return companyHref(companyId, metric.page)
}

export function metricPeriodLabel(period: string) {
  // Periods are `YYYY-MM`; the desk shows `Sep 2026`.
  return /^\d{4}-\d{2}$/.test(period) ? monthLabel(period) : period
}

/** The registry is process-global, so a suite resets it between cases. */
export function __resetMetricsForTests() {
  REGISTRY.clear()
  ALIAS_INDEX.clear()
  cachedSeed = null
}
