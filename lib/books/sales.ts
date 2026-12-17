import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksCreditMemos,
  booksCustomers,
  booksDocLines,
  booksEstimates,
  booksInvoices,
  booksItems,
  booksPaymentApps,
  booksPayments,
  booksTaxRates,
} from "@/lib/db/books-schema"
import { assertBooksCapability, assertBooksCompany, booksError } from "@/lib/books/access"
import { migrateBooks } from "@/lib/books/migrate"
import { allocate, newBooksId, nextNumber, postJournal, recordAudit, voidJournal } from "@/lib/books/ledger"
import { assertAfterClosingDate } from "@/lib/books/ledger"
import { addDays, lineAmount, periodOf, roundHalfUp, taxOn } from "@/lib/books/money"
import { accountsByCode, rateFor } from "@/lib/books/repo"
import type { Principal } from "@/lib/ops/access"
import { badRequest } from "@/lib/ops/access"
import type { Customer, DocumentLine, Invoice, InvoiceWithLines } from "@/lib/books/types"

/* ------------------------------------------------------------------ */
/* Customers                                                           */
/* ------------------------------------------------------------------ */

export async function listCustomers(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db.select().from(booksCustomers).where(eq(booksCustomers.companyId, companyId)).orderBy(asc(booksCustomers.name))
}

export async function createCustomer(
  principal: Principal,
  companyId: string,
  input: Partial<Omit<Customer, "id" | "companyId" | "createdAt">> & { name: string },
): Promise<Customer> {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("A customer needs a name.")
  const db = await getDb()
  const id = newBooksId("bcu")
  await db.insert(booksCustomers).values({
    id,
    companyId,
    name,
    email: input.email?.trim() ?? "",
    phone: input.phone?.trim() ?? "",
    billingAddress: input.billingAddress?.trim() ?? "",
    termsDays: input.termsDays ?? 30,
    currency: input.currency ?? "USD",
    notes: input.notes?.trim() ?? "",
    isActive: input.isActive ?? true,
  })
  await recordAudit({ companyId, principal, action: "customer.created", entity: "customer", entityId: id, detail: name })
  const [row] = await db.select().from(booksCustomers).where(eq(booksCustomers.id, id))
  return { ...row!, createdAt: row!.createdAt.toISOString() }
}

export async function updateCustomer(principal: Principal, companyId: string, customerId: string, patch: Partial<Customer>) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [row] = await db.select().from(booksCustomers).where(and(eq(booksCustomers.id, customerId), eq(booksCustomers.companyId, companyId)))
  if (!row) throw booksError(404, "That customer is not on these books.", "not_found")
  const next: Partial<typeof booksCustomers.$inferInsert> = {}
  if (patch.name !== undefined) {
    if (!patch.name.trim()) throw badRequest("A customer needs a name.")
    next.name = patch.name.trim()
  }
  if (patch.email !== undefined) next.email = patch.email.trim()
  if (patch.phone !== undefined) next.phone = patch.phone.trim()
  if (patch.billingAddress !== undefined) next.billingAddress = patch.billingAddress.trim()
  if (patch.termsDays !== undefined) next.termsDays = patch.termsDays
  if (patch.currency !== undefined) next.currency = patch.currency.toUpperCase()
  if (patch.notes !== undefined) next.notes = patch.notes.trim()
  if (patch.isActive !== undefined) next.isActive = patch.isActive
  await db.update(booksCustomers).set(next).where(eq(booksCustomers.id, customerId))
  await recordAudit({ companyId, principal, action: "customer.updated", entity: "customer", entityId: customerId, detail: `${next.name ?? row.name} updated` })
  const [updated] = await db.select().from(booksCustomers).where(eq(booksCustomers.id, customerId))
  return { ...updated!, createdAt: updated!.createdAt.toISOString() }
}

/* ------------------------------------------------------------------ */
/* Document lines                                                      */
/* ------------------------------------------------------------------ */

export interface LineInput {
  itemId?: string | null
  description?: string
  qty?: number
  /** Thousandths, when the caller already has an exact quantity. */
  qtyMilli?: number
  unitPrice: number
  taxRateId?: string | null
  accountId?: string | null
  classId?: string | null
  locationId?: string | null
  projectId?: string | null
}

export interface PricedLine {
  id: string
  itemId: string | null
  description: string
  qtyMilli: number
  unitPrice: number
  amount: number
  taxRateId: string | null
  taxAmount: number
  accountId: string | null
  classId: string | null
  locationId: string | null
  projectId: string | null
  sortOrder: number
}

