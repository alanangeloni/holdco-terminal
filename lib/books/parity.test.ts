import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, openBooks, principal } from "@/lib/books/testing"
import { checkLines, postJournal, setClosingDate, unlockClosingDate } from "@/lib/books/ledger"
import { balanceSheet, pnlByClass, salesTaxReport, trialBalance, vendor1099Summary } from "@/lib/books/query"
import { createCustomer, createInvoice, createEstimate, convertEstimateToInvoice, recordPayment } from "@/lib/books/sales"
import { createBill, createVendor, createVendorCredit, convertPurchaseOrderToBill, createPurchaseOrder, listVendorCredits, listPurchaseOrders } from "@/lib/books/expenses"
import { createBankRule, importTransactions, linkBankAccount, listBankQueue, applyRulesToQueue, splitBankTransaction, recordTransfer } from "@/lib/books/banking"
import { createItem, createTaxRate, setBooksRole } from "@/lib/books/repo"
import { createRecurring, dueRecurring, runRecurring } from "@/lib/books/operations"
import { pricePayroll, runPayroll } from "@/lib/books/payroll"
import { addReceipt, auditTrail, listReceipts, matchReceipt } from "@/lib/books/receipts"
import { budgetVarianceSeries } from "@/lib/books/query"

/**
 * The parity suite: one test per feature the accounting pass added, all of them
 * driving the real domain function against a real company opened through the real
 * creation path. The point is not that a figure looks about right — it is that every
 * new posting balances, every report ties to the ledger, and every wall holds.
 */

/* ------------------------------------------------------------------ */
/* Bank rules, splits, transfers                                       */
/* ------------------------------------------------------------------ */

describe("bank rules and auto-categorization", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  async function linked(book: Awaited<ReturnType<typeof openBooks>>) {
    return linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
  }

  it("applies a description rule to the waiting queue and books the line", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    const bank = await linked(book)
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Cloudline hosting,-64.50\n2026-03-03,Unknown,-10.00\n`)
    await createBankRule(OWNER, book.companyId, {
      name: "Hosting",
      conditions: [{ field: "description", op: "contains", value: "cloudline" }],
      actions: { accountId: book.accountId("6300") },
      autoApply: true,
    })
    const result = await applyRulesToQueue(OWNER, book.companyId, bank.id)
    expect(result.applied).toBe(1)
    expect(result.posted).toBe(1)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "6300")?.balance).toBe(64_50)
    expect(tb.balanced).toBe(true)
    const waiting = await listBankQueue(OWNER, book.companyId, { status: ["imported"] })
    expect(waiting.length).toBe(1)
  })

  it("matches an amount range as well as a description", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    const bank = await linked(book)
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Fuel stop,-85.00\n2026-03-03,Fuel stop,-900.00\n`)
    await createBankRule(OWNER, book.companyId, {
      name: "Small fuel",
      conditions: [{ field: "description", op: "contains", value: "fuel" }, { field: "amount", op: "between", value: "50:200" }],
      actions: { accountId: book.accountId("6700") },
      autoApply: true,
    })
    const result = await applyRulesToQueue(OWNER, book.companyId, bank.id)
    expect(result.applied).toBe(1)
  })
})

