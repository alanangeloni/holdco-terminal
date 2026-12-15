import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, openBooks, principal } from "@/lib/books/testing"
import { closeFiscalYear, fiscalYearEndPeriod, fiscalYearStart, postJournal } from "@/lib/books/ledger"
import { balanceSheet, buildEliminations, consolidatedReport, profitAndLoss, trialBalance } from "@/lib/books/query"
import { accountsByCode, setBooksRole } from "@/lib/books/repo"
import { assertBooksCapability, booksRoleFor } from "@/lib/books/access"
import { periodEnd } from "@/lib/books/money"

/**
 * Tests for the three accounting defaults Alan set:
 *
 *   (a) a consolidated report eliminates intercompany balances and transactions,
 *       netting them out, and shows the elimination lines;
 *   (b) a year-end close rolls net income into retained earnings through a real
 *       closing entry;
 *   (c) a company member is read-only in Books by default.
 */

/* ------------------------------------------------------------------ */
/* (a) Eliminations                                                    */
/* ------------------------------------------------------------------ */

/**
 * Two companies that lend to each other and charge each other, built by hand so the
 * pair is exact and the assertions are arithmetic rather than "looks about right".
 */
async function pairWithIntercompany() {
  const a = await openBooks({ opening: 0, name: "Lender Co" })
  const b = await openBooks({ opening: 0, name: "Borrower Co" })
  const aAccounts = await accountsByCode(a.companyId)
  const bAccounts = await accountsByCode(b.companyId)
  const find = (rows: typeof aAccounts, code: string) => {
    const row = rows.find((account) => account.code === code)
    if (!row) throw new Error(`no account ${code}`)
    return row
  }

  // A lends B 5,000: A's intercompany receivable against B's intercompany payable.
  await postJournal(OWNER, {
    companyId: a.companyId,
    date: "2026-05-01",
    memo: "Loan to Borrower Co",
    source: "manual",
    isIntercompany: true,
    counterCompanyId: b.companyId,
    lines: [
      { accountId: find(aAccounts, "1500").id, debit: 500_00 },
      { accountId: find(aAccounts, "1000").id, credit: 500_00 },
    ],
  })
  await postJournal(OWNER, {
    companyId: b.companyId,
    date: "2026-05-01",
    memo: "Loan from Lender Co",
    source: "manual",
    isIntercompany: true,
    counterCompanyId: a.companyId,
    lines: [
      { accountId: find(bAccounts, "1000").id, debit: 500_00 },
      { accountId: find(bAccounts, "2700").id, credit: 500_00 },
    ],
  })

  // A bills B 200 for a management fee: A's intercompany revenue against B's
  // intercompany expense. The pair carries the same amount, so it creates no group
  // profit.
  await postJournal(OWNER, {
    companyId: a.companyId,
    date: "2026-06-10",
    memo: "Management fee to Borrower Co",
    source: "manual",
    isIntercompany: true,
    counterCompanyId: b.companyId,
    lines: [
      { accountId: find(aAccounts, "1100").id, debit: 200_00 },
      { accountId: find(aAccounts, "4800").id, credit: 200_00 },
    ],
  })
  await postJournal(OWNER, {
    companyId: b.companyId,
    date: "2026-06-10",
    memo: "Management fee from Lender Co",
    source: "manual",
    isIntercompany: true,
    counterCompanyId: a.companyId,
    lines: [
      { accountId: find(bAccounts, "6950").id, debit: 200_00 },
      { accountId: find(bAccounts, "2000").id, credit: 200_00 },
    ],
  })

  return { a, b }
}

