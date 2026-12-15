import { monthLabel } from "@/lib/format"
import { normaliseName, type BiContext } from "./context"
import { findMetric, findMetrics, listMetrics, type MetricDefinition } from "./metrics"
import { resolveWindow } from "./periods"
import { joinQuoted } from "./text"
import { runTool } from "./tools"
import type { BiEvent, ChartSpec, ToolResult } from "./types"

/**
 * The basic-mode analyst.
 *
 * With no model key the desk still answers: a small deterministic parser matches
 * the common intents and calls the same typed tools the model would. It never
 * guesses a number and it never answers outside the caller's wall, so the tests and
 * a fresh clone behave exactly like the model path minus the prose.
 *
 * Recognised intents:
 *   plot / compare / trend <metric> [for <companies>] [over <period>]
 *   <metric> for <company> [in <month>]        — a lookup
 *   how is <company> doing                     — a whole-company check-in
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

/**
 * Words that start a clause but cannot be part of a company name, so the
 * capitalised-phrase heuristic below does not mistake them for one.
 */
const NOT_A_NAME = new Set([
  "a",
  "across",
  "all",
  "and",
  "between",
  "chart",
  "compare",
  "company",
  "companies",
  "do",
  "draw",
  "each",
  "every",
  "for",
  "from",
  "give",
  "graph",
  "how",
  "in",
  "is",
  "last",
  "me",
  "month",
  "months",
  "net",
  "of",
  "on",
  "our",
  "over",
  "plot",
  "please",
  "quarter",
  "rank",
  "show",
  "the",
  "their",
  "this",
  "to",
  "trend",
  "vs",
  "versus",
  "was",
  "what",
  "whats",
  "which",
  "with",
  "year",
  "ytd",
])

/** The words and punctuation that separate one company from the next in a list. */
const LIST_SPLIT = /,|;|\band\b|\bvs\.?\b|\bversus\b|\bplus\b|\bwith\b|\bagainst\b/i

/**
 * The company-shaped part of one clause: its longest run of capitalised words,
 * treating "Kite & Co" as one name. `null` when the clause carries no name.
 */
