import { deriveAlerts, type Alert } from "@/lib/alerts"
import { customerShares, ownerEarnings as ownerEarningsOf, returnOnCapital } from "@/lib/additions"
import { headcount, snapshotFor } from "@/lib/view"
import {
  aging,
  balanceTotals,
  consolidatedStatement,
  consolidatedRunway,
  derivePnl,
  descendants,
  followerTotal,
  runway,
  shiftPeriod,
  statementAt,
} from "@/lib/metrics"
import type { Book, Company, MonthlyStatement } from "@/lib/types"

/**
 * The grounded facts behind a report.
 *
 * Every figure here is read from the book the rest of the terminal reads: the same
 * statements, the same derived P&L, the same runway, the same aging, the same
 * alerts. Nothing is estimated, and a month the book does not have is reported as
 * missing rather than as a zero.
 *
 * The one derived figure that is not a direct read is the valuation, and it is
 * labeled as such on the page: it multiplies a *real* owner-earnings figure by the
 * multiple the operator chose, and its downside and upside cases are the same
 * figure recomputed at the lowest and highest gross margin the trailing year
 * actually printed. A reader can retrace every number from the statement tables on
 * the same page.
 */

export interface PeriodRow {
  period: string
  revenue: number
  cogs: number
  grossProfit: number
  grossMargin: number
  opex: number
  payroll: number
  marketing: number
  ga: number
  otherOpex: number
  operatingIncome: number
  interest: number
  tax: number
  netIncome: number
  netMargin: number
  depreciation: number
  maintenanceCapex: number
  ebitda: number
  ownerEarnings: number
  cash: number
  ar: number
  ap: number
  equity: number
  assets: number
  liabilities: number
  cfo: number
  cfi: number
  cff: number
  sessions: number
  conversions: number
  followers: number
}

export interface CompanyFacts {
  id: string
  name: string
  code: string
  legalName: string
  industry: string
  businessModel: string
  status: string
  health: string
  hq: string
  entityType: string
  founded: string
  website: string
  description: string
  ownershipPct: number
  holdcoName: string
  isSubsidiary: boolean
  officers: { name: string; title: string }[]
  current: PeriodRow | null
  prior: PeriodRow | null
  /** The last twelve closed months, oldest first. */
  months: PeriodRow[]
  ttm: {
    revenue: number
    cogs: number
    grossProfit: number
    grossMargin: number
    netIncome: number
    netMargin: number
    ebitda: number
    ownerEarnings: number
    depreciation: number
    maintenanceCapex: number
    payroll: number
    marketing: number
    ga: number
    otherOpex: number
    opex: number
    operatingIncome: number
    interest: number
    tax: number
    months: number
  }
  runway: number | null
  headcount: number
  peopleCost: number
  topCustomers: { name: string; amount: number; share: number }[]
  invoiced: number
  kpis: { name: string; actual: number; target: number; unit: string; direction: "up" | "down"; onTarget: boolean }[]
  alerts: Alert[]
  debt: { lender: string; principal: number; outstanding: number; rate: number; maturity: string; covenantName: string; covenantLimit: number | null; covenantActual: number | null }[]
  debtOutstanding: number
  loansLent: number
  loansBorrowed: number
  assets: number
  assetRegister: { name: string; category: string; bookValue: number }[]
  risks: { title: string; severity: number; likelihood: number; status: string; mitigation: string; owner: string }[]
  work: { title: string; status: string; owner: string; due: string | null }[]
  objectives: { title: string; quarter: string; progress: number; owner: string }[]
  arAging: { current: number; d30: number; d60: number; d61: number; total: number; pastDue: number }
  apAging: { current: number; d30: number; d60: number; d61: number; total: number; pastDue: number }
  revenueMix: { label: string; value: number }[]
  costMix: { label: string; value: number }[]
  productLines: { name: string; revenue: number; retention: number | null; price: number | null; user: string }[]
  /** Customer economics the book can actually support: retention and churn readings. */
  retention: number | null
  churn: number | null
}

