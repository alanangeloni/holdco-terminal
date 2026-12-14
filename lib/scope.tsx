"use client"

import { createContext, useContext, useMemo, type ReactNode } from "react"
import type { Book } from "@/lib/types"
import { usePortfolio } from "@/lib/store"

export interface ScopeValue {
  actorId: string | null
  name: string
  role: "owner" | "admin" | "member"
  kind: "human" | "agent"
  /** `null` means the whole holding company. */
  companyIds: string[] | null
  signedIn: boolean
}

/** Signed out of the demo switcher: the seeded book is still readable, nothing is walled. */
export const OPEN_SCOPE: ScopeValue = {
  actorId: null,
  name: "Demo viewer",
  role: "owner",
  kind: "human",
  companyIds: null,
  signedIn: false,
}

const ScopeContext = createContext<ScopeValue>(OPEN_SCOPE)

export function ScopeProvider({ value, children }: { value: ScopeValue; children: ReactNode }) {
  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>
}

export function useScope() {
  return useContext(ScopeContext)
}

export function useIsHoldcoWide() {
  const scope = useScope()
  return scope.companyIds === null
}

/**
 * Narrow a copy of the book to the companies a session may see. Every downstream
 * figure is then computed from the same code over fewer rows — the wall filters
 * rows, it never recomputes a number.
 */
export function filterBook(book: Book, companyIds: string[] | null): Book {
  if (companyIds === null) return book
  const allowed = new Set(companyIds)
  const companies = book.companies.filter((company) => allowed.has(company.id))
  const byCompany = <T extends { companyId: string }>(rows: T[]) => rows.filter((row) => allowed.has(row.companyId))
  const people = book.people.filter(
    (person) =>
      allowed.has(person.homeCompanyId) ||
      book.allocations.some((row) => row.personId === person.id && allowed.has(row.companyId) && row.percent > 0),
  )
  const personIds = new Set(people.map((person) => person.id))
  return {
    ...book,
    companies,
    holdcos: book.holdcos.filter((holdco) => companies.some((company) => company.holdcoId === holdco.id)),
    statements: byCompany(book.statements),
    productLines: byCompany(book.productLines),
    customers: byCompany(book.customers),
    invoices: byCompany(book.invoices),
    vendors: byCompany(book.vendors),
    bills: byCompany(book.bills),
    deals: byCompany(book.deals),
    bankAccounts: byCompany(book.bankAccounts),
    debt: byCompany(book.debt),
    loans: book.loans.filter((loan) => allowed.has(loan.lenderCompanyId) && allowed.has(loan.borrowerCompanyId)),
    assets: byCompany(book.assets),
    people,
    allocations: book.allocations.filter((row) => allowed.has(row.companyId) && personIds.has(row.personId)),
    roles: byCompany(book.roles),
    work: byCompany(book.work),
    pages: byCompany(book.pages),
    kpis: byCompany(book.kpis),
    objectives: byCompany(book.objectives),
    events: byCompany(book.events),
    risks: byCompany(book.risks),
    capTable: byCompany(book.capTable),
    posts: byCompany(book.posts),
    costLines: byCompany(book.costLines),
  }
}

/** The book a desk should render. Holdco-wide sessions get the book itself. */
export function useScopedBook() {
  const book = usePortfolio()
  const scope = useScope()
  return useMemo(() => filterBook(book, scope.companyIds), [book, scope.companyIds])
}

/**
 * An alert can point at a holdco-only desk (the covenant alert points at Owner's
 * math). A company-scoped session gets the same alert, so the link is retargeted at
 * the company page that carries the same figure rather than at a wall.
 */
export function alertHref(href: string, companyId: string | null, holdcoWide: boolean) {
  if (holdcoWide || !companyId) return href
  if (href === "/owner") return `/companies/${companyId}?tab=treasury`
  if (href === "/treasury") return `/companies/${companyId}?tab=treasury`
  if (href === "/reports") return `/companies/${companyId}?tab=statements`
  if (href === "/capital") return `/companies/${companyId}`
  return href
}

export function canSeeCompany(scope: ScopeValue, companyId: string | null | undefined) {
  if (scope.companyIds === null) return true
  if (!companyId) return false
  return scope.companyIds.includes(companyId)
}
