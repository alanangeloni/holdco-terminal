import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksBudgetLines,
  booksBudgets,
  booksDepreciation,
  booksFixedAssets,
  booksInventoryLayers,
  booksInventoryMoves,
  booksItems,
  booksJournals,
  booksProjects,
  booksRecurring,
  booksTimeEntries,
} from "@/lib/db/books-schema"
import { assertBooksCapability, assertBooksCompany, booksError } from "@/lib/books/access"
import { assertAfterClosingDate, newBooksId, postJournal, recordAudit } from "@/lib/books/ledger"
import { addMonths, periodEnd, periodOf, shiftPeriod } from "@/lib/books/money"
import { accountsByCode } from "@/lib/books/repo"
import { createInvoice, type LineInput } from "@/lib/books/sales"
import { createBill } from "@/lib/books/expenses"
import type { Principal } from "@/lib/ops/access"
import { badRequest } from "@/lib/ops/access"
import type { RecurringFrequency, RecurringKind } from "@/lib/books/types"

/* ------------------------------------------------------------------ */
/* Recurring templates                                                 */
/* ------------------------------------------------------------------ */

export interface RecurringPayload {
  /** For an invoice or a bill: the party and the lines. */
  customerId?: string
  vendorId?: string
  lines?: (LineInput & { accountId?: string })[]
  memo?: string
  termsDays?: number
  /** For a journal: the lines to post verbatim. */
  journalLines?: { accountId: string; debit?: number; credit?: number; memo?: string }[]
}

export function advanceDate(date: string, frequency: RecurringFrequency, interval: number): string {
  const step = Math.max(1, interval)
  switch (frequency) {
    case "weekly":
      return shiftDays(date, 7 * step)
    case "monthly":
      return addMonths(date, step)
    case "quarterly":
      return addMonths(date, 3 * step)
    case "yearly":
      return addMonths(date, 12 * step)
  }
}

function shiftDays(date: string, days: number) {
  const stamp = Date.parse(`${date}T00:00:00Z`)
  return new Date(stamp + days * 86_400_000).toISOString().slice(0, 10)
}

export async function createRecurring(
  principal: Principal,
  companyId: string,
  input: { kind: RecurringKind; name: string; frequency: RecurringFrequency; nextDate: string; payload: RecurringPayload; intervalCount?: number; endDate?: string | null; autoPost?: boolean },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("A recurring template needs a name.")
  if (!["invoice", "bill", "journal"].includes(input.kind)) throw badRequest("That is not a recurring kind.")
  if (!input.nextDate) throw badRequest("A recurring template needs a next date.")
  if (input.kind === "journal" && !input.payload.journalLines?.length) throw badRequest("A recurring journal needs its lines.")
  const db = await getDb()
  const id = newBooksId("brec2")
  await db.insert(booksRecurring).values({
    id,
    companyId,
    kind: input.kind,
    name,
    frequency: input.frequency,
    intervalCount: input.intervalCount ?? 1,
    nextDate: input.nextDate,
    lastRunDate: null,
    endDate: input.endDate ?? null,
    autoPost: Boolean(input.autoPost),
    isActive: true,
    payload: JSON.stringify(input.payload),
  })
  await recordAudit({ companyId, principal, action: "recurring.created", entity: "recurring", entityId: id, detail: `${input.kind} · ${name}` })
  return listRecurring(principal, companyId)
}

export async function listRecurring(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksRecurring).where(eq(booksRecurring.companyId, companyId)).orderBy(asc(booksRecurring.nextDate))
  return rows.map((row) => ({
    ...row,
    payload: JSON.parse(row.payload) as RecurringPayload,
  }))
}

export async function setRecurringActive(principal: Principal, companyId: string, recurringId: string, active: boolean) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [row] = await db.select().from(booksRecurring).where(and(eq(booksRecurring.id, recurringId), eq(booksRecurring.companyId, companyId)))
  if (!row) throw booksError(404, "That recurring template is not on these books.", "not_found")
  await db.update(booksRecurring).set({ isActive: active }).where(eq(booksRecurring.id, recurringId))
  return { id: recurringId, isActive: active }
}

/**
 * Run a recurring template once, dated at its next date.
 *
 * The template is advanced only after the document is created, so a failure
 * leaves it exactly where it was and a retry produces one document, not two.
 */