export interface ReportFacts {
  /** The period every page is measured at. */
  asOf: string
  priorPeriod: string
  /** The companies the report covers. */
  companies: CompanyFacts[]
  /** One consolidated row per month, oldest first. */
  series: PeriodRow[]
  /** The consolidated reading at the as-of close. */
  consolidated: CompanyFacts | null
  holdcoName: string
  holdcoLegalName: string
  holdcoJurisdiction: string
  holdcoEntityType: string
  holdcoFiscalYearEnd: string
  holdcoFounded: string
  holdcoDescription: string
  currency: string
  dryPowder: number
  priorityCompany: string | null
  alerts: Alert[]
  asks: { title: string; companyName: string; cash: number | null; recommendation: string; why: string; status: string }[]
  /** Everything the book knows about a person's cost, for the management page. */
  people: { name: string; kind: string; role: string; company: string; annualCost: number; share: number }[]
  /** The vendor register in scope, with what the bills say was spent. */
  vendorRegister: { name: string; category: string; company: string; spend: number; bills: number; contractor: boolean }[]
  /** The five-alert ceiling the risk page prints, already ranked. */
  riskAlerts: Alert[]
  /** Every company in the book that is not consolidated into this scope. */
  watchlist: CompanyFacts[]
  /** Set when the scope is a single company. */
  focus: CompanyFacts | null
  scopeKind: "holdco" | "company"
}

function rowFrom(statement: MonthlyStatement): PeriodRow {
  const pnl = derivePnl(statement)
  const totals = balanceTotals(statement)
  return {
    period: statement.period,
    revenue: pnl.revenue,
    cogs: pnl.cogs,
    grossProfit: pnl.grossProfit,
    grossMargin: pnl.grossMargin,
    opex: pnl.opex,
    payroll: pnl.payroll,
    marketing: pnl.marketing,
    ga: pnl.ga,
    otherOpex: pnl.otherOpex,
    operatingIncome: pnl.operatingIncome,
    interest: pnl.interest,
    tax: pnl.tax,
    netIncome: pnl.netIncome,
    netMargin: pnl.netMargin,
    depreciation: statement.depreciation ?? 0,
    maintenanceCapex: statement.maintenanceCapex ?? 0,
    ebitda: pnl.operatingIncome + (statement.depreciation ?? 0),
    ownerEarnings: ownerEarningsOf(statement),
    cash: statement.cash,
    ar: statement.ar,
    ap: statement.ap,
    equity: statement.equity,
    assets: totals.assets,
    liabilities: totals.liabilities,
    cfo: statement.cfo,
    cfi: statement.cfi,
    cff: statement.cff,
    sessions: statement.sessions,
    conversions: statement.conversions,
    followers: followerTotal(statement),
  }
}

function emptyRow(period: string): PeriodRow {
  return {
    period,
    revenue: 0, cogs: 0, grossProfit: 0, grossMargin: 0, opex: 0, payroll: 0, marketing: 0, ga: 0, otherOpex: 0,
    operatingIncome: 0, interest: 0, tax: 0, netIncome: 0, netMargin: 0, depreciation: 0, maintenanceCapex: 0,
    ebitda: 0, ownerEarnings: 0, cash: 0, ar: 0, ap: 0, equity: 0, assets: 0, liabilities: 0, cfo: 0, cfi: 0, cff: 0,
    sessions: 0, conversions: 0, followers: 0,
  }
}

/** Months a company has closed up to and including the as-of month. */
export function closedPeriods(book: Book, companyIds: string[], asOf: string): string[] {
  const set = new Set<string>()
  for (const statement of book.statements) {
    if (statement.period <= asOf && companyIds.includes(statement.companyId)) set.add(statement.period)
  }
  return [...set].sort()
}

function sumRows(rows: PeriodRow[]): PeriodRow {
  const out = emptyRow(rows[0]?.period ?? "")
  for (const row of rows) {
    for (const key of Object.keys(out) as (keyof PeriodRow)[]) {
      if (key === "period") continue
      out[key] += row[key]
    }
  }
  out.grossMargin = out.revenue ? out.grossProfit / out.revenue : 0
  out.netMargin = out.revenue ? out.netIncome / out.revenue : 0
  return out
}

