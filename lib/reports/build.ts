import { reportText } from "./guard"
import { fmtMoney, fmtMultiple, fmtNum, fmtPct, fmtPeriodLong, fmtPeriodShort, fmtPeriodTick, fmtRunway, fmtSignedMoney, fmtSignedPct } from "./format"
import type { CompanyFacts, PeriodRow, ReportFacts } from "./facts"
import { impliedEv, valuationCases } from "./facts"
import { agingCombined, balanceTable, cashFlowTable, contributionTable, pnlTable } from "./layout"
import { DEFAULT_MULTIPLES, templateSpec } from "./templates"
import type {
  BarsBlock,
  ChartBlock,
  CoverBlock,
  KpiItem,
  ReportBlock,
  ReportDoc,
  ReportMeta,
  ReportPage,
  ReportRequest,
  ReportTemplateId,
  TableBlock,
  TableRow,
  Tone,
} from "./types"

/**
 * The five report builders.
 *
 * A builder reads `ReportFacts` and returns pages of blocks. It computes nothing
 * that is not already in the facts except presentational groupings (a share, a
 * sum of a column already on the page, a multiple times a figure printed beside
 * it). Every page is capped so it prints on one sheet: the renderer will flow a
 * long table onto a continuation page, but the builders are written to avoid it.
 */

const CONFIDENTIALITY = "CONFIDENTIAL · PREPARED FOR AUTHORIZED RECIPIENTS"

/** The exact entity a report is about. */
function subjectOf(facts: ReportFacts): CompanyFacts {
  if (facts.scopeKind === "company" && facts.focus) return facts.focus
  return facts.consolidated ?? facts.companies[0]
}

function scopeLabel(facts: ReportFacts) {
  return facts.scopeKind === "company" ? subjectOf(facts).name : `${facts.holdcoName} · HoldCo-Wide`
}

