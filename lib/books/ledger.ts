import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksAccounts,
  booksAudit,
  booksCompanies,
  booksJournals,
  booksJournalLines,
  booksPeriodLocks,
  booksPeriods,
} from "@/lib/db/books-schema"
import { assertBooksCapability, assertBooksCompany, booksError } from "@/lib/books/access"
import type { Principal } from "@/lib/ops/access"
import { isHoldcoWide } from "@/lib/ops/access"
import { migrateBooks } from "@/lib/books/migrate"
import { periodEnd, periodOf, roundHalfUp } from "@/lib/books/money"
import { CASH_FLOW_BY_SUBTYPE, NORMAL_BALANCE, PNL_TYPES, type AccountSubtype, type AccountType, type JournalLine, type JournalSource } from "@/lib/books/types"

/** A journal line as a caller supplies it: one side filled, never both. */
export interface DraftLine {
  accountId: string
  debit?: number
  credit?: number
  memo?: string
  customerId?: string | null
  vendorId?: string | null
  itemId?: string | null
  projectId?: string | null
  classId?: string | null
  locationId?: string | null
  tagId?: string | null
  docDebit?: number | null
  docCredit?: number | null
}

export interface DraftJournal {
  companyId: string
  date: string
  memo: string
  source?: JournalSource
  sourceId?: string | null
  lines: DraftLine[]
  currency?: string
  rateE8?: number
  isIntercompany?: boolean
  counterCompanyId?: string | null
  reversesJournalId?: string | null
  recurringId?: string | null
  /** A draft is visible but never touches a balance; the default is posted. */
  status?: "draft" | "posted"
  number?: string
  /**
   * Let a posting land in a closed period.
   *
   * Used only by the year-end closing entry, which by definition happens after the
   * final period of the year is locked. The caller has already passed the
   * `books.period.close` check, so this cannot widen anyone's reach.
   */
  allowClosedPeriod?: boolean
}

export function newBooksId(prefix: string) {
  const random = globalThis.crypto?.getRandomValues
    ? [...globalThis.crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, "0")).join("")
    : Math.random().toString(16).slice(2, 18)
  return `${prefix}_${random}`
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export interface BalanceCheck {
  ok: boolean
  debit: number
  credit: number
  difference: number
  problems: string[]
}

/**
 * Every posting in Books goes through this before a row is written. It is a pure
 * function of the lines, so the same rule applies to a manual journal, an invoice,
 * a bank rule, or a depreciation run.
 */
export function checkLines(lines: DraftLine[]): BalanceCheck {
  const problems: string[] = []
  let debit = 0
  let credit = 0
  if (!lines.length) problems.push("A journal needs at least two lines.")
  lines.forEach((line, index) => {
    const dr = Math.trunc(line.debit ?? 0)
    const cr = Math.trunc(line.credit ?? 0)
    if (!Number.isFinite(dr) || !Number.isFinite(cr)) problems.push(`Line ${index + 1} is not a number.`)
    if (dr < 0 || cr < 0) problems.push(`Line ${index + 1} is negative. Use the other side instead.`)
    if (dr !== 0 && cr !== 0) problems.push(`Line ${index + 1} has both a debit and a credit.`)
    if (dr === 0 && cr === 0) problems.push(`Line ${index + 1} is empty.`)
    if (!line.accountId) problems.push(`Line ${index + 1} has no account.`)
    debit += dr
    credit += cr
  })
  if (lines.length === 1) problems.push("A journal needs at least two lines.")
  const difference = debit - credit
  if (difference !== 0) {
    problems.push(`Debits ${debit} do not equal credits ${credit} (off by ${difference}).`)
  }
  return { ok: problems.length === 0, debit, credit, difference, problems }
}

/** Throws with every problem at once, so a form can show them together. */
export function assertBalanced(lines: DraftLine[]) {
  const check = checkLines(lines)
  if (!check.ok) throw booksError(422, check.problems.join(" "), "unbalanced")
  return check
}

/* ------------------------------------------------------------------ */
/* Periods                                                             */
/* ------------------------------------------------------------------ */

export async function periodStatus(companyId: string, period: string) {
  await migrateBooks()
  const db = await getDb()
  const [row] = await db
    .select()
    .from(booksPeriods)
    .where(and(eq(booksPeriods.companyId, companyId), eq(booksPeriods.period, period)))
  return row ?? null
}

export async function isPeriodClosed(companyId: string, period: string) {
  const row = await periodStatus(companyId, period)
  return row?.status === "closed"
}

