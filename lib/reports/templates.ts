import type { ReportTemplateId, TemplateSpec } from "./types"

/**
 * The five one-click institutional reports.
 *
 * Each spec is the same record the studio's template cards read and the PDF cover
 * prints, so the page count and the contents list can never describe a document
 * that does not exist. `lib/reports/templates.test.ts` asserts the pages each
 * builder returns match the `pageCount` here.
 */
export const TEMPLATES: TemplateSpec[] = [
  {
    id: "equity-research",
    name: "Equity Research & M&A Dossier",
    code: "EQ",
    tagline: "A buyer-ready initiation: thesis, statements, unit economics, and a valuation sensitivity grid.",
    pageCount: 4,
    audience: "Prospective acquirers, sponsors, and the board",
    defaultRecipient: "Prepared for Prospective Acquirer",
    usesMultiples: true,
    contents: [
      "Initiation, rating box, and key financial snapshot",
      "Consolidated P&L, balance sheet, and a twelve-month trend",
      "Portfolio contribution or unit economics and customer math",
      "Valuation sensitivity, capital structure, and key risks",
    ],
  },
  {
    id: "board-packet",
    name: "Board & Investor Quarterly Packet",
    code: "BP",
    tagline: "The quarter as the board reads it: scorecard, runway, capital asks, and the decisions needed.",
    pageCount: 3,
    audience: "Board of directors and investors",
    defaultRecipient: "Q4 Board Distribution",
    usesMultiples: false,
    contents: [
      "Executive summary and the consolidated scorecard",
      "Company-by-company scorecard, cash, and runway monitor",
      "KPI attainment, capital asks, and decisions needed",
    ],
  },
  {
    id: "lender-package",
    name: "Lender & Bank Credit Package",
    code: "LN",
    tagline: "A credit file: liquidity coverage, statements, aging, and a cash-floor stress check.",
    pageCount: 3,
    audience: "Lenders, credit officers, and banking partners",
    defaultRecipient: "Prepared for Credit Review",
    usesMultiples: false,
    contents: [
      "Credit summary, liquidity coverage, and debt profile",
      "Income statement, balance sheet, and cash flow",
      "A/R and A/P aging with a cash-floor stress check",
    ],
  },
  {
    id: "close-binder",
    name: "Monthly Financial Close Binder",
    code: "CB",
    tagline: "The complete close package: statements, eliminations, trial balance, and close status.",
    pageCount: 3,
    audience: "Controllers, accountants, and the audit file",
    defaultRecipient: "Internal Close File",
    usesMultiples: false,
    contents: [
      "Close summary and consolidated statements",
      "Eliminations summary and the trial balance",
      "Close status, open items, and the memo",
    ],
  },
  {
    id: "tax-package",
    name: "CPA & Year-End Tax Package",
    code: "TX",
    tagline: "The year-end file: annual P&L, balance sheet, retained earnings, and vendor summary.",
    pageCount: 3,
    audience: "CPA, tax preparer, and the year-end file",
    defaultRecipient: "Prepared for Year-End Filing",
    usesMultiples: false,
    contents: [
      "Annual P&L and year-end balance sheet",
      "Retained earnings, owner earnings, and expense by account",
      "Vendor and contractor summary with 1099 flags",
    ],
  },
]

export const TEMPLATE_IDS = TEMPLATES.map((template) => template.id)

export function templateSpec(id: ReportTemplateId): TemplateSpec {
  return TEMPLATES.find((template) => template.id === id) ?? TEMPLATES[0]
}

export function isTemplateId(value: string): value is ReportTemplateId {
  return TEMPLATES.some((template) => template.id === value)
}

/** The default valuation range the studio offers before anyone edits it. */
export const DEFAULT_MULTIPLES = { min: 4, max: 8 }