export async function runRecurring(principal: Principal, companyId: string, recurringId: string, options: { date?: string } = {}) {
  await assertBooksCapability(principal, companyId, "books.write")
  const templates = await listRecurring(principal, companyId)
  const template = templates.find((row) => row.id === recurringId)
  if (!template) throw booksError(404, "That recurring template is not on these books.", "not_found")
  if (!template.isActive) throw booksError(409, "That recurring template is paused.", "paused")
  const payload = template.payload
  const date = options.date ?? template.nextDate
  await assertAfterClosingDate(companyId, date, "A recurring run")
  let created: { kind: string; id: string; number: string } | null = null

  if (template.kind === "invoice") {
    if (!payload.customerId || !payload.lines?.length) throw booksError(422, "This template has no customer or lines.", "incomplete")
    const invoice = await createInvoice(principal, companyId, {
      customerId: payload.customerId,
      issueDate: date,
      termsDays: payload.termsDays,
      memo: payload.memo ?? template.name,
      lines: payload.lines,
    })
    created = { kind: "invoice", id: invoice.id, number: invoice.number }
  } else if (template.kind === "bill") {
    if (!payload.vendorId || !payload.lines?.length) throw booksError(422, "This template has no vendor or lines.", "incomplete")
    const bill = await createBill(principal, companyId, {
      vendorId: payload.vendorId,
      issueDate: date,
      termsDays: payload.termsDays,
      memo: payload.memo ?? template.name,
      lines: payload.lines.map((line) => ({ ...line, accountId: line.accountId ?? "" })),
    })
    created = { kind: "bill", id: bill.id, number: bill.number }
  } else {
    const lines = payload.journalLines ?? []
    const posted = await postJournal(principal, {
      companyId,
      date,
      memo: payload.memo ?? template.name,
      source: "recurring",
      recurringId: template.id,
      lines,
    })
    created = { kind: "journal", id: posted.id, number: posted.number }
  }

  const db = await getDb()
  const nextDate = advanceDate(template.nextDate, template.frequency as RecurringFrequency, template.intervalCount)
  const ended = template.endDate ? nextDate > template.endDate : false
  await db.update(booksRecurring).set({ nextDate, lastRunDate: date, isActive: ended ? false : template.isActive }).where(eq(booksRecurring.id, recurringId))
  await recordAudit({ companyId, principal, action: "recurring.run", entity: "recurring", entityId: recurringId, detail: `${template.name} ran for ${date} as ${created.number}` })
  return { ...created, nextDate }
}

/** Every template due on or before a date. The console calls this to show what is waiting. */
export async function dueRecurring(principal: Principal, companyId: string, onDate: string) {
  const templates = await listRecurring(principal, companyId)
  return templates.filter((template) => template.isActive && template.nextDate <= onDate)
}

/* ------------------------------------------------------------------ */
/* Budgets                                                            */
/* ------------------------------------------------------------------ */

export async function saveBudget(
  principal: Principal,
  companyId: string,
  input: { period: string; name?: string; lines: { accountId: string; amount: number; note?: string }[] },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (!/^\d{4}-\d{2}$/.test(input.period)) throw badRequest("A budget period is a month, like 2026-09.")
  const db = await getDb()
  const [existing] = await db
    .select()
    .from(booksBudgets)
    .where(and(eq(booksBudgets.companyId, companyId), eq(booksBudgets.period, input.period)))
  const id = existing?.id ?? newBooksId("bbud")
  if (existing) {
    await db.update(booksBudgets).set({ name: input.name?.trim() || existing.name }).where(eq(booksBudgets.id, id))
    await db.delete(booksBudgetLines).where(eq(booksBudgetLines.budgetId, id))
  } else {
    await db.insert(booksBudgets).values({ id, companyId, name: input.name?.trim() || `Budget ${input.period}`, period: input.period })
  }
  for (const line of input.lines) {
    if (!line.accountId) continue
    await db.insert(booksBudgetLines).values({ id: newBooksId("bbl2"), budgetId: id, accountId: line.accountId, amount: line.amount, note: line.note?.trim() ?? "" })
  }
  await recordAudit({ companyId, principal, action: "budget.saved", entity: "budget", entityId: id, detail: `${input.period} · ${input.lines.length} lines` })
  return getBudget(principal, companyId, input.period)
}

