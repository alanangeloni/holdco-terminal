import type { TableBlock, TableColumn, TableRow } from "./types"
import { fmtFigure, fmtMoney, fmtPct, fmtPeriodShort, fmtSignedMoney, fmtSignedPct } from "./format"
import type { CompanyFacts, PeriodRow } from "./facts"

/**
 * The shared table builders.
 *
 * Every statement table in every template is assembled here, so the P&L on a lender
 * package and the P&L on a close binder are the same rows in the same order with the
 * same signs. A reader who has seen one report can read the next one.
 */

export function periodColumns(months: PeriodRow[], count: number): PeriodRow[] {
  return months.slice(-count)
}

const PNL_COLUMNS = (periods: PeriodRow[]): TableColumn[] => [
  { label: "Line item", width: 168 },
  ...periods.map((row) => ({ label: fmtPeriodShort(row.period), align: "right" as const })),
  { label: "TTM", align: "right" },
]

/** A multi-period P&L: the closed months side by side, with a trailing-year column. */
export function pnlTable(company: CompanyFacts, options: { title?: string; sub?: string; periods?: number } = {}): TableBlock {
  const periods = periodColumns(company.months, options.periods ?? 5)
  const ttm = company.ttm
  const rows: TableRow[] = []
  /**
   * The TTM column is the trailing twelve-month figure from the facts, not the sum
   * of the four months printed beside it: a table that added its own visible columns
   * and labeled the result "TTM" would be quietly wrong on every page it appears.
   */
  const line = (label: string, pick: (row: PeriodRow) => number, ttmValue: number, kind?: TableRow["kind"]) => {
    rows.push({
      kind,
      cells: [label, ...periods.map((row) => fmtFigure(pick(row))), fmtFigure(ttmValue)],
    })
  }
  line("Revenue", (row) => row.revenue, ttm.revenue, "subtotal")
  line("Cost of revenue", (row) => row.cogs, ttm.cogs)
  line("Gross profit", (row) => row.grossProfit, ttm.grossProfit, "subtotal")
  rows.push({
    cells: ["Gross margin", ...periods.map((row) => fmtPct(row.grossMargin)), fmtPct(ttm.grossMargin)],
    kind: "note",
  })
  line("Payroll", (row) => row.payroll, ttm.payroll)
  line("Marketing", (row) => row.marketing, ttm.marketing)
  line("General & administrative", (row) => row.ga, ttm.ga)
  line("Other operating", (row) => row.otherOpex, ttm.otherOpex)
  line("Total operating expense", (row) => row.opex, ttm.opex, "subtotal")
  line("Operating income", (row) => row.operatingIncome, ttm.operatingIncome, "subtotal")
  line("Depreciation & amortization", (row) => row.depreciation, ttm.depreciation)
  line("EBITDA", (row) => row.ebitda, ttm.ebitda, "subtotal")
  line("Interest", (row) => row.interest, ttm.interest)
  line("Tax", (row) => row.tax, ttm.tax)
  line("Net income", (row) => row.netIncome, ttm.netIncome, "total")
  rows.push({
    cells: ["Net margin", ...periods.map((row) => fmtPct(row.netMargin)), fmtPct(ttm.netMargin)],
    kind: "note",
  })
  line("Owner earnings", (row) => row.ownerEarnings, ttm.ownerEarnings, "total")
  return {
    kind: "table",
    title: options.title ?? "Income statement",
    sub: options.sub ?? "Closed months, reported in dollars. Owner earnings add back depreciation and deduct maintenance capital.",
    columns: PNL_COLUMNS(periods),
    rows,
    note: "The TTM column is the trailing twelve-month total; where fewer than twelve months exist it is the months the book holds.",
  }
}