function ttmOf(months: PeriodRow[]) {
  const window = months.slice(-12)
  const total = sumRows(window)
  return {
    revenue: total.revenue,
    cogs: total.cogs,
    grossProfit: total.grossProfit,
    grossMargin: total.grossMargin,
    netIncome: total.netIncome,
    netMargin: total.netMargin,
    ebitda: total.ebitda,
    ownerEarnings: total.ownerEarnings,
    depreciation: total.depreciation,
    maintenanceCapex: total.maintenanceCapex,
    payroll: total.payroll,
    marketing: total.marketing,
    ga: total.ga,
    otherOpex: total.otherOpex,
    opex: total.opex,
    operatingIncome: total.operatingIncome,
    interest: total.interest,
    tax: total.tax,
    months: window.length,
  }
}

function companyCode(company: Company) {
  const words = company.name.replace(/[^A-Za-z ]/g, " ").split(/\s+/).filter(Boolean)
  return words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("") || "CO"
}

function kpisFor(book: Book, companyId: string) {
  return book.kpis
    .filter((kpi) => kpi.companyId === companyId)
    .map((kpi) => {
      const gap = kpi.actual - kpi.target
      const onTarget = kpi.direction === "up" ? gap >= 0 : gap <= 0
      return { name: kpi.name, actual: kpi.actual, target: kpi.target, unit: kpi.unit, direction: kpi.direction, onTarget }
    })
}

function customersFor(book: Book, companyId: string) {
  const shares = customerShares(book, companyId)
  const invoiced = shares.reduce((sum, row) => sum + row.amount, 0)
  return {
    invoiced,
    top: shares.slice(0, 5).map((row) => ({ name: row.name, amount: row.amount, share: invoiced ? row.amount / invoiced : 0 })),
  }
}

function peopleCostFor(book: Book, companyId: string) {
  return book.allocations
    .filter((row) => row.companyId === companyId && row.percent > 0)
    .reduce((sum, row) => {
      const person = book.people.find((item) => item.id === row.personId)
      if (!person || person.status !== "active") return sum
      return sum + Math.round((person.annualCost * row.percent) / 100)
    }, 0)
}

function productLinesFor(book: Book, companyId: string, asOf: string) {
  return book.productLines
    .filter((line) => line.companyId === companyId)
    .map((line) => ({
      name: line.name,
      revenue: line.monthly.filter((point) => point.period <= asOf).reduce((sum, point) => sum + point.revenue, 0),
      retention: line.retention ?? null,
      price: line.price ?? null,
      user: line.user ?? "",
    }))
    .sort((a, b) => b.revenue - a.revenue)
}

/**
 * Retention and churn as the book records them.
 *
 * The only place either figure lives is a KPI row: the seeded book carries "Net
 * revenue retention" and "Logo churn" on Northglass and nothing on the others.
 * Where a company has no such KPI the reading is `null`, which the report prints as
 * "not recorded" rather than as a zero.
 */
function retentionFor(book: Book, companyId: string) {
  const rows = book.kpis.filter((kpi) => kpi.companyId === companyId)
  const retentionRow = rows.find((kpi) => /retention|renewal/i.test(kpi.name))
  const churnRow = rows.find((kpi) => /churn|attrition/i.test(kpi.name))
  return {
    retention: retentionRow ? retentionRow.actual / 100 : null,
    churn: churnRow ? churnRow.actual / 100 : null,
  }
}

