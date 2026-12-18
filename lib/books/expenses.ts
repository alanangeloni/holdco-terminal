import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksBillPaymentApps,
  booksBillPayments,
  booksBills,
  booksDocLines,
  booksExpenses,
  booksPurchaseOrders,
  booksVendorCreditApps,
  booksVendorCredits,
  booksVendors,
} from "@/lib/db/books-schema"
import { assertBooksCapability, assertBooksCompany, booksError } from "@/lib/books/access"
import { migrateBooks } from "@/lib/books/migrate"
import { assertAfterClosingDate, newBooksId, nextNumber, postJournal, recordAudit, voidJournal } from "@/lib/books/ledger"
import { addDays, periodOf, periodStart } from "@/lib/books/money"
import { accountsByCode, rateFor } from "@/lib/books/repo"
import type { Principal } from "@/lib/ops/access"
import { badRequest } from "@/lib/ops/access"
import type { Bill, BillWithLines, Vendor } from "@/lib/books/types"
import { priceLines, toDocLine, writeDocLinesPublic, type LineInput } from "@/lib/books/sales"

/* ------------------------------------------------------------------ */
/* Vendors                                                             */
/* ------------------------------------------------------------------ */

export async function listVendors(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db.select().from(booksVendors).where(eq(booksVendors.companyId, companyId)).orderBy(asc(booksVendors.name))
}

export async function createVendor(
  principal: Principal,
  companyId: string,
  input: Partial<Omit<Vendor, "id" | "companyId" | "createdAt">> & { name: string },
): Promise<Vendor> {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("A vendor needs a name.")
  const db = await getDb()
  const id = newBooksId("bve")
  await db.insert(booksVendors).values({
    id,
    companyId,
    name,
    email: input.email?.trim() ?? "",
    phone: input.phone?.trim() ?? "",
    address: input.address?.trim() ?? "",
    termsDays: input.termsDays ?? 30,
    currency: input.currency ?? "USD",
    defaultExpenseAccountId: input.defaultExpenseAccountId ?? null,
    is1099: Boolean(input.is1099),
    taxIdLast4: (input.taxIdLast4 ?? "").slice(-4),
    notes: input.notes?.trim() ?? "",
    isActive: input.isActive ?? true,
  })
  await recordAudit({ companyId, principal, action: "vendor.created", entity: "vendor", entityId: id, detail: name })
  const [row] = await db.select().from(booksVendors).where(eq(booksVendors.id, id))
  return { ...row!, createdAt: row!.createdAt.toISOString() }
}

export async function updateVendor(principal: Principal, companyId: string, vendorId: string, patch: Partial<Vendor>) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [row] = await db.select().from(booksVendors).where(and(eq(booksVendors.id, vendorId), eq(booksVendors.companyId, companyId)))
  if (!row) throw booksError(404, "That vendor is not on these books.", "not_found")
  const next: Partial<typeof booksVendors.$inferInsert> = {}
  if (patch.name !== undefined) {
    if (!patch.name.trim()) throw badRequest("A vendor needs a name.")
    next.name = patch.name.trim()
  }
  if (patch.email !== undefined) next.email = patch.email.trim()
  if (patch.phone !== undefined) next.phone = patch.phone.trim()
  if (patch.address !== undefined) next.address = patch.address.trim()
  if (patch.termsDays !== undefined) next.termsDays = patch.termsDays
  if (patch.currency !== undefined) next.currency = patch.currency.toUpperCase()
  if (patch.defaultExpenseAccountId !== undefined) next.defaultExpenseAccountId = patch.defaultExpenseAccountId
  if (patch.is1099 !== undefined) next.is1099 = patch.is1099
  if (patch.taxIdLast4 !== undefined) next.taxIdLast4 = patch.taxIdLast4.slice(-4)
  if (patch.notes !== undefined) next.notes = patch.notes.trim()
  if (patch.isActive !== undefined) next.isActive = patch.isActive
  await db.update(booksVendors).set(next).where(eq(booksVendors.id, vendorId))
  await recordAudit({ companyId, principal, action: "vendor.updated", entity: "vendor", entityId: vendorId, detail: `${next.name ?? row.name} updated` })
  const [updated] = await db.select().from(booksVendors).where(eq(booksVendors.id, vendorId))
  return { ...updated!, createdAt: updated!.createdAt.toISOString() }
}

/* ------------------------------------------------------------------ */
/* Bills                                                               */
/* ------------------------------------------------------------------ */

export interface BillInput {
  vendorId: string
  issueDate: string
  dueDate?: string
  termsDays?: number
  currency?: string
  memo?: string
  purchaseOrderId?: string | null
  /** A bill line points at an expense account rather than a revenue account. */
  lines: (LineInput & { accountId: string })[]
  post?: boolean
}