export async function listPeriods(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  return db
    .select()
    .from(booksPeriods)
    .where(eq(booksPeriods.companyId, companyId))
    .orderBy(desc(booksPeriods.period))
}

/** A ledger with no period row yet is open; closing writes the row that locks it. */
export async function ensurePeriodRow(companyId: string, period: string) {
  const db = await getDb()
  const [row] = await db
    .select()
    .from(booksPeriods)
    .where(and(eq(booksPeriods.companyId, companyId), eq(booksPeriods.period, period)))
  if (row) return row
  const inserted = {
    id: newBooksId("bp"),
    companyId,
    period,
    status: "open" as const,
    closedAt: null,
    closedByActorId: null,
    closedByName: "",
    note: "",
  }
  await db.insert(booksPeriods).values(inserted)
  return inserted
}

function periodLockedMessage(period: string) {
  return `The books are closed for ${period}. Reopen the period before changing it.`
}

export async function assertPeriodOpen(companyId: string, period: string) {
  if (await isPeriodClosed(companyId, period)) throw booksError(409, periodLockedMessage(period), "period_closed")
}

/* ------------------------------------------------------------------ */
/* The closing date                                                    */
/* ------------------------------------------------------------------ */

export interface ClosingDate {
  companyId: string
  closingDate: string
  note: string
  lockedAt: string
  lockedByName: string
  /** True when a HoldCo owner explicitly unlocked the books; the date stays for the record. */
  unlocked: boolean
  unlockedAt: string | null
  unlockedByName: string
  unlockReason: string
}

/**
 * The closing date is a second, coarser lock than the period close.
 *
 * A period close locks one month; a closing date locks everything on or before one
 * day. It is the "nothing before this may change" control an accountant sets after
 * a review, and it is deliberately enforced on every write rather than only on a
 * journal: a bill, an invoice, a split, a payroll run, and a void are all dated, and
 * any of them dated on or before the closing date is refused.
 */
export async function closingDateFor(companyId: string): Promise<ClosingDate | null> {
  await migrateBooks()
  const db = await getDb()
  const [row] = await db.select().from(booksPeriodLocks).where(eq(booksPeriodLocks.companyId, companyId))
  if (!row) return null
  return {
    companyId: row.companyId,
    closingDate: row.closingDate,
    note: row.note,
    lockedAt: row.lockedAt.toISOString(),
    lockedByName: row.lockedByName,
    unlocked: row.unlockedAt !== null,
    unlockedAt: row.unlockedAt?.toISOString() ?? null,
    unlockedByName: row.unlockedByName,
    unlockReason: row.unlockReason,
  }
}

/** The date a write may not fall on or before, or `null` when the books are unlocked. */
export async function lockedThrough(companyId: string): Promise<string | null> {
  const lock = await closingDateFor(companyId)
  if (!lock || lock.unlocked) return null
  return lock.closingDate
}

/**
 * Refuse a write dated on or before the closing date.
 *
 * It is checked on the *date of the entry*, not the date it is being entered, so a
 * back-dated bill is refused exactly like a back-dated journal. Unlocking is a
 * HoldCo-owner act and is recorded with its reason, which is what makes the wall
 * something a reviewer can audit rather than a switch anyone can flip.
 */
export async function assertAfterClosingDate(companyId: string, date: string, what = "A dated entry") {
  const through = await lockedThrough(companyId)
  if (through && date <= through) {
    throw booksError(
      409,
      `${what} dated ${date} falls on or before the closing date of ${through}. A HoldCo owner can unlock the books on the Setup screen.`,
      "period_locked",
    )
  }
}

export async function setClosingDate(
  principal: Principal,
  companyId: string,
  input: { closingDate: string; note?: string },
) {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.period.close")
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.closingDate)) throw booksError(400, "A closing date is a day, like 2026-08-31.", "bad_date")
  const db = await getDb()
  const [existing] = await db.select().from(booksPeriodLocks).where(eq(booksPeriodLocks.companyId, companyId))
  const stamp = new Date()
  if (existing) {
    await db
      .update(booksPeriodLocks)
      .set({
        closingDate: input.closingDate,
        note: input.note?.trim() ?? "",
        lockedAt: stamp,
        lockedByActorId: principal.actorId,
        lockedByName: principal.name,
        unlockedAt: null,
        unlockedByName: "",
        unlockReason: "",
      })
      .where(eq(booksPeriodLocks.companyId, companyId))
  } else {
    await db.insert(booksPeriodLocks).values({
      companyId,
      closingDate: input.closingDate,
      note: input.note?.trim() ?? "",
      lockedAt: stamp,
      lockedByActorId: principal.actorId,
      lockedByName: principal.name,
    })
  }
  await recordAudit({
    companyId,
    principal,
    action: "closing_date.set",
    entity: "closing_date",
    entityId: companyId,
    detail: `Books locked through ${input.closingDate}. ${input.note?.trim() ?? ""}`.trim(),
    before: existing ? { closingDate: existing.closingDate } : undefined,
    after: { closingDate: input.closingDate },
  })
  return closingDateFor(companyId)
}

