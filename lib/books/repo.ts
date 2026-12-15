import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksAccounts,
  booksAudit,
  booksCompanies,
  booksDimensions,
  booksFxRates,
  booksItems,
  booksMeta,
  booksPeriods,
  booksRoles,
  booksTaxRates,
} from "@/lib/db/books-schema"
import { assertBooksCapability, assertBooksCompany, booksError } from "@/lib/books/access"
import { migrateBooks } from "@/lib/books/migrate"
import { newBooksId, postJournal, recordAudit, listAccounts } from "@/lib/books/ledger"
import { templateFor, type TemplateAccount } from "@/lib/books/templates"
import { BOOKS_ROLES, type BooksRole, type Dimension } from "@/lib/books/types"
import type { Principal } from "@/lib/ops/access"
import { badRequest, forbidden, isHoldcoWide } from "@/lib/ops/access"

/* ------------------------------------------------------------------ */
/* Companies                                                           */
/* ------------------------------------------------------------------ */

export interface CreateCompanyInput {
  name: string
  code?: string
  legalName?: string
  holdcoId?: string | null
  parentCompanyId?: string | null
  ownershipBps?: number
  baseCurrency?: string
  fiscalYearEnd?: string
  chartTemplate?: string
  /** Open the books with a balanced owner contribution. */
  openingContribution?: number
  openingDate?: string
}

function codeFrom(name: string) {
  const letters = name.replace(/[^a-zA-Z]/g, "").toUpperCase()
  return (letters.slice(0, 3) || "CO").padEnd(3, "X")
}

export async function listCompanies(principal: Principal) {
  await migrateBooks()
  const db = await getDb()
  const rows = await db.select().from(booksCompanies).orderBy(asc(booksCompanies.code))
  if (isHoldcoWide(principal)) {
    return rows.map(toCompany)
  }
  const permitted = new Set(principal.companyIds)
  return rows.filter((row) => permitted.has(row.id)).map(toCompany)
}

function toCompany(row: typeof booksCompanies.$inferSelect) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
  }
}

export async function getCompany(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [row] = await db.select().from(booksCompanies).where(eq(booksCompanies.id, companyId))
  if (!row) throw booksError(404, "That company is not on the books.", "not_found")
  return toCompany(row)
}

/**
 * Open a set of books. Creating a company is a holdco-level act: a member cannot
 * conjure a company they are not a member of, because the new company would then
 * be invisible to them and unaccountable to anyone else.
 */
export async function createBooksCompany(principal: Principal, input: CreateCompanyInput) {
  await migrateBooks()
  if (!isHoldcoWide(principal)) throw forbidden("Only a holdco owner or admin can open a new set of books.")
  const name = input.name?.trim()
  if (!name) throw badRequest("A company needs a name.")
  const db = await getDb()
  const id = newBooksId("bc")
  const code = (input.code?.trim() || codeFrom(name)).toUpperCase().slice(0, 6)
  await db.insert(booksCompanies).values({
    id,
    name,
    code,
    legalName: input.legalName?.trim() ?? name,
    holdcoId: input.holdcoId ?? null,
    parentCompanyId: input.parentCompanyId ?? null,
    ownershipBps: input.ownershipBps ?? 10000,
    baseCurrency: (input.baseCurrency ?? "USD").toUpperCase(),
    fiscalYearEnd: input.fiscalYearEnd ?? "12-31",
    isDemo: false,
  })
  await applyChartTemplate(id, input.chartTemplate ?? "services", input.baseCurrency ?? "USD")
  await db.insert(booksRoles).values({
    id: newBooksId("br"),
    actorId: principal.actorId,
    companyId: id,
    role: "approver",
    grantedByActorId: principal.actorId,
  })
  const opening = input.openingContribution ?? 0
  if (opening > 0) {
    const accounts = await db.select().from(booksAccounts).where(eq(booksAccounts.companyId, id))
    const cash = accounts.find((account) => account.code === "1000")
    const equity = accounts.find((account) => account.code === "3000")
    if (cash && equity) {
      await postJournal(principal, {
        companyId: id,
        date: input.openingDate ?? new Date().toISOString().slice(0, 10),
        memo: "Opening balance: owner contribution",
        source: "opening",
        lines: [
          { accountId: cash.id, debit: opening, memo: "Opening cash" },
          { accountId: equity.id, credit: opening, memo: "Owner contribution" },
        ],
      })
    }
  }
  await recordAudit({ companyId: id, principal, action: "company.created", entity: "company", entityId: id, detail: `Opened ${name} from the ${input.chartTemplate ?? "services"} chart.` })
  return getCompany(principal, id)
}