/**
 * Enter a bill. The posting debits the expense or asset account on each line and
 * credits accounts payable for the total, with the tax the vendor charged going to
 * the sales tax account. A bill is the mirror of an invoice, deliberately: the
 * same shape means the same tests cover both.
 */
export async function createBill(principal: Principal, companyId: string, input: BillInput): Promise<BillWithLines> {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.post !== false) await assertAfterClosingDate(companyId, input.issueDate, "A bill")
  const db = await getDb()
  const [vendor] = await db.select().from(booksVendors).where(and(eq(booksVendors.id, input.vendorId), eq(booksVendors.companyId, companyId)))
  if (!vendor) throw booksError(422, "That vendor is not on these books.", "unknown_vendor")
  if (!input.lines.length) throw booksError(422, "A bill needs at least one line.", "no_lines")
  for (const line of input.lines) {
    if (!line.accountId) throw booksError(422, "Every bill line needs an expense account.", "missing_account")
  }
  const priced = await priceLines(companyId, input.lines)
  const termsDays = input.termsDays ?? vendor.termsDays
  const currency = (input.currency ?? vendor.currency ?? "USD").toUpperCase()
  const rateE8 = await rateFor(companyId, currency, input.issueDate)
  const dueDate = input.dueDate ?? addDays(input.issueDate, termsDays)
  if (dueDate < input.issueDate) throw badRequest("The due date cannot be before the issue date.")
  const accounts = await accountsByCode(companyId)
  const ap = accounts.find((account) => account.code === "2000")
  const taxAccount = accounts.find((account) => account.code === "2100")
  if (!ap) throw booksError(422, "These books have no accounts payable account. Add account 2000 first.", "missing_ap")

  const id = newBooksId("bbl")
  const number = await nextNumber(companyId, "bill")
  const post = input.post !== false
  let journalId: string | null = null
  if (post) {
    const lines: Parameters<typeof postJournal>[1]["lines"] = []
    // Group by account **and class**, so a line tagged to a department keeps that tag
    // on the journal rather than folding into another class's posting.
    const byAccount = new Map<string, { accountId: string; classId: string | null; amount: number }>()
    for (const line of priced.lines) {
      const accountId = line.accountId ?? input.lines[0].accountId
      const key = `${accountId}:${line.classId ?? ""}`
      const existing = byAccount.get(key) ?? { accountId, classId: line.classId ?? null, amount: 0 }
      existing.amount += line.amount
      byAccount.set(key, existing)
    }
    for (const entry of byAccount.values()) {
      lines.push({ accountId: entry.accountId, debit: entry.amount, memo: `Bill ${number}`, vendorId: vendor.id, classId: entry.classId, docDebit: entry.amount })
    }
    if (priced.taxTotal > 0) {
      if (!taxAccount) throw booksError(422, "These books have no tax account. Add account 2100 first.", "missing_tax")
      lines.push({ accountId: taxAccount.id, debit: priced.taxTotal, memo: `Tax on bill ${number}`, vendorId: vendor.id, docDebit: priced.taxTotal })
    }
    lines.push({ accountId: ap.id, credit: priced.total, memo: `Bill ${number}`, vendorId: vendor.id, docCredit: priced.total })
    const posted = await postJournal(principal, {
      companyId,
      date: input.issueDate,
      memo: `Bill ${number} · ${vendor.name}`,
      source: "bill",
      sourceId: id,
      lines,
      currency,
      rateE8,
    })
    journalId = posted.id
  }

  await db.insert(booksBills).values({
    id,
    companyId,
    number,
    vendorId: vendor.id,
    issueDate: input.issueDate,
    dueDate,
    termsDays,
    currency,
    rateE8,
    subtotal: priced.subtotal,
    taxTotal: priced.taxTotal,
    total: priced.total,
    amountPaid: 0,
    status: post ? "open" : "draft",
    memo: input.memo?.trim() ?? "",
    purchaseOrderId: input.purchaseOrderId ?? null,
    is1099: vendor.is1099,
    journalId,
  })
  await writeDocLinesPublic(companyId, "bill", id, priced.lines)
  if (input.purchaseOrderId) {
    await db.update(booksPurchaseOrders).set({ billId: id, status: "received" }).where(eq(booksPurchaseOrders.id, input.purchaseOrderId))
  }
  await recordAudit({ companyId, principal, action: post ? "bill.posted" : "bill.drafted", entity: "bill", entityId: id, detail: `${number} · ${vendor.name} · ${priced.total}` })
  return getBill(principal, companyId, id)
}