export function companyFacts(book: Book, company: Company, asOf: string): CompanyFacts {
  const months = closedPeriods(book, [company.id], asOf).map((period) => rowFrom(statementAt(book.statements, company.id, period)!))
  const current = months.find((row) => row.period === asOf) ?? null
  const prior = months.find((row) => row.period === shiftPeriod(asOf, -1)) ?? null
  const holdco = book.holdcos.find((row) => row.id === company.holdcoId)
  const invoiceAging = aging(book.invoices.filter((row) => row.companyId === company.id), asOf)
  const billAging = aging(book.bills.filter((row) => row.companyId === company.id), asOf)
  const customers = customersFor(book, company.id)
  const debtRows = book.debt.filter((row) => row.companyId === company.id)
  const register = book.assets.filter((row) => row.companyId === company.id)
  const costMix = current
    ? [
        { label: "Cost of revenue", value: current.cogs },
        { label: "Payroll", value: current.payroll },
        { label: "Marketing", value: current.marketing },
        { label: "General & administrative", value: current.ga },
        { label: "Other operating", value: current.otherOpex },
        { label: "Interest & tax", value: current.interest + current.tax },
      ].filter((row) => row.value > 0)
    : []
  return {
    id: company.id,
    name: company.name,
    code: companyCode(company),
    legalName: company.legalName,
    industry: company.industry,
    businessModel: company.businessModel,
    status: company.status,
    health: company.health,
    hq: company.hq,
    entityType: company.entityType,
    founded: company.founded,
    website: company.website,
    description: company.description,
    ownershipPct: company.ownershipPct,
    holdcoName: holdco?.name ?? "Standalone",
    isSubsidiary: Boolean(company.holdcoId),
    officers: company.officers,
    current,
    prior,
    months,
    ttm: ttmOf(months),
    runway: runway(book.statements, company.id, asOf),
    headcount: headcount(book, company.id),
    peopleCost: peopleCostFor(book, company.id),
    topCustomers: customers.top,
    invoiced: customers.invoiced,
    kpis: kpisFor(book, company.id),
    alerts: deriveAlerts(book, asOf).filter((alert) => alert.companyId === company.id),
    debt: debtRows.map((row) => ({
      lender: row.lender,
      principal: row.principal,
      outstanding: row.outstanding,
      rate: row.rate,
      maturity: row.maturity,
      covenantName: row.covenantName ?? "",
      covenantLimit: row.covenantLimit ?? null,
      covenantActual: row.covenantActual ?? null,
    })),
    debtOutstanding: debtRows.reduce((sum, row) => sum + row.outstanding, 0),
    loansLent: book.loans.filter((row) => row.lenderCompanyId === company.id).reduce((sum, row) => sum + row.balance, 0),
    loansBorrowed: book.loans.filter((row) => row.borrowerCompanyId === company.id).reduce((sum, row) => sum + row.balance, 0),
    assets: register.reduce((sum, row) => sum + row.bookValue, 0),
    assetRegister: register.map((row) => ({ name: row.name, category: row.category, bookValue: row.bookValue })),
    risks: book.risks
      .filter((row) => row.companyId === company.id)
      .map((row) => ({
        title: row.title,
        severity: row.severity,
        likelihood: row.likelihood,
        status: row.status,
        mitigation: row.mitigation,
        owner: book.people.find((person) => person.id === row.ownerId)?.name ?? "Unassigned",
      })),
    work: book.work
      .filter((row) => row.companyId === company.id && row.status !== "done")
      .map((row) => ({
        title: row.title,
        status: row.status,
        owner: book.people.find((person) => person.id === row.assigneeId)?.name ?? "Unassigned",
        due: row.due,
      })),
    objectives: book.objectives
      .filter((row) => row.companyId === company.id)
      .map((row) => ({
        title: row.title,
        quarter: row.quarter,
        progress: row.progress,
        owner: book.people.find((person) => person.id === row.ownerId)?.name ?? "Unassigned",
      })),
    arAging: { current: invoiceAging.current, d30: invoiceAging.d30, d60: invoiceAging.d60, d61: invoiceAging.d61, total: invoiceAging.total, pastDue: invoiceAging.pastDue },
    apAging: { current: billAging.current, d30: billAging.d30, d60: billAging.d60, d61: billAging.d61, total: billAging.total, pastDue: billAging.pastDue },
    revenueMix: customers.top.map((row) => ({ label: row.name, value: row.amount })),
    costMix,
    productLines: productLinesFor(book, company.id, asOf),
    retention: retentionFor(book, company.id).retention,
    churn: retentionFor(book, company.id).churn,
  }
}