describe("splitting one bank line", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("posts a balanced journal across several accounts, and the bank moves once", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    const bank = await linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Wholesale order,-300.00\n`)
    const [txn] = await listBankQueue(OWNER, book.companyId)
    const result = await splitBankTransaction(OWNER, book.companyId, txn.id, {
      lines: [
        { accountId: book.accountId("5000"), amount: 200_00 },
        { accountId: book.accountId("5200"), amount: 100_00 },
      ],
    })
    expect(result.parts).toBe(2)
    expect(result.total).toBe(300_00)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "5000")?.balance).toBe(200_00)
    expect(tb.rows.find((row) => row.code === "5200")?.balance).toBe(100_00)
    expect(tb.rows.find((row) => row.code === "1000")?.balance).toBe(5_000_00 - 300_00)
    expect(tb.balanced).toBe(true)
  })

  it("refuses a split whose parts do not add to the statement amount", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    const bank = await linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Order,-300.00\n`)
    const [txn] = await listBankQueue(OWNER, book.companyId)
    await expect(
      splitBankTransaction(OWNER, book.companyId, txn.id, {
        lines: [
          { accountId: book.accountId("5000"), amount: 200_00 },
          { accountId: book.accountId("5200"), amount: 99_00 },
        ],
      }),
    ).rejects.toThrow(/must agree to the cent/)
  })

  it("splits a deposit across two income accounts", async () => {
    const book = await openBooks({ opening: 0 })
    const bank = await linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Deposit,500.00\n`)
    const [txn] = await listBankQueue(OWNER, book.companyId)
    await splitBankTransaction(OWNER, book.companyId, txn.id, {
      lines: [
        { accountId: book.accountId("4000"), amount: 300_00 },
        { accountId: book.accountId("4100"), amount: 200_00 },
      ],
    })
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "4000")?.balance).toBe(300_00)
    expect(tb.rows.find((row) => row.code === "4100")?.balance).toBe(200_00)
    expect(tb.balanced).toBe(true)
  })
})

/* ------------------------------------------------------------------ */
/* Estimates, credit memos, partial payments                           */
/* ------------------------------------------------------------------ */

describe("estimates and partial payments", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("converts an estimate to an invoice with every line intact", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Quote Co" })
    const estimate = await createEstimate(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [
        { description: "Design", qty: 2, unitPrice: 500_00 },
        { description: "Build", qty: 1, unitPrice: 1_200_00 },
      ],
    })
    expect(estimate.status).toBe("draft")
    const invoice = await convertEstimateToInvoice(OWNER, book.companyId, estimate.id, { issueDate: "2026-03-05" })
    expect(invoice.total).toBe(2_200_00)
    expect(invoice.lines.length).toBe(2)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(2_200_00)
    expect(tb.balanced).toBe(true)
    // A second conversion is refused rather than posting twice.
    await expect(convertEstimateToInvoice(OWNER, book.companyId, estimate.id)).rejects.toThrow(/already become an invoice/)
  })

  it("applies a partial payment and leaves the rest open", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Partial Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Work", qty: 1, unitPrice: 1_000_00 }],
    })
    await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-03-10",
      amount: 400_00,
      applications: [{ invoiceId: invoice.id, amount: 400_00 }],
    })
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(600_00)
    expect(tb.rows.find((row) => row.code === "1000")?.balance).toBe(400_00)
    expect(tb.balanced).toBe(true)
  })
})

/* ------------------------------------------------------------------ */
/* Purchase orders, vendor credits, 1099                               */
/* ------------------------------------------------------------------ */

describe("purchase orders and vendor credits", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("converts a purchase order into a bill, posting the payable once", async () => {
    const book = await openBooks({ opening: 0 })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Parts Co" })
    const po = await createPurchaseOrder(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Parts", qty: 10, unitPrice: 50_00, accountId: book.accountId("5000") }],
    })
    const tbBefore = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tbBefore.rows.find((row) => row.code === "2000")).toBeUndefined()
    const bill = await convertPurchaseOrderToBill(OWNER, book.companyId, po.id, { issueDate: "2026-03-05" })
    expect(bill.total).toBe(500_00)
    const orders = await listPurchaseOrders(OWNER, book.companyId)
    expect(orders[0].status).toBe("converted")
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "2000")?.balance).toBe(500_00)
    expect(tb.rows.find((row) => row.code === "5000")?.balance).toBe(500_00)
    expect(tb.balanced).toBe(true)
  })

  it("posts a vendor credit as a contra cost and applies it to a bill", async () => {
    const book = await openBooks({ opening: 0 })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Credit Co" })
    const bill = await createBill(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Order", qty: 1, unitPrice: 900_00, accountId: book.accountId("5000") }],
    })
    const credit = await createVendorCredit(OWNER, book.companyId, {
      vendorId: vendor.id,
      date: "2026-03-10",
      amount: 300_00,
      accountId: book.accountId("5000"),
      bills: [{ billId: bill.id, amount: 300_00 }],
    })
    expect(credit.applied).toBe(300_00)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "2000")?.balance).toBe(600_00)
    expect(tb.rows.find((row) => row.code === "5000")?.balance).toBe(600_00)
    expect(tb.balanced).toBe(true)
    const credits = await listVendorCredits(OWNER, book.companyId)
    expect(credits.length).toBe(1)
  })
})

describe("1099 aggregation", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("aggregates qualifying payments and flags the ones at or above the threshold", async () => {
    const book = await openBooks({ opening: 0 })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Contractor", is1099: true, taxIdLast4: "7788" })
    const small = await createVendor(OWNER, book.companyId, { name: "Small Fish", is1099: true })
    await createBill(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Contract work", qty: 1, unitPrice: 700_00, accountId: book.accountId("6010") }],
    })
    await createBill(OWNER, book.companyId, {
      vendorId: small.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Small job", qty: 1, unitPrice: 100_00, accountId: book.accountId("6010") }],
    })
    const summary = await vendor1099Summary(OWNER, { companyId: book.companyId, year: 2026 })
    const big = summary.rows.find((row) => row.vendorId === vendor.id)
    const little = summary.rows.find((row) => row.vendorId === small.id)
    expect(big?.paid).toBe(700_00)
    expect(big?.meetsThreshold).toBe(true)
    expect(big?.taxIdLast4).toBe("7788")
    expect(little?.meetsThreshold).toBe(false)
    expect(summary.total).toBe(700_00)
    expect(summary.flaggedCount).toBe(1)
  })
})

/* ------------------------------------------------------------------ */
/* Recurring templates and the catalog                                 */
/* ------------------------------------------------------------------ */

describe("recurring templates and the run", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("runs a due recurring invoice, advances the next date, and posts a real receivable", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Retainer Co" })
    await createRecurring(OWNER, book.companyId, {
      kind: "invoice",
      name: "Monthly retainer",
      frequency: "monthly",
      nextDate: "2026-03-01",
      payload: { customerId: customer.id, termsDays: 30, lines: [{ description: "Retainer", qty: 1, unitPrice: 2_000_00 }] },
    })
    const due = await dueRecurring(OWNER, book.companyId, "2026-03-01")
    expect(due.length).toBe(1)
    const result = await runRecurring(OWNER, book.companyId, due[0].id)
    expect(result.kind).toBe("invoice")
    expect(result.nextDate).toBe("2026-04-01")
    // Nothing is due again until April.
    expect((await dueRecurring(OWNER, book.companyId, "2026-03-31")).length).toBe(0)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(2_000_00)
    expect(tb.balanced).toBe(true)
  })

  it("runs a recurring bill and posts a real payable", async () => {
    const book = await openBooks({ opening: 0 })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Lease Co" })
    await createRecurring(OWNER, book.companyId, {
      kind: "bill",
      name: "Monthly rent",
      frequency: "monthly",
      nextDate: "2026-03-01",
      payload: { vendorId: vendor.id, lines: [{ description: "Rent", qty: 1, unitPrice: 1_500_00, accountId: book.accountId("6100") }] },
    })
    const due = await dueRecurring(OWNER, book.companyId, "2026-03-01")
    await runRecurring(OWNER, book.companyId, due[0].id)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "6100")?.balance).toBe(1_500_00)
    expect(tb.rows.find((row) => row.code === "2000")?.balance).toBe(1_500_00)
    expect(tb.balanced).toBe(true)
  })
})

describe("the products and services catalog", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("prices an invoice line from a catalog item's income account and rate", async () => {
    const book = await openBooks({ opening: 0 })
    const item = await createItem(OWNER, book.companyId, {
      name: "Advisory hour",
      sku: "ADV-1",
      kind: "service",
      salesPrice: 250_00,
      incomeAccountId: book.accountId("4110"),
      taxable: false,
    })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Catalog Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ itemId: item.id, description: item.name, qty: 2, unitPrice: item.salesPrice }],
    })
    expect(invoice.total).toBe(500_00)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    // The line's income went to the item's own account, not the default revenue.
    expect(tb.rows.find((row) => row.code === "4110")?.balance).toBe(500_00)
    expect(tb.balanced).toBe(true)
  })
})

/* ------------------------------------------------------------------ */
/* Sales tax, P&L by class, budget variance                            */
/* ------------------------------------------------------------------ */

describe("sales tax liability", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("posts tax to the liability account and reports it by jurisdiction", async () => {
    const book = await openBooks({ opening: 0 })
    const rate = await createTaxRate(OWNER, book.companyId, { name: "Metro", bps: 825, isDefault: true, liabilityAccountId: book.accountId("2100") })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Taxed Co" })
    await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Taxable", qty: 1, unitPrice: 1_000_00, taxRateId: rate.id }],
    })
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "2100")?.balance).toBe(82_50)
    expect(tb.balanced).toBe(true)
    const report = await salesTaxReport(OWNER, { companyId: book.companyId, from: "2026-03-01", to: "2026-03-31" })
    expect(report.rows.length).toBe(1)
    expect(report.rows[0].name).toBe("Metro")
    expect(report.rows[0].taxCollected).toBe(82_50)
    expect(report.rows[0].taxableSales).toBe(1_000_00)
    // The report ties to the ledger's own liability balance.
    expect(report.liabilityBalance).toBe(82_50)
    expect(report.totals.net).toBe(82_50)
  })
})

describe("P&L by class", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("splits the P&L by the class tagged on each line, and reports the untagged remainder", async () => {
    const book = await openBooks({ opening: 0 })
    const { createDimension } = await import("@/lib/books/repo")
    const enterprise = await createDimension(OWNER, book.companyId, { kind: "class", name: "Enterprise" })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Class Co" })
    await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Enterprise work", qty: 1, unitPrice: 2_000_00, classId: enterprise.id }],
    })
    const byClass = await pnlByClass(OWNER, { companyId: book.companyId, from: "2026-03-01", to: "2026-03-31" })
    const row = byClass.rows.find((candidate) => candidate.classId === enterprise.id)
    expect(row?.revenue).toBe(2_000_00)
    expect(row?.netIncome).toBe(2_000_00)
    // Every row plus the untagged remainder is the company's own net income.
    const total = [...byClass.rows, byClass.unclassified].reduce((sum, candidate) => sum + candidate.netIncome, 0)
    expect(total).toBe(byClass.totals.netIncome)
  })
})

describe("budget variance series", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("puts the plan beside the result for each month", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Plan Co" })
    await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-05",
      lines: [{ description: "March", qty: 1, unitPrice: 5_000_00 }],
    })
    const { saveBudget } = await import("@/lib/books/operations")
    await saveBudget(OWNER, book.companyId, { period: "2026-03", lines: [{ accountId: book.accountId("4000"), amount: 4_000_00 }] })
    const series = await budgetVarianceSeries(OWNER, { companyId: book.companyId, from: "2026-01-01", to: "2026-03-31" })
    const march = series.find((row) => row.period === "2026-03")
    expect(march?.budget).toBe(4_000_00)
    expect(march?.actual).toBe(5_000_00)
    expect(march?.variance).toBe(1_000_00)
  })
})

/* ------------------------------------------------------------------ */
/* Payroll                                                             */
/* ------------------------------------------------------------------ */

describe("payroll register", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("prices withholdings from basis points, to the cent", () => {
    const priced = pricePayroll({ lines: [{ employee: "A", gross: 1_000_00 }], employeeTaxBps: 2_000, employerTaxBps: 750 })
    expect(priced.employeeTax).toBe(200_00)
    expect(priced.employerTax).toBe(75_00)
    expect(priced.net).toBe(800_00)
    // Gross plus employer tax equals withholdings plus net pay: the entry balances.
    expect(priced.gross + priced.employerTax).toBe(priced.employeeTax + priced.employerTax + priced.net)
  })

  it("posts one balanced journal: wages and employer tax against withholdings and net pay", async () => {
    const book = await openBooks({ opening: 10_000_00 })
    const run = await runPayroll(OWNER, book.companyId, {
      date: "2026-03-31",
      memo: "March payroll",
      employeeTaxBps: 2_000,
      employerTaxBps: 750,
      lines: [
        { employee: "A", gross: 1_000_00 },
        { employee: "B", gross: 2_000_00 },
      ],
    })
    expect(run.gross).toBe(3_000_00)
    expect(run.employeeTax).toBe(600_00)
    expect(run.employerTax).toBe(225_00)
    expect(run.net).toBe(2_400_00)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    // Gross wages plus employer tax sit in payroll expense.
    expect(tb.rows.find((row) => row.code === "6000")?.balance).toBe(3_225_00)
    // Withholdings and employer tax sit in the payroll liability.
    expect(tb.rows.find((row) => row.code === "2300")?.balance).toBe(825_00)
    // Net pay left the payroll cash account, which is a credit until it is funded.
    expect(tb.rows.find((row) => row.code === "1010")?.balance).toBe(-2_400_00)
    expect(tb.balanced).toBe(true)
  })

  it("refuses a second identical run for the same date", async () => {
    const book = await openBooks({ opening: 10_000_00 })
    const input = { date: "2026-03-31", memo: "March payroll", lines: [{ employee: "A", gross: 1_000_00 }] }
    await runPayroll(OWNER, book.companyId, input)
    await expect(runPayroll(OWNER, book.companyId, input)).rejects.toThrow(/already on the books/)
  })
})

/* ------------------------------------------------------------------ */
/* Period lock and the audit trail                                     */
/* ------------------------------------------------------------------ */

describe("the closing date", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("refuses a journal, an invoice, and a bill dated on or before the closing date", async () => {
    const book = await openBooks({ opening: 1_000_00, openingDate: "2026-01-01" })
    await setClosingDate(OWNER, book.companyId, { closingDate: "2026-02-28", note: "February reviewed" })
    await expect(
      postJournal(OWNER, {
        companyId: book.companyId,
        date: "2026-02-15",
        memo: "Back-dated",
        lines: [
          { accountId: book.accountId("6800"), debit: 100 },
          { accountId: book.accountId("1000"), credit: 100 },
        ],
      }),
    ).rejects.toThrow(/on or before the closing date/)

    const customer = await createCustomer(OWNER, book.companyId, { name: "Late Co" })
    await expect(
      createInvoice(OWNER, book.companyId, { customerId: customer.id, issueDate: "2026-02-10", lines: [{ description: "x", qty: 1, unitPrice: 100 }] }),
    ).rejects.toThrow(/closing date/)

    const vendor = await createVendor(OWNER, book.companyId, { name: "Late Vendor" })
    await expect(
      createBill(OWNER, book.companyId, {
        vendorId: vendor.id,
        issueDate: "2026-02-10",
        lines: [{ description: "x", qty: 1, unitPrice: 100, accountId: book.accountId("6800") }],
      }),
    ).rejects.toThrow(/closing date/)

    // A date after the lock still posts.
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-03-01",
      memo: "Current month",
      lines: [
        { accountId: book.accountId("6800"), debit: 100 },
        { accountId: book.accountId("1000"), credit: 100 },
      ],
    })
    expect(posted.status).toBe("posted")
  })

  it("unlocks only for a HoldCo owner, and leaves the date on the record", async () => {
    const book = await openBooks({ opening: 1_000_00 })
    await setClosingDate(OWNER, book.companyId, { closingDate: "2026-02-28" })
    const accountant = principal({ actorId: "hm_bookkeeper", companyIds: [book.companyId], role: "member" })
    await setBooksRole(OWNER, book.companyId, accountant.actorId, "accountant")
    await expect(unlockClosingDate(accountant, book.companyId, "try")).rejects.toThrow(/HoldCo owner or admin/)
    const unlocked = await unlockClosingDate(OWNER, book.companyId, "An approved correction")
    expect(unlocked?.unlocked).toBe(true)
    expect(unlocked?.closingDate).toBe("2026-02-28")
    expect(unlocked?.unlockReason).toBe("An approved correction")
    // A back-dated entry posts again now that the books are unlocked.
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-02-10",
      memo: "Correction",
      lines: [
        { accountId: book.accountId("6800"), debit: 100 },
        { accountId: book.accountId("1000"), credit: 100 },
      ],
    })
    expect(posted.status).toBe("posted")
  })

  it("blocks a void dated inside the lock", async () => {
    const book = await openBooks({ opening: 1_000_00 })
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-02-10",
      memo: "Before the lock",
      lines: [
        { accountId: book.accountId("6800"), debit: 100 },
        { accountId: book.accountId("1000"), credit: 100 },
      ],
    })
    await setClosingDate(OWNER, book.companyId, { closingDate: "2026-02-28" })
    const { voidJournal } = await import("@/lib/books/ledger")
    await expect(voidJournal(OWNER, book.companyId, posted.id, "mistake")).rejects.toThrow(/closing date/)
  })
})

describe("the receipt inbox and the audit trail", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("adds a receipt, matches it to a bill, and records both on the trail", async () => {
    const book = await openBooks({ opening: 0 })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Receipt Co" })
    const bill = await createBill(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Supplies", qty: 1, unitPrice: 120_00, accountId: book.accountId("6800") }],
    })
    const receipt = await addReceipt(OWNER, book.companyId, { date: "2026-03-01", amount: 120_00, memo: "Office supplies", vendorId: vendor.id })
    const inbox = await listReceipts(OWNER, book.companyId, { status: ["unmatched"] })
    expect(inbox.length).toBe(1)
    await matchReceipt(OWNER, book.companyId, receipt.id, { entity: "bill", id: bill.id })
    const after = await listReceipts(OWNER, book.companyId)
    expect(after[0].status).toBe("matched")
    expect(after[0].matchedId).toBe(bill.id)
    const trail = await auditTrail(OWNER, book.companyId, { limit: 50 })
    expect(trail.some((row) => row.action === "receipt.added")).toBe(true)
    expect(trail.some((row) => row.action === "receipt.matched")).toBe(true)
  })

  it("keeps a before and after on a change, so the trail says what moved", async () => {
    const book = await openBooks({ opening: 0 })
    await setClosingDate(OWNER, book.companyId, { closingDate: "2026-02-28" })
    await setClosingDate(OWNER, book.companyId, { closingDate: "2026-03-31" })
    const trail = await auditTrail(OWNER, book.companyId, { limit: 20 })
    const moved = trail.find((row) => row.action === "closing_date.set" && row.before.includes("2026-02-28"))
    expect(moved).toBeTruthy()
    expect(moved?.after).toContain("2026-03-31")
  })
})

/* ------------------------------------------------------------------ */
/* The viewer wall                                                     */
/* ------------------------------------------------------------------ */

describe("a viewer is refused every new write", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("refuses a viewer the bank rule, the split, the payroll, the closing date, and a receipt", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    const viewer = principal({ actorId: "hm_viewer", companyIds: [book.companyId], role: "member" })
    const bank = await linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Line,-100.00\n`)
    const [txn] = await listBankQueue(OWNER, book.companyId)

    await expect(
      createBankRule(viewer, book.companyId, { name: "x", conditions: [{ field: "description", op: "contains", value: "x" }], actions: {} }),
    ).rejects.toThrow(/needs the bookkeeper role/)
    await expect(applyRulesToQueue(viewer, book.companyId)).rejects.toThrow(/needs the bookkeeper role/)
    await expect(splitBankTransaction(viewer, book.companyId, txn.id, { lines: [] })).rejects.toThrow(/needs the bookkeeper role/)
    await expect(runPayroll(viewer, book.companyId, { date: "2026-03-31", lines: [{ employee: "A", gross: 100 }] })).rejects.toThrow(/needs the bookkeeper role/)
    await expect(setClosingDate(viewer, book.companyId, { closingDate: "2026-02-28" })).rejects.toThrow(/needs the accountant role/)
    await expect(addReceipt(viewer, book.companyId, { date: "2026-03-01", amount: 100 })).rejects.toThrow(/needs the bookkeeper role/)
    await expect(createVendorCredit(viewer, book.companyId, { vendorId: "x", date: "2026-03-01", amount: 100 })).rejects.toThrow(/needs the bookkeeper role/)
    await expect(
      createPurchaseOrder(viewer, book.companyId, { vendorId: "x", issueDate: "2026-03-01", lines: [{ description: "x", qty: 1, unitPrice: 1 }] }),
    ).rejects.toThrow(/needs the bookkeeper role/)
  })

  it("keeps a viewer able to read every new report", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    const viewer = principal({ actorId: "hm_viewer2", companyIds: [book.companyId], role: "member" })
    const tax = await salesTaxReport(viewer, { companyId: book.companyId, from: "2026-03-01", to: "2026-03-31" })
    expect(tax.rows).toEqual([])
    const byClass = await pnlByClass(viewer, { companyId: book.companyId, from: "2026-03-01", to: "2026-03-31" })
    expect(byClass.totals.netIncome).toBe(0)
    const nec = await vendor1099Summary(viewer, { companyId: book.companyId, year: 2026 })
    expect(nec.rows).toEqual([])
  })

  it("keeps a viewer out of another company's books entirely", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    const other = await openBooks({ opening: 5_000_00 })
    const viewer = principal({ actorId: "hm_viewer3", companyIds: [book.companyId], role: "member" })
    await expect(salesTaxReport(viewer, { companyId: other.companyId, from: "2026-03-01", to: "2026-03-31" })).rejects.toThrow(/outside your access/)
    await expect(setClosingDate(viewer, other.companyId, { closingDate: "2026-02-28" })).rejects.toThrow(/outside your access/)
  })
})