export async function getBill(principal: Principal, companyId: string, billId: string): Promise<BillWithLines> {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [row] = await db.select().from(booksBills).where(and(eq(booksBills.id, billId), eq(booksBills.companyId, companyId)))
  if (!row) throw booksError(404, "That bill is not on these books.", "not_found")
  const lines = await db
    .select()
    .from(booksDocLines)
    .where(and(eq(booksDocLines.docKind, "bill"), eq(booksDocLines.docId, billId)))
    .orderBy(asc(booksDocLines.sortOrder))
  return { ...toBill(row), lines: lines.map(toDocLine) }
}

function toBill(row: typeof booksBills.$inferSelect): Bill {
  return {
    id: row.id,
    companyId: row.companyId,
    number: row.number,
    vendorId: row.vendorId,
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
    status: row.status as Bill["status"],
    memo: row.memo,
    purchaseOrderId: row.purchaseOrderId,
    is1099: row.is1099,
    journalId: row.journalId,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
  }
}

export async function listBills(principal: Principal, companyId: string, filter: { vendorId?: string; status?: string[]; from?: string; to?: string } = {}) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksBills.companyId, companyId)]
  if (filter.vendorId) clauses.push(eq(booksBills.vendorId, filter.vendorId))
  if (filter.status?.length) clauses.push(inArray(booksBills.status, filter.status))
  if (filter.from) clauses.push(sql`${booksBills.issueDate} >= ${filter.from}`)
  if (filter.to) clauses.push(sql`${booksBills.issueDate} <= ${filter.to}`)
  const rows = await db.select().from(booksBills).where(and(...clauses)).orderBy(desc(booksBills.issueDate), desc(booksBills.number))
  return rows.map(toBill)
}

export async function voidBill(principal: Principal, companyId: string, billId: string, reason: string) {
  await assertBooksCapability(principal, companyId, "books.void")
  const bill = await getBill(principal, companyId, billId)
  if (bill.status === "void") throw booksError(409, "That bill is already void.", "already_void")
  if (bill.amountPaid > 0 || bill.creditTotal > 0) throw booksError(409, "A bill with payments or credits applied cannot be voided. Void them first.", "has_payments")
  if (bill.journalId) await voidJournal(principal, companyId, bill.journalId, reason || `Bill ${bill.number} voided`)
  const db = await getDb()
  await db.update(booksBills).set({ status: "void", voidedAt: new Date() }).where(eq(booksBills.id, billId))
  await recordAudit({ companyId, principal, action: "bill.voided", entity: "bill", entityId: billId, detail: `${bill.number}: ${reason || "no reason given"}` })
  return getBill(principal, companyId, billId)
}

async function refreshBillStatus(billId: string) {
  const db = await getDb()
  const [row] = await db.select().from(booksBills).where(eq(booksBills.id, billId))
  if (!row || row.status === "void" || row.status === "draft") return
  const settled = Number(row.amountPaid) + Number(row.creditTotal)
  const total = Number(row.total)
  const status = settled >= total ? "paid" : settled > 0 ? "partial" : "open"
  await db.update(booksBills).set({ status }).where(eq(booksBills.id, billId))
}

/* ------------------------------------------------------------------ */
/* Bill payments                                                       */
/* ------------------------------------------------------------------ */

/**
 * Pay one or more bills. Debit accounts payable, credit the account the money
 * left, and record the application against each bill so the A/P aging can tell
 * what is still open.
 */