/**
 * Price a set of lines. Tax is computed per line and rounded once at the line,
 * so a tax total is always the sum of the tax printed beside each line rather
 * than a figure recomputed from the subtotal that can differ by a cent.
 */
export async function priceLines(companyId: string, lines: LineInput[]): Promise<{ lines: PricedLine[]; subtotal: number; taxTotal: number; total: number }> {
  if (!lines.length) throw booksError(422, "A document needs at least one line.", "no_lines")
  const db = await getDb()
  const rates = await db.select().from(booksTaxRates).where(eq(booksTaxRates.companyId, companyId))
  const rateById = new Map(rates.map((row) => [row.id, row]))
  const items = await db.select().from(booksItems).where(eq(booksItems.companyId, companyId))
  const itemById = new Map(items.map((row) => [row.id, row]))
  const priced: PricedLine[] = []
  let subtotal = 0
  let taxTotal = 0
  lines.forEach((line, index) => {
    const qtyMilli = line.qtyMilli ?? Math.max(0, roundHalfUp((line.qty ?? 1) * 1000))
    if (qtyMilli <= 0) throw booksError(422, `Line ${index + 1} needs a quantity above zero.`, "bad_qty")
    const amount = lineAmount(qtyMilli, line.unitPrice)
    const rate = line.taxRateId ? rateById.get(line.taxRateId) : undefined
    const taxAmount = rate ? taxOn(amount, rate.bps) : 0
    const item = line.itemId ? itemById.get(line.itemId) : undefined
    subtotal += amount
    taxTotal += taxAmount
    priced.push({
      id: newBooksId("bdl"),
      itemId: line.itemId ?? null,
      description: line.description?.trim() || item?.name || "Line item",
      qtyMilli,
      unitPrice: line.unitPrice,
      amount,
      taxRateId: line.taxRateId ?? null,
      taxAmount,
      accountId: line.accountId ?? item?.incomeAccountId ?? null,
      classId: line.classId ?? null,
      locationId: line.locationId ?? null,
      projectId: line.projectId ?? null,
      sortOrder: index,
    })
  })
  return { lines: priced, subtotal, taxTotal, total: subtotal + taxTotal }
}

async function writeDocLines(companyId: string, docKind: string, docId: string, lines: PricedLine[]) {
  const db = await getDb()
  for (const line of lines) {
    await db.insert(booksDocLines).values({
      id: line.id,
      docKind,
      docId,
      companyId,
      itemId: line.itemId,
      description: line.description,
      qtyMilli: line.qtyMilli,
      unitPrice: line.unitPrice,
      amount: line.amount,
      taxRateId: line.taxRateId,
      taxAmount: line.taxAmount,
      accountId: line.accountId,
      classId: line.classId,
      locationId: line.locationId,
      projectId: line.projectId,
      sortOrder: line.sortOrder,
    })
  }
}

/** Bills and purchase orders reuse the same line table, so they reuse the same writer. */
export const writeDocLinesPublic = writeDocLines

export function toDocLine(row: typeof booksDocLines.$inferSelect): DocumentLine {
  return {
    id: row.id,
    documentId: row.docId,
    itemId: row.itemId,
    description: row.description,
    qtyMilli: Number(row.qtyMilli),
    unitPrice: Number(row.unitPrice),
    amount: Number(row.amount),
    taxRateId: row.taxRateId,
    taxAmount: Number(row.taxAmount),
    accountId: row.accountId,
    classId: row.classId,
    locationId: row.locationId,
    projectId: row.projectId,
    sortOrder: row.sortOrder,
  }
}

/* ------------------------------------------------------------------ */
/* Invoices                                                            */
/* ------------------------------------------------------------------ */

export interface InvoiceInput {
  customerId: string
  issueDate: string
  dueDate?: string
  termsDays?: number
  currency?: string
  memo?: string
  poNumber?: string
  projectId?: string | null
  estimateId?: string | null
  lines: LineInput[]
  /** Post the journal now; a draft invoice touches no balance. */
  post?: boolean
}

async function invoiceAccounts(companyId: string) {
  return accountsByCode(companyId)
}

function accountIdOf(accounts: { id: string; code: string; subtype: string }[], code: string) {
  return accounts.find((account) => account.code === code)?.id ?? null
}

/**
 * Create and, unless asked for a draft, post an invoice.
 *
 * The posting is the standard receivable entry: debit A/R for the total, credit
 * each revenue account for its line, and credit sales tax for the tax collected.
 * Revenue goes to the line's own account when it has one, which is how a single
 * invoice can split across two revenue lines and still be one document.
 */