/** The balance sheet and cash position, current close against the prior close. */
export function balanceTable(company: CompanyFacts, options: { title?: string } = {}): TableBlock {
  const current = company.current
  const prior = company.prior
  const row = (label: string, pick: (source: PeriodRow) => number, kind?: TableRow["kind"]) => ({
    kind,
    cells: [label, current ? fmtFigure(pick(current)) : "—", prior ? fmtFigure(pick(prior)) : "—"],
  })
  return {
    kind: "table",
    title: options.title ?? "Balance sheet and cash",
    sub: "Closing balances at each month end.",
    columns: [
      { label: "Line item", width: 230 },
      { label: current ? fmtPeriodShort(current.period) : "Close", align: "right" },
      { label: prior ? fmtPeriodShort(prior.period) : "Prior", align: "right" },
    ],
    rows: [
      row("Cash and equivalents", (source) => source.cash, "subtotal"),
      row("Accounts receivable", (source) => source.ar),
      row("Other assets and fixed assets", (source) => Math.max(0, source.assets - source.cash - source.ar)),
      row("Total assets", (source) => source.assets, "total"),
      row("Accounts payable", (source) => source.ap),
      row("Debt and other liabilities", (source) => Math.max(0, source.liabilities - source.ap)),
      row("Total liabilities", (source) => source.liabilities, "subtotal"),
      row("Shareholders' equity", (source) => source.equity, "total"),
      row("Liabilities and equity", (source) => source.liabilities + source.equity, "total"),
    ],
    note: "Equity is carried as the statements carry it; the balance sheet ties to the dollar.",
  }
}

/** The indirect cash flow statement for one month, against the prior month. */
export function cashFlowTable(company: CompanyFacts, options: { title?: string } = {}): TableBlock {
  const current = company.current
  const prior = company.prior
  const row = (label: string, pick: (source: PeriodRow) => number, kind?: TableRow["kind"]) => ({
    kind,
    cells: [label, current ? fmtSignedMoney(pick(current)) : "—", prior ? fmtSignedMoney(pick(prior)) : "—"],
  })
  return {
    kind: "table",
    title: options.title ?? "Cash flow",
    sub: "Cash movement for the month, reported as the statements carry it.",
    columns: [
      { label: "Line item", width: 230 },
      { label: current ? fmtPeriodShort(current.period) : "Close", align: "right" },
      { label: prior ? fmtPeriodShort(prior.period) : "Prior", align: "right" },
    ],
    rows: [
      row("Cash from operations", (source) => source.cfo, "subtotal"),
      row("Cash from investing", (source) => source.cfi),
      row("Cash from financing", (source) => source.cff),
      row("Net change in cash", (source) => source.cfo + source.cfi + source.cff, "total"),
    ],
    note: "A positive investing figure is a disposal; a negative one is capital spent.",
  }
}

/** The A/R or A/P aging, in the four buckets the book uses. */
export function agingTable(
  title: string,
  aging: CompanyFacts["arAging"],
  partyLabel: string,
): TableBlock {
  return {
    kind: "table",
    title,
    sub: `${partyLabel} balances by days past due at the close.`,
    columns: [
      { label: "Bucket", width: 200 },
      { label: "Amount", align: "right" },
      { label: "Share", align: "right" },
    ],
    rows: [
      { cells: ["Current", fmtFigure(aging.current), fmtPct(aging.total ? aging.current / aging.total : 0)] },
      { cells: ["1–30 days", fmtFigure(aging.d30), fmtPct(aging.total ? aging.d30 / aging.total : 0)] },
      { cells: ["31–60 days", fmtFigure(aging.d60), fmtPct(aging.total ? aging.d60 /aging.total : 0)] },
      { cells: ["61+ days", fmtFigure(aging.d61), fmtPct(aging.total ? aging.d61 / aging.total : 0)] },
      { kind: "total", cells: ["Total open", fmtFigure(aging.total), fmtPct(aging.total ? 1 : 0)] },
      { kind: "note", cells: ["Past due", fmtFigure(aging.pastDue), fmtPct(aging.total ? aging.pastDue / aging.total : 0)] },
    ],
  }
}