export async function payBills(
  principal: Principal,
  companyId: string,
  input: { vendorId: string; date: string; paidFromAccountId?: string; method?: string; reference?: string; applications: { billId: string; amount: number }[] },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (!input.applications.length) throw badRequest("Choose at least one bill to pay.")
  await assertAfterClosingDate(companyId, input.date, "A bill payment")
  const db = await getDb()
  const [vendor] = await db.select().from(booksVendors).where(and(eq(booksVendors.id, input.vendorId), eq(booksVendors.companyId, companyId)))
  if (!vendor) throw booksError(422, "That vendor is not on these books.", "unknown_vendor")
  const accounts = await accountsByCode(companyId)
  const ap = accounts.find((account) => account.code === "2000")
  if (!ap) throw booksError(422, "These books have no accounts payable account.", "missing_ap")
  const from =
    (input.paidFromAccountId ? accounts.find((account) => account.id === input.paidFromAccountId) : undefined) ??
    accounts.find((account) => account.subtype === "cash")
  if (!from) throw booksError(422, "These books have no cash account to pay from.", "missing_cash")

  let total = 0
  for (const application of input.applications) {
    const [bill] = await db.select().from(booksBills).where(and(eq(booksBills.id, application.billId), eq(booksBills.companyId, companyId)))
    if (!bill) throw booksError(422, "One of those bills is not on these books.", "unknown_bill")
    if (bill.vendorId !== vendor.id) throw booksError(422, "That bill belongs to a different vendor.", "wrong_vendor")
    if (bill.status === "void") throw booksError(409, `${bill.number} is void and cannot be paid.`, "void_bill")
    const open = Number(bill.total) - Number(bill.amountPaid) - Number(bill.creditTotal)
    if (application.amount <= 0) throw badRequest("A bill payment needs an amount above zero.")
    if (application.amount > open) throw booksError(422, `${bill.number} only has ${open} open.`, "over_applied")
    total += application.amount
  }

  const id = newBooksId("bbp")
  const number = await nextNumber(companyId, "bill_payment")
  const posted = await postJournal(principal, {
    companyId,
    date: input.date,
    memo: `Bill payment ${number} · ${vendor.name}`,
    source: "bill_payment",
    sourceId: id,
    lines: [
      { accountId: ap.id, debit: total, memo: `Bills paid ${number}`, vendorId: vendor.id },
      { accountId: from.id, credit: total, memo: `Bill payment ${number}`, vendorId: vendor.id },
    ],
  })
  await db.insert(booksBillPayments).values({
    id,
    companyId,
    number,
    vendorId: vendor.id,
    date: input.date,
    method: input.method?.trim() || "ach",
    reference: input.reference?.trim() ?? "",
    amount: total,
    paidFromAccountId: from.id,
    journalId: posted.id,
  })
  for (const application of input.applications) {
    await db.insert(booksBillPaymentApps).values({ id: newBooksId("bbpa"), billPaymentId: id, billId: application.billId, amount: application.amount })
    await db
      .update(booksBills)
      .set({ amountPaid: sql`${booksBills.amountPaid} + ${application.amount}` })
      .where(eq(booksBills.id, application.billId))
    await refreshBillStatus(application.billId)
  }
  await recordAudit({ companyId, principal, action: "bill_payment.recorded", entity: "bill_payment", entityId: id, detail: `${number} · ${total} to ${vendor.name}` })
  return { id, number, amount: total, journalId: posted.id }
}

export async function listBillPayments(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksBillPayments).where(eq(booksBillPayments.companyId, companyId)).orderBy(desc(booksBillPayments.date))
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    vendorId: row.vendorId,
    date: row.date,
    method: row.method,
    reference: row.reference,
    amount: Number(row.amount),
    voidedAt: row.voidedAt?.toISOString() ?? null,
  }))
}

export async function voidBillPayment(principal: Principal, companyId: string, paymentId: string, reason: string) {
  await assertBooksCapability(principal, companyId, "books.void")
  const db = await getDb()
  const [row] = await db.select().from(booksBillPayments).where(and(eq(booksBillPayments.id, paymentId), eq(booksBillPayments.companyId, companyId)))
  if (!row) throw booksError(404, "That payment is not on these books.", "not_found")
  if (row.voidedAt) throw booksError(409, "That payment is already void.", "already_void")
  if (row.journalId) await voidJournal(principal, companyId, row.journalId, reason || `Bill payment ${row.number} voided`)
  const apps = await db.select().from(booksBillPaymentApps).where(eq(booksBillPaymentApps.billPaymentId, paymentId))
  for (const app of apps) {
    await db
      .update(booksBills)
      .set({ amountPaid: sql`${booksBills.amountPaid} - ${app.amount}` })
      .where(eq(booksBills.id, app.billId))
    await refreshBillStatus(app.billId)
  }
  await db.update(booksBillPayments).set({ voidedAt: new Date() }).where(eq(booksBillPayments.id, paymentId))
  await recordAudit({ companyId, principal, action: "bill_payment.voided", entity: "bill_payment", entityId: paymentId, detail: `${row.number}: ${reason || "no reason given"}` })
  return { id: paymentId, status: "void" as const }
}

export async function openBills(principal: Principal, companyId: string, vendorId?: string) {
  const bills = await listBills(principal, companyId, vendorId ? { vendorId } : {})
  return bills
    .filter((bill) => bill.status === "open" || bill.status === "partial")
    .map((bill) => ({ id: bill.id, number: bill.number, dueDate: bill.dueDate, total: bill.total, open: bill.total - bill.amountPaid - bill.creditTotal }))
}

/* ------------------------------------------------------------------ */
/* Expenses with a local receipt                                       */
/* ------------------------------------------------------------------ */