export async function getBudget(principal: Principal, companyId: string, period: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [budget] = await db.select().from(booksBudgets).where(and(eq(booksBudgets.companyId, companyId), eq(booksBudgets.period, period)))
  if (!budget) return null
  const lines = await db.select().from(booksBudgetLines).where(eq(booksBudgetLines.budgetId, budget.id))
  return {
    ...budget,
    lines: lines.map((line) => ({ accountId: line.accountId, amount: Number(line.amount), note: line.note })),
  }
}

export async function listBudgets(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksBudgets).where(eq(booksBudgets.companyId, companyId)).orderBy(desc(booksBudgets.period))
  return rows
}

/* ------------------------------------------------------------------ */
/* Fixed assets and straight-line depreciation                         */
/* ------------------------------------------------------------------ */

/**
 * One month of straight-line depreciation for an asset.
 *
 * The charge is the depreciable base spread evenly over the life, with the last
 * month taking the remainder so the accumulated charge lands exactly on
 * `cost - salvage` and never overshoots it. That is what makes the NBV reach its
 * salvage value to the cent rather than to within a rounding error.
 */
export function monthlyDepreciation(cost: number, salvage: number, lifeMonths: number): { monthly: number; lastMonth: number } {
  if (lifeMonths <= 0) return { monthly: 0, lastMonth: 0 }
  const base = Math.max(0, cost - salvage)
  const monthly = Math.floor(base / lifeMonths)
  const lastMonth = base - monthly * (lifeMonths - 1)
  return { monthly, lastMonth }
}

export async function createFixedAsset(
  principal: Principal,
  companyId: string,
  input: {
    name: string
    code?: string
    acquiredOn: string
    cost: number
    salvage?: number
    lifeMonths?: number
    assetAccountId?: string
    accumAccountId?: string
    expenseAccountId?: string
    post?: boolean
  },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("An asset needs a name.")
  if (input.cost <= 0) throw badRequest("An asset needs a cost above zero.")
  const accounts = await accountsByCode(companyId)
  const assetAccount = accounts.find((account) => account.id === input.assetAccountId) ?? accounts.find((account) => account.code === "1600")
  const accumAccount = accounts.find((account) => account.id === input.accumAccountId) ?? accounts.find((account) => account.code === "1690")
  const expenseAccount = accounts.find((account) => account.id === input.expenseAccountId) ?? accounts.find((account) => account.code === "7000")
  if (!assetAccount || !accumAccount || !expenseAccount) throw booksError(422, "The chart has no fixed-asset, accumulated-depreciation, or depreciation-expense account.", "missing_account")

  const db = await getDb()
  const id = newBooksId("bfa")
  await db.insert(booksFixedAssets).values({
    id,
    companyId,
    name,
    code: input.code?.trim() ?? "",
    acquiredOn: input.acquiredOn,
    cost: input.cost,
    salvage: input.salvage ?? 0,
    lifeMonths: input.lifeMonths ?? 60,
    assetAccountId: assetAccount.id,
    accumAccountId: accumAccount.id,
    expenseAccountId: expenseAccount.id,
    disposedOn: null,
  })
  if (input.post !== false) {
    const cash = accounts.find((account) => account.subtype === "cash")
    if (!cash) throw booksError(422, "These books have no cash account to pay for the asset from.", "missing_cash")
    await postJournal(principal, {
      companyId,
      date: input.acquiredOn,
      memo: `Asset acquired: ${name}`,
      source: "manual",
      lines: [
        { accountId: assetAccount.id, debit: input.cost, memo: name },
        { accountId: cash.id, credit: input.cost, memo: `Paid for ${name}` },
      ],
    })
  }
  await recordAudit({ companyId, principal, action: "asset.created", entity: "fixed_asset", entityId: id, detail: `${name} · ${input.cost}` })
  return getFixedAsset(principal, companyId, id)
}

export async function getFixedAsset(principal: Principal, companyId: string, assetId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [row] = await db.select().from(booksFixedAssets).where(and(eq(booksFixedAssets.id, assetId), eq(booksFixedAssets.companyId, companyId)))
  if (!row) throw booksError(404, "That asset is not on these books.", "not_found")
  const runs = await db.select().from(booksDepreciation).where(eq(booksDepreciation.assetId, assetId)).orderBy(asc(booksDepreciation.period))
  const { monthly } = monthlyDepreciation(Number(row.cost), Number(row.salvage), row.lifeMonths)
  const charged = runs.reduce((sum, run) => sum + Number(run.amount), 0)
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    code: row.code,
    acquiredOn: row.acquiredOn,
    cost: Number(row.cost),
    salvage: Number(row.salvage),
    lifeMonths: row.lifeMonths,
    monthly,
    charged,
    netBookValue: Number(row.cost) - charged,
    disposedOn: row.disposedOn,
    runs: runs.map((run) => ({ period: run.period, amount: Number(run.amount) })),
  }
}

