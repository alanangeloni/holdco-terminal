import { currentPrincipal } from "@/lib/db/session"
import { pageScopeFor, canOpenPage, type Principal } from "@/lib/ops/access"
import { migrateBooks } from "@/lib/books/migrate"
import { ensureBooksSeed } from "@/lib/books/ensure"
import { booksCompanyScope, booksRoleFor } from "@/lib/books/access"
import { booksOverview, postedPeriods, type BooksOverview } from "@/lib/books/query"
import { listCompanies } from "@/lib/books/repo"
import { periodEnd, shiftPeriod } from "@/lib/books/money"
import type { BooksRole, BooksCompany } from "@/lib/books/types"

/**
 * Everything a Books page needs before it renders: who is asking, which companies
 * they may read, and what the wall says about the current period.
 *
 * It is a server function, so the answer is settled before any HTML is sent. A page
 * never receives a figure for a company the session cannot see, because the scope
 * is resolved here once and every loader below narrows on it.
 */

export interface BooksPageContext {
  principal: Principal
  signedIn: boolean
  holdcoWide: boolean
  /** Companies the session may open, already narrowed by the wall. */
  companies: BooksCompany[]
  /** The single company this page is about, when the session is scoped to one. */
  companyId: string | null
  company: BooksCompany | null
  consolidated: boolean
  role: BooksRole | null
  period: string
  asOf: string
  overview: BooksOverview | null
  periods: string[]
  /** True when the wall let the session in. False renders the access card instead. */
  allowed: boolean
  reason: "signed-out" | "walled" | null
}

export const BOOKS_HOME = "/books"

/**
 * Resolve the page context.
 *
 * `consolidated: true` is an explicit request for the cross-company rollup, which is
 * holdco-only. With neither a company nor that flag, a member lands on their first
 * company and a holdco-wide session lands on the rollup.
 */
export async function loadBooksContext(options: { companyId?: string | null; consolidated?: boolean; period?: string | null } = {}): Promise<BooksPageContext> {
  await migrateBooks()
  await ensureBooksSeed()
  const principal = await currentPrincipal()
  const empty: BooksPageContext = {
    principal: { actorId: "", name: "Demo viewer", kind: "human", role: "owner", companyIds: [], via: "session" },
    signedIn: false,
    holdcoWide: false,
    companies: [],
    companyId: null,
    company: null,
    consolidated: false,
    role: null,
    period: "",
    asOf: "",
    overview: null,
    periods: [],
    allowed: false,
    reason: "signed-out",
  }
  if (!principal) return empty
  if (!canOpenPage(principal, BOOKS_HOME)) return { ...empty, principal, reason: "walled" }

  const holdcoWide = principal.role === "owner" || principal.role === "admin"
  const visible = await booksCompanyScope(principal)
  const all = await listCompanies(principal)
  const companies = visible === null ? all : all.filter((company) => visible.includes(company.id))
  if (!companies.length) return { ...empty, principal, signedIn: true, reason: "walled" }

  const requested = options.companyId ?? null
  /**
   * A URL that names a company the session cannot open is refused, never quietly
   * redirected to one it can. Silently substituting a visible company would show a
   * member a plausible page under someone else's address, which reads as if the wall
   * had let them in.
   */
  if (requested && !companies.some((row) => row.id === requested)) {
    // Deliberately unnamed. The company is outside the wall, so its name is not looked
    // up here either — the refusal is complete, and the copy says so plainly.
    return { ...empty, principal, signedIn: true, holdcoWide, companies, reason: "walled" }
  }
  /**
   * The consolidated view is a cross-company rollup, so a member asking for it is
   * refused for the same reason: a consolidated number that means one company would
   * be a lie.
   */
  if (options.consolidated && !holdcoWide) {
    return { ...empty, principal, signedIn: true, holdcoWide, companies, reason: "walled" }
  }
  const company = options.consolidated ? null : requested ? companies.find((row) => row.id === requested)! : holdcoWide ? null : companies[0]
  const consolidated = !company
  const companyIds = company ? [company.id] : companies.map((row) => row.id)

  const available = await postedPeriods(principal, companyIds)
  const period = options.period && /^\d{4}-\d{2}$/.test(options.period) ? options.period : (available[0] ?? "")
  const asOf = period ? periodEnd(period) : ""
  const role = company ? await booksRoleFor(principal, company.id) : holdcoWide ? "approver" : null
  let overview: BooksOverview | null = null
  if (period) {
    try {
      overview = await booksOverview(principal, { companyId: company?.id ?? null, consolidated, period })
    } catch {
      overview = null
    }
  }
  return {
    principal,
    signedIn: true,
    holdcoWide,
    companies,
    companyId: company?.id ?? null,
    company: company ?? null,
    consolidated,
    role,
    period,
    asOf,
    overview,
    periods: available.length ? available : period ? [period] : [],
    allowed: true,
    reason: null,
  }
}

/** The scope a report should read, given the page context. */
export function scopeFor(context: BooksPageContext) {
  return context.company ? { companyId: context.company.id } : { consolidated: true as const }
}

/** A prior period for a comparison column, or nothing when there is not one. */
export function priorPeriod(period: string, available: string[]): string | null {
  if (!period) return null
  const prior = shiftPeriod(period, -1)
  return available.includes(prior) ? prior : null
}

export function pageScopeLabel(context: BooksPageContext) {
  if (context.company) return context.company.name
  return context.holdcoWide ? "Consolidated" : "Your companies"
}

export { pageScopeFor }
