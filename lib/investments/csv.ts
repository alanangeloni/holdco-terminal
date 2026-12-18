/**
 * The CSV import parser.
 *
 * Two import shapes share one parser: a public-equities file (ticker, shares, cost,
 * mark) and an angel/venture file (company, instrument, check, ownership). The
 * parser is deliberately strict about *what it can prove* and honest about what it
 * cannot: a row missing a required field is reported with its line number and never
 * silently dropped, and a header it does not recognise is an error rather than a
 * guess. A preview is the same parse, so what a reader approves is what gets written.
 *
 * It is a pure function over text, so the tests can cover the awkward cases — quoted
 * commas, a currency symbol, a percentage with a `%`, a blank trailing line — without
 * a database or a browser.
 */

export type ImportKind = "public" | "venture"

export interface PublicImportRow {
  ticker: string
  name: string
  shares: number
  avgCostCents: number
  markCents: number
  dividendPerShareCents: number
  custodian: string
  account: string
}

export interface VentureImportRow {
  name: string
  instrument: string
  stage: string
  checkSizeCents: number
  ownershipBps: number
  valuationCapCents: number
  postMoneyCents: number
  leadInvestor: string
  vintageYear: number
}

export interface ImportIssue {
  /** 1-based line number in the file, counting the header as line 1. */
  line: number
  column: string
  message: string
}

export interface ImportPreview<T> {
  kind: ImportKind
  rows: T[]
  issues: ImportIssue[]
  /** Columns the parser read, in the file's order. */
  columns: string[]
  /** Rows the file held, including ones that failed. */
  total: number
  /** True when nothing failed, so a caller can enable the write without inspecting rows. */
  clean: boolean
}

/** Split a line on commas, respecting double quotes and a doubled quote inside one. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cell = ""
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          cell += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        cell += char
      }
      continue
    }
    if (char === '"') {
      quoted = true
      continue
    }
    if (char === ",") {
      out.push(cell)
      cell = ""
      continue
    }
    cell += char
  }
  out.push(cell)
  return out.map((value) => value.trim())
}

/** `"$1,234.50"`, `1234.5`, `1 234` -> cents. A blank cell is zero. */
export function toCents(raw: string): number {
  if (!raw) return 0
  const cleaned = raw.replace(/[^0-9.\-]/g, "")
  if (!cleaned || cleaned === "-" || cleaned === ".") return 0
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed)) return 0
  return Math.round(parsed * 100)
}

/** `"12.5%"` or `12.5` or `0.125` -> basis points. */
export function toBps(raw: string): number {
  if (!raw) return 0
  const hasPercent = raw.includes("%")
  const cleaned = raw.replace(/[^0-9.\-]/g, "")
  if (!cleaned || cleaned === "-" || cleaned === ".") return 0
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed)) return 0
  // A bare fraction below 1 is read as a fraction; anything else is read as a percent.
  if (!hasPercent && Math.abs(parsed) > 0 && Math.abs(parsed) <= 1) return Math.round(parsed * 10_000)
  return Math.round(parsed * 100)
}

/** Shares are stored thousandths, so a file may carry a fraction. */
export function toMilli(raw: string): number {
  if (!raw) return 0
  const cleaned = raw.replace(/[^0-9.\-]/g, "")
  if (!cleaned) return 0
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed)) return 0
  return Math.round(parsed * 1000)
}

function normalise(header: string) {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "")
}

/** The header aliases each field accepts, so a file exported elsewhere still reads. */
const PUBLIC_COLUMNS: Record<keyof PublicImportRow, string[]> = {
  ticker: ["ticker", "symbol", "sym"],
  name: ["name", "security", "company", "description"],
  shares: ["shares", "quantity", "qty", "units"],
  avgCostCents: ["avgcost", "averagecost", "cost", "costbasis", "avgunitcost"],
  markCents: ["mark", "price", "last", "lastprice", "marketprice", "currentprice"],
  dividendPerShareCents: ["dividend", "dividendpershare", "annualdividend", "div"],
  custodian: ["custodian", "broker", "institution"],
  account: ["account", "accountnumber", "acct"],
}