export async function listFixedAssets(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksFixedAssets).where(eq(booksFixedAssets.companyId, companyId)).orderBy(asc(booksFixedAssets.acquiredOn))
  const runs = await db.select().from(booksDepreciation).where(eq(booksDepreciation.companyId, companyId))
  return rows.map((row) => {
    const charged = runs.filter((run) => run.assetId === row.id).reduce((sum, run) => sum + Number(run.amount), 0)
    const { monthly } = monthlyDepreciation(Number(row.cost), Number(row.salvage), row.lifeMonths)
    return {
      id: row.id,
      name: row.name,
      code: row.code,
      acquiredOn: row.acquiredOn,
      cost: Number(row.cost),
      salvage: Number(row.salvage),
      lifeMonths: row.lifeMonths,
      monthly,
      charged,
      netBookValue: Number(row.cost) - charged,
      disposedOn: row.disposedOn,
    }
  })
}

/**
 * Post depreciation for one month across a company's assets.
 *
 * Each asset gets its own journal, so a single asset can be corrected or reversed
 * without touching the rest, and the audit trail names the asset it charged. A
 * month is never charged twice: an asset with a run already recorded is skipped.
 */
export async function runDepreciation(principal: Principal, companyId: string, period: string) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const assets = await db.select().from(booksFixedAssets).where(eq(booksFixedAssets.companyId, companyId))
  const existingRuns = await db.select().from(booksDepreciation).where(and(eq(booksDepreciation.companyId, companyId), eq(booksDepreciation.period, period)))
  const chargedByAsset = new Map<string, number>()
  const runsByAsset = new Map<string, number>()
  const allRuns = await db.select().from(booksDepreciation).where(eq(booksDepreciation.companyId, companyId))
  for (const run of allRuns) {
    chargedByAsset.set(run.assetId, (chargedByAsset.get(run.assetId) ?? 0) + Number(run.amount))
    runsByAsset.set(run.assetId, (runsByAsset.get(run.assetId) ?? 0) + 1)
  }
  const periodDate = periodEnd(period)
  const posted: { assetId: string; amount: number; journalId: string }[] = []
  const skipped: string[] = []
  for (const asset of assets) {
    if (asset.disposedOn && asset.disposedOn < periodDate) continue
    if (existingRuns.some((run) => run.assetId === asset.id)) {
      skipped.push(asset.id)
      continue
    }
    const cost = Number(asset.cost)
    const salvage = Number(asset.salvage)
    const base = Math.max(0, cost - salvage)
    const chargedSoFar = chargedByAsset.get(asset.id) ?? 0
    const remaining = base - chargedSoFar
    if (remaining <= 0) continue
    const { monthly, lastMonth } = monthlyDepreciation(cost, salvage, asset.lifeMonths)
    // The final charge is the remainder by construction, so accumulated
    // depreciation lands exactly on the depreciable base.
    const monthsCharged = runsByAsset.get(asset.id) ?? 0
    const amount = Math.min(remaining, monthsCharged >= asset.lifeMonths - 1 ? lastMonth : monthly)
    if (amount <= 0) continue
    const journal = await postJournal(principal, {
      companyId,
      date: periodDate,
      memo: `Depreciation ${period} · ${asset.name}`,
      source: "depreciation",
      sourceId: asset.id,
      lines: [
        { accountId: asset.expenseAccountId, debit: amount, memo: `${asset.name} depreciation` },
        { accountId: asset.accumAccountId, credit: amount, memo: `${asset.name} accumulated` },
      ],
    })
    await db.insert(booksDepreciation).values({ id: newBooksId("bdep"), companyId, assetId: asset.id, period, amount, journalId: journal.id })
    chargedByAsset.set(asset.id, chargedSoFar + amount)
    runsByAsset.set(asset.id, monthsCharged + 1)
    posted.push({ assetId: asset.id, amount, journalId: journal.id })
  }
  await recordAudit({ companyId, principal, action: "depreciation.run", entity: "period", entityId: period, detail: `${posted.length} asset${posted.length === 1 ? "" : "s"} charged for ${period}` })
  return { period, posted, skipped, total: posted.reduce((sum, row) => sum + row.amount, 0) }
}