export async function createInvoice(principal: Principal, companyId: string, input: InvoiceInput): Promise<InvoiceWithLines> {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.post !== false) await assertAfterClosingDate(companyId, input.issueDate, "An invoice")
  const db = await getDb()
  const [customer] = await db.select().from(booksCustomers).where(and(eq(booksCustomers.id, input.customerId), eq(booksCustomers.companyId, companyId)))
  if (!customer) throw booksError(422, "That customer is not on these books.", "unknown_customer")
  const priced = await priceLines(companyId, input.lines)
  const termsDays = input.termsDays ?? customer.termsDays
  const currency = (input.currency ?? customer.currency ?? "USD").toUpperCase()
  const rateE8 = await rateFor(companyId, currency, input.issueDate)
  const issueDate = input.issueDate
  const dueDate = input.dueDate ?? addDays(issueDate, termsDays)
  if (dueDate < issueDate) throw badRequest("The due date cannot be before the issue date.")
  const accounts = await invoiceAccounts(companyId)
  const arAccount = accountIdOf(accounts, "1100")
  if (!arAccount) throw booksError(422, "These books have no accounts receivable account. Add account 1100 first.", "missing_ar")
  const taxAccount = accountIdOf(accounts, "2100")

  const id = newBooksId("binv")
  const number = await nextNumber(companyId, "invoice")
  let journalId: string | null = null

  const post = input.post !== false
  if (post) {
    const lines: Parameters<typeof postJournal>[1]["lines"] = [
      {
        accountId: arAccount,
        debit: priced.total,
        memo: `Invoice ${number}`,
        customerId: customer.id,
        projectId: input.projectId ?? null,
        docDebit: priced.total,
      },
    ]
    /**
     * Revenue is grouped by account **and class**, so a line tagged to a class keeps
     * that tag on the journal. Grouping by account alone would fold two classes into
     * one posting and quietly break the P&L by class.
     */
    const revenueLines: { accountId: string; classId: string | null; amount: number; description: string; itemId: string | null }[] = []
    for (const line of priced.lines) {
      const accountId = line.accountId ?? accountIdOf(accounts, "4000")
      if (!accountId) throw booksError(422, "These books have no revenue account to post this line to.", "missing_revenue")
      const existing = revenueLines.find((row) => row.accountId === accountId && row.classId === (line.classId ?? null))
      if (existing) existing.amount += line.amount
      else revenueLines.push({ accountId, classId: line.classId ?? null, amount: line.amount, description: line.description, itemId: line.itemId })
    }
    for (const revenue of revenueLines) {
      lines.push({
        accountId: revenue.accountId,
        credit: revenue.amount,
        memo: revenue.description,
        customerId: customer.id,
        itemId: revenue.itemId,
        classId: revenue.classId,
        projectId: input.projectId ?? null,
        docCredit: revenue.amount,
      })
    }
    if (priced.taxTotal > 0) {
      if (!taxAccount) throw booksError(422, "These books have no sales tax account. Add account 2100 first.", "missing_tax")
      lines.push({ accountId: taxAccount, credit: priced.taxTotal, memo: `Sales tax on ${number}`, customerId: customer.id, docCredit: priced.taxTotal })
    }
    const posted = await postJournal(principal, {
      companyId,
      date: issueDate,
      memo: `Invoice ${number} · ${customer.name}`,
      source: "invoice",
      sourceId: id,
      lines,
      currency,
      rateE8,
    })
    journalId = posted.id
  }

  await db.insert(booksInvoices).values({
    id,
    companyId,
    number,
    customerId: customer.id,
    issueDate,
    dueDate,
    termsDays,
    currency,
    rateE8,
    subtotal: priced.subtotal,
    taxTotal: priced.taxTotal,
    total: priced.total,
    amountPaid: 0,
    creditTotal: 0,
    status: post ? "open" : "draft",
    memo: input.memo?.trim() ?? "",
    poNumber: input.poNumber?.trim() ?? "",
    projectId: input.projectId ?? null,
    estimateId: input.estimateId ?? null,
    journalId,
  })
  await writeDocLines(companyId, "invoice", id, priced.lines)
  await recordAudit({
    companyId,
    principal,
    action: post ? "invoice.posted" : "invoice.drafted",
    entity: "invoice",
    entityId: id,
    detail: `${number} · ${customer.name} · ${priced.total}`,
  })
  return getInvoice(principal, companyId, id)
}

