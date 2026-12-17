/**
 * The report document model.
 *
 * A report is a list of pages, each page a list of blocks. The PDF renderer and the
 * on-screen preview both consume exactly this structure, so the page a reviewer
 * inspects in the studio is the page that lands in the file. No renderer computes a
 * figure: every number was settled once, in `lib/reports/facts.ts`.
 */

export type ReportTemplateId = "equity-research" | "board-packet" | "lender-package" | "close-binder" | "tax-package"

export type ScopeKind = "holdco" | "company"

export type Tone = "neutral" | "up" | "down" | "warn"

export interface ReportRequest {
  template: ReportTemplateId
  /** `holdco` or a company id. */
  scope: string
  /** The as-of close, `YYYY-MM`. Defaults to the book's own as-of month. */
  period?: string | null
  recipient?: string | null
  note?: string | null
  /** The valuation multiple range, only read by the equity research report. */
  multiples?: { min: number; max: number } | null
}

export interface ReportMeta {
  template: ReportTemplateId
  templateName: string
  scopeKind: ScopeKind
  scopeLabel: string
  scopeLegalName: string
  asOf: string
  periodLabel: string
  recipient: string
  note: string
  generatedAt: string
  multiples: { min: number; max: number }
  /** `Northgate-Holdings-Equity-Research-2026-09`. */
  fileBase: string
  /** The confidentiality line, identical on every page. */
  confidentiality: string
}

export interface KpiItem {
  label: string
  value: string
  note?: string
  tone?: Tone
}

export interface TableColumn {
  label: string
  align?: "left" | "right"
  width?: number
}

export type TableRowKind = "line" | "subtotal" | "total" | "note" | "header"

export interface TableRow {
  cells: string[]
  kind?: TableRowKind
  /** Per-cell tone, keyed by column index. */
  tones?: Record<number, Tone>
}

export interface TableBlock {
  kind: "table"
  title?: string
  sub?: string
  columns: TableColumn[]
  rows: TableRow[]
  note?: string
  /** Draw a hairline above this row index (a subtotal rule). */
  rulesBefore?: number[]
}

export interface KpiBlock {
  kind: "kpis"
  title?: string
  items: KpiItem[]
  columns?: number
}

export interface CopyBlock {
  kind: "copy"
  text: string
  tone?: Tone
  italic?: boolean
}

export interface HeadingBlock {
  kind: "heading"
  text: string
  sub?: string
}

export interface ChartSeries {
  name: string
  values: number[]
  color: "amber" | "up" | "down" | "ink"
}

export interface ChartBlock {
  kind: "chart"
  title: string
  sub?: string
  labels: string[]
  series: ChartSeries[]
  format: "money" | "pct"
  /** Draw the second series on a right-hand axis, scaled to its own range. */
  dual?: boolean
  height?: number
}

export interface BarsBlock {
  kind: "bars"
  title: string
  sub?: string
  rows: { label: string; value: number; note?: string }[]
  format: "money" | "pct" | "num"
  /** Draw every bar in one colour rather than the up/down pair. */
  color?: "amber" | "up" | "down"
}

export interface MatrixBlock {
  kind: "matrix"
  title: string
  sub?: string
  corner: string
  columns: string[]
  rows: { label: string; values: (number | null)[] }[]
  format: "money"
  note?: string
  /** Highlight the base case cell with a wash. */
  highlight?: { row: number; column: number }
}

export interface ListBlock {
  kind: "list"
  title?: string
  sub?: string
  items: { label: string; detail?: string; tone?: Tone }[]
  empty?: string
}

export interface CalloutBlock {
  kind: "callout"
  title: string
  lines: string[]
  tone?: Tone
}

export interface CoverBlock {
  kind: "cover"
  eyebrow: string
  title: string
  subtitle: string
  /** The recipient line from the request, printed under the subtitle. */
  preparedFor?: string
  /** An optional cover note from the request. */
  coverNote?: string
  summary: { label: string; value: string; tone?: Tone }[]
  facts: KpiItem[]
  highlights: string[]
  thesisTitle: string
  thesis: string[]
}
export interface DividerBlock {
  kind: "divider"
}

export type ReportBlock =
  | CoverBlock
  | HeadingBlock
  | CopyBlock
  | KpiBlock
  | TableBlock
  | ChartBlock
  | BarsBlock
  | MatrixBlock
  | ListBlock
  | CalloutBlock
  | DividerBlock

export interface ReportPage {
  /** The section title, printed under the running header. */
  title: string
  /** The short section code, printed at the top right, e.g. `01 · INITIATION`. */
  kicker: string
  blocks: ReportBlock[]
}

export interface ReportDoc {
  meta: ReportMeta
  pages: ReportPage[]
}

export interface TemplateSpec {
  id: ReportTemplateId
  name: string
  code: string
  tagline: string
  pageCount: number
  contents: string[]
  /** One line on who the report is for. */
  audience: string
  /** The default recipient line on the cover. */
  defaultRecipient: string
  /** True when the valuation multiple control applies. */
  usesMultiples: boolean
}