export async function listDepreciation(principal: Principal, companyId: string, period?: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksDepreciation.companyId, companyId)]
  if (period) clauses.push(eq(booksDepreciation.period, period))
  const rows = await db.select().from(booksDepreciation).where(and(...clauses)).orderBy(desc(booksDepreciation.period))
  return rows.map((row) => ({ id: row.id, assetId: row.assetId, period: row.period, amount: Number(row.amount), journalId: row.journalId }))
}

/* ------------------------------------------------------------------ */
/* Projects and time                                                   */
/* ------------------------------------------------------------------ */

export async function createProject(
  principal: Principal,
  companyId: string,
  input: { name: string; customerId?: string | null; budgetAmount?: number; startDate?: string; endDate?: string; memo?: string },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("A project needs a name.")
  const db = await getDb()
  const id = newBooksId("bprj")
  await db.insert(booksProjects).values({
    id,
    companyId,
    name,
    customerId: input.customerId ?? null,
    status: "active",
    startDate: input.startDate ?? new Date().toISOString().slice(0, 10),
    endDate: input.endDate ?? "",
    budgetAmount: input.budgetAmount ?? 0,
    memo: input.memo?.trim() ?? "",
  })
  await recordAudit({ companyId, principal, action: "project.created", entity: "project", entityId: id, detail: name })
  return { id, name }
}

export async function listProjects(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksProjects).where(eq(booksProjects.companyId, companyId)).orderBy(asc(booksProjects.name))
  return rows.map((row) => ({ ...row, budgetAmount: Number(row.budgetAmount) }))
}

/**
 * Log time. The rate is stored per entry in minor units, so a project costed at
 * last year's rate keeps that rate when the standard rate changes.
 */
export async function logTime(
  principal: Principal,
  companyId: string,
  input: { projectId?: string | null; date: string; minutes: number; rateCents?: number; billable?: boolean; memo?: string; personName?: string },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (!Number.isInteger(input.minutes) || input.minutes <= 0) throw badRequest("Time needs whole minutes above zero.")
  const db = await getDb()
  const id = newBooksId("bte")
  await db.insert(booksTimeEntries).values({
    id,
    companyId,
    projectId: input.projectId ?? null,
    actorId: principal.actorId,
    personName: input.personName?.trim() || principal.name,
    date: input.date,
    minutes: input.minutes,
    rateCents: input.rateCents ?? 0,
    billable: input.billable ?? true,
    invoicedInvoiceId: null,
    memo: input.memo?.trim() ?? "",
  })
  await recordAudit({ companyId, principal, action: "time.logged", entity: "time_entry", entityId: id, detail: `${input.minutes} minutes on ${input.date}` })
  return { id, minutes: input.minutes, value: Math.round((input.minutes / 60) * (input.rateCents ?? 0)) }
}

export async function listTime(principal: Principal, companyId: string, filter: { projectId?: string; billable?: boolean } = {}) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksTimeEntries.companyId, companyId)]
  if (filter.projectId) clauses.push(eq(booksTimeEntries.projectId, filter.projectId))
  if (filter.billable !== undefined) clauses.push(eq(booksTimeEntries.billable, filter.billable))
  const rows = await db.select().from(booksTimeEntries).where(and(...clauses)).orderBy(desc(booksTimeEntries.date))
  return rows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    personName: row.personName,
    date: row.date,
    minutes: row.minutes,
    rateCents: Number(row.rateCents),
    value: Math.round((row.minutes / 60) * Number(row.rateCents)),
    billable: row.billable,
    invoicedInvoiceId: row.invoicedInvoiceId,
    memo: row.memo,
  }))
}

/**
 * Bill the unbilled time on a project into one invoice line per person.
 *
 * Each person's hours become their own line so the customer sees who did the
 * work, and every entry is stamped with the invoice it went onto — which is what
 * stops the same hour being billed twice.
 */