/* ------------------------------------------------------------------ */
/* The invariants the whole suite rests on                             */
/* ------------------------------------------------------------------ */

describe("the ledger invariants survive the new features", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("stays balanced and ties after a month of every new kind of activity", async () => {
    const book = await openBooks({ opening: 50_000_00 })
    const rate = await createTaxRate(OWNER, book.companyId, { name: "State", bps: 600, isDefault: true })
    const { createDimension } = await import("@/lib/books/repo")
    const cls = await createDimension(OWNER, book.companyId, { kind: "class", name: "Core Operations" })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Everything Co" })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Everything Vendor", is1099: true, taxIdLast4: "1234" })

    // An estimate that becomes an invoice with tax, on a class.
    const estimate = await createEstimate(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Program", qty: 1, unitPrice: 3_000_00, taxRateId: rate.id, classId: cls.id }],
    })
    const invoice = await convertEstimateToInvoice(OWNER, book.companyId, estimate.id, { issueDate: "2026-03-02" })
    await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-03-15",
      amount: 1_500_00,
      applications: [{ invoiceId: invoice.id, amount: 1_500_00 }],
    })
    // A purchase order that becomes a bill, a vendor credit, and a payroll run.
    const po = await createPurchaseOrder(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Contract", qty: 1, unitPrice: 800_00, accountId: book.accountId("6010"), classId: cls.id }],
    })
    await convertPurchaseOrderToBill(OWNER, book.companyId, po.id, { issueDate: "2026-03-05" })
    await createVendorCredit(OWNER, book.companyId, { vendorId: vendor.id, date: "2026-03-10", amount: 200_00, accountId: book.accountId("6010") })
    await runPayroll(OWNER, book.companyId, { date: "2026-03-31", lines: [{ employee: "A", gross: 2_000_00 }] })
    // A bank import, a rule, a split, and a transfer.
    const bank = await linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
    await createBankRule(OWNER, book.companyId, {
      name: "Hosting",
      conditions: [{ field: "description", op: "contains", value: "cloudline" }],
      actions: { accountId: book.accountId("6300") },
      autoApply: true,
    })
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-20,Cloudline hosting,-50.00\n2026-03-21,Mixed order,-300.00\n`)
    await applyRulesToQueue(OWNER, book.companyId, bank.id)
    const [mixed] = await listBankQueue(OWNER, book.companyId, { status: ["imported"] })
    await splitBankTransaction(OWNER, book.companyId, mixed.id, {
      lines: [
        { accountId: book.accountId("5000"), amount: 180_00 },
        { accountId: book.accountId("5200"), amount: 120_00 },
      ],
    })
    await recordTransfer(OWNER, book.companyId, { fromAccountId: book.accountId("1000"), toAccountId: book.accountId("1020"), date: "2026-03-25", amount: 1_000_00 })

    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.net).toBe(0)
    expect(tb.balanced).toBe(true)
    const sheet = await balanceSheet(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(sheet.balanced).toBe(true)
    expect(sheet.difference).toBe(0)
    // And every line of the journal is still a valid two-sided entry.
    const journals = await import("@/lib/books/ledger").then((module) => module.listJournals(OWNER, book.companyId, { limit: 500 }))
    for (const journal of journals) {
      const check = checkLines(journal.lines.map((line) => ({ accountId: line.accountId, debit: line.debit, credit: line.credit })))
      expect(check.ok, `${journal.number}: ${check.problems.join(" ")}`).toBe(true)
    }
  })
})