export async function getInvoice(principal: Principal, companyId: string, invoiceId: string): Promise<InvoiceWithLines> {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [row] = await db.select().from(booksInvoices).where(and(eq(booksInvoices.id, invoiceId), eq(booksInvoices.companyId, companyId)))
  if (!row) throw booksError(404, "That invoice is not on these books.", "not_found")
  const lines = await db
    .select()
    .from(booksDocLines)
    .where(and(eq(booksDocLines.docKind, "invoice"), eq(booksDocLines.docId, invoiceId)))
    .orderBy(asc(booksDocLines.sortOrder))
  return { ...toInvoice(row), lines: lines.map(toDocLine) }
}

function toInvoice(row: typeof booksInvoices.$inferSelect): Invoice {
  return {
    id: row.id,
    companyId: row.companyId,
    number: row.number,
    customerId: row.customerId,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    termsDays: row.termsDays,
    currency: row.currency,
    rateE8: Number(row.rateE8),
    subtotal: Number(row.subtotal),
    taxTotal: Number(row.taxTotal),
    total: Number(row.total),
    amountPaid: Number(row.amountPaid),
    creditTotal: Number(row.creditTotal),
    status: row.status as Invoice["status"],
    memo: row.memo,
    poNumber: row.poNumber,
    projectId: row.projectId,
    estimateId: row.estimateId,
    journalId: row.journalId,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
  }
}

export async function listInvoices(principal: Principal, companyId: string, filter: { customerId?: string; status?: string[]; from?: string; to?: string } = {}) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksInvoices.companyId, companyId)]
  if (filter.customerId) clauses.push(eq(booksInvoices.customerId, filter.customerId))
  if (filter.status?.length) clauses.push(inArray(booksInvoices.status, filter.status))
  if (filter.from) clauses.push(sql`${booksInvoices.issueDate} >= ${filter.from}`)
  if (filter.to) clauses.push(sql`${booksInvoices.issueDate} <= ${filter.to}`)
  const rows = await db
    .select()
    .from(booksInvoices)
    .where(and(...clauses))
    .orderBy(desc(booksInvoices.issueDate), desc(booksInvoices.number))
  return rows.map(toInvoice)
}

/**
 * Void an invoice. The document keeps its number and lines; the journal behind it
 * is voided so the receivable leaves the books, and the status moves to `void` so
 * nothing counts it as open again.
 */
export async function voidInvoice(principal: Principal, companyId: string, invoiceId: string, reason: string) {
  await assertBooksCapability(principal, companyId, "books.void")
  const invoice = await getInvoice(principal, companyId, invoiceId)
  if (invoice.status === "void") throw booksError(409, "That invoice is already void.", "already_void")
  if (invoice.amountPaid > 0) throw booksError(409, "An invoice with payments applied cannot be voided. Void the payments first.", "has_payments")
  if (invoice.journalId) await voidJournal(principal, companyId, invoice.journalId, reason || `Invoice ${invoice.number} voided`)
  const db = await getDb()
  await db.update(booksInvoices).set({ status: "void", voidedAt: new Date() }).where(eq(booksInvoices.id, invoiceId))
  await recordAudit({ companyId, principal, action: "invoice.voided", entity: "invoice", entityId: invoiceId, detail: `${invoice.number}: ${reason || "no reason given"}` })
  return getInvoice(principal, companyId, invoiceId)
}

/** Recompute the document status from what has actually been paid and credited. */
async function refreshInvoiceStatus(invoiceId: string) {
  const db = await getDb()
  const [row] = await db.select().from(booksInvoices).where(eq(booksInvoices.id, invoiceId))
  if (!row) return
  if (row.status === "void" || row.status === "draft") return
  const settled = Number(row.amountPaid) + Number(row.creditTotal)
  const total = Number(row.total)
  const status = settled >= total ? "paid" : settled > 0 ? "partial" : "open"
  await db.update(booksInvoices).set({ status }).where(eq(booksInvoices.id, invoiceId))
}

/* ------------------------------------------------------------------ */
/* Estimates                                                           */
/* ------------------------------------------------------------------ */

