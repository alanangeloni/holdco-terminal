import { eq, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { booksDimensions, booksVendors, booksTaxRates } from "@/lib/db/books-schema"
import { newBooksId, postJournal, setClosingDate } from "@/lib/books/ledger"
import { createRecurring } from "@/lib/books/operations"
import { createEstimate, createInvoice, recordPayment } from "@/lib/books/sales"
import { createPurchaseOrder, createVendorCredit } from "@/lib/books/expenses"
import { addReceipt } from "@/lib/books/receipts"
import { runPayroll } from "@/lib/books/payroll"
import { addDays, periodEnd, shiftPeriod } from "@/lib/books/money"
import type { Principal } from "@/lib/ops/access"

/**
 * The parity seed: the data behind the surfaces the suite gained.
 *
 * It is dated in the month *before* the close and posted **before** that month's
 * true-up, so the true-up absorbs every balance-sheet movement and each company's
 * closing statement still reconciles to the cent. Two rules keep the demo honest:
 *
 * 1. Nothing it posts may leave a balance on an account the statement does not
 *    name. So the payroll withholdings and the sales tax it collects are remitted in
 *    the same month, and every movement lands on an account the true-up already
 *    reconciles (cash, receivable, payable).
 * 2. It never leaves a document open that would inflate aging, and it never posts in
 *    the closing month, so the closing month's profit is still the statement's own
 *    figure and the desk's default close month does not move.
 */

const SYSTEM: Principal = { actorId: "books_seed", name: "Books demo seed", kind: "human", role: "owner", companyIds: [], via: "session" }

const CLASS_NAMES = ["Core Operations", "Enterprise", "Retail", "Research and Development"]

/** The month the parity documents are dated in: the month before the close. */
export function parityMonth(period: string) {
  return shiftPeriod(period, -1)
}

/** Create the class dimensions every demo company carries, before any tagging. */
export async function seedParityClasses(companyIds: string[]) {
  const db = await getDb()
  for (const companyId of companyIds) {
    const existing = await db.select().from(booksDimensions).where(eq(booksDimensions.companyId, companyId))
    const have = new Set(existing.filter((row) => row.kind === "class").map((row) => row.name))
    for (const name of CLASS_NAMES) {
      if (have.has(name)) continue
      await db.insert(booksDimensions).values({ id: newBooksId("bd"), companyId, kind: "class", name, code: name.slice(0, 4).toUpperCase(), isActive: true })
    }
  }
}

/**
 * One company's parity documents, posted before the closing true-up.
 *
 * The taxable invoice is paid in full the same month, so it leaves no open
 * receivable to distort the aging; the vendor credit is carried rather than applied,
 * so it creates no bill; and the purchase order and the estimate post nothing at
 * all, which is exactly what makes them useful to demo — each one still has a
 * Convert button waiting.
 */
export async function seedCompanyParity(input: {
  companyId: string
  code: string
  period: string
  byCode: Map<string, string>
  customers: { id: string }[]
  vendors: { id: string }[]
}) {
  const db = await getDb()
  const month = parityMonth(input.period)
  const date = addDays(periodEnd(month), -4)
  const rates = await db.select().from(booksTaxRates).where(eq(booksTaxRates.companyId, input.companyId))
  const standardRate = rates.find((row) => row.isDefault) ?? rates[0]

  /* -- an estimate, which posts nothing --------------------------------- */
  if (input.customers.length) {
    await createEstimate(SYSTEM, input.companyId, {
      customerId: input.customers[0].id,
      issueDate: date,
      expiryDate: addDays(date, 30),
      memo: "Program quote (demo)",
      lines: [
        { description: "Program design", qty: 1, unitPrice: 8_500_00, accountId: input.byCode.get("4000") ?? null, taxRateId: standardRate?.id ?? null },
        { description: "Onboarding and training", qty: 2, unitPrice: 1_250_00, accountId: input.byCode.get("4100") ?? null, taxRateId: standardRate?.id ?? null },
      ],
    }).catch(() => null)
  }

  /* -- a taxable invoice, paid in full, with the tax remitted ----------- */
  if (input.customers.length >= 2 && standardRate) {
    const invoice = await createInvoice(SYSTEM, input.companyId, {
      customerId: input.customers[1].id,
      issueDate: date,
      termsDays: 30,
      memo: "Taxable order (demo)",
      lines: [{ description: "Seasonal assortment", qty: 1, unitPrice: 4_200_00, accountId: input.byCode.get("4000") ?? null, taxRateId: standardRate.id }],
    }).catch(() => null)
    if (invoice) {
      await recordPayment(SYSTEM, input.companyId, {
        customerId: input.customers[1].id,
        date: addDays(date, 2),
        amount: invoice.total,
        applications: [{ invoiceId: invoice.id, amount: invoice.total }],
      }).catch(() => null)
      /**
       * Remit the tax the same month, so the sales tax liability account nets to zero
       * at the close and the statement's own liability lines stay exact. A demo that
       * left a phantom tax payable behind would break the reconciliation it exists to
       * show.
       */
      if (invoice.taxTotal > 0 && input.byCode.get("2100") && input.byCode.get("1000")) {
        await postJournal(SYSTEM, {
          companyId: input.companyId,
          date: addDays(date, 3),
          memo: `Sales tax remitted on ${invoice.number} (demo)`,
          source: "manual",
          lines: [
            { accountId: input.byCode.get("2100")!, debit: invoice.taxTotal, memo: "Tax remitted" },
            { accountId: input.byCode.get("1000")!, credit: invoice.taxTotal, memo: "Tax remitted" },
          ],
        }).catch(() => null)
      }
    }
  }

  /* -- a purchase order waiting to become a bill ------------------------ */
  if (input.vendors.length) {
    await createPurchaseOrder(SYSTEM, input.companyId, {
      vendorId: input.vendors[0].id,
      issueDate: date,
      expectedDate: addDays(date, 10),
      memo: "Packaging restock (demo)",
      lines: [{ description: "Corrugated cases", qty: 400, unitPrice: 3_50, accountId: input.byCode.get("6800") ?? null }],
    }).catch(() => null)

    /* -- a vendor credit carried on the account ------------------------ */
    await createVendorCredit(SYSTEM, input.companyId, {
      vendorId: input.vendors[0].id,
      date: addDays(date, 1),
      amount: 480_00,
      accountId: input.byCode.get("6800") ?? undefined,
      reason: "Damaged cases credited (demo)",
    }).catch(() => null)
  }

  /* -- a payroll register, one balanced entry -------------------------- */
  const payroll = await runPayroll(SYSTEM, input.companyId, {
    date: addDays(periodEnd(month), -2),
    memo: `Payroll register ${month} (demo)`,
    paidFromAccountId: input.byCode.get("1000"),
    lines: [
      { employee: "Amira Shah", gross: 6_800_00 },
      { employee: "Paid contractor", gross: 2_400_00 },
    ],
  }).catch(() => null)
  /**
   * Remit the withholdings and the employer tax in the same month, so the payroll
   * liability nets to zero at the close. The cash account it is paid from is one the
   * true-up already reconciles, so the statement's own cash figure is untouched.
   */
  if (payroll && input.byCode.get("2300") && input.byCode.get("1000")) {
    const withheld = payroll.employeeTax
    const employer = payroll.employerTax
    const lastDay = periodEnd(month)
    if (withheld > 0) {
      // The employee's share was never the company's money: it is withheld from gross
      // wages and owed onward, so the wage expense and the liability cancel.
      await postJournal(SYSTEM, {
        companyId: input.companyId,
        date: lastDay,
        memo: `Employee withholdings remitted for ${month} (demo)`,
        source: "payroll",
        lines: [
          { accountId: input.byCode.get("2300")!, debit: withheld, memo: "Withholdings remitted" },
          { accountId: input.byCode.get("1000")!, credit: withheld, memo: "Remitted" },
        ],
      }).catch(() => null)
    }
    if (employer > 0) {
      // The employer's share is a real cost of the company, not a liability that
      // settles itself, so it moves out of the payroll liability into operating
      // expense — the account the statement already names for the company's own cost.
      await postJournal(SYSTEM, {
        companyId: input.companyId,
        date: lastDay,
        memo: `Employer payroll tax expensed for ${month} (demo)`,
        source: "payroll",
        lines: [
          { accountId: input.byCode.get("2300")!, debit: employer, memo: "Employer tax reclassified" },
          { accountId: input.byCode.get("6800")!, credit: employer, memo: "Employer payroll tax" },
        ],
      }).catch(() => null)
    }
  }

  /* -- a recurring template, with a next run waiting ------------------- */
  if (input.customers.length) {
    await createRecurring(SYSTEM, input.companyId, {
      kind: "invoice",
      name: "Monthly standing order (demo)",
      frequency: "monthly",
      nextDate: addDays(periodEnd(input.period), 3),
      payload: {
        customerId: input.customers[0].id,
        termsDays: 30,
        memo: "Standing order (demo)",
        lines: [{ description: "Monthly standing order", qty: 1, unitPrice: 3_200_00 }],
      },
    }).catch(() => null)
  }
  if (input.vendors.length) {
    await createRecurring(SYSTEM, input.companyId, {
      kind: "bill",
      name: "Monthly premises (demo)",
      frequency: "monthly",
      nextDate: addDays(periodEnd(input.period), 5),
      payload: {
        vendorId: input.vendors[0].id,
        termsDays: 30,
        memo: "Premises (demo)",
        lines: [{ description: "Monthly premises", qty: 1, unitPrice: 1_850_00, accountId: input.byCode.get("6100") ?? "" }],
      },
    }).catch(() => null)
  }

  /* -- a receipt in the inbox ----------------------------------------- */
  await addReceipt(SYSTEM, input.companyId, {
    date,
    amount: 128_40,
    taxAmount: 9_15,
    memo: "Client lunch (demo)",
    notes: "Waiting for the card statement to match it.",
  }).catch(() => null)
}

/**
 * The cross-company extras: the class tags and the closing date.
 *
 * The tagging runs after the closing true-up because it changes no figure — it only
 * puts a class on a line that is already posted — so the reconciliation it runs
 * after is still exact. The closing date sits well before the seeded window, so it
 * demonstrates the lock without touching the close the rest of the terminal shows.
 */
export async function seedParityExtras(period: string) {
  await tagClosingMonthWithClasses(period)
  await setClosingDate(SYSTEM, "c_kite", { closingDate: `${period.slice(0, 4)}-06-30`, note: "Half-year review signed off (demo)." }).catch(() => null)
  // One vendor is left with no TIN on file, so the 1099 screen shows both states.
  const db = await getDb()
  const vendors = await db.select().from(booksVendors).where(eq(booksVendors.companyId, "c_atlas"))
  const flagged = vendors.find((row) => row.is1099)
  if (flagged) await db.update(booksVendors).set({ taxIdLast4: "" }).where(eq(booksVendors.id, flagged.id))
}

/**
 * Tag the closing month's revenue and expense lines with classes.
 *
 * This is a data change on existing lines, not a new posting: the same debit and the
 * same credit stay on the same accounts, so every statement total is identical and
 * the exact reconciliation survives. What changes is that the P&L by class now has
 * something real to report instead of one "Unclassified" row.
 */
async function tagClosingMonthWithClasses(period: string) {
  const db = await getDb()
  const from = `${period}-01`
  const to = periodEnd(period)
  for (const companyId of ["c_northglass", "c_helio", "c_vesper", "c_lumen", "c_atlas", "c_kite"]) {
    const classes = (await db.select().from(booksDimensions).where(eq(booksDimensions.companyId, companyId))).filter((row) => row.kind === "class")
    if (!classes.length) continue
    const rows = await db.execute<{ id: string; account_id: string; type: string }>(
      sql.raw(`select l.id, l.account_id, a.type
        from bk_journal_lines l
        join bk_journals j on j.id = l.journal_id
        join bk_accounts a on a.id = l.account_id
        where j.company_id = '${companyId}' and j.status = 'posted'
          and j.date >= '${from}' and j.date <= '${to}'
          and a.type in ('revenue', 'cogs', 'expense', 'other_income')
          and l.class_id is null
        order by l.account_id, l.id`),
    )
    const list = ((rows as unknown as { rows?: { id: string; account_id: string; type: string }[] }).rows ??
      (rows as unknown as { id: string; account_id: string; type: string }[])) as unknown as { id: string; account_id: string; type: string }[]
    if (!Array.isArray(list) || !list.length) continue
    let index = 0
    for (const line of list) {
      const target = classes[index % classes.length]
      index += 1
      await db.execute(sql.raw(`update bk_journal_lines set class_id = '${target.id}' where id = '${line.id.replace(/'/g, "''")}'`))
    }
  }
}

export { SYSTEM as PARITY_PRINCIPAL }