export async function invoiceTime(principal: Principal, companyId: string, projectId: string, options: { issueDate?: string } = {}) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [project] = await db.select().from(booksProjects).where(and(eq(booksProjects.id, projectId), eq(booksProjects.companyId, companyId)))
  if (!project) throw booksError(404, "That project is not on these books.", "not_found")
  if (!project.customerId) throw booksError(422, "That project has no customer to bill.", "no_customer")
  const entries = await db
    .select()
    .from(booksTimeEntries)
    .where(and(eq(booksTimeEntries.companyId, companyId), eq(booksTimeEntries.projectId, projectId), eq(booksTimeEntries.billable, true)))
  const unbilled = entries.filter((entry) => !entry.invoicedInvoiceId)
  if (!unbilled.length) throw booksError(422, "There is no unbilled time on that project.", "nothing_to_bill")

  const byPerson = new Map<string, { minutes: number; value: number }>()
  for (const entry of unbilled) {
    const current = byPerson.get(entry.personName) ?? { minutes: 0, value: 0 }
    current.minutes += entry.minutes
    current.value += Math.round((entry.minutes / 60) * Number(entry.rateCents))
    byPerson.set(entry.personName, current)
  }
  const lines = [...byPerson.entries()]
    .filter(([, totals]) => totals.value > 0)
    .map(([person, totals]) => ({
      description: `${project.name} · ${person} · ${(totals.minutes / 60).toFixed(2)} hours`,
      qty: 1,
      unitPrice: totals.value,
      projectId,
    }))
  if (!lines.length) throw booksError(422, "The unbilled time has no billable value. Set a rate on the entries first.", "no_value")

  const invoice = await createInvoice(principal, companyId, {
    customerId: project.customerId,
    issueDate: options.issueDate ?? new Date().toISOString().slice(0, 10),
    memo: `Time on ${project.name}`,
    projectId,
    lines,
  })
  for (const entry of unbilled) {
    await db.update(booksTimeEntries).set({ invoicedInvoiceId: invoice.id }).where(eq(booksTimeEntries.id, entry.id))
  }
  await recordAudit({ companyId, principal, action: "time.invoiced", entity: "project", entityId: projectId, detail: `${unbilled.length} entries onto ${invoice.number}` })
  return invoice
}

/** Hours and value logged against a project, split into billed and unbilled. */
export async function projectCosting(principal: Principal, companyId: string, projectId: string) {
  const entries = await listTime(principal, companyId, { projectId })
  const projects = await listProjects(principal, companyId)
  const project = projects.find((row) => row.id === projectId)
  const billed = entries.filter((entry) => entry.invoicedInvoiceId)
  const unbilled = entries.filter((entry) => !entry.invoicedInvoiceId)
  return {
    project,
    minutes: entries.reduce((sum, entry) => sum + entry.minutes, 0),
    value: entries.reduce((sum, entry) => sum + entry.value, 0),
    billedValue: billed.reduce((sum, entry) => sum + entry.value, 0),
    unbilledValue: unbilled.reduce((sum, entry) => sum + entry.value, 0),
    entries,
  }
}

/* ------------------------------------------------------------------ */
/* Inventory, FIFO                                                     */
/* ------------------------------------------------------------------ */

export interface FifoResult {
  consumed: { layerId: string; qtyMilli: number; unitCost: number; amount: number }[]
  cost: number
  shortfallMilli: number
}

/**
 * Take stock out of the oldest layers first.
 *
 * A shortfall is returned rather than thrown, because an operator needs to see
 * that the shelf held less than the sale assumed — but the caller decides whether
 * to refuse the sale. Nothing is written here; `receiveStock` and `issueStock`
 * persist the result.
 */
export function consumeFifo(
  layers: { id: string; acquiredOn: string; remainingMilli: number; unitCost: number }[],
  qtyMilli: number,
): FifoResult {
  const sorted = [...layers].filter((layer) => layer.remainingMilli > 0).sort((a, b) => (a.acquiredOn === b.acquiredOn ? a.id.localeCompare(b.id) : a.acquiredOn.localeCompare(b.acquiredOn)))
  const consumed: FifoResult["consumed"] = []
  let left = Math.max(0, qtyMilli)
  let cost = 0
  for (const layer of sorted) {
    if (left <= 0) break
    const take = Math.min(layer.remainingMilli, left)
    const amount = Math.round((take * layer.unitCost) / 1000)
    consumed.push({ layerId: layer.id, qtyMilli: take, unitCost: layer.unitCost, amount })
    cost += amount
    left -= take
  }
  return { consumed, cost, shortfallMilli: left }
}

