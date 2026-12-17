import type { Book } from "./types"

/**
 * The wall, as a pure function.
 *
 * Narrow a copy of the book to the companies a session may see. Every downstream
 * figure is then computed from the same code over fewer rows — the wall filters
 * rows, it never recomputes a number.
 *
 * It lives here rather than beside the client context so a server route can call
 * it too: a wall that only exists in the browser is not a wall, and the HUD
 * payload is built on the server. `lib/scope.tsx` re-exports this, so the browser
 * and the server narrow through one implementation.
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