/**
 * Unlock the books for a HoldCo owner, keeping the closing date on the record.
 *
 * Only an owner or admin may unlock: the books role that sets a closing date is the
 * accountant, but lifting it is the owner's call. The date is not deleted, so the
 * trail still says what was locked and who opened it again.
 */
export async function unlockClosingDate(principal: Principal, companyId: string, reason: string) {
  await migrateBooks()
  await assertBooksCompany(principal, companyId)
  if (!isHoldcoWide(principal)) throw booksError(403, "Only a HoldCo owner or admin can unlock the books.", "forbidden")
  const db = await getDb()
  const [existing] = await db.select().from(booksPeriodLocks).where(eq(booksPeriodLocks.companyId, companyId))
  if (!existing) throw booksError(409, "These books have no closing date to unlock.", "not_locked")
  if (existing.unlockedAt) return closingDateFor(companyId)
  await db
    .update(booksPeriodLocks)
    .set({ unlockedAt: new Date(), unlockedByName: principal.name, unlockReason: reason.trim() })
    .where(eq(booksPeriodLocks.companyId, companyId))
  await recordAudit({
    companyId,
    principal,
    action: "closing_date.unlocked",
    entity: "closing_date",
    entityId: companyId,
    detail: `Unlocked through ${existing.closingDate}: ${reason.trim() || "no reason given"}`,
    before: { closingDate: existing.closingDate },
  })
  return closingDateFor(companyId)
}

/* ------------------------------------------------------------------ */
/* Audit                                                               */
/* ------------------------------------------------------------------ */

export async function recordAudit(input: {
  companyId: string
  principal: Principal | null
  actorName?: string
  action: string
  entity: string
  entityId: string
  detail: string
  /** The record before the change, when the caller has it. */
  before?: unknown
  /** The record after the change, when the caller has it. */
  after?: unknown
}) {
  const db = await getDb()
  await db.insert(booksAudit).values({
    id: newBooksId("ba"),
    companyId: input.companyId,
    actorId: input.principal?.actorId ?? null,
    actorName: input.actorName ?? input.principal?.name ?? "System",
    action: input.action,
    entity: input.entity,
    entityId: input.entityId,
    detail: input.detail,
    beforeValue: summarise(input.before),
    afterValue: summarise(input.after),
  })
}

/**
 * A before/after snapshot, kept small enough for a trail row.
 *
 * The audit table stores text, and a whole document would bloat it. Only the
 * fields an accountant would want to see on a change are kept, and only when
 * they differ — so the trail names what moved rather than dumping the row.
 */
const AUDIT_FIELDS = [
  "number", "date", "issueDate", "dueDate", "amount", "total", "status", "memo", "name",
  "debit", "credit", "accountId", "vendorId", "customerId", "classId", "taxTotal", "amountPaid",
  "closingDate", "gross", "net", "reason", "period",
]

function summarise(value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value !== "object") return String(value).slice(0, 400)
  const source = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const field of AUDIT_FIELDS) {
    const inner = source[field]
    if (inner === undefined || inner === null) continue
    if (typeof inner === "object") continue
    out[field] = inner
  }
  if (!Object.keys(out).length) return ""
  return JSON.stringify(out).slice(0, 1200)
}

/* ------------------------------------------------------------------ */
/* Numbering                                                           */
/* ------------------------------------------------------------------ */

export async function nextNumber(companyId: string, kind: "journal" | "invoice" | "estimate" | "payment" | "credit" | "bill" | "bill_payment" | "po" | "vendor_credit") {
  const db = await getDb()
  const prefix: Record<typeof kind, string> = {
    journal: "JE",
    invoice: "INV",
    estimate: "EST",
    payment: "PMT",
    credit: "CM",
    bill: "BILL",
    bill_payment: "BP",
    po: "PO",
    vendor_credit: "VC",
  }
  const table = {
    journal: "bk_journals",
    invoice: "bk_invoices",
    estimate: "bk_estimates",
    payment: "bk_payments",
    credit: "bk_credit_memos",
    bill: "bk_bills",
    bill_payment: "bk_bill_payments",
    po: "bk_purchase_orders",
    vendor_credit: "bk_vendor_credits",
  }[kind]
  const rows = await db.execute<{ n: string | number }>(
    sql.raw(`select count(*)::int as n from ${table} where company_id = '${companyId.replace(/'/g, "''")}'`),
  )
  const records = (rows as unknown as { rows?: { n: number }[] }).rows ?? (rows as unknown as { n: number }[])
  const count = Array.isArray(records) ? Number(records[0]?.n ?? 0) : 0
  return `${prefix[kind]}-${String(count + 1).padStart(4, "0")}`
}