export async function receiveStock(
  principal: Principal,
  companyId: string,
  input: { itemId: string; qtyMilli: number; unitCost: number; date?: string; source?: string; post?: boolean },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.qtyMilli <= 0) throw badRequest("A stock receipt needs a quantity above zero.")
  const db = await getDb()
  const [item] = await db.select().from(booksItems).where(and(eq(booksItems.id, input.itemId), eq(booksItems.companyId, companyId)))
  if (!item) throw booksError(404, "That item is not on these books.", "not_found")
  if (!item.trackInventory) throw booksError(422, "That item does not track inventory. Turn tracking on before receiving stock.", "not_tracked")
  const date = input.date ?? new Date().toISOString().slice(0, 10)
  const amount = Math.round((input.qtyMilli * input.unitCost) / 1000)
  const layerId = newBooksId("blay")
  await db.insert(booksInventoryLayers).values({ id: layerId, companyId, itemId: item.id, acquiredOn: date, qtyMilli: input.qtyMilli, remainingMilli: input.qtyMilli, unitCost: input.unitCost })
  await db.insert(booksInventoryMoves).values({
    id: newBooksId("bmv"),
    companyId,
    itemId: item.id,
    date,
    kind: "in",
    qtyMilli: input.qtyMilli,
    unitCost: input.unitCost,
    amount,
    source: input.source ?? "receipt",
    sourceId: layerId,
  })
  await db.update(booksItems).set({ qtyOnHandMilli: sql`${booksItems.qtyOnHandMilli} + ${input.qtyMilli}` }).where(eq(booksItems.id, item.id))
  if (input.post !== false && amount > 0) {
    const accounts = await accountsByCode(companyId)
    const inventory = accounts.find((account) => account.id === item.inventoryAssetAccountId) ?? accounts.find((account) => account.code === "1300")
    const payable = accounts.find((account) => account.code === "2000")
    if (inventory && payable) {
      await postJournal(principal, {
        companyId,
        date,
        memo: `Stock received · ${item.name}`,
        source: "inventory",
        sourceId: layerId,
        lines: [
          { accountId: inventory.id, debit: amount, itemId: item.id, memo: item.name },
          { accountId: payable.id, credit: amount, itemId: item.id, memo: item.name },
        ],
      })
    }
  }
  await recordAudit({ companyId, principal, action: "inventory.received", entity: "item", entityId: item.id, detail: `${item.name} · ${input.qtyMilli} at ${input.unitCost}` })
  return { layerId, amount, qtyOnHandMilli: Number(item.qtyOnHandMilli) + input.qtyMilli }
}

export async function issueStock(
  principal: Principal,
  companyId: string,
  input: { itemId: string; qtyMilli: number; date?: string; source?: string; accountId?: string; post?: boolean; allowShort?: boolean },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.qtyMilli <= 0) throw badRequest("A stock issue needs a quantity above zero.")
  const db = await getDb()
  const [item] = await db.select().from(booksItems).where(and(eq(booksItems.id, input.itemId), eq(booksItems.companyId, companyId)))
  if (!item) throw booksError(404, "That item is not on these books.", "not_found")
  const layers = await db.select().from(booksInventoryLayers).where(and(eq(booksInventoryLayers.companyId, companyId), eq(booksInventoryLayers.itemId, item.id)))
  const result = consumeFifo(
    layers.map((layer) => ({ id: layer.id, acquiredOn: layer.acquiredOn, remainingMilli: Number(layer.remainingMilli), unitCost: Number(layer.unitCost) })),
    input.qtyMilli,
  )
  if (result.shortfallMilli > 0 && !input.allowShort) {
    throw booksError(422, `Only ${(Number(item.qtyOnHandMilli) / 1000).toFixed(3)} on hand; the issue needs ${(input.qtyMilli / 1000).toFixed(3)}.`, "short_stock")
  }
  const date = input.date ?? new Date().toISOString().slice(0, 10)
  for (const take of result.consumed) {
    await db
      .update(booksInventoryLayers)
      .set({ remainingMilli: sql`${booksInventoryLayers.remainingMilli} - ${take.qtyMilli}` })
      .where(eq(booksInventoryLayers.id, take.layerId))
  }
  await db.insert(booksInventoryMoves).values({
    id: newBooksId("bmv"),
    companyId,
    itemId: item.id,
    date,
    kind: "out",
    qtyMilli: input.qtyMilli - result.shortfallMilli,
    unitCost: result.consumed.length ? result.consumed[0].unitCost : 0,
    amount: result.cost,
    source: input.source ?? "issue",
    sourceId: null,
  })
  const issued = input.qtyMilli - result.shortfallMilli
  await db.update(booksItems).set({ qtyOnHandMilli: sql`${booksItems.qtyOnHandMilli} - ${issued}` }).where(eq(booksItems.id, item.id))
  if (input.post !== false && result.cost > 0) {
    const accounts = await accountsByCode(companyId)
    const inventory = accounts.find((account) => account.id === item.inventoryAssetAccountId) ?? accounts.find((account) => account.code === "1300")
    const cogs = accounts.find((account) => account.id === input.accountId) ?? accounts.find((account) => account.code === "5000")
    if (inventory && cogs) {
      await postJournal(principal, {
        companyId,
        date,
        memo: `Stock issued · ${item.name}`,
        source: "inventory",
        sourceId: item.id,
        lines: [
          { accountId: cogs.id, debit: result.cost, itemId: item.id, memo: item.name },
          { accountId: inventory.id, credit: result.cost, itemId: item.id, memo: item.name },
        ],
      })
    }
  }
  await recordAudit({ companyId, principal, action: "inventory.issued", entity: "item", entityId: item.id, detail: `${item.name} · ${issued} at FIFO cost ${result.cost}` })
  return { cost: result.cost, consumed: result.consumed, shortfallMilli: result.shortfallMilli, qtyOnHandMilli: Number(item.qtyOnHandMilli) - issued }
}