/**
 * Record a spend that never became a bill: a card swipe, a receipt in a drawer.
 *
 * The receipt is stored on disk under `.data/books-receipts`, never in the
 * database, and only the name, size, and relative path are kept. Nothing here
 * calls a hosted service.
 */
export interface ExpenseInput {
  date: string
  amount: number
  taxAmount?: number
  accountId: string
  paidFromAccountId?: string
  vendorId?: string | null
  paymentMethod?: string
  memo?: string
  customerId?: string | null
  isBillable?: boolean
  receipt?: { name: string; bytes: number; data: string } | null
}

export async function recordExpense(principal: Principal, companyId: string, input: ExpenseInput) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.amount <= 0) throw badRequest("An expense needs an amount above zero.")
  await assertAfterClosingDate(companyId, input.date, "An expense")
  const db = await getDb()
  const accounts = await accountsByCode(companyId)
  const account = accounts.find((row) => row.id === input.accountId)
  if (!account) throw booksError(422, "That expense account is not on these books.", "missing_account")
  const paidFrom =
    (input.paidFromAccountId ? accounts.find((row) => row.id === input.paidFromAccountId) : undefined) ??
    accounts.find((row) => row.subtype === "credit_card") ??
    accounts.find((row) => row.subtype === "cash")
  if (!paidFrom) throw booksError(422, "These books have no cash or card account to pay from.", "missing_cash")

  let receiptName = ""
  let receiptPath = ""
  let receiptBytes = 0
  if (input.receipt?.data) {
    const saved = await saveReceipt(companyId, input.receipt.name, input.receipt.data)
    receiptName = saved.name
    receiptPath = saved.path
    receiptBytes = saved.bytes
  }

  const id = newBooksId("bex")
  const tax = input.taxAmount ?? 0
  const lines: Parameters<typeof postJournal>[1]["lines"] = [
    { accountId: account.id, debit: input.amount, memo: input.memo?.trim() || "Expense", vendorId: input.vendorId ?? null, customerId: input.customerId ?? null },
  ]
  if (tax > 0) {
    const taxAccount = accounts.find((row) => row.code === "2100")
    if (!taxAccount) throw booksError(422, "These books have no tax account.", "missing_tax")
    lines.push({ accountId: taxAccount.id, debit: tax, memo: "Tax on expense", vendorId: input.vendorId ?? null })
  }
  lines.push({ accountId: paidFrom.id, credit: input.amount + tax, memo: `Paid from ${paidFrom.name}`, vendorId: input.vendorId ?? null })
  const posted = await postJournal(principal, {
    companyId,
    date: input.date,
    memo: input.memo?.trim() || `Expense · ${account.name}`,
    source: "expense",
    sourceId: id,
    lines,
  })
  await db.insert(booksExpenses).values({
    id,
    companyId,
    vendorId: input.vendorId ?? null,
    date: input.date,
    amount: input.amount,
    taxAmount: tax,
    accountId: account.id,
    paidFromAccountId: paidFrom.id,
    paymentMethod: input.paymentMethod?.trim() || "card",
    memo: input.memo?.trim() ?? "",
    receiptName,
    receiptPath,
    receiptBytes,
    isBillable: Boolean(input.isBillable),
    customerId: input.customerId ?? null,
    is1099: false,
    journalId: posted.id,
  })
  await recordAudit({ companyId, principal, action: "expense.recorded", entity: "expense", entityId: id, detail: `${account.name} · ${input.amount}${receiptName ? ` · receipt ${receiptName}` : ""}` })
  return { id, journalId: posted.id, receiptName, receiptBytes }
}

const RECEIPT_ROOT = ".data/books-receipts"

async function saveReceipt(companyId: string, name: string, base64: string) {
  const { mkdir, writeFile } = await import("node:fs/promises")
  const path = await import("node:path")
  const safeCompany = companyId.replace(/[^a-zA-Z0-9_-]/g, "")
  const raw = name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "receipt"
  const file = `${newBooksId("rc")}-${raw}`
  const dir = path.join(RECEIPT_ROOT, safeCompany)
  await mkdir(dir, { recursive: true })
  const buffer = Buffer.from(base64.replace(/^data:[^;]+;base64,/, ""), "base64")
  await writeFile(path.join(dir, file), buffer)
  return { name: raw, path: `${safeCompany}/${file}`, bytes: buffer.byteLength }
}

