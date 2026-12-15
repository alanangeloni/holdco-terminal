import { monthLabel } from "@/lib/format"
import { foreignCompanyNames, normaliseName, type BiContext } from "./context"
import { findMetric, findMetrics, listMetrics, type MetricDefinition } from "./metrics"
import { resolveWindow } from "./periods"
import { runTool } from "./tools"
import type { ToolResult } from "./types"
import type { BiEvent, ChartSpec } from "./types"

/**
 * The basic-mode analyst.
 *
 * With no model key the desk still answers: a small deterministic parser matches
 * the common intents and calls the same typed tools the model would. It never
 * guesses a number and it never answers outside the caller's wall, so the tests
 * and a fresh clone behave exactly like the model path minus the prose.
 *
 * Recognised intents:
 *   plot / compare / trend <metric> [for <companies>] [over <period>]
 *   <metric> for <company> [in <month>]        — a lookup
 *   runway / cash / pipeline / headcount summaries
 *   alerts, kpis, companies, work, people      — list questions
 */

export interface FallbackAnswer {
  text: string
  results: (ToolResult & { name: string })[]
  charts: ChartSpec[]
  tables: ToolResult["table"][]
  citations: ToolResult["citations"]
  missing: string[]
  notice?: string
}

export interface FallbackIntent {
  tool: string
  input: Record<string, unknown>
  label: string
  /** Set when the question named more than one metric and only the first was read. */
  note?: string
}

