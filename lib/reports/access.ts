import { canSeeCompany, forbidden, isHoldcoWide, type Principal } from "@/lib/ops/access"
import { seed } from "@/lib/seed"
import { filterBook } from "@/lib/narrow"
import type { Book } from "@/lib/types"

/**
 * The reports wall.
 *
 * A report is a file that leaves the building, so the scope is settled on the
 * server before a single figure is read. Two rules, both non-negotiable:
 *
 *   1. A company member may only generate a report about their own company. Asking
 *      for the holdco rollup, or for a company outside their membership, is refused
 *      with the same unnamed `403` an unknown company gets — the refusal must not
 *      become an oracle for which companies exist.
 *   2. The book a report is built from is narrowed to the principal's companies, so
 *      a figure for a hidden company cannot reach the document even if a future
 *      template forgot to filter.
 */

export const REPORT_WALL_MESSAGE = "That report scope is outside your access."

export interface ReportScope {
  /** `holdco` or a company id. */
  scope: string
  /** The companies the report may draw on. */
  companyIds: string[]
  holdcoWide: boolean
  /** The book, already narrowed to `companyIds`. */
  book: Book
}

/**
 * Resolve and narrow. Throws an unnamed `403` for anything outside the wall.
 *
 * The refusal body deliberately carries no company name, no company id and no
 * figure: `fail()` in `lib/ops/handler.ts` serialises `{ error, code }`, and both
 * of those are constant here.
 */
export function resolveReportScope(principal: Principal, requested: string | null | undefined): ReportScope {
  const full = seed()
  const wide = isHoldcoWide(principal)
  const scope = (requested ?? "").trim()

  if (!scope || scope === "holdco") {
    if (!wide) throw forbidden(REPORT_WALL_MESSAGE)
    return { scope: "holdco", companyIds: full.companies.map((company) => company.id), holdcoWide: true, book: full }
  }

  /**
   * A company outside the wall is refused before its name is ever looked up, so the
   * response cannot differ between "not yours" and "does not exist".
   */
  if (!canSeeCompany(principal, scope)) throw forbidden(REPORT_WALL_MESSAGE)
  const company = full.companies.find((row) => row.id === scope)
  if (!company) throw forbidden(REPORT_WALL_MESSAGE)

  return {
    scope: company.id,
    companyIds: [company.id],
    holdcoWide: false,
    book: filterBook(full, [company.id]),
  }
}

/** The scopes a principal may pick in the studio, in the order the picker lists them. */
export function availableScopes(principal: Principal) {
  const book = seed()
  const wide = isHoldcoWide(principal)
  const companies = wide
    ? book.companies
    : book.companies.filter((company) => principal.companyIds.includes(company.id))
  return {
    holdcoWide: wide,
    /** The holdco rollup is offered only when the principal may read it. */
    holdco: wide ? { id: "holdco", name: book.holdcos[0]?.name ?? "Portfolio", legalName: book.holdcos[0]?.legalName ?? "" } : null,
    companies: companies.map((company) => ({
      id: company.id,
      name: company.name,
      legalName: company.legalName,
      industry: company.industry,
      holdcoId: company.holdcoId,
      ownershipPct: company.ownershipPct,
    })),
  }
}