export async function applyChartTemplate(companyId: string, templateSlug: string, currency = "USD") {
  const template = templateFor(templateSlug)
  const db = await getDb()
  const existing = await db.select().from(booksAccounts).where(eq(booksAccounts.companyId, companyId))
  const byCode = new Map(existing.map((row) => [row.code, row]))
  for (const account of template.accounts) {
    if (byCode.has(account.code)) continue
    await db.insert(booksAccounts).values({
      id: newBooksId("bac"),
      companyId,
      code: account.code,
      name: account.name,
      type: account.type,
      subtype: account.subtype,
      parentId: null,
      description: account.description ?? "",
      isActive: true,
      isBankAccount: Boolean(account.isBankAccount),
      currency,
    })
  }
  return template
}

/** Add a single account by hand, which is how a chart grows past its template. */
export async function createAccount(
  principal: Principal,
  companyId: string,
  input: Pick<TemplateAccount, "code" | "name" | "type" | "subtype"> & { description?: string; isBankAccount?: boolean },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const code = input.code?.trim()
  const name = input.name?.trim()
  if (!code || !name) throw badRequest("An account needs a code and a name.")
  const db = await getDb()
  const clash = await db
    .select()
    .from(booksAccounts)
    .where(and(eq(booksAccounts.companyId, companyId), eq(booksAccounts.code, code)))
  if (clash.length) throw booksError(409, `Account ${code} already exists on these books.`, "duplicate_code")
  const id = newBooksId("bac")
  await db.insert(booksAccounts).values({
    id,
    companyId,
    code,
    name,
    type: input.type,
    subtype: input.subtype,
    parentId: null,
    description: input.description?.trim() ?? "",
    isActive: true,
    isBankAccount: Boolean(input.isBankAccount),
    currency: "USD",
  })
  await recordAudit({ companyId, principal, action: "account.created", entity: "account", entityId: id, detail: `${code} · ${name}` })
  const [row] = await db.select().from(booksAccounts).where(eq(booksAccounts.id, id))
  return row
}

/** Deactivate, never delete: an account with history has to keep its history. */
export async function setAccountActive(principal: Principal, companyId: string, accountId: string, active: boolean) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [row] = await db.select().from(booksAccounts).where(and(eq(booksAccounts.id, accountId), eq(booksAccounts.companyId, companyId)))
  if (!row) throw booksError(404, "That account is not on these books.", "not_found")
  await db.update(booksAccounts).set({ isActive: active }).where(eq(booksAccounts.id, accountId))
  await recordAudit({ companyId, principal, action: active ? "account.activated" : "account.deactivated", entity: "account", entityId: accountId, detail: row.name })
  return { ...row, isActive: active }
}

export async function accountsByCode(companyId: string) {
  const db = await getDb()
  const rows = await db.select().from(booksAccounts).where(eq(booksAccounts.companyId, companyId)).orderBy(asc(booksAccounts.code))
  return rows
}