/** Receivables and payables aging side by side, which is how a credit file reads it. */
export function agingCombined(ar: CompanyFacts["arAging"], ap: CompanyFacts["apAging"]): TableBlock {
  return {
    kind: "table",
    title: "Receivables and payables aging",
    sub: "Open customer and vendor balances by days past due at the close.",
    columns: [
      { label: "Bucket", width: 190 },
      { label: "A/R", align: "right" },
      { label: "A/P", align: "right" },
      { label: "Net", align: "right" },
    ],
    rows: [
      { cells: ["Current", fmtFigure(ar.current), fmtFigure(ap.current), fmtFigure(ar.current - ap.current)] },
      { cells: ["1–30 days", fmtFigure(ar.d30), fmtFigure(ap.d30), fmtFigure(ar.d30 - ap.d30)] },
      { cells: ["31–60 days", fmtFigure(ar.d60), fmtFigure(ap.d60), fmtFigure(ar.d60 - ap.d60)] },
      { cells: ["61+ days", fmtFigure(ar.d61), fmtFigure(ap.d61), fmtFigure(ar.d61 - ap.d61)] },
      {
        kind: "total",
        cells: ["Total open", fmtFigure(ar.total), fmtFigure(ap.total), fmtFigure(ar.total - ap.total)],
      },
      {
        kind: "note",
        cells: ["Past due", fmtFigure(ar.pastDue), fmtFigure(ap.pastDue), fmtFigure(ar.pastDue - ap.pastDue)],
      },
    ],
    note: "Net is receivables less payables: a positive figure is cash the group expects to collect.",
  }
}

/** A revenue-by-entity table for a portfolio. */
export function contributionTable(companies: CompanyFacts[], total: number, options: { title?: string } = {}): TableBlock {
  const ranked = [...companies].sort((a, b) => (b.current?.revenue ?? 0) - (a.current?.revenue ?? 0))
  const sumRevenue = total || ranked.reduce((sum, company) => sum + (company.current?.revenue ?? 0), 0)
  const sumGross = ranked.reduce((sum, company) => sum + (company.current?.grossProfit ?? 0), 0)
  const sumNet = ranked.reduce((sum, company) => sum + (company.current?.netIncome ?? 0), 0)
  return {
    kind: "table",
    title: options.title ?? "Contribution by entity",
    sub: "Each subsidiary at 100% of its own close, with its share of group revenue.",
    columns: [
      { label: "Entity", width: 150 },
      { label: "Revenue", align: "right" },
      { label: "Gross margin", align: "right" },
      { label: "Net income", align: "right" },
      { label: "Share", align: "right" },
      { label: "Cash", align: "right" },
    ],
    rows: [
      ...ranked.map((company) => ({
        cells: [
          company.name,
          fmtFigure(company.current?.revenue ?? 0),
          fmtPct(company.current?.grossMargin ?? 0),
          fmtFigure(company.current?.netIncome ?? 0),
          fmtPct(sumRevenue ? (company.current?.revenue ?? 0) / sumRevenue : 0),
          fmtFigure(company.current?.cash ?? 0),
        ],
        tones: { 3: ((company.current?.netIncome ?? 0) < 0 ? "down" : "up") as "down" | "up" },
      })),
      {
        kind: "total",
        cells: [
          "Consolidated",
          fmtFigure(sumRevenue),
          fmtPct(sumRevenue ? sumGross / sumRevenue : 0),
          fmtFigure(sumNet),
          fmtPct(sumRevenue ? 1 : 0),
          fmtFigure(ranked.reduce((sum, company) => sum + (company.current?.cash ?? 0), 0)),
        ],
      },
    ],
    note: "Consolidated revenue is the sum of the entities; intercompany eliminations are shown on the close binder.",
  }
}

/** A one-line comparison of a figure against its own prior month. */
export function deltaRow(label: string, current: number, prior: number | undefined): TableRow {
  const delta = prior === undefined || prior === null ? null : current - prior
  const change = prior ? (current - prior) / Math.abs(prior) : null
  return {
    cells: [label, fmtFigure(current), prior === undefined || prior === null ? "—" : fmtFigure(prior), fmtSignedMoney(delta), fmtSignedPct(change)],
    tones: { 3: (delta ?? 0) < 0 ? "down" : (delta ?? 0) > 0 ? "up" : "neutral" },
  }
}

export function money(value: number | null | undefined) {
  return fmtMoney(value)
}