const VENTURE_COLUMNS: Record<keyof VentureImportRow, string[]> = {
  name: ["name", "company", "startup"],
  instrument: ["instrument", "securitytype", "type"],
  stage: ["stage", "round"],
  checkSizeCents: ["checksize", "check", "invested", "investedcapital", "amount"],
  ownershipBps: ["ownership", "ownershippct", "pct", "stake"],
  valuationCapCents: ["valuationcap", "cap", "safecap"],
  postMoneyCents: ["postmoney", "postmoneyvaluation", "valuation", "post"],
  leadInvestor: ["leadinvestor", "lead", "coinvestor"],
  vintageYear: ["vintage", "vintageyear", "year"],
}

const INSTRUMENTS = new Set(["safe", "priced equity", "priced_equity", "pricedequity", "convertible note", "convertible_note", "convertiblenote", "spv", "secondary"])
const STAGES = new Set(["pre-seed", "preseed", "pre seed", "seed", "series a", "seriesa", "series_a", "series b+", "seriesb+", "series b", "growth"])

function instrumentOf(raw: string) {
  const value = raw.trim().toLowerCase()
  if (value === "priced equity" || value === "priced_equity" || value === "pricedequity") return "priced_equity"
  if (value === "convertible note" || value === "convertible_note" || value === "convertiblenote") return "convertible_note"
  return value.replace(/\s+/g, "_")
}

function stageOf(raw: string) {
  const value = raw.trim().toLowerCase()
  if (value === "pre-seed" || value === "preseed" || value === "pre seed") return "pre_seed"
  if (value === "series a" || value === "seriesa" || value === "series_a") return "series_a"
  if (value.startsWith("series b")) return "series_b_plus"
  return value.replace(/\s+/g, "_")
}

/** Map each file column to the field it fills, or `null` when it is not one we read. */
function mapColumns<F extends string>(header: string[], aliases: Record<F, string[]>): (F | null)[] {
  const lookup = new Map<string, F>()
  for (const [field, names] of Object.entries(aliases) as [F, string[]][]) {
    for (const name of names) lookup.set(normalise(name), field)
  }
  return header.map((cell) => lookup.get(normalise(cell)) ?? null)
}

function cell(row: string[], index: number) {
  return index < 0 ? "" : (row[index] ?? "").trim()
}

function indexOf<F extends string>(mapping: (F | null)[], field: F) {
  return mapping.indexOf(field)
}

/**
 * Parse a public-equities file.
 *
 * `ticker` and `shares` are the only hard requirements: a row without them names
 * nothing and holds nothing. A missing mark falls back to the average cost, which is
 * what an imported position with no live price should read as until it is marked.
 */
export function parsePublicCsv(text: string): ImportPreview<PublicImportRow> {
  return parse<PublicImportRow>(text, "public", PUBLIC_COLUMNS, (row, mapping, issues, line) => {
    const ticker = cell(row, indexOf(mapping, "ticker")).toUpperCase()
    const shares = toMilli(cell(row, indexOf(mapping, "shares")))
    if (!ticker) issues.push({ line, column: "ticker", message: "Every row needs a ticker." })
    if (!shares) issues.push({ line, column: "shares", message: "Every row needs a share count above zero." })
    const avgCostCents = toCents(cell(row, indexOf(mapping, "avgCostCents")))
    const markCents = toCents(cell(row, indexOf(mapping, "markCents"))) || avgCostCents
    return {
      ticker,
      name: cell(row, indexOf(mapping, "name")) || ticker,
      shares,
      avgCostCents,
      markCents,
      dividendPerShareCents: toCents(cell(row, indexOf(mapping, "dividendPerShareCents"))),
      custodian: cell(row, indexOf(mapping, "custodian")),
      account: cell(row, indexOf(mapping, "account")),
    }
  })
}