/** Resolve a list of codes to account ids in one call, which every engine needs. */
export async function accountIds(companyId: string, codes: string[]) {
  const rows = await accountsByCode(companyId)
  const map = new Map(rows.map((row) => [row.code, row.id]))
  const out: Record<string, string> = {}
  for (const code of codes) {
    const id = map.get(code)
    if (!id) throw booksError(422, `This company's chart has no account ${code}. Add it before posting.`, "missing_account")
    out[code] = id
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Roles                                                              */
/* ------------------------------------------------------------------ */

export async function setBooksRole(principal: Principal, companyId: string, actorId: string, role: BooksRole) {
  await assertBooksCapability(principal, companyId, "books.role.manage")
  if (!BOOKS_ROLES.includes(role)) throw badRequest("That is not a Books role.")
  const db = await getDb()
  const [existing] = await db
    .select()
    .from(booksRoles)
    .where(and(eq(booksRoles.companyId, companyId), eq(booksRoles.actorId, actorId)))
  if (existing) {
    await db.update(booksRoles).set({ role }).where(eq(booksRoles.id, existing.id))
  } else {
    await db.insert(booksRoles).values({ id: newBooksId("br"), actorId, companyId, role, grantedByActorId: principal.actorId })
  }
  await recordAudit({ companyId, principal, action: "role.granted", entity: "role", entityId: actorId, detail: `${actorId} is now ${role}` })
  return { actorId, companyId, role }
}

export async function booksRolesFor(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db.select().from(booksRoles).where(eq(booksRoles.companyId, companyId))
}

/* ------------------------------------------------------------------ */
/* Period close (read side)                                            */
/* ------------------------------------------------------------------ */

export async function periodRows(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db.select().from(booksPeriods).where(eq(booksPeriods.companyId, companyId)).orderBy(desc(booksPeriods.period))
}

/* ------------------------------------------------------------------ */
/* Dimensions, tax rates, fx rates                                     */
/* ------------------------------------------------------------------ */

export async function listDimensions(principal: Principal, companyId: string, kind?: Dimension["kind"]) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksDimensions).where(eq(booksDimensions.companyId, companyId)).orderBy(asc(booksDimensions.kind), asc(booksDimensions.name))
  return kind ? rows.filter((row) => row.kind === kind) : rows
}

export async function createDimension(principal: Principal, companyId: string, input: { kind: Dimension["kind"]; name: string; code?: string }) {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("A class, location, or tag needs a name.")
  if (!["class", "location", "tag"].includes(input.kind)) throw badRequest("That is not a dimension kind.")
  const db = await getDb()
  const id = newBooksId("bd")
  await db.insert(booksDimensions).values({ id, companyId, kind: input.kind, name, code: input.code?.trim() ?? "", isActive: true })
  await recordAudit({ companyId, principal, action: "dimension.created", entity: "dimension", entityId: id, detail: `${input.kind} · ${name}` })
  const [row] = await db.select().from(booksDimensions).where(eq(booksDimensions.id, id))
  return row
}

export async function listTaxRates(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db.select().from(booksTaxRates).where(eq(booksTaxRates.companyId, companyId)).orderBy(desc(booksTaxRates.isDefault), asc(booksTaxRates.name))
}

export async function createTaxRate(
  principal: Principal,
  companyId: string,
  input: { name: string; bps: number; isDefault?: boolean; liabilityAccountId?: string | null },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("A tax rate needs a name.")
  if (!Number.isInteger(input.bps) || input.bps < 0 || input.bps > 10000) throw badRequest("A tax rate must be between 0% and 100%.")
  const db = await getDb()
  if (input.isDefault) {
    await db.update(booksTaxRates).set({ isDefault: false }).where(eq(booksTaxRates.companyId, companyId))
  }
  const id = newBooksId("bt")
  await db.insert(booksTaxRates).values({
    id,
    companyId,
    name,
    bps: input.bps,
    isDefault: Boolean(input.isDefault),
    liabilityAccountId: input.liabilityAccountId ?? null,
    isActive: true,
  })
  await recordAudit({ companyId, principal, action: "tax_rate.created", entity: "tax_rate", entityId: id, detail: `${name} at ${input.bps / 100}%` })
  const [row] = await db.select().from(booksTaxRates).where(eq(booksTaxRates.id, id))
  return row
}

export async function listFxRates(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db.select().from(booksFxRates).where(eq(booksFxRates.companyId, companyId)).orderBy(desc(booksFxRates.asOf))
}

export async function upsertFxRate(principal: Principal, companyId: string, input: { currency: string; rateE8: number; asOf: string }) {
  await assertBooksCapability(principal, companyId, "books.write")
  const currency = input.currency?.trim().toUpperCase()
  if (!currency || currency.length !== 3) throw badRequest("Use a three-letter currency code.")
  if (!Number.isInteger(input.rateE8) || input.rateE8 <= 0) throw badRequest("A rate must be a positive integer scaled by 1e8.")
  const db = await getDb()
  const [existing] = await db
    .select()
    .from(booksFxRates)
    .where(and(eq(booksFxRates.companyId, companyId), eq(booksFxRates.currency, currency), eq(booksFxRates.asOf, input.asOf)))
  if (existing) {
    await db.update(booksFxRates).set({ rateE8: input.rateE8 }).where(eq(booksFxRates.id, existing.id))
    return { ...existing, rateE8: input.rateE8 }
  }
  const id = newBooksId("bfx")
  await db.insert(booksFxRates).values({ id, companyId, currency, rateE8: input.rateE8, asOf: input.asOf })
  await recordAudit({ companyId, principal, action: "fx_rate.saved", entity: "fx_rate", entityId: id, detail: `${currency} at ${(input.rateE8 / 1e8).toFixed(6)} on ${input.asOf}` })
  return { id, companyId, currency, rateE8: input.rateE8, asOf: input.asOf }
}