/* ------------------------------------------------------------------ */
/* Posting                                                             */
/* ------------------------------------------------------------------ */

export interface PostedJournal {
  id: string
  number: string
  companyId: string
  date: string
  period: string
  status: string
}

/**
 * Write a journal. The order matters: validate, check the period, insert the
 * header, insert the lines, then write the audit row. The header is the commit
 * point, so a caller that fails while building lines leaves nothing half-posted.
 */
export async function postJournal(principal: Principal, draft: DraftJournal): Promise<PostedJournal> {
  await migrateBooks()
  await assertBooksCapability(principal, draft.companyId, "books.journal.post")
  const date = draft.date
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw booksError(400, "A journal needs a date in YYYY-MM-DD form.", "bad_date")
  const period = periodOf(date)
  const status = draft.status === "draft" ? "draft" : "posted"
  if (status === "posted" && !draft.allowClosedPeriod) {
    await assertPeriodOpen(draft.companyId, period)
    await assertAfterClosingDate(draft.companyId, date, "A journal")
  }
  assertBalanced(draft.lines)
  await assertAccountsBelong(draft.companyId, draft.lines.map((line) => line.accountId))

  const db = await getDb()
  const id = newBooksId("bj")
  const number = draft.number ?? (await nextNumber(draft.companyId, "journal"))
  const stamp = new Date()
  await db.insert(booksJournals).values({
    id,
    companyId: draft.companyId,
    number,
    date,
    period,
    memo: draft.memo ?? "",
    source: draft.source ?? "manual",
    sourceId: draft.sourceId ?? null,
    status,
    isIntercompany: Boolean(draft.isIntercompany),
    counterCompanyId: draft.counterCompanyId ?? null,
    reversesJournalId: draft.reversesJournalId ?? null,
    reversedByJournalId: null,
    recurringId: draft.recurringId ?? null,
    currency: draft.currency ?? "USD",
    rateE8: draft.rateE8 ?? 100_000_000,
    createdByActorId: principal.actorId,
    createdByName: principal.name,
    createdAt: stamp,
    postedAt: status === "posted" ? stamp : null,
    voidedAt: null,
    voidReason: "",
  })
  let order = 0
  for (const line of draft.lines) {
    await db.insert(booksJournalLines).values({
      id: newBooksId("bl"),
      journalId: id,
      companyId: draft.companyId,
      accountId: line.accountId,
      debit: Math.trunc(line.debit ?? 0),
      credit: Math.trunc(line.credit ?? 0),
      memo: line.memo ?? "",
      customerId: line.customerId ?? null,
      vendorId: line.vendorId ?? null,
      itemId: line.itemId ?? null,
      projectId: line.projectId ?? null,
      classId: line.classId ?? null,
      locationId: line.locationId ?? null,
      tagId: line.tagId ?? null,
      docDebit: line.docDebit ?? null,
      docCredit: line.docCredit ?? null,
      sortOrder: order,
    })
    order += 1
  }
  if (draft.reversesJournalId) {
    await db.update(booksJournals).set({ reversedByJournalId: id }).where(eq(booksJournals.id, draft.reversesJournalId))
  }
  await recordAudit({
    companyId: draft.companyId,
    principal,
    action: status === "posted" ? "journal.posted" : "journal.drafted",
    entity: "journal",
    entityId: id,
    detail: `${number} · ${draft.memo || "no memo"} · ${draft.lines.length} lines · ${date}`,
  })
  return { id, number, companyId: draft.companyId, date, period, status }
}

async function assertAccountsBelong(companyId: string, accountIds: string[]) {
  const unique = [...new Set(accountIds.filter(Boolean))]
  if (!unique.length) throw booksError(422, "A journal needs at least one account.", "no_account")
  const db = await getDb()
  const rows = await db
    .select({ id: booksAccounts.id })
    .from(booksAccounts)
    .where(and(eq(booksAccounts.companyId, companyId), inArray(booksAccounts.id, unique)))
  const found = new Set(rows.map((row) => row.id))
  const missing = unique.filter((id) => !found.has(id))
  if (missing.length) throw booksError(422, "An account on this entry is not on this company's chart.", "wrong_account")
}