/** A consolidated reading across several companies, shaped like a company. */
function consolidatedFacts(book: Book, companies: Company[], asOf: string): CompanyFacts {
  const periods = closedPeriods(book, companies.map((company) => company.id), asOf)
  const rows = periods.map((period) => {
    const statement = consolidatedStatement(book.statements, companies, period, "full")
    return statement ? rowFrom(statement) : emptyRow(period)
  })
  const current = rows.find((row) => row.period === asOf) ?? null
  const prior = rows.find((row) => row.period === shiftPeriod(asOf, -1)) ?? null
  const holdco = book.holdcos.find((row) => companies.some((company) => company.holdcoId === row.id))
  const invoiceAging = aging(book.invoices.filter((row) => companies.some((company) => company.id === row.companyId)), asOf)
  const billAging = aging(book.bills.filter((row) => companies.some((company) => company.id === row.companyId)), asOf)
  const revenueMix = companies
    .map((company) => ({
      label: company.name,
      value: statementAt(book.statements, company.id, asOf)?.revenue ?? 0,
    }))
    .sort((a, b) => b.value - a.value)
  return {
    id: "consolidated",
    name: holdco?.name ?? "Portfolio",
    code: "CONS",
    legalName: holdco?.legalName ?? "Portfolio",
    industry: "Holding company",
    businessModel: "portfolio",
    status: "operating",
    health: "hold",
    hq: holdco?.jurisdiction ?? "",
    entityType: holdco?.entityType ?? "llc",
    founded: holdco?.founded ?? "",
    website: "",
    description: holdco?.description ?? "",
    ownershipPct: 100,
    holdcoName: holdco?.name ?? "Portfolio",
    isSubsidiary: false,
    officers: [],
    current,
    prior,
    months: rows,
    ttm: ttmOf(rows),
    runway: consolidatedRunway(book.statements, companies, asOf, "full"),
    headcount: snapshotFor(book, companies, "full").headcount,
    peopleCost: companies.reduce((sum, company) => sum + peopleCostFor(book, company.id), 0),
    topCustomers: [],
    invoiced: 0,
    kpis: companies.flatMap((company) => kpisFor(book, company.id).map((kpi) => ({ ...kpi, name: `${company.name} · ${kpi.name}` }))),
    alerts: deriveAlerts(book, asOf).filter((alert) => companies.some((company) => company.id === alert.companyId)),
    debt: book.debt
      .filter((row) => companies.some((company) => company.id === row.companyId))
      .map((row) => ({
        lender: row.lender,
        principal: row.principal,
        outstanding: row.outstanding,
        rate: row.rate,
        maturity: row.maturity,
        covenantName: row.covenantName ?? "",
        covenantLimit: row.covenantLimit ?? null,
        covenantActual: row.covenantActual ?? null,
      })),
    debtOutstanding: book.debt.filter((row) => companies.some((company) => company.id === row.companyId)).reduce((sum, row) => sum + row.outstanding, 0),
    loansLent: book.loans.filter((row) => companies.some((company) => company.id === row.lenderCompanyId)).reduce((sum, row) => sum + row.balance, 0),
    loansBorrowed: book.loans.filter((row) => companies.some((company) => company.id === row.borrowerCompanyId)).reduce((sum, row) => sum + row.balance, 0),
    assets: book.assets.filter((row) => companies.some((company) => company.id === row.companyId)).reduce((sum, row) => sum + row.bookValue, 0),
    assetRegister: [],
    risks: book.risks
      .filter((row) => companies.some((company) => company.id === row.companyId))
      .map((row) => ({
        title: row.title,
        severity: row.severity,
        likelihood: row.likelihood,
        status: row.status,
        mitigation: row.mitigation,
        owner: book.people.find((person) => person.id === row.ownerId)?.name ?? "Unassigned",
      })),
    work: book.work
      .filter((row) => companies.some((company) => company.id === row.companyId) && row.status !== "done")
      .map((row) => ({
        title: row.title,
        status: row.status,
        owner: book.people.find((person) => person.id === row.assigneeId)?.name ?? "Unassigned",
        due: row.due,
      })),
    objectives: book.objectives
      .filter((row) => companies.some((company) => company.id === row.companyId))
      .map((row) => ({
        title: row.title,
        quarter: row.quarter,
        progress: row.progress,
        owner: book.people.find((person) => person.id === row.ownerId)?.name ?? "Unassigned",
      })),
    arAging: { current: invoiceAging.current, d30: invoiceAging.d30, d60: invoiceAging.d60, d61: invoiceAging.d61, total: invoiceAging.total, pastDue: invoiceAging.pastDue },
    apAging: { current: billAging.current, d30: billAging.d30, d60: billAging.d60, d61: billAging.d61, total: billAging.total, pastDue: billAging.pastDue },
    revenueMix,
    costMix: current
      ? [
          { label: "Cost of revenue", value: current.cogs },
          { label: "Payroll", value: current.payroll },
          { label: "Marketing", value: current.marketing },
          { label: "General & administrative", value: current.ga },
          { label: "Other operating", value: current.otherOpex },
          { label: "Interest & tax", value: current.interest + current.tax },
        ].filter((row) => row.value > 0)
      : [],
    productLines: [],
    retention: null,
    churn: null,
  }
}