export async function createEstimate(
  principal: Principal,
  companyId: string,
  input: { customerId: string; issueDate: string; expiryDate?: string; memo?: string; lines: LineInput[] },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [customer] = await db.select().from(booksCustomers).where(and(eq(booksCustomers.id, input.customerId), eq(booksCustomers.companyId, companyId)))
  if (!customer) throw booksError(422, "That customer is not on these books.", "unknown_customer")
  const priced = await priceLines(companyId, input.lines)
  const id = newBooksId("best")
  const number = await nextNumber(companyId, "estimate")
  await db.insert(booksEstimates).values({
    id,
    companyId,
    number,
    customerId: customer.id,
    issueDate: input.issueDate,
    expiryDate: input.expiryDate ?? addDays(input.issueDate, 30),
    currency: customer.currency,
    subtotal: priced.subtotal,
    taxTotal: priced.taxTotal,
    total: priced.total,
    status: "draft",
    memo: input.memo?.trim() ?? "",
  })
  await writeDocLines(companyId, "estimate", id, priced.lines)
  await recordAudit({ companyId, principal, action: "estimate.created", entity: "estimate", entityId: id, detail: `${number} · ${customer.name}` })
  return getEstimate(principal, companyId, id)
}

export async function getEstimate(principal: Principal, companyId: string, estimateId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [row] = await db.select().from(booksEstimates).where(and(eq(booksEstimates.id, estimateId), eq(booksEstimates.companyId, companyId)))
  if (!row) throw booksError(404, "That estimate is not on these books.", "not_found")
  const lines = await db
    .select()
    .from(booksDocLines)
    .where(and(eq(booksDocLines.docKind, "estimate"), eq(booksDocLines.docId, estimateId)))
    .orderBy(asc(booksDocLines.sortOrder))
  return {
    id: row.id,
    companyId: row.companyId,
    number: row.number,
    customerId: row.customerId,
    issueDate: row.issueDate,
    expiryDate: row.expiryDate,
    currency: row.currency,
    subtotal: Number(row.subtotal),
    taxTotal: Number(row.taxTotal),
    total: Number(row.total),
    status: row.status,
    memo: row.memo,
    convertedInvoiceId: row.convertedInvoiceId,
    createdAt: row.createdAt.toISOString(),
    lines: lines.map(toDocLine),
  }
}

export async function listEstimates(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksEstimates).where(eq(booksEstimates.companyId, companyId)).orderBy(desc(booksEstimates.issueDate))
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    customerId: row.customerId,
    issueDate: row.issueDate,
    expiryDate: row.expiryDate,
    total: Number(row.total),
    status: row.status,
    convertedInvoiceId: row.convertedInvoiceId,
  }))
}

export async function setEstimateStatus(principal: Principal, companyId: string, estimateId: string, status: "draft" | "sent" | "accepted" | "declined") {
  await assertBooksCapability(principal, companyId, "books.write")
  const estimate = await getEstimate(principal, companyId, estimateId)
  if (estimate.convertedInvoiceId) throw booksError(409, "That estimate has already become an invoice.", "already_converted")
  const db = await getDb()
  await db.update(booksEstimates).set({ status }).where(eq(booksEstimates.id, estimateId))
  await recordAudit({ companyId, principal, action: "estimate.status", entity: "estimate", entityId: estimateId, detail: `${estimate.number} → ${status}` })
  return getEstimate(principal, companyId, estimateId)
}

/** Turn an estimate into an invoice, carrying every line and its tax rate across. */
export async function convertEstimateToInvoice(principal: Principal, companyId: string, estimateId: string, options: { issueDate?: string } = {}) {
  const estimate = await getEstimate(principal, companyId, estimateId)
  if (estimate.convertedInvoiceId) throw booksError(409, "That estimate has already become an invoice.", "already_converted")
  const invoice = await createInvoice(principal, companyId, {
    customerId: estimate.customerId,
    issueDate: options.issueDate ?? new Date().toISOString().slice(0, 10),
    memo: estimate.memo || `From estimate ${estimate.number}`,
    estimateId: estimate.id,
    lines: estimate.lines.map((line) => ({
      itemId: line.itemId,
      description: line.description,
      qtyMilli: line.qtyMilli,
      unitPrice: line.unitPrice,
      taxRateId: line.taxRateId,
      accountId: line.accountId,
      classId: line.classId,
      locationId: line.locationId,
      projectId: line.projectId,
    })),
  })
  const db = await getDb()
  await db.update(booksEstimates).set({ status: "converted", convertedInvoiceId: invoice.id }).where(eq(booksEstimates.id, estimateId))
  await recordAudit({ companyId, principal, action: "estimate.converted", entity: "estimate", entityId: estimateId, detail: `${estimate.number} → ${invoice.number}` })
  return invoice
}

/* ------------------------------------------------------------------ */
/* Payments received                                                   */
/* ------------------------------------------------------------------ */