/* ------------------------------------------------------------------ */
/* Void and reverse                                                    */
/* ------------------------------------------------------------------ */

/**
 * Void, never delete. The row and its lines stay in the ledger for the trail, the
 * status moves to `voided`, and every balance in `lib/books/query.ts` reads posted
 * rows only — so the effect of the entry comes out of the books exactly.
 */
export async function voidJournal(principal: Principal, companyId: string, journalId: string, reason: string) {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.void")
  const db = await getDb()
  const [row] = await db.select().from(booksJournals).where(eq(booksJournals.id, journalId))
  if (!row || row.companyId !== companyId) throw booksError(404, "That journal is not on these books.", "not_found")
  if (row.status === "voided") throw booksError(409, "That journal is already void.", "already_void")
  await assertPeriodOpen(companyId, row.period)
  await assertAfterClosingDate(companyId, row.date, "A void of an entry")
  await db.update(booksJournals).set({ status: "voided", voidedAt: new Date(), voidReason: reason.trim() }).where(eq(booksJournals.id, journalId))
  await recordAudit({
    companyId,
    principal,
    action: "journal.voided",
    entity: "journal",
    entityId: journalId,
    detail: `${row.number} voided: ${reason.trim() || "no reason given"}`,
  })
  return { id: journalId, status: "voided" as const }
}

/**
 * A reversing entry is a new posted journal that mirrors another one, dated in a
 * period the caller chooses. It is what an accrual reversal is: both entries stay
 * visible, and together they net to zero.
 */
export async function reverseJournal(
  principal: Principal,
  companyId: string,
  journalId: string,
  options: { date?: string; memo?: string } = {},
) {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.journal.post")
  const db = await getDb()
  const [row] = await db.select().from(booksJournals).where(eq(booksJournals.id, journalId))
  if (!row || row.companyId !== companyId) throw booksError(404, "That journal is not on these books.", "not_found")
  if (row.status !== "posted") throw booksError(409, "Only a posted journal can be reversed.", "not_posted")
  const lines = await db.select().from(booksJournalLines).where(eq(booksJournalLines.journalId, journalId)).orderBy(asc(booksJournalLines.sortOrder))
  const mirrored: DraftLine[] = lines.map((line) => ({
    accountId: line.accountId,
    debit: line.credit,
    credit: line.debit,
    memo: line.memo,
    customerId: line.customerId,
    vendorId: line.vendorId,
    itemId: line.itemId,
    projectId: line.projectId,
    classId: line.classId,
    locationId: line.locationId,
    tagId: line.tagId,
    docDebit: line.docCredit,
    docCredit: line.docDebit,
  }))
  const date = options.date ?? row.date
  const posted = await postJournal(principal, {
    companyId,
    date,
    memo: options.memo ?? `Reversal of ${row.number}${row.memo ? `: ${row.memo}` : ""}`,
    source: "reversing",
    sourceId: journalId,
    lines: mirrored,
    currency: row.currency,
    rateE8: row.rateE8,
    reversesJournalId: journalId,
  })
  await recordAudit({
    companyId,
    principal,
    action: "journal.reversed",
    entity: "journal",
    entityId: posted.id,
    detail: `${posted.number} reverses ${row.number}`,
  })
  return posted
}

/* ------------------------------------------------------------------ */
/* Year-end close                                                      */
/* ------------------------------------------------------------------ */

export interface ClosingEntryResult {
  journalId: string
  number: string
  date: string
  fiscalYear: number
  revenue: number
  expense: number
  netIncome: number
  /** True when the profit went to retained earnings, false when it added to a loss. */
  toRetained: boolean
}

/**
 * The closing entry: roll a fiscal year's profit into retained earnings.
 *
 * It zeroes every revenue and expense account for the year and puts the difference
 * on retained earnings, so at the year end the P&L accounts genuinely are empty and
 * the accumulated result genuinely sits in equity. That is the difference between a
 * ledger that reports a profit and one that has closed a year.
 *
 * The entry itself is a reclassification *inside* equity and the income statement,
 * not activity: `lib/books/query.ts` excludes `source: "closing"` from a P&L, so a
 * closed year still reports its revenue and cost, while every balance and the trial
 * balance include it and therefore tie.
 *
 * It is idempotent per year — a second call finds the existing entry and returns it
 * rather than closing the same year twice.
 */