function slug(value: string) {
  return value
    .replace(/&/g, "and")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export function buildMeta(facts: ReportFacts, request: ReportRequest): ReportMeta {
  const spec = templateSpec(request.template)
  const subject = subjectOf(facts)
  const multiples = {
    min: Math.max(0.5, request.multiples?.min ?? DEFAULT_MULTIPLES.min),
    max: Math.max(request.multiples?.min ?? DEFAULT_MULTIPLES.min, request.multiples?.max ?? DEFAULT_MULTIPLES.max),
  }
  const scopeName = facts.scopeKind === "company" ? subject.name : facts.holdcoName
  const fileBase = `${slug(scopeName)}-${slug(spec.name.replace(/&/g, "and"))}-${facts.asOf}`
  return {
    template: spec.id,
    templateName: spec.name,
    scopeKind: facts.scopeKind,
    scopeLabel: scopeLabel(facts),
    scopeLegalName: facts.scopeKind === "company" ? subject.legalName : facts.holdcoLegalName,
    asOf: facts.asOf,
    periodLabel: fmtPeriodLong(facts.asOf),
    recipient: reportText(request.recipient?.trim() || spec.defaultRecipient),
    note: reportText(request.note?.trim() || ""),
    generatedAt: facts.asOf,
    multiples,
    fileBase,
    confidentiality: CONFIDENTIALITY,
  }
}

/* ------------------------------------------------------------------ */
/* Small shared pieces                                                 */
/* ------------------------------------------------------------------ */

function deltaTone(value: number | null | undefined): Tone {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return "neutral"
  return value > 0 ? "up" : "down"
}

function change(current: number, prior: number | null | undefined) {
  if (prior === null || prior === undefined || !Number.isFinite(prior) || prior === 0) return null
  return (current - prior) / Math.abs(prior)
}

function kpiStrip(subject: CompanyFacts, facts: ReportFacts): KpiItem[] {
  const current = subject.current
  const prior = subject.prior
  const revenue = subject.ttm.revenue
  const items: KpiItem[] = [
    {
      label: "TTM revenue",
      value: fmtMoney(revenue),
      note: `${subject.ttm.months} closed month${subject.ttm.months === 1 ? "" : "s"}`,
    },
    {
      label: "Gross margin",
      value: fmtPct(subject.ttm.grossMargin),
      note: `Gross profit ${fmtMoney(subject.ttm.grossProfit)}`,
      tone: deltaTone(change(subject.ttm.grossMargin, current && prior ? subject.ttm.grossMargin : null)),
    },
    {
      label: "Net income (TTM)",
      value: fmtMoney(subject.ttm.netIncome),
      note: `${fmtPct(subject.ttm.netMargin)} net margin`,
      tone: deltaTone(subject.ttm.netIncome),
    },
    {
      label: "EBITDA (TTM)",
      value: fmtMoney(subject.ttm.ebitda),
      note: "Operating income plus D&A",
      tone: deltaTone(subject.ttm.ebitda),
    },
    {
      label: "Owner earnings (TTM)",
      value: fmtMoney(subject.ttm.ownerEarnings),
      note: "Net income plus D&A less maintenance capex",
      tone: deltaTone(subject.ttm.ownerEarnings),
    },
    {
      label: "Cash at close",
      value: fmtMoney(current?.cash ?? 0),
      note: subject.runway === null ? "Not burning" : `${fmtRunway(subject.runway)} runway`,
      tone: subject.runway !== null && subject.runway < 6 ? "down" : "up",
    },
    {
      label: "Receivables",
      value: fmtMoney(current?.ar ?? 0),
      note: `${fmtMoney(subject.arAging.pastDue)} past due`,
      tone: subject.arAging.pastDue > 0 ? "warn" : "neutral",
    },
    {
      label: "Net debt",
      value: fmtMoney(subject.debtOutstanding - (current?.cash ?? 0)),
      note: `${fmtMoney(subject.debtOutstanding)} drawn`,
      tone: subject.debtOutstanding > (current?.cash ?? 0) ? "warn" : "neutral",
    },
  ]
  void facts
  return items
}

function trendChart(subject: CompanyFacts, options: { title?: string; sub?: string; count?: number } = {}): ChartBlock {
  const months = subject.months.slice(-(options.count ?? 12))
  return {
    kind: "chart",
    title: options.title ?? "Revenue and gross margin, twelve months",
    sub: options.sub ?? "Revenue on the left axis; gross margin on the right, drawn to its own scale.",
    labels: months.map((row) => fmtPeriodTick(row.period)),
    series: [
      { name: "Revenue", values: months.map((row) => row.revenue), color: "amber" },
      { name: "Gross margin", values: months.map((row) => row.grossMargin), color: "ink" },
    ],
    format: "money",
    dual: true,
    height: 132,
  }
}

function costMixBars(subject: CompanyFacts): BarsBlock {  return {
    kind: "bars",
    title: "Cost mix at the close",
    sub: "Every dollar of cost at the as-of month, largest first.",
    rows: [...subject.costMix].sort((a, b) => b.value - a.value).map((row) => ({ label: row.label, value: row.value })),
    format: "money",
    color: "amber",
  }
}

function riskList(facts: ReportFacts, subject: CompanyFacts, limit = 6): ReportBlock {
  const alerts = subject.alerts.length ? subject.alerts : facts.alerts
  return {
    kind: "list",
    title: "Key risk factors and open alerts",
    sub: "Every line is a record the portfolio is carrying at this close, not a hypothetical.",
    empty: "No alert is firing on this close.",
    items: alerts.slice(0, limit).map((alert) => ({
      label: alert.title,
      detail: `${alert.companyName} · ${alert.detail}`,
      tone: alert.severity === "high" ? "down" : "warn",
    })),
  }
}

function managementTable(facts: ReportFacts, subject: CompanyFacts, limit = 9): TableBlock {
  const rows = facts.people.filter((person) => facts.scopeKind === "holdco" || person.company === subject.name)
  const shown = rows.length ? rows : facts.people
  const totalCost = shown.reduce((sum, person) => sum + person.annualCost, 0)
  return {
    kind: "table",
    title: "Management and headcount",
    sub: `${subject.headcount} active people and agents allocated at the close.`,
    columns: [
      { label: "Seat", width: 170 },
      { label: "Role", width: 190 },
      { label: "Entity", width: 150 },
      { label: "Annual cost", align: "right" },
    ],
    rows: [
      ...shown.slice(0, limit).map((person) => ({
        cells: [person.name, person.role, person.company, fmtMoney(person.annualCost)],
      })),
      {
        kind: "total",
        cells: ["Total people cost", `${shown.length} seats`, "", fmtMoney(totalCost)],
      },
    ],
    note: "Costs are the annual figures on the register, before any allocation across companies.",
  }
}

function capitalStructureTable(subject: CompanyFacts): TableBlock {
  const current = subject.current
  const rows: TableRow[] = [
    { cells: ["Cash and equivalents", fmtMoney(current?.cash ?? 0), "Unrestricted at the close"] },
    { cells: ["Accounts receivable", fmtMoney(current?.ar ?? 0), `${fmtMoney(subject.arAging.pastDue)} past due`] },
    { cells: ["Debt outstanding", fmtMoney(subject.debtOutstanding), `${subject.debt.length} facilities`] },
    { cells: ["Intercompany lent", fmtMoney(subject.loansLent), "Notes to affiliates"] },
    { cells: ["Intercompany borrowed", fmtMoney(subject.loansBorrowed), "Notes from affiliates"] },
    {
      kind: "total",
      cells: ["Net cash position", fmtMoney((current?.cash ?? 0) + (current?.ar ?? 0) - subject.debtOutstanding), "Cash and receivables less debt"],
    },
  ]
  if (subject.debt.length) {
    for (const facility of subject.debt.slice(0, 4)) {
      rows.push({
        kind: "note",
        cells: [facility.lender, fmtMoney(facility.outstanding), `${(facility.rate * 100).toFixed(2)}% · matures ${facility.maturity}`],
      })
    }
  }
  return {
    kind: "table",
    title: "Capital structure and dry powder",
    sub: "What the entity holds and what it owes, at the close.",
    columns: [
      { label: "Item", width: 170 },
      { label: "Amount", align: "right" },
      { label: "Note", width: 230 },
    ],
    rows,
  }
}

/* ------------------------------------------------------------------ */
/* 1. Equity research and M&A dossier                                  */
/* ------------------------------------------------------------------ */

function equityResearch(facts: ReportFacts, meta: ReportMeta): ReportPage[] {
  const subject = subjectOf(facts)
  const cases = valuationCases(subject.ttm, subject.months)
  const base = cases.find((row) => row.label === "Base") ?? cases[0]
  const lowEv = impliedEv(meta.multiples.min, base.ownerEarnings)
  const highEv = impliedEv(meta.multiples.max, base.ownerEarnings)
  const current = subject.current
  const prior = subject.prior
  const revenueChange = change(current?.revenue ?? 0, prior?.revenue ?? null)
  const netChange = change(current?.netIncome ?? 0, prior?.netIncome ?? null)
  const highlights = [
    `Revenue of ${fmtMoney(subject.ttm.revenue)} over the trailing ${subject.ttm.months} months at a ${fmtPct(subject.ttm.grossMargin)} gross margin.`,
    `Owner earnings of ${fmtMoney(subject.ttm.ownerEarnings)} after ${fmtMoney(subject.ttm.depreciation)} of depreciation and ${fmtMoney(subject.ttm.maintenanceCapex)} of maintenance capital.`,
    current && prior
      ? `Net income of ${fmtMoney(current.netIncome)} at the close, ${netChange === null ? "with no prior month to compare" : `${fmtSignedPct(netChange)} against ${fmtPeriodShort(prior.period)}`}.`
      : "The book holds a single closed month for this entity, so there is no month-over-month comparison.",
    `Cash of ${fmtMoney(current?.cash ?? 0)} against ${fmtMoney(subject.debtOutstanding)} of debt, or ${subject.runway === null ? "no measured burn" : `${fmtRunway(subject.runway)} of runway`}.`,
    `${subject.headcount} active seats and ${subject.alerts.length} open alert${subject.alerts.length === 1 ? "" : "s"} at the close.`,
  ]
  const thesis = [
    `This dossier is generated from the live book at the ${meta.periodLabel} close. Every figure is read from the same statements the operating desks read; the valuation is the only derived number, and it multiplies a real owner-earnings figure by a multiple the reader chooses.`,
    subject.description
      ? reportText(subject.description)
      : `${subject.name} operates in ${subject.industry} as a ${subject.businessModel} business, ${subject.ownershipPct}% owned within ${subject.holdcoName}.`,
    `At ${fmtMultiple(meta.multiples.min)} to ${fmtMultiple(meta.multiples.max)} trailing owner earnings, the implied enterprise value is ${fmtMoney(lowEv)} to ${fmtMoney(highEv)} before any control premium or synergy. The sensitivity grid on page four carries the margin cases.`,
  ]
  const cover: CoverBlock = {
    kind: "cover",
    eyebrow: facts.scopeKind === "company" ? "Institutional Equity Research" : "Institutional Equity Research · Portfolio Initiation",
    title: subject.name,
    subtitle: `${meta.periodLabel} · ${facts.scopeKind === "company" ? subject.legalName : facts.holdcoLegalName}`,
    summary: [
      { label: "Rating", value: ratingFor(subject), tone: ratingTone(subject) },
      { label: "Status", value: subject.status.toUpperCase() },
      { label: "Ownership", value: `${subject.ownershipPct}%` },
      { label: "Coverage", value: facts.scopeKind === "company" ? "Single entity" : `${facts.companies.length} entities` },
    ],
    facts: kpiStrip(subject, facts),
    highlights,
    thesisTitle: "Executive investment thesis",
    thesis,
  }
  void revenueChange

  const page2: ReportPage = {
    title: "Financial performance",
    kicker: "02 · FINANCIALS",
    blocks: [
      {
        kind: "heading",
        text: `${subject.name} — financial performance`,
        sub: `Closed months through ${meta.periodLabel}, in ${facts.currency}.`,
      },
      pnlTable(subject, { periods: 4 }),
      balanceTable(subject),
      trendChart(subject),
    ],
  }

  const page3: ReportPage =
    facts.scopeKind === "holdco"
      ? {
          title: "Portfolio breakdown",
          kicker: "03 · PORTFOLIO",
          blocks: [
            {
              kind: "heading",
              text: "Portfolio contribution and unit economics",
              sub: "Each subsidiary at 100% of its own close, with its share of group revenue.",
            },
            contributionTable(facts.companies, subject.current?.revenue ?? 0),
            {
              kind: "bars",
              title: "Revenue mix at the close",
              sub: "Group revenue by entity, largest first.",
              rows: [...facts.companies]
                .map((company) => ({ label: company.name, value: company.current?.revenue ?? 0 }))
                .sort((a, b) => b.value - a.value),
              format: "money",
              color: "amber",
            },
            {
              kind: "table",
              title: "Margin and cash by entity",
              sub: "The same companies read on margin, net income, runway, and headcount.",
              columns: [
                { label: "Entity", width: 140 },
                { label: "Gross margin", align: "right" },
                { label: "Net margin", align: "right" },
                { label: "Runway", align: "right" },
                { label: "Cash", align: "right" },
                { label: "Seats", align: "right" },
              ],
              rows: facts.companies.map((company) => ({
                cells: [
                  company.name,
                  fmtPct(company.current?.grossMargin ?? 0),
                  fmtPct(company.current?.netMargin ?? 0),
                  fmtRunway(company.runway),
                  fmtMoney(company.current?.cash ?? 0),
                  String(company.headcount),
                ],
                tones: { 1: (company.current?.grossMargin ?? 0) >= 0.4 ? "up" : "warn" },
              })),
            },
            {
              kind: "list",
              title: "Watchlist entities outside the consolidation",
              sub: "Companies the records track but do not roll up.",
              empty: "Every company on the register is inside the consolidation.",
              items: facts.watchlist.map((company) => ({
                label: company.name,
                detail: `${company.industry} · ${fmtMoney(company.current?.revenue ?? 0)} revenue · ${fmtPct(company.current?.grossMargin ?? 0)} gross margin`,
              })),
            },
          ],
        }
      : {
          title: "Unit economics",
          kicker: "03 · UNIT ECONOMICS",
          blocks: [
            {
              kind: "heading",
              text: "Unit economics and customer math",
              sub: "Concentration, retention, and the margin drivers behind the close.",
            },
            {
              kind: "kpis",
              title: "Operating readings",
              columns: 3,
              items: [
                { label: "Net revenue retention", value: subject.retention === null ? "Not recorded" : fmtPct(subject.retention), note: "From the KPI register" },
                { label: "Logo churn", value: subject.churn === null ? "Not recorded" : fmtPct(subject.churn), note: "From the KPI register", tone: subject.churn !== null && subject.churn > 0.02 ? "down" : "neutral" },
                { label: "Invoiced to date", value: fmtMoney(subject.invoiced), note: `${subject.topCustomers.length} largest accounts` },
                { label: "Top-account share", value: fmtPct(subject.topCustomers[0]?.share ?? 0), note: subject.topCustomers[0]?.name ?? "—", tone: (subject.topCustomers[0]?.share ?? 0) > 0.3 ? "warn" : "neutral" },
                { label: "People cost", value: fmtMoney(subject.peopleCost), note: `${subject.headcount} seats allocated` },
                { label: "Sessions at close", value: fmtNum(current?.sessions ?? 0), note: `${fmtNum(current?.conversions ?? 0)} conversions` },
              ],
            },
            {
              kind: "table",
              title: "Customer concentration",
              sub: "Invoiced revenue by account, with each account's share of the total.",
              columns: [
                { label: "Account", width: 220 },
                { label: "Invoiced", align: "right" },
                { label: "Share", align: "right" },
              ],
              rows: subject.topCustomers.length
                ? subject.topCustomers.map((row) => ({
                    cells: [row.name, fmtMoney(row.amount), fmtPct(row.share)],
                    tones: { 2: row.share > 0.3 ? "warn" : "neutral" },
                  }))
                : [{ kind: "note", cells: ["No invoice on the register", "—", "—"] }],
              note: "A share above 30% is flagged as concentration risk on the risk page.",
            },
            {
              kind: "table",
              title: "Product and service lines",
              sub: "Revenue by line, with the retention and price the records hold.",
              columns: [
                { label: "Line", width: 200 },
                { label: "Revenue", align: "right" },
                { label: "Retention", align: "right" },
                { label: "Price", align: "right" },
              ],
              rows: subject.productLines.length
                ? subject.productLines.map((line) => ({
                    cells: [line.name, fmtMoney(line.revenue), line.retention === null ? "—" : fmtPct(line.retention), line.price === null ? "—" : fmtMoney(line.price, { cents: true })],
                  }))
                : [{ kind: "note", cells: ["No product line on the register", "—", "—", "—"] }],
            },
            costMixBars(subject),
            {
              kind: "table",
              title: "Margin drivers",
              sub: "Each cost line at the close, as a share of revenue.",
              columns: [
                { label: "Driver", width: 220 },
                { label: "Amount", align: "right" },
                { label: "% of revenue", align: "right" },
              ],
              rows: subject.costMix.map((row) => ({
                cells: [row.label, fmtMoney(row.value), fmtPct(current?.revenue ? row.value / current.revenue : 0)],
              })),
            },
          ],
        }

  const multipleSteps = multipleRange(meta.multiples.min, meta.multiples.max)
  const page4: ReportPage = {
    title: "Valuation and risk",
    kicker: "04 · VALUATION",
    blocks: [
      {
        kind: "heading",
        text: "Valuation sensitivity and key risks",
        sub: `Implied enterprise value on trailing owner earnings, ${fmtMultiple(meta.multiples.min)} to ${fmtMultiple(meta.multiples.max)}.`,
      },
      {
        kind: "matrix",
        title: "Implied enterprise value",
        sub: "Owner-earnings multiple across the margin cases the trailing year actually printed.",
        corner: "Multiple",
        columns: cases.map((row) => `${row.label} · ${fmtPct(row.grossMargin)}`),
        rows: multipleSteps.map((multiple) => ({
          label: fmtMultiple(multiple),
          values: cases.map((row) => impliedEv(multiple, row.ownerEarnings)),
        })),
        format: "money",
        note: `Owner earnings by case: ${cases.map((row) => `${row.label} ${fmtMoney(row.ownerEarnings)}`).join(" · ")}. ${cases.map((row) => row.note).join(" ")}`,
        highlight: { row: multipleSteps.indexOf(meta.multiples.min), column: cases.findIndex((row) => row.label === "Base") },
      },
      capitalStructureTable(subject),
      riskList(facts, subject, 4),
      managementTable(facts, subject, 5),
    ],
  }

  return [coverPage(cover, meta), page2, page3, page4]
}

function ratingFor(subject: CompanyFacts): string {
  if (subject.alerts.some((alert) => alert.severity === "high")) return "UNDER REVIEW"
  if ((subject.current?.netIncome ?? 0) < 0) return "HOLD"
  if (subject.health === "grow") return "ACCUMULATE"
  if (subject.health === "hold") return "HOLD"
  return "WATCH"
}

function ratingTone(subject: CompanyFacts): Tone {
  const rating = ratingFor(subject)
  if (rating === "ACCUMULATE") return "up"
  if (rating === "UNDER REVIEW") return "down"
  return "warn"
}

/** The multiples a sensitivity grid prints, always including both ends of the range. */
export function multipleRange(min: number, max: number): number[] {
  const low = Math.max(0.5, Math.min(min, max))
  const high = Math.max(low, Math.max(min, max))
  const steps = new Set<number>([low, high])
  const span = high - low
  if (span >= 1) {
    // Aim for a grid of four to six rows: a step that halves a 4–8 range, and grows
    // with a wider one, so the table stays readable at any range a reader picks.
    const stride = span <= 4 ? 2 : span <= 8 ? 2 : span <= 20 ? 5 : 10
    for (let value = Math.ceil(low / stride) * stride; value < high; value += stride) {
      if (value > low && value < high) steps.add(Number(value.toFixed(2)))
    }
  } else {
    steps.add(Number(((low + high) / 2).toFixed(2)))
  }
  return [...steps].sort((a, b) => a - b)
}

/* ------------------------------------------------------------------ */
/* 2. Board and investor packet                                        */
/* ------------------------------------------------------------------ */

function boardPacket(facts: ReportFacts, meta: ReportMeta): ReportPage[] {
  const subject = subjectOf(facts)
  const current = subject.current
  const prior = subject.prior
  const kpis = facts.companies.flatMap((company) => company.kpis.map((kpi) => ({ ...kpi, company: company.name })))
  const onTarget = kpis.filter((kpi) => kpi.onTarget).length
  const asks = facts.asks.filter((ask) => ask.status === "open")
  const decisions = facts.companies.flatMap((company) =>
    company.objectives.map((objective) => ({ ...objective, company: company.name })),
  )
  const cover: CoverBlock = {
    kind: "cover",
    eyebrow: "Board & Investor Quarterly Packet",
    title: facts.scopeKind === "company" ? subject.name : facts.holdcoName,
    subtitle: `${meta.periodLabel} · Board distribution`,
    summary: [
      { label: "Period", value: fmtPeriodShort(meta.asOf) },
      { label: "Entities", value: String(facts.companies.length) },
      { label: "KPIs on target", value: `${onTarget}/${kpis.length}`, tone: onTarget === kpis.length ? "up" : "warn" },
      { label: "Open asks", value: String(asks.length) },
    ],
    facts: kpiStrip(subject, facts),
    highlights: [
      `Group revenue of ${fmtMoney(subject.ttm.revenue)} on a trailing twelve-month basis at ${fmtPct(subject.ttm.grossMargin)} gross margin.`,
      `Net income of ${fmtMoney(current?.netIncome ?? 0)} at the close, ${prior ? `${fmtSignedPct(change(current?.netIncome ?? 0, prior.netIncome))} against ${fmtPeriodShort(prior.period)}` : "with no prior month to compare"}.`,
      `Cash of ${fmtMoney(current?.cash ?? 0)} across the group, ${subject.runway === null ? "not burning at the measured rate" : `${fmtRunway(subject.runway)} of runway`}.`,
      `${onTarget} of ${kpis.length} KPIs are at or better than target at this close.`,
      `${asks.length} capital ask${asks.length === 1 ? "" : "s"} remain open for a decision.`,
    ],
    thesisTitle: "Executive summary",
    thesis: [
      `This packet is generated from the live book at the ${meta.periodLabel} close and is intended for board and investor distribution. Every figure traces to the statements and registers the operating desks read.`,
      facts.holdcoDescription ? reportText(facts.holdcoDescription) : `${subject.name} is an operating holding company with ${facts.companies.length} entities in the portfolio.`,
      `The board is asked to note the scorecard, confirm the cash and runway position, and decide the capital asks listed on page three.`,
    ],
  }

  const page2: ReportPage = {
    title: "Consolidated scorecard",
    kicker: "02 · SCORECARD",
    blocks: [
      {
        kind: "heading",
        text: "Consolidated scorecard",
        sub: `Every entity at its own close, ${meta.periodLabel}.`,
      },
      contributionTable(facts.companies, subject.current?.revenue ?? 0),
      {
        kind: "table",
        title: "Cash and runway monitor",
        sub: "Cash at the close against the trailing three-month burn.",
        columns: [
          { label: "Entity", width: 150 },
          { label: "Cash", align: "right" },
          { label: "Monthly net", align: "right" },
          { label: "Runway", align: "right" },
          { label: "A/R past due", align: "right" },
          { label: "Alerts", align: "right" },
        ],
        rows: [
          ...facts.companies.map((company) => ({
            cells: [
              company.name,
              fmtMoney(company.current?.cash ?? 0),
              fmtSignedMoney(company.current?.netIncome ?? 0),
              fmtRunway(company.runway),
              fmtMoney(company.arAging.pastDue),
              String(company.alerts.length),
            ],
            tones: {
              2: ((company.current?.netIncome ?? 0) < 0 ? "down" : "up") as "down" | "up",
              3: (company.runway !== null && company.runway < 6 ? "down" : "neutral") as "down" | "neutral",
            },
          })),
          {
            kind: "total",
            cells: [
              "Group",
              fmtMoney(facts.companies.reduce((sum, company) => sum + (company.current?.cash ?? 0), 0)),
              fmtSignedMoney(facts.companies.reduce((sum, company) => sum + (company.current?.netIncome ?? 0), 0)),
              fmtRunway(subject.runway),
              fmtMoney(facts.companies.reduce((sum, company) => sum + company.arAging.pastDue, 0)),
              String(facts.alerts.length),
            ],
          },
        ],
        note: "Runway is cash over the trailing three-month burn; a company with no burn reads n/m.",
      },
      trendChart(subject, { title: "Group revenue and margin", sub: "Twelve closed months, revenue and gross margin on their own axes." }),
    ],
  }

  const page3: ReportPage = {
    title: "KPIs, capital, and decisions",
    kicker: "03 · DECISIONS",
    blocks: [
      {
        kind: "heading",
        text: "KPI attainment, capital asks, and decisions needed",
        sub: "What the board is asked to note, and what it is asked to decide.",
      },
      {
        kind: "table",
        title: "KPIs against target",
        sub: "Each reading against its own target, with the gap in the KPI's own unit.",
        columns: [
          { label: "KPI", width: 170 },
          { label: "Entity", width: 120 },
          { label: "Actual", align: "right" },
          { label: "Target", align: "right" },
          { label: "Gap", align: "right" },
          { label: "Status", align: "right" },
        ],
        rows: kpis.length
          ? kpis.map((kpi) => ({
              cells: [
                kpi.name,
                kpi.company,
                `${kpi.actual}${kpi.unit}`,
                `${kpi.target}${kpi.unit}`,
                `${(kpi.actual - kpi.target).toFixed(1)}${kpi.unit}`,
                kpi.onTarget ? "On target" : "Off target",
              ],
              tones: { 4: (kpi.onTarget ? "up" : "down") as "up" | "down" },
            }))
          : [{ kind: "note", cells: ["No KPI on the register", "—", "—", "—", "—", "—"] }],
      },
      {
        kind: "table",
        title: "Capital allocation asks",
        sub: "Every open ask with its recommendation and the reason on the record.",
        columns: [
          { label: "Ask", width: 180 },
          { label: "Entity", width: 110 },
          { label: "Cash", align: "right" },
          { label: "Recommendation", width: 110 },
          { label: "Why", width: 150 },
        ],
        rows: asks.length
          ? asks.slice(0, 6).map((ask) => ({
              cells: [ask.title, ask.companyName, ask.cash === null ? "—" : fmtMoney(ask.cash), ask.recommendation.toUpperCase(), reportText(ask.why)],
              tones: { 3: (ask.recommendation === "do" ? "up" : ask.recommendation === "dont" ? "down" : "warn") as "up" | "down" | "warn" },
            }))
          : [{ kind: "note", cells: ["No open ask", "—", "—", "—", "Nothing waiting on a decision"] }],
        note: "Recommendations are the capital desk's own reading, carried unchanged from the ask record.",
      },
      {
        kind: "list",
        title: "Objectives and decisions needed",
        sub: "Each objective with its owner and the progress the records hold.",
        empty: "No objective is on the register.",
        items: decisions.slice(0, 6).map((objective) => ({
          label: `${objective.company} · ${objective.title}`,
          detail: `${objective.quarter} · ${objective.owner} · ${fmtPct(objective.progress, 0)} complete`,
          tone: objective.progress >= 0.5 ? "up" : "warn",
        })),
      },
      riskList(facts, subject),
    ],
  }

  return [coverPage(cover, meta), page2, page3]
}

/* ------------------------------------------------------------------ */
/* 3. Lender and credit package                                        */
/* ------------------------------------------------------------------ */

function lenderPackage(facts: ReportFacts, meta: ReportMeta): ReportPage[] {
  const subject = subjectOf(facts)
  const current = subject.current
  const prior = subject.prior
  const cash = current?.cash ?? 0
  const monthlyBurn = current && current.netIncome < 0 ? -current.netIncome : 0
  const coverageMonths = monthlyBurn > 0 ? cash / monthlyBurn : null
  const cashFloor = Math.round(cash * 0.6)
  const stressCash = cash - Math.max(0, monthlyBurn) * 3
  const cover: CoverBlock = {
    kind: "cover",
    eyebrow: "Lender & Bank Credit Package",
    title: facts.scopeKind === "company" ? subject.name : facts.holdcoName,
    subtitle: `${meta.periodLabel} · Credit review file`,
    summary: [
      { label: "Liquidity", value: fmtMoney(cash), tone: "up" },
      { label: "Debt drawn", value: fmtMoney(subject.debtOutstanding), tone: subject.debtOutstanding > cash ? "warn" : "neutral" },
      { label: "Coverage", value: coverageMonths === null ? "No burn" : `${coverageMonths.toFixed(1)} mo` },
      { label: "A/R past due", value: fmtMoney(subject.arAging.pastDue), tone: subject.arAging.pastDue > 0 ? "warn" : "up" },
    ],
    facts: kpiStrip(subject, facts),
    highlights: [
      `Liquidity of ${fmtMoney(cash)} at the ${meta.periodLabel} close, against ${fmtMoney(subject.debtOutstanding)} of debt drawn.`,
      `Operating cash flow of ${fmtSignedMoney(current?.cfo ?? 0)} for the month.`,
      `${fmtMoney(subject.arAging.total)} of receivables open, of which ${fmtMoney(subject.arAging.pastDue)} is past due.`,
      `${fmtMoney(subject.apAging.total)} of payables open, of which ${fmtMoney(subject.apAging.pastDue)} is past due.`,
      `A three-month stress at the current monthly net position leaves ${fmtMoney(stressCash)} of cash, against a modelled floor of ${fmtMoney(cashFloor)}.`,
    ],
    thesisTitle: "Credit summary",
    thesis: [
      `This package is generated from the live book at the ${meta.periodLabel} close. Statements, aging, and cash flow are the same records the operating desks read, and the stress check is arithmetic on those figures rather than a separate model.`,
      `The borrower carries ${subject.debt.length} facilit${subject.debt.length === 1 ? "y" : "ies"} with ${fmtMoney(subject.debtOutstanding)} outstanding, and ${subject.headcount} active seats across the entity.`,
      `The lender is asked to review liquidity coverage, the receivables profile, and the covenant position on page one before the statements on page two.`,
    ],
  }

  const page2: ReportPage = {
    title: "Liquidity and debt",
    kicker: "02 · LIQUIDITY",
    blocks: [
      {
        kind: "heading",
        text: "Liquidity coverage and debt profile",
        sub: "What the borrower holds, what it owes, and how long the cash lasts.",
      },
      {
        kind: "kpis",
        title: "Liquidity readings",
        columns: 3,
        items: [
          { label: "Cash at close", value: fmtMoney(cash), note: "Closing balance sheet" },
          { label: "Monthly net", value: fmtSignedMoney(current?.netIncome ?? 0), note: "Net income for the month", tone: deltaTone(current?.netIncome ?? 0) },
          { label: "Coverage", value: coverageMonths === null ? "No burn" : `${coverageMonths.toFixed(1)} mo`, note: "Cash over the monthly burn" },
          { label: "Operating cash flow", value: fmtSignedMoney(current?.cfo ?? 0), note: "Cash from operations", tone: deltaTone(current?.cfo ?? 0) },
          { label: "Receivables", value: fmtMoney(subject.arAging.total), note: `${fmtMoney(subject.arAging.pastDue)} past due` },
          { label: "Payables", value: fmtMoney(subject.apAging.total), note: `${fmtMoney(subject.apAging.pastDue)} past due` },
        ],
      },
      {
        kind: "table",
        title: "Debt facilities",
        sub: "Every facility on the register with its covenant position.",
        columns: [
          { label: "Lender", width: 150 },
          { label: "Outstanding", align: "right" },
          { label: "Rate", align: "right" },
          { label: "Maturity", align: "right" },
          { label: "Covenant", width: 150 },
        ],
        rows: subject.debt.length
          ? subject.debt.map((facility) => ({
              cells: [
                facility.lender,
                fmtMoney(facility.outstanding),
                `${(facility.rate * 100).toFixed(2)}%`,
                facility.maturity,
                facility.covenantName
                  ? `${facility.covenantName}: ${fmtMoney(facility.covenantActual ?? 0)} vs ${fmtMoney(facility.covenantLimit ?? 0)}`
                  : "None recorded",
              ],
              tones: {
                4: (facility.covenantLimit !== null && facility.covenantActual !== null && facility.covenantActual < facility.covenantLimit ? "down" : "up") as "down" | "up",
              },
            }))
          : [{ kind: "note", cells: ["No facility on the register", "—", "—", "—", "—"] }],
        note: "A covenant shown in red is under its floor at the close; the alert page carries the same record.",
      },
      {
        kind: "table",
        title: "Cash-floor stress check",
        sub: "Three months at the current monthly net position, against a modelled floor of 60% of cash.",
        columns: [
          { label: "Scenario", width: 240 },
          { label: "Cash at end", align: "right" },
          { label: "Against floor", align: "right" },
        ],
        rows: [
          { cells: ["Base: current month repeats", fmtMoney(cash), fmtMoney(cash - cashFloor)], tones: { 1: "up" } },
          { cells: ["Stress: three months at this net", fmtMoney(stressCash), fmtMoney(stressCash - cashFloor)], tones: { 1: stressCash < cashFloor ? "down" : "up" } },
          { kind: "note", cells: ["Cash floor (60% of close)", fmtMoney(cashFloor), "—"] },
        ],
        note: "The stress holds revenue, cost, and working capital at the close and repeats the month; it is a liquidity reading, not a forecast.",
      },
      cashFlowTable(subject),
    ],
  }

  const page3: ReportPage = {
    title: "Statements and aging",
    kicker: "03 · STATEMENTS",
    blocks: [
      {
        kind: "heading",
        text: "Income statement, balance sheet, and aging",
        sub: `Reported in ${facts.currency} at the ${meta.periodLabel} close.`,
      },
      pnlTable(subject, { periods: 3 }),
      balanceTable(subject),
      agingCombined(subject.arAging, subject.apAging),
      priorNote(prior),
    ],
  }

  return [coverPage(cover, meta), page2, page3]
}

function priorNote(prior: PeriodRow | null): ReportBlock {
  return {
    kind: "copy",
    text: prior
      ? `The comparison column throughout this package is ${fmtPeriodShort(prior.period)}, the month before the close.`
      : "The book holds a single closed month for this entity, so no comparison column is available.",
    italic: true,
    tone: "neutral",
  }
}

/* ------------------------------------------------------------------ */
/* 4. Monthly close binder                                             */
/* ------------------------------------------------------------------ */

function closeBinder(facts: ReportFacts, meta: ReportMeta): ReportPage[] {
  const subject = subjectOf(facts)
  const current = subject.current
  const prior = subject.prior
  const trial = trialBalanceRows(facts, subject)
  const debits = trial.reduce((sum, row) => sum + row.debit, 0)
  const credits = trial.reduce((sum, row) => sum + row.credit, 0)
  const balanced = debits === credits
  const cover: CoverBlock = {
    kind: "cover",
    eyebrow: "Monthly Financial Close Binder",
    title: facts.scopeKind === "company" ? subject.name : facts.holdcoName,
    subtitle: `${meta.periodLabel} · Close package`,
    summary: [
      { label: "Trial balance", value: balanced ? "Ties" : `Off ${fmtMoney(Math.abs(debits - credits))}`, tone: balanced ? "up" : "down" },
      { label: "Entities", value: String(facts.companies.length) },
      { label: "Revenue", value: fmtMoney(current?.revenue ?? 0) },
      { label: "Net income", value: fmtMoney(current?.netIncome ?? 0), tone: deltaTone(current?.netIncome ?? 0) },
    ],
    facts: kpiStrip(subject, facts),
    highlights: [
      `The ${meta.periodLabel} close reports ${fmtMoney(current?.revenue ?? 0)} of revenue and ${fmtMoney(current?.netIncome ?? 0)} of net income.`,
      balanced ? "The trial balance ties to the dollar." : `The trial balance is out by ${fmtMoney(Math.abs(debits - credits))}.`,
      `${fmtMoney(subject.arAging.total)} of receivables and ${fmtMoney(subject.apAging.total)} of payables are open at the close.`,
      `${facts.companies.length} entit${facts.companies.length === 1 ? "y" : "ies"} in this binder, each reconciled to its own statement.`,
      `Cash of ${fmtMoney(current?.cash ?? 0)} at the close, against ${fmtMoney(subject.debtOutstanding)} of debt.`,
    ],
    thesisTitle: "Close summary",
    thesis: [
      `This binder is generated from the live book at the ${meta.periodLabel} close and is the internal close file. It carries the statements, the eliminations summary, the trial balance, and the close status.`,
      `Every figure is read from the same records the books desk posts. Where the scope is holdco-wide, intercompany balances are shown as an elimination rather than silently netted, so the reader can see the number that came out and what took it out.`,
    ],
  }

  const page2: ReportPage = {
    title: "Statements",
    kicker: "02 · STATEMENTS",
    blocks: [
      {
        kind: "heading",
        text: "Consolidated statements",
        sub: `Income statement, balance sheet, and cash flow through ${meta.periodLabel}.`,
      },
      pnlTable(subject, { periods: 4 }),
      balanceTable(subject),
      cashFlowTable(subject),
    ],
  }

  const page3: ReportPage = {
    title: "Eliminations and trial balance",
    kicker: "03 · ELIMINATIONS",
    blocks: [
      {
        kind: "heading",
        text: "Consolidated eliminations and trial balance",
        sub: "What came out of the rollup, and the accounts behind the close.",
      },
      eliminationsTable(facts),
      {
        kind: "table",
        title: "Trial balance summary",
        sub: "Debit and credit by account at the close.",
        columns: [
          { label: "Account", width: 210 },
          { label: "Debit", align: "right" },
          { label: "Credit", align: "right" },
          { label: "Balance", align: "right" },
        ],
        rows: [
          ...trial.slice(0, 22).map((row) => ({
            cells: [row.account, fmtMoney(row.debit), fmtMoney(row.credit), fmtSignedMoney(row.balance)],
          })),
          {
            kind: "total",
            cells: ["Total", fmtMoney(debits), fmtMoney(credits), fmtSignedMoney(debits - credits)],
            tones: { 3: (balanced ? "up" : "down") as "up" | "down" },
          },
        ],
        note: balanced ? "Debits equal credits: the ledger ties." : "Debits do not equal credits: the ledger does not tie.",
      },
      {
        kind: "table",
        title: "Close status",
        sub: "Each entity's close state and the open items carried into next month.",
        columns: [
          { label: "Entity", width: 150 },
          { label: "Revenue", align: "right" },
          { label: "Net income", align: "right" },
          { label: "A/R open", align: "right" },
          { label: "A/P open", align: "right" },
          { label: "Open items", align: "right" },
        ],
        rows: facts.companies.map((company) => ({
          cells: [
            company.name,
            fmtMoney(company.current?.revenue ?? 0),
            fmtMoney(company.current?.netIncome ?? 0),
            fmtMoney(company.arAging.total),
            fmtMoney(company.apAging.total),
            String(company.work.length),
          ],
          tones: { 2: ((company.current?.netIncome ?? 0) < 0 ? "down" : "up") as "down" | "up" },
        })),
        note: "Open items are the work records still in flight against each entity at the close.",
      },
      priorNote(prior),
    ],
  }

  return [coverPage(cover, meta), page2, page3]
}

/**
 * The eliminations summary.
 *
 * The book does not eliminate intercompany loans in the rollup, so the summary
 * states exactly that and prints the intercompany balances the rollup carries —
 * rather than inventing an elimination that never happened. This is the same
 * convention the Holdings desk uses.
 */
function eliminationsTable(facts: ReportFacts): TableBlock {
  const lent = facts.companies.reduce((sum, company) => sum + company.loansLent, 0)
  const borrowed = facts.companies.reduce((sum, company) => sum + company.loansBorrowed, 0)
  const rows: TableRow[] = [
    { cells: ["Intercompany receivable", fmtMoney(lent), "Lent by an entity inside the scope"] },
    { cells: ["Intercompany payable", fmtMoney(borrowed), "Borrowed by an entity inside the scope"] },
    {
      kind: "total",
      cells: ["Net intercompany position", fmtMoney(lent - borrowed), lent === borrowed ? "Pairs exactly" : "Does not pair; left on the face"],
    },
    {
      kind: "note",
      cells: ["Eliminated in this rollup", fmtMoney(0), "The rollup is uneliminated, as the Holdings desk states"],
    },
  ]
  return {
    kind: "table",
    title: "Consolidated eliminations summary",
    sub: "Intercompany balances inside the scope, carried as the records hold them.",
    columns: [
      { label: "Line", width: 200 },
      { label: "Amount", align: "right" },
      { label: "Note", width: 230 },
    ],
    rows,
    note: "Consolidation adds the entities without eliminating intercompany loans; those loans stay labeled on the rollup.",
  }
}

/** A trial balance built from the entities' own statements. */
function trialBalanceRows(facts: ReportFacts, subject: CompanyFacts) {
  const accounts = new Map<string, { debit: number; credit: number }>()
  const add = (name: string, debit: number, credit: number) => {
    const row = accounts.get(name) ?? { debit: 0, credit: 0 }
    row.debit += debit
    row.credit += credit
    accounts.set(name, row)
  }
  for (const company of facts.scopeKind === "company" ? [subject] : facts.companies) {
    const current = company.current
    if (!current) continue
    add("Cash and equivalents", current.cash, 0)
    add("Accounts receivable", current.ar, 0)
    add("Fixed and other assets", Math.max(0, current.assets - current.cash - current.ar), 0)
    add("Accounts payable", 0, current.ap)
    add("Debt and other liabilities", 0, Math.max(0, current.liabilities - current.ap))
    add("Shareholders' equity", 0, current.equity)
    add("Revenue", 0, current.revenue)
    add("Cost of revenue", current.cogs, 0)
    add("Payroll", current.payroll, 0)
    add("Marketing", current.marketing, 0)
    add("General & administrative", current.ga, 0)
    add("Other operating", current.otherOpex, 0)
    add("Interest and tax", current.interest + current.tax, 0)
  }
  return [...accounts.entries()]
    .map(([account, row]) => ({ account, debit: row.debit, credit: row.credit, balance: row.debit - row.credit }))
    .sort((a, b) => Math.abs(b.debit + b.credit) - Math.abs(a.debit + a.credit))
}

/* ------------------------------------------------------------------ */
/* 5. CPA and year-end tax package                                     */
/* ------------------------------------------------------------------ */

function taxPackage(facts: ReportFacts, meta: ReportMeta): ReportPage[] {
  const subject = subjectOf(facts)
  const current = subject.current
  const annual = annualRows(subject)
  const annualRevenue = annual.reduce((sum, row) => sum + row.revenue, 0)
  const annualNet = annual.reduce((sum, row) => sum + row.netIncome, 0)
  const annualOwner = annual.reduce((sum, row) => sum + row.ownerEarnings, 0)
  const annualDep = annual.reduce((sum, row) => sum + row.depreciation, 0)
  const annualCapex = annual.reduce((sum, row) => sum + row.maintenanceCapex, 0)
  const expenseRows = annualExpenseAccounts(subject)
  const vendorRows = vendorSummary(facts)
  const cover: CoverBlock = {
    kind: "cover",
    eyebrow: "CPA & Year-End Tax Package",
    title: facts.scopeKind === "company" ? subject.name : facts.holdcoName,
    subtitle: `${meta.periodLabel} · Year-end filing package`,
    summary: [
      { label: "Annual revenue", value: fmtMoney(annualRevenue) },
      { label: "Annual net income", value: fmtMoney(annualNet), tone: deltaTone(annualNet) },
      { label: "Owner earnings", value: fmtMoney(annualOwner), tone: deltaTone(annualOwner) },
      { label: "Months filed", value: String(annual.length) },
    ],
    facts: kpiStrip(subject, facts),
    highlights: [
      `Revenue of ${fmtMoney(annualRevenue)} over the ${annual.length} closed months in the year-end window.`,
      `Net income of ${fmtMoney(annualNet)} and owner earnings of ${fmtMoney(annualOwner)} after ${fmtMoney(annualDep)} of depreciation and ${fmtMoney(annualCapex)} of maintenance capital.`,
      `Closing cash of ${fmtMoney(current?.cash ?? 0)} and equity of ${fmtMoney(current?.equity ?? 0)} at the year end.`,
      `${expenseRows.length} expense accounts carry a balance in the window.`,
      `${vendorRows.length} vendor relationship${vendorRows.length === 1 ? "" : "s"} appear on the register for the filing.`,
    ],
    thesisTitle: "Filing summary",
    thesis: [
      `This package is generated from the live book at the ${meta.periodLabel} close and is prepared for the CPA and the year-end file. It carries the annual income statement, the year-end balance sheet, retained earnings and owner earnings, expense by account, and the vendor summary.`,
      `The window is the trailing twelve closed months the records hold through ${meta.periodLabel}. Where the entity has fewer than twelve months on the register, the window is those months and the count is stated above.`,
      `Depreciation, maintenance capital, and owner earnings are the same figures the Owner Earnings desk prints; nothing in this package is recomputed on a different basis.`,
    ],
  }

  const page2: ReportPage = {
    title: "Annual statements",
    kicker: "02 · ANNUAL",
    blocks: [
      {
        kind: "heading",
        text: "Annual income statement and year-end balance sheet",
        sub: `The trailing twelve closed months through ${meta.periodLabel}.`,
      },
      {
        kind: "table",
        title: "Annual income statement",
        sub: "The twelve-month totals, with the closing month beside them for scale.",
        columns: [
          { label: "Line item", width: 200 },
          { label: "Twelve months", align: "right" },
          { label: "Closing month", align: "right" },
        ],
        rows: [
          { kind: "subtotal", cells: ["Revenue", fmtMoney(annualRevenue), fmtMoney(current?.revenue ?? 0)] },
          { cells: ["Cost of revenue", fmtMoney(annual.reduce((sum, row) => sum + row.cogs, 0)), fmtMoney(current?.cogs ?? 0)] },
          { kind: "subtotal", cells: ["Gross profit", fmtMoney(annual.reduce((sum, row) => sum + row.grossProfit, 0)), fmtMoney(current?.grossProfit ?? 0)] },
          { cells: ["Payroll", fmtMoney(annual.reduce((sum, row) => sum + row.payroll, 0)), fmtMoney(current?.payroll ?? 0)] },
          { cells: ["Marketing", fmtMoney(annual.reduce((sum, row) => sum + row.marketing, 0)), fmtMoney(current?.marketing ?? 0)] },
          { cells: ["General & administrative", fmtMoney(annual.reduce((sum, row) => sum + row.ga, 0)), fmtMoney(current?.ga ?? 0)] },
          { cells: ["Other operating", fmtMoney(annual.reduce((sum, row) => sum + row.otherOpex, 0)), fmtMoney(current?.otherOpex ?? 0)] },
          { kind: "subtotal", cells: ["Operating income", fmtMoney(annual.reduce((sum, row) => sum + row.operatingIncome, 0)), fmtMoney(current?.operatingIncome ?? 0)] },
          { cells: ["Depreciation", fmtMoney(annualDep), fmtMoney(current?.depreciation ?? 0)] },
          { kind: "subtotal", cells: ["EBITDA", fmtMoney(annual.reduce((sum, row) => sum + row.ebitda, 0)), fmtMoney(current?.ebitda ?? 0)] },
          { cells: ["Interest and tax", fmtMoney(annual.reduce((sum, row) => sum + row.interest + row.tax, 0)), fmtMoney((current?.interest ?? 0) + (current?.tax ?? 0))] },
          { kind: "total", cells: ["Net income", fmtMoney(annualNet), fmtMoney(current?.netIncome ?? 0)] },
        ],
      },
      balanceTable(subject, { title: "Year-end balance sheet" }),
      {
        kind: "table",
        title: "Retained earnings and owner earnings",
        sub: "What the year produced and what it is worth to an owner.",
        columns: [
          { label: "Line item", width: 240 },
          { label: "Twelve months", align: "right" },
        ],
        rows: [
          { cells: ["Net income", fmtMoney(annualNet)] },
          { cells: ["Add back depreciation", fmtMoney(annualDep)] },
          { cells: ["Less maintenance capital", fmtMoney(annualCapex)] },
          { kind: "total", cells: ["Owner earnings", fmtMoney(annualOwner)] },
          { kind: "note", cells: ["Closing shareholders' equity", fmtMoney(current?.equity ?? 0)] },
        ],
      },
    ],
  }

  const page3: ReportPage = {
    title: "Expenses and vendors",
    kicker: "03 · SCHEDULES",
    blocks: [
      {
        kind: "heading",
        text: "Expense by account and vendor summary",
        sub: "The schedules a preparer attaches to the return.",
      },
      {
        kind: "table",
        title: "Expense by account",
        sub: "Every cost account with a balance in the window, largest first.",
        columns: [
          { label: "Account", width: 220 },
          { label: "Twelve months", align: "right" },
          { label: "Share of cost", align: "right" },
        ],
        rows: expenseRows.length
          ? [
              ...expenseRows.map((row) => ({
                cells: [row.account, fmtMoney(row.amount), fmtPct(row.share)],
              })),
              { kind: "total", cells: ["Total cost", fmtMoney(expenseRows.reduce((sum, row) => sum + row.amount, 0)), fmtPct(1)] },
            ]
          : [{ kind: "note", cells: ["No expense account carries a balance", "—", "—"] }],
      },
      {
        kind: "table",
        title: "Vendor and contractor summary",
        sub: "Each vendor on the register with the spend the bills record.",
        columns: [
          { label: "Vendor", width: 190 },
          { label: "Category", width: 120 },
          { label: "Entity", width: 130 },
          { label: "Billed", align: "right" },
          { label: "1099", align: "right" },
        ],
        rows: vendorRows.length
          ? vendorRows.map((row) => ({
              cells: [row.name, row.category, row.company, fmtMoney(row.spend), row.contractor ? "Review" : "No"],
              tones: { 4: (row.contractor ? "warn" : "neutral") as "warn" | "neutral" },
            }))
          : [{ kind: "note", cells: ["No vendor on the register", "—", "—", "—", "—"] }],
        note: "A professional-services relationship is flagged for review: it is the one a preparer asks about for an information return.",
      },
      riskList(facts, subject),
    ],
  }

  return [coverPage(cover, meta), page2, page3]
}

function annualRows(subject: CompanyFacts): PeriodRow[] {
  return subject.months.slice(-12)
}

function annualExpenseAccounts(subject: CompanyFacts) {
  const annual = annualRows(subject)
  const rows = [
    { account: "Cost of revenue", amount: annual.reduce((sum, row) => sum + row.cogs, 0) },
    { account: "Payroll", amount: annual.reduce((sum, row) => sum + row.payroll, 0) },
    { account: "Marketing", amount: annual.reduce((sum, row) => sum + row.marketing, 0) },
    { account: "General & administrative", amount: annual.reduce((sum, row) => sum + row.ga, 0) },
    { account: "Other operating", amount: annual.reduce((sum, row) => sum + row.otherOpex, 0) },
    { account: "Interest", amount: annual.reduce((sum, row) => sum + row.interest, 0) },
    { account: "Income tax", amount: annual.reduce((sum, row) => sum + row.tax, 0) },
  ].filter((row) => row.amount > 0)
  const total = rows.reduce((sum, row) => sum + row.amount, 0)
  return rows
    .sort((a, b) => b.amount - a.amount)
    .map((row) => ({ ...row, share: total ? row.amount / total : 0 }))
}

function vendorSummary(facts: ReportFacts) {
  // The book's vendor register lives on the browser book; the reports module reads it
  // through the facts. A scope with no vendors prints an empty schedule rather than
  // an invented one.
  return facts.vendorRegister
}

/* ------------------------------------------------------------------ */
/* Cover page                                                          */
/* ------------------------------------------------------------------ */

function coverPage(cover: CoverBlock, meta: ReportMeta): ReportPage {
  // The recipient and cover note are part of the request, not the records, so they are
  // carried on the cover itself and drawn under the subtitle — before any figure, so
  // a reader sees who the file was prepared for first.
  return {
    title: "Initiation",
    kicker: `01 · ${meta.templateName.toUpperCase().slice(0, 28)}`,
    blocks: [{ ...cover, preparedFor: meta.recipient, coverNote: meta.note }],
  }
}

/* ------------------------------------------------------------------ */
/* The entry point                                                     */
/* ------------------------------------------------------------------ */

export function buildReport(facts: ReportFacts, request: ReportRequest): ReportDoc {
  const meta = buildMeta(facts, request)
  const builders: Record<ReportTemplateId, (facts: ReportFacts, meta: ReportMeta) => ReportPage[]> = {
    "equity-research": equityResearch,
    "board-packet": boardPacket,
    "lender-package": lenderPackage,
    "close-binder": closeBinder,
    "tax-package": taxPackage,
  }
  return { meta, pages: builders[request.template](facts, meta) }
}

/** The page count a built report actually has, for the studio and the tests. */
export function reportPageCount(doc: ReportDoc) {
  return doc.pages.length
}

export type { ReportBlock, ReportDoc, ReportPage }