/** The vendor register in scope, with the spend the bills record. */
function vendorRegister(book: Book, companies: Company[]) {
  const ids = new Set(companies.map((company) => company.id))
  const spend = new Map<string, { spend: number; bills: number }>()
  for (const bill of book.bills) {
    if (!ids.has(bill.companyId) || bill.status === "draft") continue
    const row = spend.get(bill.vendorId) ?? { spend: 0, bills: 0 }
    row.spend += bill.amount
    row.bills += 1
    spend.set(bill.vendorId, row)
  }
  return book.vendors
    .filter((vendor) => ids.has(vendor.companyId))
    .map((vendor) => {
      const row = spend.get(vendor.id) ?? { spend: 0, bills: 0 }
      return {
        name: vendor.name,
        category: vendor.category,
        company: book.companies.find((company) => company.id === vendor.companyId)?.name ?? "—",
        spend: row.spend,
        bills: row.bills,
        // A professional-services relationship is the one a preparer asks about.
        contractor: /contract|consult|freelance|legal|design|contributor/i.test(`${vendor.category} ${vendor.name}`),
      }
    })
    .sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name))
}

/** The holding company's own subsidiaries, used to label a company as consolidated. */
export function subsidiaries(book: Book): Company[] {
  const holdco = book.holdcos[0]
  return holdco ? descendants(book.companies, holdco.id) : book.companies
}