export async function inventoryValuation(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const items = await db.select().from(booksItems).where(eq(booksItems.companyId, companyId))
  const layers = await db.select().from(booksInventoryLayers).where(eq(booksInventoryLayers.companyId, companyId))
  const tracked = items.filter((item) => item.trackInventory)
  return tracked.map((item) => {
    const mine = layers.filter((layer) => layer.itemId === item.id && Number(layer.remainingMilli) > 0)
    const value = mine.reduce((sum, layer) => sum + Math.round((Number(layer.remainingMilli) * Number(layer.unitCost)) / 1000), 0)
    const qty = mine.reduce((sum, layer) => sum + Number(layer.remainingMilli), 0)
    return {
      itemId: item.id,
      name: item.name,
      sku: item.sku,
      qtyMilli: qty,
      value,
      averageCost: qty ? Math.round((value * 1000) / qty) : 0,
      layers: mine.length,
    }
  })
}

export async function inventoryMoves(principal: Principal, companyId: string, itemId?: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksInventoryMoves.companyId, companyId)]
  if (itemId) clauses.push(eq(booksInventoryMoves.itemId, itemId))
  const rows = await db.select().from(booksInventoryMoves).where(and(...clauses)).orderBy(desc(booksInventoryMoves.date))
  return rows.map((row) => ({
    id: row.id,
    itemId: row.itemId,
    date: row.date,
    kind: row.kind,
    qtyMilli: Number(row.qtyMilli),
    unitCost: Number(row.unitCost),
    amount: Number(row.amount),
    source: row.source,
  }))
}

/* ------------------------------------------------------------------ */
/* Reversing journal helper for accruals                               */
/* ------------------------------------------------------------------ */

/** Accruals that reverse themselves: post in one month, mirror in the next. */
export async function postWithReversal(
  principal: Principal,
  companyId: string,
  input: { date: string; reversalDate?: string; memo: string; lines: { accountId: string; debit?: number; credit?: number; memo?: string }[] },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const posted = await postJournal(principal, { companyId, date: input.date, memo: input.memo, source: "manual", lines: input.lines })
  const reversalDate = input.reversalDate ?? `${shiftPeriod(periodOf(input.date), 1)}-01`
  const reversed = await postJournal(principal, {
    companyId,
    date: reversalDate,
    memo: `Auto-reversal of ${posted.number}`,
    source: "reversing",
    sourceId: posted.id,
    reversesJournalId: posted.id,
    lines: input.lines.map((line) => ({ accountId: line.accountId, debit: line.credit, credit: line.debit, memo: line.memo })),
  })
  return { posted, reversed }
}

export async function journalCount(companyId: string) {
  const db = await getDb()
  const rows = await db.select({ id: booksJournals.id }).from(booksJournals).where(eq(booksJournals.companyId, companyId))
  return rows.length
}

export async function itemsForCompany(companyId: string) {
  const db = await getDb()
  return db.select().from(booksItems).where(inArray(booksItems.companyId, [companyId]))
}