describe("(a) consolidation eliminates intercompany", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("removes the paired receivable and payable, and keeps the sheet in balance", async () => {
    const { a, b } = await pairWithIntercompany()
    const elimination = await buildEliminations([a.companyId, b.companyId], "2026-06-01", periodEnd("2026-06"), periodEnd("2026-06"))
    expect(elimination.unmatched).toBeNull()
    const receivable = elimination.lines.find((line) => line.label === "Intercompany receivable")
    const payable = elimination.lines.find((line) => line.label === "Intercompany payable")
    // Both sides come out at once, by the same amount.
    expect(receivable?.amount).toBe(-500_00)
    expect(payable?.amount).toBe(-500_00)
    expect(elimination.totals.assets).toBe(-500_00)
    expect(elimination.totals.liabilities).toBe(-500_00)
  })

  it("shows the elimination lines on the consolidated report and nets the totals", async () => {
    const { a, b } = await pairWithIntercompany()
    const report = await consolidatedReport(OWNER, { from: "2026-06-01", to: periodEnd("2026-06") })
    // Both companies are in the rollup, and both have assets of their own.
    expect(report.companies.map((row) => row.companyId).sort()).toEqual([a.companyId, b.companyId].sort())
    for (const company of report.companies) expect(company.assets, company.companyId).toBeGreaterThan(0)

    // The consolidated column is the sum plus the eliminations, and the elimination
    // lines are visible rather than silently folded in.
    expect(report.totals.consolidated.assets).toBe(report.totals.sum.assets + report.totals.eliminated.assets)
    expect(report.totals.consolidated.liabilities).toBe(report.totals.sum.liabilities + report.totals.eliminated.liabilities)
    expect(report.elimination.lines.some((line) => line.label === "Intercompany receivable")).toBe(true)

    // Every company still balances on its own, and the consolidated figure still ties
    // to itself: dropping only one side would break this.
    for (const company of report.companies) expect(company.balanced).toBe(true)
    const total = report.totals.consolidated
    expect(total.assets - total.liabilities - total.equity).toBe(0)
  })

  it("eliminates intercompany revenue against its matching cost, so group profit is unchanged", async () => {
    const { a, b } = await pairWithIntercompany()
    const elimination = await buildEliminations([a.companyId, b.companyId], "2026-06-01", periodEnd("2026-06"), periodEnd("2026-06"))
    const revenue = elimination.lines.find((line) => line.label === "Intercompany revenue")
    const expense = elimination.lines.find((line) => line.label === "Intercompany expense")
    expect(revenue?.amount).toBe(-200_00)
    expect(expense?.amount).toBe(-200_00)
    // A matched internal charge creates no group profit: the removed revenue and the
    // removed cost cancel.
    expect(elimination.totals.netIncome).toBe(0)

    const report = await consolidatedReport(OWNER, { from: "2026-06-01", to: periodEnd("2026-06") })
    expect(report.totals.consolidated.netIncome).toBe(report.totals.sum.netIncome)
    // And group revenue really is smaller than the sum of the companies.
    expect(report.totals.consolidated.revenue).toBeLessThan(report.totals.sum.revenue)
    expect(report.totals.consolidated.revenue).toBe(report.totals.sum.revenue - 200_00)
  })

  it("carries the elimination against the account it belongs to, so the line nets to zero", async () => {
    // This is the shape the report renders: each statement line shows its own
    // elimination as a column, and a fully matched intercompany balance leaves nothing
    // in the consolidated column.
    const { a, b } = await pairWithIntercompany()
    const elimination = await buildEliminations([a.companyId, b.companyId], "2026-06-01", periodEnd("2026-06"), periodEnd("2026-06"))
    const aAccounts = await accountsByCode(a.companyId)
    const bAccounts = await accountsByCode(b.companyId)
    const receivable = aAccounts.find((row) => row.code === "1500")!
    const payable = bAccounts.find((row) => row.code === "2700")!
    const revenue = aAccounts.find((row) => row.code === "4800")!
    const expense = bAccounts.find((row) => row.code === "6950")!

    const removedFor = (accountId: string) => elimination.byAccount.filter((row) => row.accountId === accountId).reduce((total, row) => total + row.amount, 0)
    expect(removedFor(receivable.id)).toBe(-500_00)
    expect(removedFor(payable.id)).toBe(-500_00)
    expect(removedFor(revenue.id)).toBe(-200_00)
    expect(removedFor(expense.id)).toBe(-200_00)

    // Each line's presented figure plus its elimination is zero: the intercompany
    // balance faces the group, not the outside world.
    const sheet = await import("@/lib/books/query").then((module) => module.balanceSheet(OWNER, { companyId: a.companyId, asOf: periodEnd("2026-06") }))
    const line = sheet.sections.flatMap((section) => section.lines).find((row) => row.accountId === receivable.id)!
    expect(line.amount + removedFor(receivable.id)).toBe(0)
  })

  it("reports an unpaired balance instead of quietly dropping half of it", async () => {
    const a = await openBooks({ opening: 0, name: "Lender Only" })
    const b = await openBooks({ opening: 0, name: "No Loan Here" })
    const aAccounts = await accountsByCode(a.companyId)
    const find = (code: string) => aAccounts.find((account) => account.code === code)!.id
    // A receivable with no matching payable anywhere in the set.
    await postJournal(OWNER, {
      companyId: a.companyId,
      date: "2026-07-01",
      memo: "Loan out with no counterparty in the group",
      source: "manual",
      lines: [
        { accountId: find("1500"), debit: 300_00 },
        { accountId: find("1000"), credit: 300_00 },
      ],
    })
    const elimination = await buildEliminations([a.companyId, b.companyId], "2026-07-01", periodEnd("2026-07"), periodEnd("2026-07"))
    // Nothing is eliminated, because removing one side alone would unbalance the sheet.
    expect(elimination.lines).toEqual([])
    expect(elimination.unmatched).not.toBeNull()
    expect(elimination.unmatched?.receivable).toBe(300_00)
    expect(elimination.unmatched?.payable).toBe(0)
  })

  it("eliminates nothing when there is only one company", async () => {
    const only = await openBooks({ opening: 100_00 })
    const elimination = await buildEliminations([only.companyId], "2026-01-01", periodEnd("2026-01"), periodEnd("2026-01"))
    expect(elimination.lines).toEqual([])
    expect(elimination.totals.assets).toBe(0)
  })
})