export interface PaymentInput {
  customerId: string
  date: string
  amount: number
  depositAccountId?: string
  method?: string
  reference?: string
  memo?: string
  /** Which invoices this pays, and how much against each. */
  applications?: { invoiceId: string; amount: number }[]
}

/**
 * Record a payment and apply it.
 *
 * Left unapplied, the money lands in accounts receivable as a credit against the
 * customer. Applied, it pays the named invoices down. Either way the cash side is
 * one debit and the receivable side is one credit, so the entry balances whether
 * the payment is split across one invoice or five.
 */
export async function recordPayment(principal: Principal, companyId: string, input: PaymentInput) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.amount <= 0) throw badRequest("A payment needs an amount above zero.")
  await assertAfterClosingDate(companyId, input.date, "A payment")
  const db = await getDb()
  const [customer] = await db.select().from(booksCustomers).where(and(eq(booksCustomers.id, input.customerId), eq(booksCustomers.companyId, companyId)))
  if (!customer) throw booksError(422, "That customer is not on these books.", "unknown_customer")
  const accounts = await accountsByCode(companyId)
  const ar = accounts.find((account) => account.code === "1100")
  if (!ar) throw booksError(422, "These books have no accounts receivable account.", "missing_ar")
  const deposit =
    (input.depositAccountId ? accounts.find((account) => account.id === input.depositAccountId) : undefined) ??
    accounts.find((account) => account.subtype === "cash" || account.subtype === "undeposited")
  if (!deposit) throw booksError(422, "These books have no cash or undeposited funds account to receive into.", "missing_cash")

  const applications = input.applications ?? []
  let applied = 0
  for (const application of applications) {
    const [invoice] = await db.select().from(booksInvoices).where(and(eq(booksInvoices.id, application.invoiceId), eq(booksInvoices.companyId, companyId)))
    if (!invoice) throw booksError(422, "One of those invoices is not on these books.", "unknown_invoice")
    if (invoice.customerId !== customer.id) throw booksError(422, "That invoice belongs to a different customer.", "wrong_customer")
    if (invoice.status === "draft") throw booksError(409, `${invoice.number} is a draft and has not posted. Post it before taking payment.`, "draft_invoice")
    if (invoice.status === "void") throw booksError(409, `${invoice.number} is void and cannot be paid.`, "void_invoice")
    const open = Number(invoice.total) - Number(invoice.amountPaid) - Number(invoice.creditTotal)
    if (application.amount <= 0) throw badRequest("An application needs an amount above zero.")
    if (application.amount > open) throw booksError(422, `${invoice.number} only has ${open} open.`, "over_applied")
    applied += application.amount
  }
  if (applied > input.amount) throw booksError(422, "The applications add up to more than the payment.", "over_applied")

  const id = newBooksId("bpmt")
  const number = await nextNumber(companyId, "payment")
  const posted = await postJournal(principal, {
    companyId,
    date: input.date,
    memo: `Payment ${number} · ${customer.name}${input.reference ? ` · ${input.reference}` : ""}`,
    source: "payment",
    sourceId: id,
    lines: [
      { accountId: deposit.id, debit: input.amount, memo: "Payment received", customerId: customer.id },
      { accountId: ar.id, credit: input.amount, memo: `Payment ${number}`, customerId: customer.id },
    ],
  })
  await db.insert(booksPayments).values({
    id,
    companyId,
    number,
    customerId: customer.id,
    date: input.date,
    method: input.method?.trim() || "check",
    reference: input.reference?.trim() ?? "",
    amount: input.amount,
    applied,
    depositAccountId: deposit.id,
    currency: customer.currency,
    rateE8: 100_000_000,
    memo: input.memo?.trim() ?? "",
    journalId: posted.id,
  })
  for (const application of applications) {
    await db.insert(booksPaymentApps).values({ id: newBooksId("bpa"), paymentId: id, invoiceId: application.invoiceId, amount: application.amount })
    await db
      .update(booksInvoices)
      .set({ amountPaid: sql`${booksInvoices.amountPaid} + ${application.amount}` })
      .where(eq(booksInvoices.id, application.invoiceId))
    await refreshInvoiceStatus(application.invoiceId)
  }
  await recordAudit({ companyId, principal, action: "payment.recorded", entity: "payment", entityId: id, detail: `${number} · ${input.amount} from ${customer.name}` })
  return { id, number, amount: input.amount, applied, journalId: posted.id }
}