const PLOT_WORDS = /\b(plot|chart|graph|draw|show me|visuali[sz]e|compare|versus|vs\.?|against|rank|trend)\b/i
const TREND_WORDS = /\b(trend|over time|improving|deteriorat|direction|trending)\b/i
const LIST_WORDS = /\b(alerts?|warnings?|what's wrong|whats wrong|risks?)\b/i
const KPI_WORDS = /\b(kpis?|scorecard|targets?)\b/i
const COMPANY_LIST_WORDS = /\b(which companies|what companies|portfolio|our companies|the companies|list companies)\b/i
const RUNWAY_WORDS = /\b(runway|months of cash|burn)\b/i
const PIPELINE_WORDS = /\b(pipeline|deals|open deals)\b/i
const HEADCOUNT_WORDS = /\b(headcount|how many people|staff|who works|team size)\b/i
const WORK_WORDS = /\b(work items|open work|what is blocked|what's blocked|tasks?)\b/i
const PEOPLE_WORDS = /\b(people|agents|who is allocated|who works on)\b/i
const SNAPSHOT_WORDS = /\b(how is|how are|how's|doing|snapshot|overview|health of|check in on|status of)\b/i

/** "for X, Y and Z" / "across X and Y" / "X vs Y". */
function extractCompanies(question: string, context: BiContext) {
  const found: string[] = []
  const push = (name: string) => {
    if (!found.includes(name)) found.push(name)
  }
  // A visible company matches on its full name or its first word ("Northglass").
  for (const company of context.companies) {
    if (containsName(question, company.name)) push(company.name)
  }
  if (found.length === 0) {
    for (const company of context.companies) {
      const head = company.name.split(/[\s&]+/)[0]
      if (head.length >= 4 && containsName(question, head)) push(company.name)
    }
  }
  // A company outside the wall is only matched on its full name, and only so the
  // tool layer can refuse it by name. It never contributes a figure.
  for (const name of foreignCompanyNames(context)) {
    if (containsName(question, name)) push(name)
  }
  return found
}

function containsName(question: string, name: string) {
  const needle = normaliseName(name)
  const haystack = normaliseName(question)
  return ` ${haystack} `.includes(` ${needle} `)
}

/**
 * The question with company names and any month or number taken out, so a metric
 * can still be found through a phrase like "net income for Northglass Systems in
 * 2026-08". A company outside the wall is stripped too: recognising its name is
 * how the tool layer gets the chance to refuse it.
 */
function withoutCompanies(question: string, context: BiContext) {
  let text = normaliseName(question)
  const labels = [
    ...context.companies.flatMap((company) => [company.name, company.legalName, company.name.split(/[\s&]+/)[0]]),
    ...foreignCompanyNames(context),
  ]
  for (const label of labels) {
    const needle = normaliseName(label ?? "")
    if (needle.length < 4) continue
    text = text.split(needle).join(" ")
  }
  return text
    .replace(/\b\d{4}\s+\d{1,2}\b/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** The window phrase lifted out of the question, or `null` for the default. */
function extractPeriod(question: string): string | null {
  const patterns = [
    /\b(?:ytd|year to date)\b/i,
    /\b(?:qtd|quarter to date)\b/i,
    /\b(?:last|previous)\s+year\b/i,
    /\b(?:this|last|current)\s+(?:month|quarter|year)\b/i,
    /\b(?:last|past|previous|trailing)\s+\d{1,2}\s*(?:months?|mos?|years?)\b/i,
    /\b\d{1,2}\s*(?:months?|mos?)\s*\b/i,
    /\b\d{4}-\d{2}\s*(?:to|through|until|-|–)\s*\d{4}-\d{2}\b/i,
    /\b(?:in|during|for)\s+\d{4}-\d{2}\b/i,
    /\b(?:all|everything|since inception|all time)\b/i,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(question)
    if (match) return match[0].replace(/^(in|during|for)\s+/i, "")
  }
  return null
}

/**
 * Parse a question into one intent. Returns `null` when nothing matches, so the
 * caller can answer "I can read X, Y and Z" rather than fabricating an answer.
 */
export function parseFallback(question: string, context: BiContext): FallbackIntent | null {
  const text = question.trim()
  if (!text) return null

  // Company names are stripped before the metric is looked for, so "revenue for
  // Northglass Systems" still resolves to revenue.
  const remainder = withoutCompanies(text, context)
  const named = findMetrics(remainder)
  const metric = named[0]?.metric ?? findMetric(text)
  // Two metrics in one question cannot share a chart: the units differ and the
  // answer would be a lie. Read the first and say which one was read.
  const note =
    named.length > 1
      ? `That question named more than one metric. This answer reads ${named[0].metric.label.toLowerCase()}; ask again for ${named.slice(1).map((row) => row.metric.label.toLowerCase()).join(" or ")} and I will chart it on its own.`
      : undefined
  // A summary question ("what is in the pipeline") may contain a metric word, so
  // the plotting verbs decide whether this is a chart request or a list request.
  const charting = PLOT_WORDS.test(text) || TREND_WORDS.test(text)

  if (LIST_WORDS.test(text)) {
    const companies = extractCompanies(text, context)
    return { tool: "list_alerts", input: companies.length === 1 ? { company: companies[0] } : {}, label: "alerts" }
  }
  if (KPI_WORDS.test(text)) {
    const companies = extractCompanies(text, context)
    return { tool: "list_kpis", input: companies.length === 1 ? { company: companies[0] } : {}, label: "scorecard" }
  }
  if (PIPELINE_WORDS.test(text) && !charting) {
    const companies = extractCompanies(text, context)
    return { tool: "pipeline_summary", input: companies.length === 1 ? { company: companies[0] } : {}, label: "pipeline" }
  }
  if (RUNWAY_WORDS.test(text) && !charting) {
    const companies = extractCompanies(text, context)
    return { tool: "runway_summary", input: companies.length ? { companies } : {}, label: "runway" }
  }
  if (HEADCOUNT_WORDS.test(text) && !charting) {
    const companies = extractCompanies(text, context)
    return { tool: "headcount_summary", input: companies.length ? { companies } : {}, label: "headcount" }
  }
  if (WORK_WORDS.test(text) && !charting) {
    const companies = extractCompanies(text, context)
    return { tool: "list_work", input: companies.length === 1 ? { company: companies[0] } : {}, label: "work" }
  }
  if (PEOPLE_WORDS.test(text) && !charting) {
    const companies = extractCompanies(text, context)
    return { tool: "list_people", input: companies.length === 1 ? { company: companies[0] } : {}, label: "people" }
  }
  if (COMPANY_LIST_WORDS.test(text) && !metric) {
    return { tool: "list_companies", input: {}, label: "companies" }
  }
  // "How is Northglass doing" reads the whole snapshot rather than one metric. A
  // walled company still goes to the tool, so the refusal is the tool's own words.
  if (!metric && SNAPSHOT_WORDS.test(text)) {
    const companies = extractCompanies(text, context)
    if (companies.length === 1) {
      return { tool: "company_snapshot", input: { company: companies[0], period: extractPeriod(text) ?? undefined }, label: companies[0] }
    }
  }

  if (!metric) return null
  const companies = extractCompanies(text, context)
  const period = extractPeriod(text)

  // Every intent below carries the note when a second metric was named, so the
  // desk can say which metric it read.
  const intent = (() => {
    if (TREND_WORDS.test(text)) {
      return { tool: "metric_trend", input: { metric: metric.id, companies, period: period ?? undefined }, label: metric.label }
    }
    if (PLOT_WORDS.test(text)) {
      const compare = /\bcompare|rank|versus|vs\.?\b/i.test(text)
      if (compare && companies.length !== 2) {
        return { tool: "compare_companies", input: { metric: metric.id, companies, period: period ?? undefined }, label: metric.label }
      }
      return { tool: "metric_series", input: { metric: metric.id, companies, period: period ?? undefined }, label: metric.label }
    }
    if (companies.length >= 2 && period) {
      return { tool: "compare_companies", input: { metric: metric.id, companies, period }, label: metric.label }
    }
    if (companies.length === 1) {
      return { tool: "metric_value", input: { metric: metric.id, company: companies[0], period: period ?? undefined }, label: metric.label }
    }
    if (companies.length > 1) {
      return { tool: "compare_companies", input: { metric: metric.id, companies, period: period ?? undefined }, label: metric.label }
    }
    return { tool: "metric_series", input: { metric: metric.id, period: period ?? undefined }, label: metric.label }
  })() satisfies FallbackIntent
  return note ? { ...intent, note } : intent
}

/** What the desk says when it cannot map a question in basic mode. */
export function helpText(context: BiContext) {
  const labels = listMetrics().map((metric) => metric.label.toLowerCase())
  const companies = context.companies.slice(0, 3).map((company) => company.name)
  return [
    "Basic mode reads the book with a fixed set of questions. I could not map that one.",
    `Try: “plot revenue for ${companies.join(", ") || "your companies"}”, “compare expenses YTD”, “margin trend”, “cash and runway”, “what are the alerts”, “which companies are in scope”, or “net income for ${context.companies[0]?.name ?? "a company"}”.`,
    `Metrics I can read: ${labels.join(", ")}.`,
  ].join(" ")
}

/** Run the parsed intent and assemble an answer. */
export function answerFallback(question: string, context: BiContext): FallbackAnswer {
  const intent = parseFallback(question, context)
  if (!intent) {
    return { text: helpText(context), results: [], charts: [], tables: [], citations: [], missing: [] }
  }
  const result = runTool(intent.tool, context, intent.input)
  const results = [result]
  const charts = result.chart ? [result.chart] : []
  const tables = result.table ? [result.table] : []
  const citations = result.citations ?? []
  const missing = result.missing ?? []
  // A partial refusal still gets a visible notice: the answer stands for the
  // companies the caller may see, and the notice says plainly that the rest was
  // walled off. A total refusal is already the whole answer, so it needs no repeat.
  const notice = result.ok && result.refused?.length
    ? result.refused.length === 1
      ? "One company you named is outside your access; nothing about it is included."
      : `${result.refused.length} companies you named are outside your access; nothing about them is included.`
    : undefined
  const text = result.summary
  return { text, results, charts, tables, citations, missing, notice: [notice, intent.note].filter(Boolean).join(" ") || undefined }
}

/** Turn a fallback answer into the same streamed event envelope the model path uses. */
export function fallbackEvents(answer: FallbackAnswer): BiEvent[] {
  const events: BiEvent[] = []
  if (answer.notice) events.push({ type: "notice", message: answer.notice })
  for (const result of answer.results) {
    events.push({ type: "tool", name: result.name, ok: result.ok })
  }
  if (answer.text) events.push({ type: "text", text: answer.text })
  for (const chart of answer.charts) events.push({ type: "chart", chart })
  for (const table of answer.tables) {
    if (table) events.push({ type: "table", table })
  }
  if (answer.citations?.length) events.push({ type: "citations", citations: answer.citations })
  return events
}

/**
 * The follow-ups the desk offers under an answer. Kept deterministic so basic mode
 * is as useful as the model path.
 */
export function suggestionsFor(context: BiContext): { label: string; prompt: string }[] {
  const first = context.companies[0]
  const second = context.companies[1]
  const third = context.companies[2]
  const named = [first?.name, second?.name, third?.name].filter(Boolean).join(", ")
  const suggestions = [
    { label: "Plot revenue", prompt: named ? `Plot revenue for ${named}` : "Plot revenue" },
    { label: "Compare expenses YTD", prompt: "Compare expenses YTD" },
    { label: "Margin trend", prompt: named ? `Margin trend for ${named}` : "Margin trend" },
    { label: "Cash and runway", prompt: "What is cash and runway by company" },
    { label: "What needs attention", prompt: "What are the alerts" },
  ]
  if (first) suggestions.push({ label: `Net income for ${first.name}`, prompt: `Net income for ${first.name}` })
  return suggestions
}

/** A friendly label for the window a chart covers. */
export function windowNote(context: BiContext, period: string | null | undefined) {
  const window = resolveWindow(context, period)
  return window.label
}

export type { MetricDefinition }
export { monthLabel }