export async function closeFiscalYear(principal: Principal, companyId: string, fiscalYear: number): Promise<ClosingEntryResult> {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.period.close")
  const company = await companyRow(companyId)
  const endPeriod = fiscalYearEndPeriod(fiscalYear, company.fiscalYearEnd)
  const endDate = periodEnd(endPeriod)
  const start = fiscalYearStart(endPeriod)

  const db = await getDb()
  // Already closed: hand back the entry rather than posting a second one.
  const existing = await db.select().from(booksJournals).where(and(eq(booksJournals.companyId, companyId), eq(booksJournals.source, "closing")))
  const forYear = existing.find((row) => row.period === endPeriod && row.status !== "voided")
  if (forYear) {
    const replayed = await closingTotals(companyId, start, endDate)
    return {
      journalId: forYear.id,
      number: forYear.number,
      date: forYear.date,
      fiscalYear,
      revenue: replayed.revenue,
      expense: replayed.expense,
      netIncome: replayed.netIncome,
      toRetained: replayed.netIncome >= 0,
    }
  }

  const accounts = await db.select().from(booksAccounts).where(eq(booksAccounts.companyId, companyId))
  const pnlAccounts = accounts.filter((account) => PNL_TYPES.includes(account.type as AccountType))
  if (!pnlAccounts.length) throw booksError(422, "These books have no revenue or expense accounts to close.", "no_pnl")

  // Balances for the year, from posted journals only, excluding any prior closing.
  const raw = await db.execute<{ account_id: string; net: string | number }>(
    `select l.account_id, sum(l.debit - l.credit) as net
       from bk_journal_lines l join bk_journals j on j.id = l.journal_id
      where j.company_id = '${companyId.replace(/'/g, "''")}' and j.status = 'posted'
        and j.source <> 'closing'
        and j.date >= '${start}' and j.date <= '${endDate}'
      group by l.account_id`,
  )
  const rows = ((raw as unknown as { rows?: { account_id: string; net: string | number }[] }).rows ??
    (raw as unknown as { account_id: string; net: string | number }[])) as unknown as { account_id: string; net: string | number }[]
  const byAccount = new Map<string, number>()
  for (const row of Array.isArray(rows) ? rows : []) byAccount.set(row.account_id, Number(row.net))

  const retained = accounts.find((account) => account.subtype === "retained") ?? accounts.find((account) => account.code === "3100")
  if (!retained) throw booksError(422, "These books have no retained earnings account. Add code 3100 first.", "no_retained")

  const lines: DraftLine[] = []
  let revenue = 0
  let expense = 0
  for (const account of pnlAccounts) {
    const net = byAccount.get(account.id) ?? 0
    if (net === 0) continue
    // Revenue carries a credit balance, so closing it means debiting it; an expense
    // carries a debit balance, so closing it means crediting it.
    if (net < 0) {
      lines.push({ accountId: account.id, debit: -net, memo: `Close ${account.code}` })
      revenue += -net
    } else {
      lines.push({ accountId: account.id, credit: net, memo: `Close ${account.code}` })
      expense += net
    }
  }
  if (!lines.length) throw booksError(422, `${fiscalYear} has nothing in the profit and loss accounts to close.`, "nothing_to_close")

  const netIncome = revenue - expense
  if (netIncome > 0) lines.push({ accountId: retained.id, credit: netIncome, memo: `Retained earnings ${fiscalYear}` })
  else if (netIncome < 0) lines.push({ accountId: retained.id, debit: -netIncome, memo: `Retained earnings ${fiscalYear}` })

  const posted = await postJournal(principal, {
    companyId,
    date: endDate,
    memo: `Year-end close ${fiscalYear} · profit to retained earnings`,
    source: "closing",
    lines,
    // A year end is normally closed *after* its final month is locked, so this one
    // entry is allowed through. The capability was already checked above.
    allowClosedPeriod: true,
  })
  await recordAudit({
    companyId,
    principal,
    action: "year.closed",
    entity: "period",
    entityId: endPeriod,
    detail: `Closed ${fiscalYear}: revenue ${revenue}, expense ${expense}, net ${netIncome} to retained earnings.`,
  })
  return { journalId: posted.id, number: posted.number, date: endDate, fiscalYear, revenue, expense, netIncome, toRetained: netIncome >= 0 }
}