export async function listPayments(principal: Principal, companyId: string, customerId?: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksPayments.companyId, companyId)]
  if (customerId) clauses.push(eq(booksPayments.customerId, customerId))
  const rows = await db.select().from(booksPayments).where(and(...clauses)).orderBy(desc(booksPayments.date))
  const apps = rows.length ? await db.select().from(booksPaymentApps).where(inArray(booksPaymentApps.paymentId, rows.map((row) => row.id))) : []
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    customerId: row.customerId,
    date: row.date,
    method: row.method,
    reference: row.reference,
    amount: Number(row.amount),
    applied: Number(row.applied),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    applications: apps.filter((app) => app.paymentId === row.id).map((app) => ({ invoiceId: app.invoiceId, amount: Number(app.amount) })),
  }))
}

/** Void a payment: the journal goes void, every invoice it paid reopens by that amount. */
export async function voidPayment(principal: Principal, companyId: string, paymentId: string, reason: string) {
  await assertBooksCapability(principal, companyId, "books.void")
  const db = await getDb()
  const [row] = await db.select().from(booksPayments).where(and(eq(booksPayments.id, paymentId), eq(booksPayments.companyId, companyId)))
  if (!row) throw booksError(404, "That payment is not on these books.", "not_found")
  if (row.voidedAt) throw booksError(409, "That payment is already void.", "already_void")
  if (row.journalId) await voidJournal(principal, companyId, row.journalId, reason || `Payment ${row.number} voided`)
  const apps = await db.select().from(booksPaymentApps).where(eq(booksPaymentApps.paymentId, paymentId))
  for (const app of apps) {
    await db
      .update(booksInvoices)
      .set({ amountPaid: sql`${booksInvoices.amountPaid} - ${app.amount}` })
      .where(eq(booksInvoices.id, app.invoiceId))
    await refreshInvoiceStatus(app.invoiceId)
  }
  await db.update(booksPayments).set({ voidedAt: new Date() }).where(eq(booksPayments.id, paymentId))
  await recordAudit({ companyId, principal, action: "payment.voided", entity: "payment", entityId: paymentId, detail: `${row.number}: ${reason || "no reason given"}` })
  return { id: paymentId, status: "void" as const }
}

/* ------------------------------------------------------------------ */
/* Credit memos                                                        */
/* ------------------------------------------------------------------ */

/**
 * A credit memo is a negative invoice that stays a document in its own right. It
 * posts the mirror of a sale, and whatever is not applied to an invoice stays on
 * the customer's account as a credit.
 */
export async function createCreditMemo(
  principal: Principal,
  companyId: string,
  input: { customerId: string; date: string; amount: number; reason?: string; invoices?: { invoiceId: string; amount: number }[] },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.amount <= 0) throw badRequest("A credit memo needs an amount above zero.")
  await assertAfterClosingDate(companyId, input.date, "A credit memo")
  const db = await getDb()
  const [customer] = await db.select().from(booksCustomers).where(and(eq(booksCustomers.id, input.customerId), eq(booksCustomers.companyId, companyId)))
  if (!customer) throw booksError(422, "That customer is not on these books.", "unknown_customer")
  const accounts = await accountsByCode(companyId)
  const ar = accounts.find((account) => account.code === "1100")
  const revenue = accounts.find((account) => account.code === "4200") ?? accounts.find((account) => account.code === "4000")
  if (!ar || !revenue) throw booksError(422, "These books need an accounts receivable and a revenue account.", "missing_account")

  const applications = input.invoices ?? []
  let applied = 0
  for (const application of applications) {
    const [invoice] = await db.select().from(booksInvoices).where(and(eq(booksInvoices.id, application.invoiceId), eq(booksInvoices.companyId, companyId)))
    if (!invoice) throw booksError(422, "One of those invoices is not on these books.", "unknown_invoice")
    const open = Number(invoice.total) - Number(invoice.amountPaid) - Number(invoice.creditTotal)
    if (application.amount > open) throw booksError(422, `${invoice.number} only has ${open} open.`, "over_applied")
    applied += application.amount
  }
  if (applied > input.amount) throw booksError(422, "The credits add up to more than the memo.", "over_applied")

  const id = newBooksId("bcm")
  const number = await nextNumber(companyId, "credit")
  const posted = await postJournal(principal, {
    companyId,
    date: input.date,
    memo: `Credit memo ${number} · ${customer.name}${input.reason ? ` · ${input.reason}` : ""}`,
    source: "credit_memo",
    sourceId: id,
    lines: [
      { accountId: revenue.id, debit: input.amount, memo: `Credit ${number}`, customerId: customer.id },
      { accountId: ar.id, credit: input.amount, memo: `Credit memo ${number}`, customerId: customer.id },
    ],
  })
  await db.insert(booksCreditMemos).values({
    id,
    companyId,
    number,
    customerId: customer.id,
    date: input.date,
    amount: input.amount,
    applied,
    reason: input.reason?.trim() ?? "",
    journalId: posted.id,
    status: applied >= input.amount ? "paid" : "open",
  })
  for (const application of applications) {
    await db
      .update(booksInvoices)
      .set({ creditTotal: sql`${booksInvoices.creditTotal} + ${application.amount}` })
      .where(eq(booksInvoices.id, application.invoiceId))
    await refreshInvoiceStatus(application.invoiceId)
  }
  await recordAudit({ companyId, principal, action: "credit_memo.created", entity: "credit_memo", entityId: id, detail: `${number} · ${input.amount}` })
  return { id, number, amount: input.amount, applied, journalId: posted.id }
}