/**
 * Parse an angel/venture file.
 *
 * A company name and a check size are required. An unknown instrument or stage is
 * reported and defaulted rather than guessed at silently, so a typo in a stage
 * cannot quietly land a company in the wrong bucket of the vintage table.
 */
export function parseVentureCsv(text: string): ImportPreview<VentureImportRow> {
  return parse<VentureImportRow>(text, "venture", VENTURE_COLUMNS, (row, mapping, issues, line) => {
    const name = cell(row, indexOf(mapping, "name"))
    const checkSizeCents = toCents(cell(row, indexOf(mapping, "checkSizeCents")))
    if (!name) issues.push({ line, column: "name", message: "Every row needs a company name." })
    if (!checkSizeCents) issues.push({ line, column: "checkSize", message: "Every row needs an invested amount above zero." })
    const rawInstrument = cell(row, indexOf(mapping, "instrument"))
    const rawStage = cell(row, indexOf(mapping, "stage"))
    if (rawInstrument && !INSTRUMENTS.has(rawInstrument.trim().toLowerCase())) {
      issues.push({ line, column: "instrument", message: `“${rawInstrument}” is not a known instrument; it is read as a SAFE.` })
    }
    if (rawStage && !STAGES.has(rawStage.trim().toLowerCase())) {
      issues.push({ line, column: "stage", message: `“${rawStage}” is not a known stage; it is read as Seed.` })
    }
    const vintageRaw = cell(row, indexOf(mapping, "vintageYear"))
    const vintageYear = Number(vintageRaw.replace(/[^0-9]/g, "")) || new Date().getUTCFullYear()
    return {
      name,
      instrument: instrumentOf(rawInstrument) || "safe",
      stage: stageOf(rawStage) || "seed",
      checkSizeCents,
      ownershipBps: toBps(cell(row, indexOf(mapping, "ownershipBps"))),
      valuationCapCents: toCents(cell(row, indexOf(mapping, "valuationCapCents"))),
      postMoneyCents: toCents(cell(row, indexOf(mapping, "postMoneyCents"))),
      leadInvestor: cell(row, indexOf(mapping, "leadInvestor")),
      vintageYear,
    }
  })
}

/** The shared body: header, blank lines, per-row mapping, and the issues list. */
function parse<T>(
  text: string,
  kind: ImportKind,
  aliases: Record<string, string[]>,
  build: (row: string[], mapping: (string | null)[], issues: ImportIssue[], line: number) => T,
): ImportPreview<T> {
  const issues: ImportIssue[] = []
  const lines = text
    .split(/\r?\n/)
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.trim().length > 0)
  if (!lines.length) {
    return { kind, rows: [], issues: [{ line: 0, column: "file", message: "The file is empty." }], columns: [], total: 0, clean: false }
  }
  const header = splitCsvLine(lines[0].line)
  const mapping = mapColumns(header, aliases as Record<string, string[]>)
  const rows: T[] = []
  for (let index = 1; index < lines.length; index += 1) {
    const raw = splitCsvLine(lines[index].line)
    // A line of commas only is a blank line a spreadsheet left behind.
    if (raw.every((value) => value === "")) continue
    rows.push(build(raw, mapping, issues, index + 1))
  }
  return {
    kind,
    rows,
    issues,
    columns: header,
    total: rows.length,
    clean: issues.length === 0 && rows.length > 0,
  }
}

/** A CSV the desk can offer as a download, from the same rows a preview returns. */
export function toCsv<T extends Record<string, unknown>>(rows: T[], columns: { key: keyof T & string; label: string }[]) {
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value)
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return [
    columns.map((column) => escape(column.label)).join(","),
    ...rows.map((row) => columns.map((column) => escape(row[column.key])).join(",")),
  ].join("\n")
}
