import { statementAt, derivePnl } from "./metrics"
import type { Book } from "./types"

/**
 * The global scope switcher's model.
 *
 * A holdco-wide session can jump straight into any company. A company member is
 * locked to their own list: the dropdown still opens, but it lists only the
 * companies they belong to and offers no holdco-wide row. The narrowing is done
 * here, from the same `companyIds` the page gate uses, so the control cannot
 * offer a company the rest of the app would refuse.
 */

export interface ScopeTarget {
  id: string
  name: string
  industry: string
  /** This month's revenue for the company, so the row carries a real figure. */
  revenue: number
  health: string
  href: string
  booksHref: string
  biHref: string
}

export interface ScopeOption extends ScopeTarget {
  /** The holdco-wide row, which only a holdco-wide session sees. */
  holdcoWide: boolean
}

export function scopeTargets(book: Book, companyIds: string[] | null): ScopeTarget[] {
  const allowed = companyIds === null ? null : new Set(companyIds)
  return book.companies
    .filter((company) => allowed === null || allowed.has(company.id))
    .map((company) => {
      const statement = statementAt(book.statements, company.id, book.asOf)
      const revenue = statement ? derivePnl(statement).revenue : 0
      return {
        id: company.id,
        name: company.name,
        industry: company.industry,
        revenue,
        health: company.health,
        href: `/companies/${company.id}`,
        booksHref: `/books/c/${company.id}`,
        biHref: `/bi?q=${encodeURIComponent(`How is ${company.name} doing this close?`)}`,
      }
    })
    .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name))
}

/**
 * The rows the dropdown prints: a holdco-wide row for a session that may open the
 * rollups, then every company in scope. A member gets no holdco-wide row at all.
 */
export function scopeOptions(book: Book, companyIds: string[] | null): ScopeOption[] {
  const targets = scopeTargets(book, companyIds)
  const rows: ScopeOption[] = targets.map((target) => ({ ...target, holdcoWide: false }))
  if (companyIds === null) {
    rows.unshift({
      id: "holdco",
      name: "HoldCo-Wide",
      industry: `${targets.length} compan${targets.length === 1 ? "y" : "ies"} rolled up`,
      revenue: targets.reduce((sum, row) => sum + row.revenue, 0),
      health: "all",
      href: "/holdings",
      booksHref: "/books",
      biHref: "/bi",
      holdcoWide: true,
    })
  }
  return rows
}

/** The label on the pill: the whole book, or the member's own company. */
export function scopeLabel(scope: { companyIds: string[] | null }, book: Book): string {
  if (scope.companyIds === null) return "HOLDCO-WIDE"
  const names = scopeTargets(book, scope.companyIds).map((row) => row.name)
  if (names.length === 1) return names[0].toUpperCase()
  if (names.length === 0) return "NO COMPANY"
  return `${names.length} COMPANIES`
}

const HEALTH_ORDER = ["grow", "hold", "fix", "stop"] as const

/** The dot's tone: green for a growing company, amber to hold, red to fix or stop. */
export function healthTone(health: string): "up" | "warn" | "down" | "idle" {
  if (health === "grow") return "up"
  if (health === "hold") return "warn"
  if (health === "fix" || health === "stop") return "down"
  return "idle"
}

export { HEALTH_ORDER }