export async function listCreditMemos(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksCreditMemos).where(eq(booksCreditMemos.companyId, companyId)).orderBy(desc(booksCreditMemos.date))
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    customerId: row.customerId,
    date: row.date,
    amount: Number(row.amount),
    applied: Number(row.applied),
    reason: row.reason,
    status: row.status,
  }))
}

/* ------------------------------------------------------------------ */
/* Customer statement                                                  */
/* ------------------------------------------------------------------ */

export interface StatementRow {
  date: string
  kind: "invoice" | "payment" | "credit"
  reference: string
  amount: number
  balance: number
}

export interface CustomerStatement {
  customerId: string
  customerName: string
  from: string
  to: string
  opening: number
  closing: number
  rows: StatementRow[]
}

/**
 * A plain customer statement: every invoice, payment, and credit in date order,
 * with the running balance. It is derived from the documents, not the ledger, so
 * it reads the way the customer's own file reads.
 */
export async function customerStatement(
  principal: Principal,
  companyId: string,
  customerId: string,
  options: { from: string; to: string },
): Promise<CustomerStatement> {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [customer] = await db.select().from(booksCustomers).where(and(eq(booksCustomers.id, customerId), eq(booksCustomers.companyId, companyId)))
  if (!customer) throw booksError(404, "That customer is not on these books.", "not_found")
  const invoices = await db.select().from(booksInvoices).where(eq(booksInvoices.companyId, companyId))
  const payments = await db.select().from(booksPayments).where(eq(booksPayments.companyId, companyId))
  const memos = await db.select().from(booksCreditMemos).where(eq(booksCreditMemos.companyId, companyId))
  const events: { date: string; kind: StatementRow["kind"]; reference: string; amount: number }[] = []
  for (const invoice of invoices) {
    if (invoice.customerId !== customerId || invoice.status === "void" || invoice.status === "draft") continue
    events.push({ date: invoice.issueDate, kind: "invoice", reference: invoice.number, amount: Number(invoice.total) })
  }
  for (const payment of payments) {
    if (payment.customerId !== customerId || payment.voidedAt) continue
    events.push({ date: payment.date, kind: "payment", reference: payment.number, amount: -Number(payment.amount) })
  }
  for (const memo of memos) {
    if (memo.customerId !== customerId) continue
    events.push({ date: memo.date, kind: "credit", reference: memo.number, amount: -Number(memo.amount) })
  }
  events.sort((a, b) => (a.date === b.date ? a.reference.localeCompare(b.reference) : a.date.localeCompare(b.date)))
  let balance = 0
  let opening = 0
  const rows: StatementRow[] = []
  for (const event of events) {
    balance += event.amount
    if (event.date < options.from) {
      opening = balance
      continue
    }
    if (event.date > options.to) continue
    rows.push({ ...event, balance })
  }
  return { customerId, customerName: customer.name, from: options.from, to: options.to, opening, closing: balance, rows }
}

/** Which invoices on this company are open right now, for a payment form. */
export async function openInvoices(principal: Principal, companyId: string, customerId?: string) {
  await assertBooksCompany(principal, companyId)
  const invoices = await listInvoices(principal, companyId, customerId ? { customerId } : {})
  return invoices
    .filter((invoice) => invoice.status === "open" || invoice.status === "partial")
    .map((invoice) => ({
      id: invoice.id,
      number: invoice.number,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      total: invoice.total,
      open: invoice.total - invoice.amountPaid - invoice.creditTotal,
    }))
}

export { periodOf, allocate, invoiceAccounts }
