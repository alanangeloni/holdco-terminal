import { and, desc, eq, inArray } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { booksAudit, booksReceipts } from "@/lib/db/books-schema"
import { assertBooksCapability, assertBooksCompany, booksError } from "@/lib/books/access"
import { newBooksId, recordAudit } from "@/lib/books/ledger"
import type { Principal } from "@/lib/ops/access"
import { badRequest } from "@/lib/ops/access"

/**
 * The receipt inbox and the books audit trail.
 *
 * A receipt is metadata plus, optionally, the bytes of the file on this machine.
 * It starts life `unmatched`, in the inbox, and is matched to a bill or an expense
 * when the operator has the document it belongs to. Nothing here posts a journal:
 * the cost is already on the books when the bill or expense is entered, and the
 * receipt is the evidence behind it. That keeps a receipt from moving a balance it
 * cannot see.
 */

export type ReceiptStatus = "unmatched" | "matched" | "ignored"

export interface ReceiptInput {
  date: string
  amount: number
  taxAmount?: number
  vendorId?: string | null
  memo?: string
  notes?: string
  file?: { name: string; bytes: number; data: string } | null
}

const RECEIPT_ROOT = ".data/books-receipts"

async function saveFile(companyId: string, name: string, base64: string) {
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

export async function addReceipt(principal: Principal, companyId: string, input: ReceiptInput) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw badRequest("A receipt needs a date.")
  if (input.amount < 0) throw badRequest("A receipt amount cannot be negative.")
  let stored = { name: "", path: "", bytes: 0 }
  if (input.file?.data) stored = await saveFile(companyId, input.file.name, input.file.data)
  const db = await getDb()
  const id = newBooksId("brc")
  await db.insert(booksReceipts).values({
    id,
    companyId,
    vendorId: input.vendorId ?? null,
    date: input.date,
    amount: input.amount,
    taxAmount: input.taxAmount ?? 0,
    memo: input.memo?.trim() ?? "",
    fileName: stored.name,
    filePath: stored.path,
    fileBytes: stored.bytes,
    status: "unmatched",
    matchedEntity: null,
    matchedId: null,
    notes: input.notes?.trim() ?? "",
  })
  await recordAudit({
    companyId,
    principal,
    action: "receipt.added",
    entity: "receipt",
    entityId: id,
    detail: `${input.memo || "Receipt"} · ${input.amount}${stored.name ? ` · ${stored.name}` : ""}`,
    after: { date: input.date, amount: input.amount },
  })
  return { id, fileName: stored.name, fileBytes: stored.bytes }
}

export async function listReceipts(principal: Principal, companyId: string, filter: { status?: ReceiptStatus[] } = {}) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksReceipts.companyId, companyId)]
  if (filter.status?.length) clauses.push(inArray(booksReceipts.status, filter.status))
  const rows = await db.select().from(booksReceipts).where(and(...clauses)).orderBy(desc(booksReceipts.date), desc(booksReceipts.createdAt))
  return rows.map((row) => ({
    id: row.id,
    vendorId: row.vendorId,
    date: row.date,
    amount: Number(row.amount),
    taxAmount: Number(row.taxAmount),
    memo: row.memo,
    fileName: row.fileName,
    filePath: row.filePath,
    fileBytes: row.fileBytes,
    status: row.status as ReceiptStatus,
    matchedEntity: row.matchedEntity,
    matchedId: row.matchedId,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    matchedAt: row.matchedAt?.toISOString() ?? null,
  }))
}

/**
 * Match a receipt to the bill or expense it documents.
 *
 * The match is a pointer, not a posting: it records which document the receipt
 * supports so the evidence trail is complete. A receipt already matched to
 * something else is refused rather than silently re-pointed.
 */
export async function matchReceipt(
  principal: Principal,
  companyId: string,
  receiptId: string,
  input: { entity: "bill" | "expense"; id: string; notes?: string },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (!["bill", "expense"].includes(input.entity)) throw badRequest("A receipt matches a bill or an expense.")
  if (!input.id) throw badRequest("Which document is this receipt for?")
  const db = await getDb()
  const [row] = await db.select().from(booksReceipts).where(and(eq(booksReceipts.id, receiptId), eq(booksReceipts.companyId, companyId)))
  if (!row) throw booksError(404, "That receipt is not in this company's inbox.", "not_found")
  if (row.status === "matched" && row.matchedId !== input.id) {
    throw booksError(409, "That receipt is already matched to another document.", "already_matched")
  }
  await db
    .update(booksReceipts)
    .set({ status: "matched", matchedEntity: input.entity, matchedId: input.id, notes: input.notes?.trim() ?? row.notes, matchedAt: new Date() })
    .where(eq(booksReceipts.id, receiptId))
  await recordAudit({
    companyId,
    principal,
    action: "receipt.matched",
    entity: "receipt",
    entityId: receiptId,
    detail: `Receipt matched to ${input.entity} ${input.id}`,
    before: { status: row.status },
    after: { status: "matched" },
  })
  return { id: receiptId, status: "matched" as const }
}

export async function ignoreReceipt(principal: Principal, companyId: string, receiptId: string, notes = "") {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  await db
    .update(booksReceipts)
    .set({ status: "ignored", notes: notes.trim() })
    .where(and(eq(booksReceipts.id, receiptId), eq(booksReceipts.companyId, companyId)))
  await recordAudit({ companyId, principal, action: "receipt.ignored", entity: "receipt", entityId: receiptId, detail: notes.trim() || "Ignored" })
  return { id: receiptId, status: "ignored" as const }
}

/* ------------------------------------------------------------------ */
/* The audit trail                                                     */
/* ------------------------------------------------------------------ */

export interface AuditRow {
  id: string
  actorName: string
  action: string
  entity: string
  entityId: string
  detail: string
  before: string
  after: string
  createdAt: string
}

/**
 * The books audit trail, newest first, with the before and after of each change.
 *
 * Every accounting mutation writes here through `recordAudit`, so the trail is a
 * complete record of who changed what and when — including the value it held
 * before and the value it holds now, which is what a reviewer actually needs.
 */
export async function auditTrail(
  principal: Principal,
  companyId: string,
  filter: { limit?: number; action?: string; entity?: string } = {},
): Promise<AuditRow[]> {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db
    .select()
    .from(booksAudit)
    .where(eq(booksAudit.companyId, companyId))
    .orderBy(desc(booksAudit.createdAt))
    .limit(Math.min(filter.limit ?? 200, 1000))
  return rows
    .filter((row) => (filter.action ? row.action.startsWith(filter.action) : true))
    .filter((row) => (filter.entity ? row.entity === filter.entity : true))
    .map((row) => ({
      id: row.id,
      actorName: row.actorName || "System",
      action: row.action,
      entity: row.entity,
      entityId: row.entityId,
      detail: row.detail,
      before: row.beforeValue,
      after: row.afterValue,
      createdAt: row.createdAt.toISOString(),
    }))
}

/** How many changes the trail holds, so a screen can say "the last N of M". */
export async function auditCount(principal: Principal, companyId: string) {
  const rows = await auditTrail(principal, companyId, { limit: 1000 })
  return rows.length
}

export { RECEIPT_ROOT }