/** Revenue, expense and profit for a window, excluding any closing entry. */
async function closingTotals(companyId: string, from: string, to: string) {
  const db = await getDb()
  const raw = await db.execute<{ type: string; net: string | number }>(
    `select a.type, sum(l.debit - l.credit) as net
       from bk_journal_lines l
       join bk_journals j on j.id = l.journal_id
       join bk_accounts a on a.id = l.account_id
      where j.company_id = '${companyId.replace(/'/g, "''")}' and j.status = 'posted'
        and j.source <> 'closing'
        and j.date >= '${from}' and j.date <= '${to}'
        and a.type in ('revenue', 'other_income', 'cogs', 'expense')
      group by a.type`,
  )
  const rows = ((raw as unknown as { rows?: { type: string; net: string | number }[] }).rows ??
    (raw as unknown as { type: string; net: string | number }[])) as unknown as { type: string; net: string | number }[]
  let revenue = 0
  let expense = 0
  for (const row of Array.isArray(rows) ? rows : []) {
    const net = Number(row.net)
    if (row.type === "revenue" || row.type === "other_income") revenue += -net
    else expense += net
  }
  return { revenue, expense, netIncome: revenue - expense }
}

async function companyRow(companyId: string) {
  const db = await getDb()
  const [row] = await db.select().from(booksCompanies).where(eq(booksCompanies.id, companyId))
  if (!row) throw booksError(404, "That company is not on the books.", "not_found")
  return row
}

/** The period a fiscal year ends in, from an MM-DD year end. */
export function fiscalYearEndPeriod(fiscalYear: number, fiscalYearEnd: string): string {
  const [month] = fiscalYearEnd.split("-")
  return `${fiscalYear}-${String(Number(month) || 12).padStart(2, "0")}`
}

/** The first day of the fiscal year that ends in `endPeriod`. */
export function fiscalYearStart(endPeriod: string): string {
  const [year, month] = endPeriod.split("-").map(Number)
  const startMonth = month === 12 ? 1 : month + 1
  const startYear = month === 12 ? year : year - 1
  return `${startYear}-${String(startMonth).padStart(2, "0")}-01`
}

/* ------------------------------------------------------------------ */
/* Close and reopen                                                    */
/* ------------------------------------------------------------------ */

export async function closePeriod(principal: Principal, companyId: string, period: string, note = "") {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.period.close")
  const db = await getDb()
  const existing = await periodStatus(companyId, period)
  if (existing?.status === "closed") return existing
  const stamp = new Date()
  if (existing) {
    await db
      .update(booksPeriods)
      .set({ status: "closed", closedAt: stamp, closedByActorId: principal.actorId, closedByName: principal.name, note: note.trim() })
      .where(eq(booksPeriods.id, existing.id))
  } else {
    await db.insert(booksPeriods).values({
      id: newBooksId("bp"),
      companyId,
      period,
      status: "closed",
      closedAt: stamp,
      closedByActorId: principal.actorId,
      closedByName: principal.name,
      note: note.trim(),
    })
  }
  await recordAudit({ companyId, principal, action: "period.closed", entity: "period", entityId: period, detail: `Closed ${period}. ${note.trim()}`.trim() })
  return periodStatus(companyId, period)
}

export async function reopenPeriod(principal: Principal, companyId: string, period: string, note = "") {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.period.close")
  const existing = await periodStatus(companyId, period)
  if (!existing || existing.status !== "closed") throw booksError(409, `${period} is not closed.`, "not_closed")
  const db = await getDb()
  await db
    .update(booksPeriods)
    .set({ status: "open", closedAt: null, closedByActorId: null, closedByName: "", note: note.trim() })
    .where(eq(booksPeriods.id, existing.id))
  await recordAudit({ companyId, principal, action: "period.reopened", entity: "period", entityId: period, detail: `Reopened ${period}. ${note.trim()}`.trim() })
  return periodStatus(companyId, period)
}

/** The first period still open before `period`, which is where a reversal should land. */
export async function openPeriodForReversal(companyId: string, period: string) {
  const db = await getDb()
  const rows = await db.select().from(booksPeriods).where(eq(booksPeriods.companyId, companyId))
  const closed = new Set(rows.filter((row) => row.status === "closed").map((row) => row.period))
  const { shiftPeriod } = await import("@/lib/books/money")
  let cursor = period
  let guard = 0
  while (closed.has(cursor) && guard < 120) {
    cursor = shiftPeriod(cursor, 1)
    guard += 1
  }
  return cursor
}

/* ------------------------------------------------------------------ */
/* Reading journals                                                    */
/* ------------------------------------------------------------------ */

export async function getJournal(principal: Principal, companyId: string, journalId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [row] = await db.select().from(booksJournals).where(and(eq(booksJournals.id, journalId), eq(booksJournals.companyId, companyId)))
  if (!row) throw booksError(404, "That journal is not on these books.", "not_found")
  const lines = await db.select().from(booksJournalLines).where(eq(booksJournalLines.journalId, journalId)).orderBy(asc(booksJournalLines.sortOrder))
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    postedAt: row.postedAt?.toISOString() ?? null,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    lines: lines.map(toLine),
  }
}

