/**
 * Shared BI types.
 *
 * This module is isomorphic on purpose: the desk renders the same chart spec the
 * server validates, so nothing here may import the database, the model client, or
 * any other server-only module.
 */

export type ChartKind = "line" | "bar" | "stacked" | "area"
export type ChartUnit = "currency" | "percent" | "months" | "count"

export const CHART_KINDS: ChartKind[] = ["line", "bar", "stacked", "area"]
export const CHART_UNITS: ChartUnit[] = ["currency", "percent", "months", "count"]

/** One figure, traced back to the company, metric, period and page it came from. */
export interface Citation {
  companyId: string | null
  companyName: string
  metric: string
  metricLabel: string
  period: string
  value: number
  display: string
  unit: ChartUnit
  href: string
}

export interface ChartSeries {
  key: string
  name: string
  companyId: string | null
  color: string
  values: (number | null)[]
}

export interface ChartSpec {
  id: string
  title: string
  kind: ChartKind
  unit: ChartUnit
  /** The aligned axis every series is drawn against. Months, or category labels. */
  periods: string[]
  series: ChartSeries[]
  /**
   * Optional per-point colours for a categorical bar, one per axis point. A ranked
   * comparison uses these so each company keeps its own colour without pretending
   * to be a separate series.
   */
  pointColors?: string[]
  note?: string
  citations: Citation[]
}

export interface TableColumn {
  key: string
  label: string
  align?: "left" | "right"
}

export interface ResultTable {
  title: string
  columns: TableColumn[]
  rows: Record<string, string | number | null>[]
  note?: string
}

/** What a data tool hands back: figures, their citations, and honest gaps. */
export interface ToolResult {
  ok: boolean
  /** Short prose summary of what the tool found. The model may paraphrase it. */
  summary: string
  data?: unknown
  citations?: Citation[]
  chart?: ChartSpec
  table?: ResultTable
  /**
   * Companies, periods, or metrics the caller asked for that the book cannot
   * answer for. A name outside the wall is reported here too: the desk says it
   * cannot read it without confirming whether it exists.
   */
  missing?: string[]
  error?: string
}

export type BiMode = "model" | "fallback"

/** The streamed envelope the desk consumes, and what a saved message replays. */
export type BiEvent =
  | { type: "meta"; mode: BiMode; model: string | null; conversationId: string | null }
  | { type: "text"; text: string }
  | { type: "chart"; chart: ChartSpec }
  | { type: "table"; table: ResultTable }
  | { type: "citations"; citations: Citation[] }
  | { type: "notice"; message: string }
  | { type: "tool"; name: string; ok: boolean }
  | { type: "error"; message: string }
  | { type: "done" }

export interface BiChatRequest {
  question: string
  conversationId?: string | null
  context?: {
    path?: string
    companyId?: string | null
    page?: string
  } | null
}

export interface BiMessage {
  id: string
  conversationId: string
  role: "user" | "assistant"
  body: string
  events: BiEvent[]
  mode: BiMode
  createdAt: string
}

export interface BiConversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  messageCount: number
}

export interface BiPin {
  id: string
  title: string
  chart: ChartSpec
  createdAt: string
}