export async function listExpenses(principal: Principal, companyId: string, filter: { from?: string; to?: string; vendorId?: string } = {}) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksExpenses.companyId, companyId)]
  if (filter.from) clauses.push(sql`${booksExpenses.date} >= ${filter.from}`)
  if (filter.to) clauses.push(sql`${booksExpenses.date} <= ${filter.to}`)
  if (filter.vendorId) clauses.push(eq(booksExpenses.vendorId, filter.vendorId))
  const rows = await db.select().from(booksExpenses).where(and(...clauses)).orderBy(desc(booksExpenses.date))
  return rows.map((row) => ({
    id: row.id,
    date: row.date,
    vendorId: row.vendorId,
    amount: Number(row.amount),
    taxAmount: Number(row.taxAmount),
    accountId: row.accountId,
    paidFromAccountId: row.paidFromAccountId,
    paymentMethod: row.paymentMethod,
    memo: row.memo,
    receiptName: row.receiptName,
    receiptPath: row.receiptPath,
    receiptBytes: row.receiptBytes,
    isBillable: row.isBillable,
    customerId: row.customerId,
    voidedAt: row.voidedAt?.toISOString() ?? null,
  }))
}

/** Read a stored receipt back for the browser. The path is checked against the root. */
export async function readReceipt(companyId: string, storedPath: string) {
  const { readFile } = await import("node:fs/promises")
  const path = await import("node:path")
  const safeCompany = companyId.replace(/[^a-zA-Z0-9_-]/g, "")
  const resolved = path.resolve(RECEIPT_ROOT, storedPath)
  const root = path.resolve(RECEIPT_ROOT, safeCompany)
  if (!resolved.startsWith(root)) throw booksError(403, "That receipt is outside these books.", "forbidden")
  const bytes = await readFile(resolved)
  return bytes
}

/* ------------------------------------------------------------------ */
/* Purchase orders                                                     */
/* ------------------------------------------------------------------ */

export async function createPurchaseOrder(
  principal: Principal,
  companyId: string,
  input: { vendorId: string; issueDate: string; expectedDate?: string; memo?: string; lines: LineInput[] },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [vendor] = await db.select().from(booksVendors).where(and(eq(booksVendors.id, input.vendorId), eq(booksVendors.companyId, companyId)))
  if (!vendor) throw booksError(422, "That vendor is not on these books.", "unknown_vendor")
  const priced = await priceLines(companyId, input.lines)
  const id = newBooksId("bpo")
  const number = await nextNumber(companyId, "po")
  await db.insert(booksPurchaseOrders).values({
    id,
    companyId,
    number,
    vendorId: vendor.id,
    issueDate: input.issueDate,
    expectedDate: input.expectedDate ?? addDays(input.issueDate, 14),
    status: "draft",
    subtotal: priced.subtotal,
    taxTotal: priced.taxTotal,
    total: priced.total,
    memo: input.memo?.trim() ?? "",
  })
  await writeDocLinesPublic(companyId, "purchase_order", id, priced.lines)
  await recordAudit({ companyId, principal, action: "purchase_order.created", entity: "purchase_order", entityId: id, detail: `${number} · ${vendor.name}` })
  return { id, number, total: priced.total, status: "draft" as const }
}

export async function listPurchaseOrders(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksPurchaseOrders).where(eq(booksPurchaseOrders.companyId, companyId)).orderBy(desc(booksPurchaseOrders.issueDate))
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    vendorId: row.vendorId,
    issueDate: row.issueDate,
    expectedDate: row.expectedDate,
    status: row.status,
    total: Number(row.total),
    billId: row.billId,
    memo: row.memo,
  }))
}

export async function setPurchaseOrderStatus(principal: Principal, companyId: string, poId: string, status: "draft" | "sent" | "received" | "closed" | "void") {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [row] = await db.select().from(booksPurchaseOrders).where(and(eq(booksPurchaseOrders.id, poId), eq(booksPurchaseOrders.companyId, companyId)))
  if (!row) throw booksError(404, "That purchase order is not on these books.", "not_found")
  await db.update(booksPurchaseOrders).set({ status }).where(eq(booksPurchaseOrders.id, poId))
  await recordAudit({ companyId, principal, action: "purchase_order.status", entity: "purchase_order", entityId: poId, detail: `${row.number} → ${status}`, before: { status: row.status }, after: { status } })
  return { id: poId, status }
}

/**
 * Turn a purchase order into a bill, carrying every line and its tax rate across.
 *
 * The bill is the document that posts; the purchase order was a promise and never
 * touched a balance. Converting marks the order `converted` and points it at the
 * bill, so the order cannot be converted twice and the trail shows where it went.
 */