function capitalisedPhrase(clause: string): string | null {
  const words = clause.replace(/[^\w\s&.'-]/g, " ").split(/\s+/).filter(Boolean)
  let best: string[] = []
  let run: string[] = []
  const flush = () => {
    const carriesName = run.some((word) => !NOT_A_NAME.has(word.toLowerCase()))
    if (carriesName && run.length > best.length) best = [...run]
    run = []
  }
  for (const word of words) {
    const clean = word.replace(/[.'-]+$/, "")
    if (/^[A-Z]/.test(clean) && clean.length > 1) run.push(clean)
    else if (run.length && clean === "&") run.push(clean)
    else flush()
  }
  flush()
  return best.length ? best.join(" ") : null
}

function containsName(haystack: string, name: string) {
  return ` ${normaliseName(haystack)} `.includes(` ${normaliseName(name)} `)
}

/**
 * The companies a question names.
 *
 * A clause that names a company the caller may read contributes that company. A
 * clause that names anything else is passed through exactly as the caller typed it,
 * so the tool layer can refuse it.
 *
 * Passing it through matters. Dropping an unreadable name would leave the same
 * question to be answered about the caller's own companies, which substitutes an
 * answer instead of refusing one. A refusal is the honest outcome, and it is also
 * what stops the desk confirming whether an unreadable name exists on the book.
 */
function extractCompanies(question: string, context: BiContext) {
  const found: string[] = []
  const push = (name: string) => {
    if (!found.some((row) => normaliseName(row) === normaliseName(name))) found.push(name)
  }
  const visibleIn = (clause: string) => {
    const exact = context.companies.find((company) => containsName(clause, company.name))
    if (exact) return exact.name
    const byHead = context.companies.find((company) => {
      const head = company.name.split(/[\s&]+/)[0]
      return head.length >= 4 && containsName(clause, head)
    })
    return byHead?.name ?? null
  }
  for (const clause of question.split(LIST_SPLIT)) {
    const visible = visibleIn(clause)
    if (visible) {
      push(visible)
      continue
    }
    const phrase = capitalisedPhrase(clause)
    if (phrase) push(phrase)
  }
  return found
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
 * The metric a question is about, found after the company names are taken out so a
 * name cannot be mistaken for a metric word and a metric cannot be lost behind one.
 */
function extractMetric(question: string, named: string[]) {
  const remainder = withoutNames(question, named)
  const candidates = findMetrics(remainder)
  return {
    first: candidates[0]?.metric ?? findMetric(remainder) ?? findMetric(question) ?? null,
    all: candidates,
  }
}

/**
 * The question with company names, months and bare numbers taken out, so a metric
 * can still be found through a phrase like "net income for Northglass in 2026-08".
 */
function withoutNames(question: string, named: string[]) {
  let text = normaliseName(question)
  for (const name of named) {
    const needle = normaliseName(name)
    if (needle.length >= 3) text = text.split(needle).join(" ")
  }
  // Any remaining capitalised run is a name shape the clauses did not resolve.
  for (const clause of text.split(LIST_SPLIT)) {
    const phrase = capitalisedPhrase(clause)
    if (phrase) text = text.split(normaliseName(phrase)).join(" ")
  }
  return text
    .replace(/\b\d{4}\s+\d{1,2}\b/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Parse a question into one intent. Returns `null` when nothing matches, so the
 * caller can answer "I can read X, Y and Z" rather than fabricating an answer.
 */
export function parseFallback(question: string, context: BiContext): FallbackIntent | null {
  const text = question.trim()
  if (!text) return null

  const companies = extractCompanies(text, context)
  const { first: metric, all: named } = extractMetric(text, companies)
  const period = extractPeriod(text)
  // A summary question ("what is in the pipeline") may contain a metric word, so the
  // plotting verbs decide whether this is a chart request or a list request.
  const charting = PLOT_WORDS.test(text) || TREND_WORDS.test(text)
  const single = companies.length === 1 ? { company: companies[0] } : {}
  const plural = companies.length ? { companies } : {}

  // Two metrics in one question cannot share a chart: the units differ and the answer
  // would be a lie. Read the first and say which one was read.
  const note =
    named.length > 1
      ? `That question named more than one metric. This answer reads ${named[0].metric.label.toLowerCase()}; ask again for ${named
          .slice(1)
          .map((row) => row.metric.label.toLowerCase())
          .join(" or ")} and it gets a chart of its own.`
      : undefined
  const withNote = (intent: FallbackIntent): FallbackIntent => (note ? { ...intent, note } : intent)

  if (LIST_WORDS.test(text)) return withNote({ tool: "list_alerts", input: single, label: "alerts" })
  if (KPI_WORDS.test(text)) return withNote({ tool: "list_kpis", input: single, label: "scorecard" })
  if (PIPELINE_WORDS.test(text) && !charting) return withNote({ tool: "pipeline_summary", input: single, label: "pipeline" })
  if (RUNWAY_WORDS.test(text) && !charting) return withNote({ tool: "runway_summary", input: plural, label: "runway" })
  if (HEADCOUNT_WORDS.test(text) && !charting) return withNote({ tool: "headcount_summary", input: plural, label: "headcount" })
  if (WORK_WORDS.test(text) && !charting) return withNote({ tool: "list_work", input: single, label: "work" })
  if (PEOPLE_WORDS.test(text) && !charting) return withNote({ tool: "list_people", input: single, label: "people" })
  if (COMPANY_LIST_WORDS.test(text) && !metric) return withNote({ tool: "list_companies", input: {}, label: "companies" })
  // "How is Northglass doing" reads the whole check-in rather than one metric.
  if (!metric && SNAPSHOT_WORDS.test(text) && companies.length === 1) {
    return withNote({
      tool: "company_snapshot",
      input: { company: companies[0], period: period ?? undefined },
      label: companies[0],
    })
  }
  if (!metric) return null

  const series = { metric: metric.id, companies, period: period ?? undefined }
  if (TREND_WORDS.test(text)) return withNote({ tool: "metric_trend", input: series, label: metric.label })
  if (PLOT_WORDS.test(text)) {
    const compare = /\bcompare|rank|versus|vs\.?\b/i.test(text)
    // Two companies on one line chart is a comparison the eye can make; three or more
    // against each other reads better as a ranked bar.
    if (compare && companies.length !== 2) {
      return withNote({ tool: "compare_companies", input: series, label: metric.label })
    }
    return withNote({ tool: "metric_series", input: series, label: metric.label })
  }
  if (companies.length >= 2 && period) return withNote({ tool: "compare_companies", input: series, label: metric.label })
  if (companies.length === 1) {
    return withNote({ tool: "metric_value", input: { metric: metric.id, company: companies[0], period: period ?? undefined }, label: metric.label })
  }
  if (companies.length > 1) return withNote({ tool: "compare_companies", input: series, label: metric.label })
  return withNote({ tool: "metric_series", input: series, label: metric.label })
}

/** What the desk says when it cannot map a question in basic mode. */
export function helpText(context: BiContext) {
  const labels = listMetrics().map((metric) => metric.label.toLowerCase())
  const names = context.companies.slice(0, 3).map((company) => company.name)
  const first = context.companies[0]?.name
  return [
    "Basic mode reads the book with a fixed set of questions. I could not map that one.",
    `Try: “plot revenue for ${names.join(", ") || "your companies"}”, “compare expenses YTD”, “margin trend”, “cash and runway”, “what are the alerts”, “which companies are in scope”${first ? `, or “how is ${first} doing”` : ""}.`,
    `Metrics I can read: ${labels.join(", ")}.`,
  ].join(" ")
}

/** Run the parsed intent and assemble an answer. */
export function answerFallback(question: string, context: BiContext): FallbackAnswer {
  const intent = parseFallback(question, context)
  if (!intent) return { text: helpText(context), results: [], charts: [], tables: [], citations: [], missing: [] }

  const result = runTool(intent.tool, context, intent.input)
  const missing = result.missing ?? []
  /**
   * Some of the companies named could not be read, but the answer stands for the
   * ones that could. The notice says which part of the request is missing, in the
   * caller's own words, without confirming whether an unreadable name exists.
   */
  const unreadable = result.ok ? missing : []
  const notice = unreadable.length
    ? `I could not read ${joinQuoted(unreadable.map((name) => name.split(": ")[0]))}, so ${
        unreadable.length === 1 ? "it is" : "they are"
      } not in this answer. Everything below covers the companies in your scope.`
    : undefined

  return {
    text: result.summary,
    results: [result],
    charts: result.chart ? [result.chart] : [],
    tables: result.table ? [result.table] : [],
    citations: result.citations ?? [],
    missing,
    notice: [notice, intent.note].filter(Boolean).join(" ") || undefined,
  }
}

/** Turn a fallback answer into the same streamed event envelope the model path uses. */
export function fallbackEvents(answer: FallbackAnswer): BiEvent[] {
  const events: BiEvent[] = []
  if (answer.notice) events.push({ type: "notice", message: answer.notice })
  for (const result of answer.results) events.push({ type: "tool", name: result.name, ok: result.ok })
  if (answer.text) events.push({ type: "text", text: answer.text })
  for (const chart of answer.charts) events.push({ type: "chart", chart })
  for (const table of answer.tables) if (table) events.push({ type: "table", table })
  if (answer.citations?.length) events.push({ type: "citations", citations: answer.citations })
  return events
}

/** A friendly label for the window a chart covers. */
export function windowNote(context: BiContext, period: string | null | undefined) {
  return resolveWindow(context, period).label
}

export type { MetricDefinition }
export { monthLabel }