/* ------------------------------------------------------------------ */
/* (b) Year-end close                                                  */
/* ------------------------------------------------------------------ */

/** A company with one month of real activity: 1,000 revenue against 400 cost. */
async function tradedCompany() {
  const book = await openBooks({ opening: 5_000_00 })
  const customer = await import("@/lib/books/sales").then((module) => module.createCustomer(OWNER, book.companyId, { name: "Trading Co" }))
  const { createInvoice } = await import("@/lib/books/sales")
  await createInvoice(OWNER, book.companyId, {
    customerId: customer.id,
    issueDate: "2026-03-05",
    lines: [{ description: "March work", qty: 1, unitPrice: 1_000_00 }],
  })
  const vendor = await import("@/lib/books/expenses").then((module) => module.createVendor(OWNER, book.companyId, { name: "Cost Co" }))
  const { createBill } = await import("@/lib/books/expenses")
  await createBill(OWNER, book.companyId, {
    vendorId: vendor.id,
    issueDate: "2026-03-06",
    lines: [{ description: "March cost", qty: 1, unitPrice: 400_00, accountId: book.accountId("5000") }],
  })
  return book
}

describe("(b) year-end close rolls profit into retained earnings", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("zeroes the P&L accounts and moves the profit to retained earnings", async () => {
    const book = await tradedCompany()
    // Before the year end the P&L is still open, which is correct: you close a year in
    // December, not in March.
    const before = await balanceSheet(OWNER, { companyId: book.companyId, asOf: periodEnd("2026-03") })
    expect(before.netIncomeToDate).toBe(600_00)

    const closed = await closeFiscalYear(OWNER, book.companyId, 2026)
    expect(closed.revenue).toBe(1_000_00)
    expect(closed.expense).toBe(400_00)
    expect(closed.netIncome).toBe(600_00)
    expect(closed.toRetained).toBe(true)

    // At the year end the P&L accounts are empty, so the trial balance has nothing left
    // in revenue or expense.
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: periodEnd("2026-12") })
    const pnlRows = tb.rows.filter((row) => ["revenue", "cogs", "expense", "other_income"].includes(row.type))
    for (const row of pnlRows) expect(row.balance, `${row.code} ${row.name}`).toBe(0)
    expect(tb.balanced).toBe(true)
  })

  it("leaves total equity and the balance sheet untouched", async () => {
    const book = await tradedCompany()
    const yearEnd = periodEnd("2026-12")
    const before = await balanceSheet(OWNER, { companyId: book.companyId, asOf: yearEnd })
    await closeFiscalYear(OWNER, book.companyId, 2026)
    const after = await balanceSheet(OWNER, { companyId: book.companyId, asOf: yearEnd })

    // Closing is a reclassification inside equity: assets, liabilities and total equity
    // are all identical, and the sheet still balances.
    expect(after.assets).toBe(before.assets)
    expect(after.liabilities).toBe(before.liabilities)
    expect(after.equityTotal).toBe(before.equityTotal)
    expect(after.balanced).toBe(true)
    expect(after.difference).toBe(0)

    // What moved is *which* part of equity holds it: retained earnings grew and the
    // unclosed profit shrank to nothing.
    expect(after.netIncomeToDate).toBe(0)
    expect(after.equity).toBe(before.equityTotal)
  })

  it("still reports the year's revenue on the income statement after the close", async () => {
    const book = await tradedCompany()
    await closeFiscalYear(OWNER, book.companyId, 2026)
    // The closing entry is excluded from the P&L, so a closed year still reads as the
    // year it was rather than collapsing to zero.
    const pnl = await profitAndLoss(OWNER, { companyId: book.companyId, from: "2026-03-01", to: periodEnd("2026-03"), compare: "none" })
    expect(pnl.revenue).toBe(1_000_00)
    expect(pnl.netIncome).toBe(600_00)
  })

  it("is idempotent: closing the same year twice posts one entry", async () => {
    const book = await tradedCompany()
    const first = await closeFiscalYear(OWNER, book.companyId, 2026)
    const second = await closeFiscalYear(OWNER, book.companyId, 2026)
    expect(second.journalId).toBe(first.journalId)
    const after = await balanceSheet(OWNER, { companyId: book.companyId, asOf: periodEnd("2026-12") })
    expect(after.netIncomeToDate).toBe(0)
    expect(after.balanced).toBe(true)
  })

  it("carries a loss out of the P&L just as it carries a profit", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-04-02",
      memo: "A month that lost money",
      lines: [
        { accountId: book.accountId("6500"), debit: 300_00 },
        { accountId: book.accountId("1000"), credit: 300_00 },
      ],
    })
    const closed = await closeFiscalYear(OWNER, book.companyId, 2026)
    expect(closed.netIncome).toBe(-300_00)
    expect(closed.toRetained).toBe(false)
    const sheet = await balanceSheet(OWNER, { companyId: book.companyId, asOf: periodEnd("2026-12") })
    expect(sheet.balanced).toBe(true)
    expect(sheet.netIncomeToDate).toBe(0)
  })

  it("refuses to close a year with nothing in the P&L accounts", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    await expect(closeFiscalYear(OWNER, book.companyId, 2026)).rejects.toThrow(/nothing in the profit and loss/)
  })

  it("needs the close capability, so a bookkeeper cannot close a year", async () => {
    const book = await tradedCompany()
    const bookkeeper = principal({ actorId: "hm_test_bk_year", companyIds: [book.companyId], name: "Bookkeeper" })
    await setBooksRole(OWNER, book.companyId, bookkeeper.actorId, "bookkeeper")
    await expect(closeFiscalYear(bookkeeper, book.companyId, 2026)).rejects.toThrow(/accountant role/)
  })

  it("derives the fiscal year window from the company's own year end", () => {
    expect(fiscalYearEndPeriod(2026, "12-31")).toBe("2026-12")
    expect(fiscalYearStart("2026-12")).toBe("2026-01-01")
    expect(fiscalYearEndPeriod(2026, "06-30")).toBe("2026-06")
    expect(fiscalYearStart("2026-06")).toBe("2025-07-01")
  })
})

