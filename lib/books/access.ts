import { and, eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { booksRoles } from "@/lib/db/books-schema"
import {
  OpsError,
  badRequest,
  canSeeCompany,
  companyScope,
  forbidden,
  isHoldcoWide,
  type Principal,
} from "@/lib/ops/access"
import { BOOKS_ROLES, ROLE_RANK, type BooksRole } from "@/lib/books/types"
import { migrateBooks } from "@/lib/books/migrate"

/**
 * The Books wall. It is built on `lib/ops/access.ts`, not beside it: a principal
 * that fails `canSeeCompany` never reaches a Books query, and every read and
 * every write in `lib/books/repo.ts` starts here.
 *
 * On top of the company wall sits a Books role. A holdco owner or admin is an
 * approver. A company member keeps exactly the books role they were granted, and
 * a member with no grant is a bookkeeper on their own companies — enough to keep
 * the books, not enough to close a period or void a posted journal.
 */

export type BooksCapability =
  | "books.read"
  | "books.write"
  | "books.journal.post"
  | "books.period.close"
  | "books.void"
  | "books.role.manage"

const CAPABILITY_ROLE: Record<BooksCapability, BooksRole> = {
  "books.read": "viewer",
  // A bookkeeper can keep the books *and* post: entering a document and posting its
  // journal are the same day's work, and splitting them made the grant confusing.
  "books.write": "bookkeeper",
  "books.journal.post": "bookkeeper",
  // Closing a period locks a month, and a void takes an entry's effect out of the
  // books. Both are the accountant's call, not the bookkeeper's.
  "books.period.close": "accountant",
  "books.void": "accountant",
  "books.role.manage": "approver",
}

/**
 * Whether a role can do a thing, as a pure function of the role.
 *
 * The server checks the same table through `assertBooksCapability`, so this is not a
 * second rule — it is the same rule made callable from a server component that wants
 * to decide whether to *render* a form. Hiding a button is a convenience on top of the
 * refusal, never the refusal itself.
 */
export function roleCan(role: BooksRole | null | undefined, capability: BooksCapability): boolean {
  if (!role) return false
  return ROLE_RANK[role] >= ROLE_RANK[CAPABILITY_ROLE[capability]]
}

export function booksError(status: number, message: string, code = "books_error") {
  return new OpsError(status, message, code)
}

/**
 * The Books role a principal holds on one company, or `null` when the wall says no.
 *
 * A company member with no explicit grant is a **viewer**: they can read their own
 * companies' books and change nothing. Posting needs a bookkeeper grant and closing
 * needs an accountant grant, both given deliberately by an owner or admin. Reading
 * is the safe default because it is the one a member can do no harm with.
 */
export async function booksRoleFor(principal: Principal, companyId: string): Promise<BooksRole | null> {
  if (!canSeeCompany(principal, companyId)) return null
  await migrateBooks()
  if (isHoldcoWide(principal)) return "approver"
  const db = await getDb()
  const [row] = await db
    .select()
    .from(booksRoles)
    .where(and(eq(booksRoles.actorId, principal.actorId), eq(booksRoles.companyId, companyId)))
  if (row && BOOKS_ROLES.includes(row.role as BooksRole)) return row.role as BooksRole
  return "viewer"
}

export async function assertBooksCompany(principal: Principal, companyId: string): Promise<BooksRole> {
  if (!companyId) throw badRequest("Which company?")
  // `booksRoleFor` migrates first, so a fresh checkout can never reach a query
  // against a table the Books layer has not created yet.
  const role = await booksRoleFor(principal, companyId)
  if (!role) throw forbidden("That company's books are outside your access.")
  return role
}

export async function canInBooks(principal: Principal, companyId: string, capability: BooksCapability) {
  const role = await booksRoleFor(principal, companyId)
  if (!role) return false
  return ROLE_RANK[role] >= ROLE_RANK[CAPABILITY_ROLE[capability]]
}

/** Every Books write runs through this. A viewer can read and nothing else. */
export async function assertBooksCapability(principal: Principal, companyId: string, capability: BooksCapability) {
  const role = await assertBooksCompany(principal, companyId)
  const needed = CAPABILITY_ROLE[capability]
  if (ROLE_RANK[role] < ROLE_RANK[needed]) {
    throw forbidden(`${describeCapability(capability)} needs the ${needed} role on these books. You are ${role}.`)
  }
  return role
}

function describeCapability(capability: BooksCapability) {
  switch (capability) {
    case "books.read":
      return "Reading the books"
    case "books.write":
      return "Keeping the books"
    case "books.journal.post":
      return "Posting a journal"
    case "books.period.close":
      return "Closing a period"
    case "books.void":
      return "Voiding a posted entry"
    case "books.role.manage":
      return "Managing books roles"
  }
}

/**
 * The companies a principal may read in Books, or `null` for all of them. This is
 * the only thing a list query may narrow on, so an id posted in a request body
 * cannot widen the wall.
 */
export async function booksCompanyScope(principal: Principal): Promise<string[] | null> {
  return companyScope(principal)
}

/** A consolidated view is holdco-only: it spans every company, so a member never gets one. */
export function assertConsolidated(principal: Principal) {
  if (!isHoldcoWide(principal)) {
    throw forbidden("A consolidated view spans every company, so it is limited to holdco owners and admins.")
  }
}

/** Narrow a company filter against the wall before it reaches a query. */
export function assertCompanyFilter(principal: Principal, companyId: string | null | undefined) {
  if (companyId && !canSeeCompany(principal, companyId)) throw forbidden("That company is outside your access.")
}

export async function listBooksRoleGrants(principal: Principal, companyId: string) {
  await assertBooksCapability(principal, companyId, "books.read")
  const db = await getDb()
  return db.select().from(booksRoles).where(eq(booksRoles.companyId, companyId))
}
