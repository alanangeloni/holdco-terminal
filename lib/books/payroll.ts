import { and, desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { booksPayrollRuns } from "@/lib/db/books-schema"
import { assertBooksCapability, assertBooksCompany, booksError } from "@/lib/books/access"
import { assertAfterClosingDate, newBooksId, postJournal, recordAudit } from "@/lib/books/ledger"
import { accountsByCode } from "@/lib/books/repo"
import { periodOf, taxOn } from "@/lib/books/money"
import type { Principal } from "@/lib/ops/access"
import { badRequest } from "@/lib/ops/access"

/**
 * The payroll register.
 *
 * A payroll run is one balanced journal, not a set of loose numbers. It debits
 * gross wages and the employer's share of payroll tax to expense, credits the
 * employee withholdings and the employer tax to payroll liabilities, and credits
 * net pay to the cash account the payroll is funded from. That is the shape a
 * payroll register has in a ledger, and it balances by construction:
 *
 *   gross wages + employer tax  =  employee withholdings + employer tax + net pay
 *
 * Every figure is an integer of minor units and every rate is basis points, so the
 * entry balances to the cent rather than to within a rounding error.
 */

export interface PayrollLine {
  employee: string
  gross: number
  employeeTax: number
  employerTax: number
  net: number
}

export interface PayrollInput {
  date: string
  memo?: string
  /** The cash account net pay leaves from. Defaults to the first cash account. */
  paidFromAccountId?: string
  /** Withholding rate in basis points, applied to each employee's gross. */
  employeeTaxBps?: number
  /** Employer tax rate in basis points, applied to each employee's gross. */
  employerTaxBps?: number
  lines: { employee: string; gross: number }[]
}

export const DEFAULT_EMPLOYEE_TAX_BPS = 1_850
export const DEFAULT_EMPLOYER_TAX_BPS = 765

/**
 * Price a payroll register without posting it.
 *
 * Pure: the same input always gives the same lines and totals, so a screen can show
 * the run before it is committed and a test can assert the arithmetic directly.
 */
export function pricePayroll(input: {
  lines: { employee: string; gross: number }[]
  employeeTaxBps?: number
  employerTaxBps?: number
}): { lines: PayrollLine[]; gross: number; employeeTax: number; employerTax: number; net: number } {
  const employeeBps = input.employeeTaxBps ?? DEFAULT_EMPLOYEE_TAX_BPS
  const employerBps = input.employerTaxBps ?? DEFAULT_EMPLOYER_TAX_BPS
  const lines: PayrollLine[] = input.lines.map((line) => {
    const gross = Math.max(0, Math.trunc(line.gross))
    const employeeTax = taxOn(gross, employeeBps)
    const employerTax = taxOn(gross, employerBps)
    return { employee: line.employee.trim() || "Employee", gross, employeeTax, employerTax, net: gross - employeeTax }
  })
  const gross = lines.reduce((sum, line) => sum + line.gross, 0)
  const employeeTax = lines.reduce((sum, line) => sum + line.employeeTax, 0)
  const employerTax = lines.reduce((sum, line) => sum + line.employerTax, 0)
  const net = lines.reduce((sum, line) => sum + line.net, 0)
  return { lines, gross, employeeTax, employerTax, net }
}

/**
 * Post a payroll run: one clean, balanced multi-line journal entry.
 *
 * The lines are named, so the ledger reads as a payroll register rather than as
 * four anonymous postings: gross wages, employee withholdings, employer taxes, and
 * net pay. A run already on the books for the same date and memo is refused, so a
 * double click cannot pay the team twice.
 */
export async function runPayroll(principal: Principal, companyId: string, input: PayrollInput) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw badRequest("A payroll run needs a date.")
  const lines = (input.lines ?? []).filter((line) => line.gross > 0)
  if (!lines.length) throw badRequest("A payroll run needs at least one employee with gross wages above zero.")
  await assertAfterClosingDate(companyId, input.date, "A payroll run")
  const priced = pricePayroll({ lines, employeeTaxBps: input.employeeTaxBps, employerTaxBps: input.employerTaxBps })
  if (priced.gross <= 0) throw badRequest("A payroll run needs gross wages above zero.")

  const accounts = await accountsByCode(companyId)
  const wages = accounts.find((account) => account.code === "6000") ?? accounts.find((account) => account.subtype === "expense")
  const liability = accounts.find((account) => account.code === "2300") ?? accounts.find((account) => account.subtype === "payroll_liability")
  const paidFrom =
    (input.paidFromAccountId ? accounts.find((account) => account.id === input.paidFromAccountId) : undefined) ??
    accounts.find((account) => account.code === "1010") ??
    accounts.find((account) => account.subtype === "cash")
  if (!wages) throw booksError(422, "These books have no payroll expense account. Add account 6000 first.", "missing_wages")
  if (!liability) throw booksError(422, "These books have no payroll liability account. Add account 2300 first.", "missing_liability")
  if (!paidFrom) throw booksError(422, "These books have no cash account to pay net wages from.", "missing_cash")

  const memo = input.memo?.trim() || `Payroll run ${input.date}`
  const db = await getDb()
  const existing = await db.select().from(booksPayrollRuns).where(and(eq(booksPayrollRuns.companyId, companyId), eq(booksPayrollRuns.date, input.date)))
  if (existing.some((row) => row.memo === memo)) {
    throw booksError(409, `A payroll run for ${input.date} with that memo is already on the books.`, "duplicate_run")
  }

  const journalLines: Parameters<typeof postJournal>[1]["lines"] = [
    { accountId: wages.id, debit: priced.gross, memo: "Gross wages" },
  ]
  if (priced.employerTax > 0) journalLines.push({ accountId: wages.id, debit: priced.employerTax, memo: "Employer payroll taxes" })
  const credits = priced.employeeTax + priced.employerTax
  if (credits > 0) journalLines.push({ accountId: liability.id, credit: credits, memo: "Employee and employer withholdings" })
  journalLines.push({ accountId: paidFrom.id, credit: priced.net, memo: "Net pay" })

  const posted = await postJournal(principal, {
    companyId,
    date: input.date,
    memo,
    source: "payroll",
    lines: journalLines,
  })

  const id = newBooksId("bpay")
  await db.insert(booksPayrollRuns).values({
    id,
    companyId,
    date: input.date,
    period: periodOf(input.date),
    memo,
    gross: priced.gross,
    employeeTax: priced.employeeTax,
    employerTax: priced.employerTax,
    net: priced.net,
    headcount: priced.lines.length,
    lines: JSON.stringify(priced.lines),
    journalId: posted.id,
    createdByName: principal.name,
  })
  await recordAudit({
    companyId,
    principal,
    action: "payroll.posted",
    entity: "payroll_run",
    entityId: id,
    detail: `${memo}: gross ${priced.gross}, net ${priced.net}, ${priced.lines.length} employee${priced.lines.length === 1 ? "" : "s"}`,
    after: { date: input.date, gross: priced.gross, net: priced.net },
  })
  return { id, journalId: posted.id, number: posted.number, ...priced }
}

export async function listPayrollRuns(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksPayrollRuns).where(eq(booksPayrollRuns.companyId, companyId)).orderBy(desc(booksPayrollRuns.date))
  return rows.map((row) => ({
    id: row.id,
    date: row.date,
    period: row.period,
    memo: row.memo,
    gross: Number(row.gross),
    employeeTax: Number(row.employeeTax),
    employerTax: Number(row.employerTax),
    net: Number(row.net),
    headcount: row.headcount,
    lines: JSON.parse(row.lines) as PayrollLine[],
    journalId: row.journalId,
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
  }))
}