/** The rate to use for a document: the newest stored rate on or before its date. */
export async function rateFor(companyId: string, currency: string, onDate: string) {
  if (currency === "USD") return 100_000_000
  const db = await getDb()
  const rows = await db
    .select()
    .from(booksFxRates)
    .where(and(eq(booksFxRates.companyId, companyId), eq(booksFxRates.currency, currency), sql`${booksFxRates.asOf} <= ${onDate}`))
    .orderBy(desc(booksFxRates.asOf))
  if (!rows.length) throw booksError(422, `No ${currency} rate is stored on or before ${onDate}. Add one under Currencies first.`, "missing_rate")
  return Number(rows[0].rateE8)
}

/* ------------------------------------------------------------------ */
/* Items                                                              */
/* ------------------------------------------------------------------ */

export async function listItems(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db.select().from(booksItems).where(eq(booksItems.companyId, companyId)).orderBy(asc(booksItems.name))
}

export async function createItem(
  principal: Principal,
  companyId: string,
  input: {
    name: string
    sku?: string
    kind?: "service" | "inventory" | "non_inventory"
    description?: string
    salesPrice: number
    purchasePrice?: number
    incomeAccountId?: string | null
    expenseAccountId?: string | null
    inventoryAssetAccountId?: string | null
    taxable?: boolean
    trackInventory?: boolean
  },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("An item needs a name.")
  const db = await getDb()
  const id = newBooksId("bi")
  await db.insert(booksItems).values({
    id,
    companyId,
    name,
    sku: input.sku?.trim() ?? "",
    kind: input.kind ?? "service",
    description: input.description?.trim() ?? "",
    salesPrice: input.salesPrice,
    purchasePrice: input.purchasePrice ?? 0,
    incomeAccountId: input.incomeAccountId ?? null,
    expenseAccountId: input.expenseAccountId ?? null,
    inventoryAssetAccountId: input.inventoryAssetAccountId ?? null,
    taxable: input.taxable ?? true,
    trackInventory: Boolean(input.trackInventory),
    qtyOnHandMilli: 0,
    reorderPointMilli: 0,
    isActive: true,
  })
  await recordAudit({ companyId, principal, action: "item.created", entity: "item", entityId: id, detail: name })
  const [row] = await db.select().from(booksItems).where(eq(booksItems.id, id))
  return row
}

/* ------------------------------------------------------------------ */
/* Audit trail                                                        */
/* ------------------------------------------------------------------ */

export async function listAudit(principal: Principal, companyId: string, limit = 200) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db.select().from(booksAudit).where(eq(booksAudit.companyId, companyId)).orderBy(desc(booksAudit.createdAt)).limit(limit)
}

/* ------------------------------------------------------------------ */
/* Seed marker                                                        */
/* ------------------------------------------------------------------ */

export const BOOKS_SEED_KEY = "books_seed_v1"

export async function booksSeedMarker() {
  await migrateBooks()
  const db = await getDb()
  const [row] = await db.select().from(booksMeta).where(eq(booksMeta.key, BOOKS_SEED_KEY))
  return row?.value ?? null
}

export async function setBooksSeedMarker(value: string) {
  const db = await getDb()
  const [row] = await db.select().from(booksMeta).where(eq(booksMeta.key, BOOKS_SEED_KEY))
  if (row) await db.update(booksMeta).set({ value }).where(eq(booksMeta.key, BOOKS_SEED_KEY))
  else await db.insert(booksMeta).values({ key: BOOKS_SEED_KEY, value })
}

export async function accountsForCompanyIds(companyIds: string[]) {
  if (!companyIds.length) return []
  const db = await getDb()
  return db.select().from(booksAccounts).where(inArray(booksAccounts.companyId, companyIds)).orderBy(asc(booksAccounts.code))
}

export { listAccounts }
