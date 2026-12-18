import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, principal } from "@/lib/books/testing"
import { BOOKS_SEED_PERIOD, seedBooks } from "@/lib/books/seed"
import { budgetVarianceSeries, pnlByClass, salesTaxReport, vendor1099Summary } from "@/lib/books/query"
import { closingDateFor, listJournals, postJournal } from "@/lib/books/ledger"
import { listEstimates } from "@/lib/books/sales"
import { listPurchaseOrders, listVendorCredits } from "@/lib/books/expenses"
import { listPayrollRuns } from "@/lib/books/payroll"
import { auditTrail, listReceipts } from "@/lib/books/receipts"
import { listDimensions } from "@/lib/books/repo"
import { periodEnd, shiftPeriod } from "@/lib/books/money"

/**
 * The demo seed, from the point of view of the parity surfaces.
 *
 * Each of these asserts that the screen a reviewer opens is not empty, and that the
 * figure on it is derived from the ledger rather than decorated into place. The
 * reconciliation tests in `seed.test.ts` prove the numbers are exact; these prove the
 * features have something real behind them.
 */

const FROM = `${shiftPeriod(BOOKS_SEED_PERIOD, -1)}-01`
const TO = periodEnd(BOOKS_SEED_PERIOD)

describe("the seeded demo covers every parity surface", () => {
  beforeEach(async () => {
    await resetBooks()
    await seedBooks({ force: true })
  })

  it("gives every company classes, and the P&L by class real rows", async () => {
    for (const companyId of ["c_northglass", "c_helio", "c_vesper", "c_lumen", "c_atlas", "c_kite"]) {
      const classes = (await listDimensions(OWNER, companyId, "class")).filter((row) => row.kind === "class")
      expect(classes.length, `${companyId} has no classes`).toBeGreaterThan(0)
      const byClass = await pnlByClass(OWNER, { companyId, from: FROM, to: TO })
      expect(byClass.rows.length, `${companyId} P&L by class is empty`).toBeGreaterThan(0)
      // The class rows plus the untagged remainder are the company's own net income.
      const total = [...byClass.rows, byClass.unclassified].reduce((sum, row) => sum + row.netIncome, 0)
      expect(total, `${companyId} class rows do not add to the total`).toBe(byClass.totals.netIncome)
    }
  })

  it("leaves an estimate, a purchase order, and a vendor credit to convert or apply", async () => {
    for (const companyId of ["c_helio", "c_northglass"]) {
      const estimates = await listEstimates(OWNER, companyId)
      expect(estimates.some((row) => row.status !== "converted"), `${companyId} has no open estimate`).toBe(true)
      const orders = await listPurchaseOrders(OWNER, companyId)
      expect(orders.some((row) => !row.billId), `${companyId} has no open purchase order`).toBe(true)
      const credits = await listVendorCredits(OWNER, companyId)
      expect(credits.length, `${companyId} has no vendor credit`).toBeGreaterThan(0)
    }
  })

  it("charges sales tax on a real invoice and reports it by jurisdiction", async () => {
    const tax = await salesTaxReport(OWNER, { companyId: "c_helio", from: FROM, to: TO })
    expect(tax.rows.length).toBeGreaterThan(0)
    expect(tax.totals.taxCollected).toBeGreaterThan(0)
    // The demo remits the tax the same month, so the liability nets to zero and the
    // statement's own liability lines stay exact.
    expect(tax.liabilityBalance).toBe(0)
  })

  it("leaves a payroll register that posted one balanced entry", async () => {
    const runs = await listPayrollRuns(OWNER, "c_helio")
    expect(runs.length).toBeGreaterThan(0)
    const run = runs[0]
    expect(run.gross).toBeGreaterThan(0)
    expect(run.net).toBe(run.gross - run.employeeTax)
    const journal = run.journalId ? (await listJournals(OWNER, "c_helio", { limit: 500 })).find((row) => row.id === run.journalId) : undefined
    expect(journal).toBeTruthy()
    const debit = journal!.lines.reduce((sum, line) => sum + line.debit, 0)
    const credit = journal!.lines.reduce((sum, line) => sum + line.credit, 0)
    expect(debit).toBe(credit)
    // Gross plus employer tax on the debit side.
    expect(debit).toBe(run.gross + run.employerTax)
  })

  it("leaves a receipt in the inbox and a closing date on one company", async () => {
    const receipts = await listReceipts(OWNER, "c_helio")
    expect(receipts.length).toBeGreaterThan(0)
    expect(receipts.some((row) => row.status === "unmatched")).toBe(true)
    const lock = await closingDateFor("c_kite")
    expect(lock?.closingDate).toBe(`${BOOKS_SEED_PERIOD.slice(0, 4)}-06-30`)
    expect(lock?.unlocked).toBe(false)
    // And the lock actually refuses a back-dated write.
    await expect(
      postJournal(OWNER, {
        companyId: "c_kite",
        date: `${BOOKS_SEED_PERIOD.slice(0, 4)}-05-15`,
        memo: "Before the lock",
        lines: [
          { accountId: "not-a-real-account", debit: 100 },
          { accountId: "not-a-real-account-2", credit: 100 },
        ],
      }),
    ).rejects.toThrow(/closing date/)
  })

  it("puts a 1099 vendor over the threshold, with a TIN on file or plainly not", async () => {
    const summary = await vendor1099Summary(OWNER, { companyId: "c_helio", year: Number(BOOKS_SEED_PERIOD.slice(0, 4)) })
    expect(summary.rows.length).toBeGreaterThan(0)
    expect(summary.rows.some((row) => row.meetsThreshold)).toBe(true)
    for (const row of summary.rows) {
      // A masked TIN is four digits or absent — never a fabricated full number.
      expect(row.taxIdLast4.length === 0 || row.taxIdLast4.length === 4).toBe(true)
    }
  })

  it("charts the budget against the actual for the months on the books", async () => {
    const series = await budgetVarianceSeries(OWNER, { companyId: "c_helio", from: `${shiftPeriod(BOOKS_SEED_PERIOD, -3)}-01`, to: TO })
    expect(series.length).toBeGreaterThan(1)
    expect(series.some((row) => row.actual !== 0)).toBe(true)
    for (const row of series) expect(row.variance).toBe(row.actual - row.budget)
  })

  it("keeps the audit trail populated, with an actor and a detail on each row", async () => {
    const trail = await auditTrail(OWNER, "c_helio", { limit: 200 })
    expect(trail.length).toBeGreaterThan(5)
    for (const row of trail) {
      expect(row.action.length).toBeGreaterThan(0)
      expect(row.actorName.length).toBeGreaterThan(0)
    }
    // Every kind of parity mutation is on it.
    const actions = new Set(trail.map((row) => row.action))
    expect(actions.has("payroll.posted")).toBe(true)
    expect(actions.has("vendor_credit.created")).toBe(true)
    expect(actions.has("receipt.added")).toBe(true)
  })

  it("leaves a waiting bank line a rule can book, and Apply Rules posts a balanced journal", async () => {
    const { listBankAccounts, listBankQueue, applyRulesToQueue } = await import("@/lib/books/banking")
    const { trialBalance } = await import("@/lib/books/query")
    const banks = await listBankAccounts(OWNER, "c_helio")
    const waiting = await listBankQueue(OWNER, "c_helio", { bankAccountId: banks[0].id, status: ["imported"] })
    expect(waiting.length).toBeGreaterThan(0)
    // The fuel rule exists but was created after the import, so its line is waiting.
    const result = await applyRulesToQueue(OWNER, "c_helio", banks[0].id)
    expect(result.applied).toBeGreaterThan(0)
    expect(result.posted).toBeGreaterThan(0)
    const tb = await trialBalance(OWNER, { companyId: "c_helio", asOf: TO })
    expect(tb.net).toBe(0)
    expect(tb.balanced).toBe(true)
  })

  it("keeps a member read-only on every parity surface", async () => {
    const viewer = principal({ actorId: "hm_elena", companyIds: ["c_northglass"], name: "Elena Voss" })
    // Reading works.
    const byClass = await pnlByClass(viewer, { companyId: "c_northglass", from: FROM, to: TO })
    expect(byClass.totals.netIncome).not.toBe(0)
    // Writing does not, and another company is not even readable.
    await expect(listReceipts(viewer, "c_helio")).rejects.toThrow(/outside your access/)
    await expect(listReceipts(viewer, "c_northglass")).resolves.toBeDefined()
    await expect(
      postJournal(viewer, {
        companyId: "c_northglass",
        date: TO,
        memo: "A member tries to post",
        lines: [
          { accountId: "a", debit: 1 },
          { accountId: "b", credit: 1 },
        ],
      }),
    ).rejects.toThrow(/needs the bookkeeper role/)
  })
})