export function toLine(row: typeof booksJournalLines.$inferSelect): JournalLine {
  return {
    id: row.id,
    journalId: row.journalId,
    companyId: row.companyId,
    accountId: row.accountId,
    debit: Number(row.debit),
    credit: Number(row.credit),
    memo: row.memo,
    customerId: row.customerId,
    vendorId: row.vendorId,
    itemId: row.itemId,
    projectId: row.projectId,
    classId: row.classId,
    locationId: row.locationId,
    tagId: row.tagId,
    // A line carries the document-currency figure only when the document is not in base currency.
    docDebit: row.docDebit === null ? null : Number(row.docDebit),
    docCredit: row.docCredit === null ? null : Number(row.docCredit),
  }
}

export interface JournalFilter {
  from?: string
  to?: string
  status?: ("draft" | "posted" | "voided")[]
  accountId?: string
  source?: JournalSource[]
  limit?: number
}

export async function listJournals(principal: Principal, companyId: string, filter: JournalFilter = {}) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksJournals.companyId, companyId)]
  if (filter.from) clauses.push(sql`${booksJournals.date} >= ${filter.from}`)
  if (filter.to) clauses.push(sql`${booksJournals.date} <= ${filter.to}`)
  if (filter.status?.length) clauses.push(inArray(booksJournals.status, filter.status))
  if (filter.source?.length) clauses.push(inArray(booksJournals.source, filter.source))
  const rows = await db
    .select()
    .from(booksJournals)
    .where(and(...clauses))
    .orderBy(desc(booksJournals.date), desc(booksJournals.number))
    .limit(filter.limit ?? 300)
  const ids = rows.map((row) => row.id)
  const lines = ids.length
    ? await db.select().from(booksJournalLines).where(inArray(booksJournalLines.journalId, ids)).orderBy(asc(booksJournalLines.sortOrder))
    : []
  const byJournal = new Map<string, JournalLine[]>()
  for (const line of lines) {
    const list = byJournal.get(line.journalId) ?? []
    list.push(toLine(line))
    byJournal.set(line.journalId, list)
  }
  return rows
    .map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      postedAt: row.postedAt?.toISOString() ?? null,
      voidedAt: row.voidedAt?.toISOString() ?? null,
      lines: byJournal.get(row.id) ?? [],
    }))
    .filter((journal) => (filter.accountId ? journal.lines.some((line) => line.accountId === filter.accountId) : true))
}

/* ------------------------------------------------------------------ */
/* Account helpers                                                     */
/* ------------------------------------------------------------------ */

export async function listAccounts(principal: Principal, companyId: string, options: { includeInactive?: boolean } = {}) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksAccounts).where(eq(booksAccounts.companyId, companyId)).orderBy(asc(booksAccounts.code))
  return options.includeInactive ? rows : rows.filter((row) => row.isActive)
}

export async function accountMap(companyId: string) {
  const db = await getDb()
  const rows = await db.select().from(booksAccounts).where(eq(booksAccounts.companyId, companyId))
  const map = new Map<string, typeof booksAccounts.$inferSelect>()
  for (const row of rows) map.set(row.id, row)
  return map
}

export function findAccountByCode(accounts: { id: string; code: string }[], code: string) {
  return accounts.find((account) => account.code === code)
}

export function requiresSubtype(accounts: { id: string; subtype: string }[], accountId: string, subtype: AccountSubtype) {
  return accounts.some((account) => account.id === accountId && account.subtype === subtype)
}

/**
 * The signed effect of a debit and a credit on an account, in the direction the
 * account normally grows. A debit on an asset is positive; a debit on a liability
 * is negative.
 */
export function signedDelta(type: AccountType, debit: number, credit: number) {
  const sign = NORMAL_BALANCE[type] === "debit" ? 1 : -1
  return sign * (debit - credit)
}

export function cashFlowCategory(subtype: string) {
  return CASH_FLOW_BY_SUBTYPE[subtype as AccountSubtype] ?? "none"
}

/** Round a computed split so the parts always add back to the whole. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((acc, value) => acc + value, 0)
  if (!sum) return weights.map(() => 0)
  const out = weights.map((weight) => roundHalfUp((total * weight) / sum))
  const drift = total - out.reduce((acc, value) => acc + value, 0)
  if (out.length) out[0] += drift
  return out
}

/** The balance of one account from a set of lines, in normal-balance direction. */
export function accountBalance(type: AccountType, lines: { debit: number; credit: number }[]) {
  return lines.reduce((acc, line) => acc + signedDelta(type, line.debit, line.credit), 0)
}
