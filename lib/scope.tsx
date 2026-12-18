"use client"

import { createContext, useContext, useMemo, type ReactNode } from "react"
import { usePortfolio } from "@/lib/store"
import { filterBook } from "@/lib/narrow"

export { filterBook }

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
  if (href === "/board-pack") return `/companies/${companyId}?tab=statements`
  if (href === "/capital") return `/companies/${companyId}`
  if (href === "/deals") return `/companies/${companyId}`
  return href
}

export function canSeeCompany(scope: ScopeValue, companyId: string | null | undefined) {
  if (scope.companyIds === null) return true
  if (!companyId) return false
  return scope.companyIds.includes(companyId)
}