export async function convertPurchaseOrderToBill(
  principal: Principal,
  companyId: string,
  poId: string,
  options: { issueDate?: string; dueDate?: string } = {},
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [order] = await db.select().from(booksPurchaseOrders).where(and(eq(booksPurchaseOrders.id, poId), eq(booksPurchaseOrders.companyId, companyId)))
  if (!order) throw booksError(404, "That purchase order is not on these books.", "not_found")
  if (order.billId) throw booksError(409, "That purchase order has already become a bill.", "already_converted")
  if (order.status === "void") throw booksError(409, "A void purchase order cannot become a bill.", "void_order")
  const lines = await db.select().from(booksDocLines).where(and(eq(booksDocLines.docKind, "purchase_order"), eq(booksDocLines.docId, poId)))
  if (!lines.length) throw booksError(422, "That purchase order has no lines to bill.", "no_lines")
  const accounts = await accountsByCode(companyId)
  const fallback = accounts.find((account) => account.code === "6800")?.id ?? accounts.find((account) => account.subtype === "expense")?.id
  const bill = await createBill(principal, companyId, {
    vendorId: order.vendorId,
    issueDate: options.issueDate ?? new Date().toISOString().slice(0, 10),
    dueDate: options.dueDate,
    memo: order.memo || `From purchase order ${order.number}`,
    purchaseOrderId: order.id,
    lines: lines.map((line) => ({
      itemId: line.itemId,
      description: line.description,
      qtyMilli: Number(line.qtyMilli),
      unitPrice: Number(line.unitPrice),
      taxRateId: line.taxRateId,
      accountId: line.accountId ?? fallback ?? "",
      classId: line.classId,
      locationId: line.locationId,
      projectId: line.projectId,
    })),
  })
  await db.update(booksPurchaseOrders).set({ status: "converted", billId: bill.id }).where(eq(booksPurchaseOrders.id, poId))
  await recordAudit({ companyId, principal, action: "purchase_order.converted", entity: "purchase_order", entityId: poId, detail: `${order.number} → ${bill.number}`, before: { status: order.status }, after: { status: "converted" } })
  return bill
}

/* ------------------------------------------------------------------ */
/* Vendor credits                                                      */
/* ------------------------------------------------------------------ */

/**
 * A vendor credit is a bill's mirror image: the vendor owes the company, not the
 * other way round.
 *
 * It debits accounts payable (reducing what is owed) and credits the expense or
 * cost account the original charge went to, so a credit for a returned order takes
 * the cost out rather than creating income. Whatever is not applied to a bill stays
 * on the vendor's account as a credit.
 */
export async function createVendorCredit(
  principal: Principal,
  companyId: string,
  input: { vendorId: string; date: string; amount: number; accountId?: string; reason?: string; bills?: { billId: string; amount: number }[] },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.amount <= 0) throw badRequest("A vendor credit needs an amount above zero.")
  await assertAfterClosingDate(companyId, input.date, "A vendor credit")
  const db = await getDb()
  const [vendor] = await db.select().from(booksVendors).where(and(eq(booksVendors.id, input.vendorId), eq(booksVendors.companyId, companyId)))
  if (!vendor) throw booksError(422, "That vendor is not on these books.", "unknown_vendor")
  const accounts = await accountsByCode(companyId)
  const ap = accounts.find((account) => account.code === "2000")
  const expense =
    (input.accountId ? accounts.find((account) => account.id === input.accountId) : undefined) ??
    (vendor.defaultExpenseAccountId ? accounts.find((account) => account.id === vendor.defaultExpenseAccountId) : undefined) ??
    accounts.find((account) => account.code === "6800") ??
    accounts.find((account) => account.subtype === "expense")
  if (!ap) throw booksError(422, "These books have no accounts payable account.", "missing_ap")
  if (!expense) throw booksError(422, "These books have no expense account to credit.", "missing_expense")

  const applications = input.bills ?? []
  let applied = 0
  for (const application of applications) {
    const [bill] = await db.select().from(booksBills).where(and(eq(booksBills.id, application.billId), eq(booksBills.companyId, companyId)))
    if (!bill) throw booksError(422, "One of those bills is not on these books.", "unknown_bill")
    if (bill.vendorId !== vendor.id) throw booksError(422, "That bill belongs to a different vendor.", "wrong_vendor")
    const open = Number(bill.total) - Number(bill.amountPaid) - Number(bill.creditTotal)
    if (application.amount <= 0) throw badRequest("A credit application needs an amount above zero.")
    if (application.amount > open) throw booksError(422, `${bill.number} only has ${open} open.`, "over_applied")
    applied += application.amount
  }
  if (applied > input.amount) throw booksError(422, "The applications add up to more than the credit.", "over_applied")

  const id = newBooksId("bvcm")
  const number = await nextNumber(companyId, "vendor_credit")
  const posted = await postJournal(principal, {
    companyId,
    date: input.date,
    memo: `Vendor credit ${number} · ${vendor.name}${input.reason ? ` · ${input.reason}` : ""}`,
    source: "vendor_credit",
    sourceId: id,
    lines: [
      { accountId: ap.id, debit: input.amount, memo: `Credit ${number}`, vendorId: vendor.id },
      { accountId: expense.id, credit: input.amount, memo: `Credit from ${vendor.name}`, vendorId: vendor.id },
    ],
  })
  await db.insert(booksVendorCredits).values({
    id,
    companyId,
    number,
    vendorId: vendor.id,
    date: input.date,
    amount: input.amount,
    applied,
    reason: input.reason?.trim() ?? "",
    journalId: posted.id,
    status: applied >= input.amount ? "paid" : "open",
  })
  for (const application of applications) {
    await db.insert(booksVendorCreditApps).values({ id: newBooksId("bvca"), creditId: id, billId: application.billId, amount: application.amount })
    await db
      .update(booksBills)
      .set({ creditTotal: sql`${booksBills.creditTotal} + ${application.amount}` })
      .where(eq(booksBills.id, application.billId))
    await refreshBillStatus(application.billId)
  }
  await recordAudit({ companyId, principal, action: "vendor_credit.created", entity: "vendor_credit", entityId: id, detail: `${number} · ${input.amount} from ${vendor.name}`, after: { amount: input.amount, date: input.date } })
  return { id, number, amount: input.amount, applied, journalId: posted.id }
}

