import { deriveAlerts, type Alert } from "@/lib/alerts"
import { companyScope, isHoldcoWide, type Principal } from "@/lib/ops/access"
import { seed } from "@/lib/seed"
import type { Company, Kpi, MonthlyStatement } from "@/lib/types"
import { todayISO } from "@/lib/format"

/**
 * The book the analyst reasons over.
 *
 * It is rebuilt from the same deterministic seed the terminal ships with and then
 * narrowed to the caller's wall, so a tool can only ever be handed rows the caller
 * may read. Nothing here trusts a request body: the company list comes from the
 * principal, never from the prompt.
 */
export interface BiContext {
  principal: Principal
  holdcoWide: boolean
  /** `null` means every company. */
  scope: string[] | null
  companies: Company[]
  statements: MonthlyStatement[]
  kpis: Kpi[]
  alerts: Alert[]
  asOf: string
  currency: string
  holdcoName: string
  today: string
}

function narrow<T extends { companyId: string }>(rows: T[], allowed: Set<string> | null) {
  if (!allowed) return rows
  return rows.filter((row) => allowed.has(row.companyId))
}

export function buildContext(principal: Principal): BiContext {
  const book = seed()
  const scope = companyScope(principal)
  const allowed = scope === null ? null : new Set(scope)
  const companies = allowed ? book.companies.filter((company) => allowed.has(company.id)) : book.companies
  const statements = narrow(book.statements, allowed)
  const kpis = narrow(book.kpis, allowed)
  /**
   * Alerts are derived, so every input to the derivation has to be narrowed too.
   * Handing `deriveAlerts` the whole book and only narrowing the companies would
   * leak a covenant, a filing, or a risk from a company outside the wall.
   */
  const alertBook = {
    ...book,
    companies,
    statements,
    kpis,
    invoices: narrow(book.invoices, allowed),
    debt: narrow(book.debt, allowed),
    risks: narrow(book.risks, allowed),
    events: narrow(book.events, allowed),
  }
  return {
    principal,
    holdcoWide: isHoldcoWide(principal),
    scope,
    companies,
    statements,
    kpis,
    alerts: deriveAlerts(alertBook, todayISO()),
    asOf: book.asOf,
    currency: book.holdcos[0]?.currency ?? "USD",
    holdcoName: book.holdcos[0]?.name ?? "the holding company",
    today: todayISO(),
  }
}

export function visibleCompanyIds(context: BiContext) {
  return context.companies.map((company) => company.id)
}

/**
 * Company names that exist on the book but outside this caller's wall. They are
 * returned as names only, so the parser can recognise a refused company and the
 * tool layer can say so honestly. No figure is ever attached to one.
 */
export function foreignCompanyNames(context: BiContext): string[] {
  const visible = new Set(context.companies.map((company) => company.id))
  return seedBookCompanies()
    .filter((company) => !visible.has(company.id))
    .map((company) => company.name)
}

let cachedCompanies: Company[] | null = null
function seedBookCompanies() {
  if (!cachedCompanies) cachedCompanies = seed().companies
  return cachedCompanies
}

/**
 * Resolve a name or id the caller typed to a company they may see. An unknown name
 * and a walled one both answer `null`, so the tool layer cannot be used as an
 * existence oracle for another company.
 */
export function findCompany(context: BiContext, needle: string): Company | null {
  const query = normaliseName(needle)
  if (!query) return null
  const exact = context.companies.find(
    (company) => company.id === needle || normaliseName(company.name) === query || normaliseName(company.legalName) === query,
  )
  if (exact) return exact
  const partial = context.companies.filter((company) => {
    const name = normaliseName(company.name)
    return name.includes(query) || query.includes(name) || normaliseName(company.legalName).includes(query)
  })
  return partial.length === 1 ? partial[0] : null
}

export function normaliseName(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** A stable link to the page that carries a figure. */
export function companyHref(companyId: string, page: "statements" | "treasury" | "scorecard" | "corporate" | "overview" = "statements") {
  return page === "overview" ? `/companies/${companyId}` : `/companies/${companyId}?tab=${page}`
}
