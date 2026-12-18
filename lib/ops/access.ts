import type { AccessRole, ActorKind } from "./types"

export class OpsError extends Error {
  status: number
  code: string
  constructor(status: number, message: string, code = "error") {
    super(message)
    this.status = status
    this.code = code
  }
}

export function forbidden(message = "You do not have access to that.") {
  return new OpsError(403, message, "forbidden")
}

export function unauthorized(message = "Sign in or send an agent token.") {
  return new OpsError(401, message, "unauthorized")
}

export function notFound(message = "Not found.") {
  return new OpsError(404, message, "not_found")
}

export function badRequest(message: string) {
  return new OpsError(400, message, "bad_request")
}

export interface Principal {
  actorId: string
  name: string
  kind: ActorKind
  role: AccessRole
  /** Companies this principal is a member of. Ignored for owners and admins. */
  companyIds: string[]
  via: "session" | "token"
}

/** Owners and admins see the whole holding company. Members are walled to their companies. */
export function isHoldcoWide(principal: Principal) {
  return principal.role === "owner" || principal.role === "admin"
}

export function canSeeCompany(principal: Principal, companyId: string | null | undefined) {
  if (!companyId) return isHoldcoWide(principal)
  if (isHoldcoWide(principal)) return true
  return principal.companyIds.includes(companyId)
}

export function assertCompany(principal: Principal, companyId: string | null | undefined) {
  if (!canSeeCompany(principal, companyId)) throw forbidden("That company is outside your access.")
}

export function assertHoldcoWide(principal: Principal, what = "the holding company view") {
  if (!isHoldcoWide(principal)) throw forbidden(`${what} is limited to holdco owners and admins.`)
}

/**
 * The company ids a principal may read, or `null` for "all of them".
 * Every repository query narrows on this so a wall cannot be bypassed by
 * passing an id straight from a request body.
 */
export function companyScope(principal: Principal): string[] | null {
  if (isHoldcoWide(principal)) return null
  return [...principal.companyIds]
}

export function inScope(scope: string[] | null, companyId: string | null | undefined) {
  if (scope === null) return true
  if (!companyId) return false
  return scope.includes(companyId)
}

/** Rows with a company go through the wall; holdco-level rows only reach holdco-wide principals. */
export function filterScoped<T extends { companyId: string | null }>(principal: Principal, rows: T[]) {
  const scope = companyScope(principal)
  if (scope === null) return rows
  return rows.filter((row) => inScope(scope, row.companyId))
}

export function canSeeChannel(
  principal: Principal,
  channel: { companyId: string | null },
) {
  if (channel.companyId === null) return isHoldcoWide(principal)
  return canSeeCompany(principal, channel.companyId)
}

export type PageScope = "holdco" | "company" | "open" | "owner"

/**
 * Which built-in screens a principal may open. `company` pages stay reachable for
 * members because the book they render is already pruned to their companies;
 * `holdco` pages are rolled-up or cross-company views and are walled off.
 */