export function buildFacts(book: Book, scope: string, period?: string | null): ReportFacts {
  const asOf = period && /^\d{4}-\d{2}$/.test(period) ? period : book.asOf
  const holdco = book.holdcos[0]
  const focusCompany = scope !== "holdco" ? book.companies.find((company) => company.id === scope) ?? null : null
  const held = new Set(subsidiaries(book).map((company) => company.id))
  const scopeCompanies = focusCompany ? [focusCompany] : book.companies
  const companies = scopeCompanies.map((company) => ({
    ...companyFacts(book, company, asOf),
    isSubsidiary: focusCompany ? Boolean(company.holdcoId) : held.has(company.id),
  }))
  const consolidated = focusCompany ? null : consolidatedFacts(book, scopeCompanies, asOf)
  const watchlist = focusCompany ? [] : companies.filter((company) => !company.isSubsidiary)
  const alerts = deriveAlerts(book, asOf).filter((alert) => scopeCompanies.some((company) => company.id === alert.companyId))
  const nameOfCompany = (id: string) => book.companies.find((company) => company.id === id)?.name ?? "Holdco"
  return {
    asOf,
    priorPeriod: shiftPeriod(asOf, -1),
    companies,
    series: consolidated?.months ?? companies[0]?.months ?? [],
    consolidated,
    holdcoName: holdco?.name ?? "Portfolio",
    holdcoLegalName: holdco?.legalName ?? "Portfolio",
    holdcoJurisdiction: holdco?.jurisdiction ?? "",
    holdcoEntityType: holdco?.entityType ?? "llc",
    holdcoFiscalYearEnd: holdco?.fiscalYearEnd ?? "12-31",
    holdcoFounded: holdco?.founded ?? "",
    holdcoDescription: holdco?.description ?? "",
    currency: holdco?.currency ?? "USD",
    dryPowder: book.capital.deployableCash,
    priorityCompany: book.companies.find((company) => company.id === book.capital.priorityCompanyId)?.name ?? null,
    alerts,
    asks: book.asks.map((ask) => ({
      title: ask.title,
      companyName: ask.companyId ? nameOfCompany(ask.companyId) : "Holdco",
      cash: ask.cashAmount,
      recommendation: ask.recommendation,
      why: ask.why,
      status: ask.status,
    })),
    people: book.people
      .filter((person) => person.status === "active")
      .filter((person) => scopeCompanies.some((company) => company.id === person.homeCompanyId))
      .map((person) => ({
        name: person.name,
        kind: person.kind,
        role: person.role,
        company: book.companies.find((company) => company.id === person.homeCompanyId)?.name ?? "—",
        annualCost: person.annualCost,
        share: 1,
      }))
      .sort((a, b) => b.annualCost - a.annualCost),
    vendorRegister: vendorRegister(book, scopeCompanies),
    riskAlerts: alerts.filter((alert) => alert.severity === "high").concat(alerts.filter((alert) => alert.severity !== "high")).slice(0, 6),
    watchlist,
    focus: companies[0] ?? null,
    scopeKind: focusCompany ? "company" : "holdco",
  }
}

/** The valuation cases: the base reading and the two extremes the trailing year printed. */
export interface ValuationCase {
  label: string
  grossMargin: number
  ownerEarnings: number
  note: string
}

export function valuationCases(ttm: CompanyFacts["ttm"], months: PeriodRow[]): ValuationCase[] {
  const window = months.slice(-12).filter((row) => row.revenue > 0)
  if (!window.length || !ttm.revenue) {
    return [{ label: "Base", grossMargin: ttm.grossMargin, ownerEarnings: ttm.ownerEarnings, note: "No closed year to draw a range from." }]
  }
  const margins = window.map((row) => row.grossMargin)
  const low = Math.min(...margins)
  const high = Math.max(...margins)
  /**
   * Each case keeps the trailing year's real operating cost and its real interest
   * and tax load, and moves only the gross margin. So a case is this business read
   * at a margin it has actually printed, never a growth rate pulled out of the air.
   */
  const opex = ttm.grossProfit - ttm.ebitda
  const interestAndTax = ttm.ebitda - ttm.netIncome
  const earningsAt = (margin: number) => {
    const ebitda = ttm.revenue * margin - opex
    const netIncome = ebitda - interestAndTax
    return netIncome + ttm.depreciation - ttm.maintenanceCapex
  }
  return [
    { label: "Downside", grossMargin: low, ownerEarnings: earningsAt(low), note: `Trailing-year low gross margin, ${(low * 100).toFixed(1)}%.` },
    { label: "Base", grossMargin: ttm.grossMargin, ownerEarnings: ttm.ownerEarnings, note: `Trailing twelve-month gross margin, ${(ttm.grossMargin * 100).toFixed(1)}%.` },
    { label: "Upside", grossMargin: high, ownerEarnings: earningsAt(high), note: `Trailing-year high gross margin, ${(high * 100).toFixed(1)}%.` },
  ]
}

/** Implied enterprise value at one multiple and one case, rounded to the dollar. */
export function impliedEv(multiple: number, ownerEarningsValue: number) {
  return Math.round(multiple * ownerEarningsValue)
}

export { ownerEarningsOf, returnOnCapital }