/* ------------------------------------------------------------------ */
/* (c) A member is read-only by default                                */
/* ------------------------------------------------------------------ */

describe("(c) a company member is read-only by default", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("resolves a member with no grant to viewer", async () => {
    const book = await openBooks({ opening: 0 })
    const member = principal({ actorId: "hm_test_ro", companyIds: [book.companyId], name: "Read Only" })
    expect(await booksRoleFor(member, book.companyId)).toBe("viewer")
    // Reading is allowed; nothing that changes the books is.
    await expect(assertBooksCapability(member, book.companyId, "books.read")).resolves.toBe("viewer")
    for (const capability of ["books.write", "books.journal.post", "books.period.close", "books.void", "books.role.manage"] as const) {
      await expect(assertBooksCapability(member, book.companyId, capability), capability).rejects.toThrow(/role/)
    }
  })

  it("refuses a read-only member every kind of write, not just a journal", async () => {
    const book = await openBooks({ opening: 0 })
    const member = principal({ actorId: "hm_test_ro2", companyIds: [book.companyId], name: "Read Only" })
    const sales = await import("@/lib/books/sales")
    const expenses = await import("@/lib/books/expenses")
    const banking = await import("@/lib/books/banking")
    const operations = await import("@/lib/books/operations")
    const repo = await import("@/lib/books/repo")

    await expect(sales.createCustomer(member, book.companyId, { name: "Nope" })).rejects.toThrow(/bookkeeper role/)
    await expect(expenses.createVendor(member, book.companyId, { name: "Nope" })).rejects.toThrow(/bookkeeper role/)
    await expect(operations.saveBudget(member, book.companyId, { period: "2026-03", lines: [] })).rejects.toThrow(/bookkeeper role/)
    await expect(repo.createAccount(member, book.companyId, { code: "9999", name: "Nope", type: "expense", subtype: "expense" })).rejects.toThrow(/bookkeeper role/)
    await expect(
      banking.recordTransfer(member, book.companyId, { fromAccountId: book.accountId("1000"), toAccountId: book.accountId("1020"), date: "2026-03-01", amount: 1 }),
    ).rejects.toThrow(/bookkeeper role/)
  })

  it("gives a bookkeeper posting but not the close", async () => {
    const book = await openBooks({ opening: 0 })
    const bookkeeper = principal({ actorId: "hm_test_bk2", companyIds: [book.companyId], name: "Bookkeeper" })
    await setBooksRole(OWNER, book.companyId, bookkeeper.actorId, "bookkeeper")
    expect(await booksRoleFor(bookkeeper, book.companyId)).toBe("bookkeeper")
    await expect(assertBooksCapability(bookkeeper, book.companyId, "books.journal.post")).resolves.toBe("bookkeeper")
    await expect(assertBooksCapability(bookkeeper, book.companyId, "books.period.close")).rejects.toThrow(/accountant role/)
  })

  it("gives an accountant the close and a void, but not the granting of roles", async () => {
    const book = await openBooks({ opening: 0 })
    const accountant = principal({ actorId: "hm_test_acct2", companyIds: [book.companyId], name: "Accountant" })
    await setBooksRole(OWNER, book.companyId, accountant.actorId, "accountant")
    await expect(assertBooksCapability(accountant, book.companyId, "books.period.close")).resolves.toBe("accountant")
    await expect(assertBooksCapability(accountant, book.companyId, "books.void")).resolves.toBe("accountant")
    await expect(assertBooksCapability(accountant, book.companyId, "books.role.manage")).rejects.toThrow(/approver role/)
  })

  it("keeps a holdco owner an approver everywhere, with no grant at all", async () => {
    const book = await openBooks({ opening: 0 })
    expect(await booksRoleFor(OWNER, book.companyId)).toBe("approver")
    await expect(assertBooksCapability(OWNER, book.companyId, "books.role.manage")).resolves.toBe("approver")
  })

  it("refuses a member any role on a company outside their wall", async () => {
    const a = await openBooks({ opening: 0 })
    const b = await openBooks({ opening: 0 })
    const member = principal({ actorId: "hm_test_ro3", companyIds: [a.companyId], name: "Read Only" })
    expect(await booksRoleFor(member, b.companyId)).toBeNull()
    await expect(assertBooksCapability(member, b.companyId, "books.read")).rejects.toThrow(/outside your access/)
  })

  it("keeps the rendered gate and the server check on one rule", async () => {
    // The desks decide whether to render a form with `roleCan`, and the action decides
    // whether to accept it with `assertBooksCapability`. If the two ever drifted, a
    // session would see a button that always fails, or worse, be offered a write the
    // server would honour when it should not. This pins them together.
    const { roleCan, assertBooksCapability } = await import("@/lib/books/access")
    const book = await openBooks({ opening: 0 })
    const capabilities = ["books.read", "books.write", "books.journal.post", "books.period.close", "books.void", "books.role.manage"] as const
    const roles = ["viewer", "bookkeeper", "accountant", "approver"] as const
    for (const [index, role] of roles.entries()) {
      const actor = principal({ actorId: `hm_test_pair_${index}`, companyIds: [book.companyId], name: `Pair ${role}` })
      await setBooksRole(OWNER, book.companyId, actor.actorId, role)
      for (const capability of capabilities) {
        const rendered = roleCan(role, capability)
        let serverAllows = true
        try {
          await assertBooksCapability(actor, book.companyId, capability)
        } catch {
          serverAllows = false
        }
        expect(serverAllows, `${role} / ${capability}`).toBe(rendered)
      }
    }
    // And a session with no grant at all is a viewer on both sides.
    const ungranted = principal({ actorId: "hm_test_pair_none", companyIds: [book.companyId], name: "No grant" })
    expect(roleCan("viewer", "books.write")).toBe(false)
    await expect(assertBooksCapability(ungranted, book.companyId, "books.write")).rejects.toThrow(/bookkeeper role/)
  })
})