export const PAGE_SCOPE: Record<string, PageScope> = {
  // Command is reachable by everyone; the book behind it is pruned to the
  // session's companies, so a member sees their own rollup and nothing wider.
  "/": "company",
  "/owner": "holdco",
  "/demand": "holdco",
  "/week": "holdco",
  "/capital": "holdco",
  // The acquisition pipeline and the incubation lab are holdco-level books: a
  // target's price and a thesis's cap are not a company's records, so the page
  // refuses a member and every `/api/deals/*` route answers 403 to one.
  "/deals": "holdco",
  "/ideas": "holdco",
  "/holdings": "holdco",
  // The portfolio desk is the holdco's own book: Total HoldCo NAV never reaches a
  // company-scoped session, so the page gate refuses it as well as the nav hiding it.
  "/investments": "holdco",
  // Alerts are grouped by company and derived from the scoped book, so a member
  // sees their own company's alerts and nothing else.
  "/alerts": "company",
  "/financials": "company",
  "/customers": "company",
  "/vendors": "company",
  "/treasury": "holdco",
  "/audience": "company",
  // The people desk reads the same scoped book: a member sees the people on
  // their own companies, never the roster of another company.
  "/people": "company",
  "/assets": "company",
  "/work": "company",
  // The CRM is a company page: a member opens it for their own company, and every
  // read and write behind it narrows on the server in `lib/crm/repo.ts`. The
  // cross-company command view is the owner's, not a second route.
  "/crm": "company",
  "/wiki": "company",
  "/corporate": "company",
  "/scorecard": "company",
  // The printable board pack rolls every company up, so it stays holdco-only. The
  // report studio at /reports is a company page: a member opens it for their own
  // company, and the server refuses the holdco scope inside the studio.
  "/board-pack": "holdco",
  "/reports": "company",
  "/styles": "open",
  "/operations/team": "company",
  "/operations/who": "company",
  "/operations/tasks": "company",
  "/operations/activity": "company",
  "/operations/collab": "company",
  "/operations/settings": "holdco",
  // The new desks all read the scoped book, so a member sees only their own
  // companies on them and the wall is carried by `filterBook` rather than by the
  // page gate.
  "/brief": "company",
  "/notifications": "company",
  "/meetings": "company",
  "/routines": "company",
  "/audit": "company",
  "/kpis": "company",
  "/documents": "company",
  "/scenarios": "holdco",
  "/goals": "company",
  "/hiring": "company",
  // Books is reachable by every session: a member opens their own companies' books
  // read-only, and every write inside checks the Books role on the server. A
  // consolidated or cross-company view is refused to a member by
  // `assertConsolidated` in `lib/books/access.ts` rather than by this page gate,
  // because the gate cannot tell a company page from the rollup.
  "/books": "company",
  "/bi": "company",
  // The ownership tree is a company desk in the gate's sense: a member may open it
  // and is answered with their own node and nothing else. The narrowing happens on
  // the server inside `readStructure`, before any figure is computed, so the page
  // and `/api/corporate/structure` both send one entity and no edges. Mutations are
  // owner-only and refuse a member with a plain 403.
  "/corporate/structure": "company",
  // The front-office ratings desks are owner-only: narrower than holdco, because an
  // admin is a person on the book and must never see that they are being graded.
  "/front-office": "owner",
  "/front-office/cards": "owner",
  // The shared agent brain is a company desk: a member reads their own company's
  // packet and the wall narrows it in `lib/brain/repo.ts`.
  "/operations/agent-brain": "company",
}

export function pageScopeFor(pathname: string): PageScope {
  if (pathname.startsWith("/companies/")) return "company"
  if (pathname.startsWith("/holdings/")) return "holdco"
  if (pathname.startsWith("/operations/team/")) return "company"
  // A card detail page and any future rating route are owner-only by prefix, so a new
  // page under /front-office cannot be added without the gate covering it.
  if (pathname === "/front-office" || pathname.startsWith("/front-office/")) return "owner"
  if (pathname === "/ratings" || pathname.startsWith("/ratings/")) return "owner"
  const exact = PAGE_SCOPE[pathname]
  if (exact) return exact
  const prefix = Object.keys(PAGE_SCOPE)
    .filter((key) => key !== "/" && pathname.startsWith(`${key}/`))
    .sort((a, b) => b.length - a.length)[0]
  return prefix ? PAGE_SCOPE[prefix] : "company"
}

export function canOpenPage(principal: Principal, pathname: string) {
  const scope = pageScopeFor(pathname)
  if (scope === "open") return true
  if (scope === "owner") return principal.role === "owner"
  if (scope === "holdco") return isHoldcoWide(principal)
  return true
}

/** A member with no companies sees nothing rather than everything. */
export function assertConfigured(principal: Principal) {
  if (!isHoldcoWide(principal) && principal.companyIds.length === 0) {
    throw forbidden("No company has been assigned to this account yet.")
  }
}