export async function listVendorCredits(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksVendorCredits).where(eq(booksVendorCredits.companyId, companyId)).orderBy(desc(booksVendorCredits.date))
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    vendorId: row.vendorId,
    date: row.date,
    amount: Number(row.amount),
    applied: Number(row.applied),
    reason: row.reason,
    status: row.status,
    journalId: row.journalId,
  }))
}

/* ------------------------------------------------------------------ */
/* 1099 report                                                         */
/* ------------------------------------------------------------------ */

export interface Vendor1099Row {
  vendorId: string
  vendorName: string
  taxIdLast4: string
  paid: number
  billCount: number
}

/**
 * What was paid to each 1099 vendor in a calendar year: bills entered in the year
 * plus expenses flagged to that vendor. This is a working list for a preparer, not
 * a filing — Books never produces a form.
 */
export async function vendors1099(principal: Principal, companyId: string, year: number): Promise<{ rows: Vendor1099Row[]; total: number }> {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const vendors = await db.select().from(booksVendors).where(and(eq(booksVendors.companyId, companyId), eq(booksVendors.is1099, true)))
  const bills = await db.select().from(booksBills).where(eq(booksBills.companyId, companyId))
  const expenses = await db.select().from(booksExpenses).where(eq(booksExpenses.companyId, companyId))
  const rows: Vendor1099Row[] = vendors.map((vendor) => {
    const mine = bills.filter((bill) => bill.vendorId === vendor.id && bill.status !== "void" && bill.issueDate >= from && bill.issueDate <= to)
    const spent = expenses.filter((expense) => expense.vendorId === vendor.id && !expense.voidedAt && expense.date >= from && expense.date <= to)
    return {
      vendorId: vendor.id,
      vendorName: vendor.name,
      taxIdLast4: vendor.taxIdLast4,
      paid: mine.reduce((sum, bill) => sum + Number(bill.total), 0) + spent.reduce((sum, expense) => sum + Number(expense.amount), 0),
      billCount: mine.length + spent.length,
    }
  })
  const filtered = rows.filter((row) => row.paid > 0).sort((a, b) => b.paid - a.paid)
  return { rows: filtered, total: filtered.reduce((sum, row) => sum + row.paid, 0) }
}

/* ------------------------------------------------------------------ */
/* Expense export helpers                                              */
/* ------------------------------------------------------------------ */

export async function expenseSummaryByAccount(principal: Principal, companyId: string, from: string, to: string) {
  const expenses = await listExpenses(principal, companyId, { from, to })
  const accounts = await accountsByCode(companyId)
  const nameById = new Map(accounts.map((row) => [row.id, `${row.code} · ${row.name}`]))
  const byAccount = new Map<string, number>()
  for (const expense of expenses) {
    if (expense.voidedAt) continue
    byAccount.set(expense.accountId, (byAccount.get(expense.accountId) ?? 0) + expense.amount)
  }
  return [...byAccount.entries()].map(([accountId, amount]) => ({ name: nameById.get(accountId) ?? accountId, amount })).sort((a, b) => b.amount - a.amount)
}

export { periodOf, periodStart }
