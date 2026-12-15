import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, openBooks } from "@/lib/books/testing"
import {
  applyRulesToQueue,
  categorizeTransaction,
  completeReconciliation,
  createBankRule,
  importTransactions,
  linkBankAccount,
  listBankQueue,
  matchTransaction,
  parseCsv,
  parseOfx,
  recordTransfer,
  reconciliationMath,
  setCleared,
  startReconciliation,
  suggestMatches,
  excludeTransaction,
} from "@/lib/books/banking"
import { createCustomer, createInvoice } from "@/lib/books/sales"
import { createBill, createVendor, payBills } from "@/lib/books/expenses"
import { trialBalance } from "@/lib/books/query"

describe("statement parsing", () => {
  it("reads a signed amount column", () => {
    const rows = parseCsv(`Date,Description,Amount\n2026-03-01,Customer payment,1200.00\n2026-03-02,Hosting,-64.50\n`)
    expect(rows.length).toBe(2)
    expect(rows[0].amount).toBe(120_000)
    expect(rows[1].amount).toBe(-6_450)
  })

  it("reads separate debit and credit columns", () => {
    const rows = parseCsv(`Date,Description,Debit,Credit\n03/01/2026,Deposit,,2500.00\n03/02/2026,Rent,1800.00,\n`)
    expect(rows[0].amount).toBe(250_000)
    expect(rows[1].amount).toBe(-180_000)
    expect(rows[0].date).toBe("2026-03-01")
  })

  it("honours quoted fields containing commas", () => {
    const rows = parseCsv(`Date,Description,Amount\n2026-03-01,"Fuel, diesel",-120.00\n`)
    expect(rows[0].description).toBe("Fuel, diesel")
    expect(rows[0].amount).toBe(-12_000)
  })

  it("refuses a file with no date column", () => {
    expect(() => parseCsv(`Description,Amount\nnothing,1.00\n`)).toThrow(/no date column/)
  })

  it("refuses a file with no amount at all", () => {
    expect(() => parseCsv(`Date,Description\n2026-03-01,nothing\n`)).toThrow(/no amount/)
  })

  it("reads an OFX statement with FITIDs", () => {
    const ofx = `<OFX><BANKTRANLIST>
      <STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260301<TRNAMT>1200.00<FITID>abc1<NAME>Harborline</STMTTRN>
      <STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260302<TRNAMT>-64.50<FITID>abc2<NAME>Cloudline</STMTTRN>
    </BANKTRANLIST></OFX>`
    const rows = parseOfx(ofx)
    expect(rows.length).toBe(2)
    expect(rows[0].externalId).toBe("abc1")
    expect(rows[0].amount).toBe(120_000)
    expect(rows[1].date).toBe("2026-03-02")
  })
})

describe("import", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  async function linked(book: Awaited<ReturnType<typeof openBooks>>) {
    return linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000"), mask: "4412" })
  }

  it("imports once and skips the same file twice", async () => {
    const book = await openBooks({ opening: 100_000_00 })
    const bank = await linked(book)
    const csv = `Date,Description,Amount\n2026-03-01,Customer payment,1200.00\n2026-03-02,Hosting,-64.50\n`
    const first = await importTransactions(OWNER, book.companyId, bank.id, csv)
    expect(first.imported).toBe(2)
    expect(first.skipped).toBe(0)
    const second = await importTransactions(OWNER, book.companyId, bank.id, csv)
    expect(second.imported).toBe(0)
    expect(second.skipped).toBe(2)
    const queue = await listBankQueue(OWNER, book.companyId)
    expect(queue.length).toBe(2)
  })

  it("applies an auto rule on import and skips the queue", async () => {
    const book = await openBooks({ opening: 0 })
    const bank = await linked(book)
    await createBankRule(OWNER, book.companyId, {
      name: "Cloudline hosting",
      conditions: [{ field: "description", op: "contains", value: "cloudline" }],
      actions: { accountId: book.accountId("6300") },
      autoApply: true,
    })
    const csv = `Date,Description,Amount\n2026-03-02,Cloudline hosting,-64.50\n2026-03-03,Unknown,-10.00\n`
    const result = await importTransactions(OWNER, book.companyId, bank.id, csv)
    expect(result.imported).toBe(2)
    expect(result.ruled).toBe(1)
    const queue = await listBankQueue(OWNER, book.companyId, { status: ["imported"] })
    expect(queue.length).toBe(1)
  })
})

describe("categorize, match, and the queue", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  async function linked(book: Awaited<ReturnType<typeof openBooks>>) {
    return linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
  }

  it("categorizing a withdrawal posts a balanced journal against the chosen account", async () => {
    const book = await openBooks({ opening: 100_000_00 })
    const bank = await linked(book)
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Cloudline hosting,-64.50\n`)
    const [txn] = await listBankQueue(OWNER, book.companyId)
    await categorizeTransaction(OWNER, book.companyId, txn.id, { accountId: book.accountId("6300"), memo: "Hosting March" })
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "6300")?.balance).toBe(64_50)
    expect(tb.rows.find((row) => row.code === "1000")?.balance).toBe(100_000_00 - 64_50)
    expect(tb.balanced).toBe(true)
  })

  it("categorizing a deposit debits cash and credits the chosen account", async () => {
    const book = await openBooks({ opening: 0 })
    const bank = await linked(book)
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Customer deposit,500.00\n`)
    const [txn] = await listBankQueue(OWNER, book.companyId)
    await categorizeTransaction(OWNER, book.companyId, txn.id, { accountId: book.accountId("4000") })
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "1000")?.balance).toBe(500_00)
    expect(tb.rows.find((row) => row.code === "4000")?.balance).toBe(500_00)
    expect(tb.net).toBe(0)
  })

  it("suggests a match for an invoice payment already in the books, and accepts it", async () => {
    const book = await openBooks({ opening: 0 })
    const bank = await linked(book)
    const customer = await createCustomer(OWNER, book.companyId, { name: "Harborline" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ description: "March work", qty: 1, unitPrice: 1_200_00 }],
    })
    const { recordPayment } = await import("@/lib/books/sales")
    await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-03-05",
      amount: 1_200_00,
      applications: [{ invoiceId: invoice.id, amount: 1_200_00 }],
    })
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-05,Harborline deposit,1200.00\n`)
    const suggestions = await suggestMatches(OWNER, book.companyId, bank.id)
    expect(suggestions.length).toBe(1)
    expect(suggestions[0].amount).toBe(1_200_00)
    const result = await matchTransaction(OWNER, book.companyId, suggestions[0].bankTxnId, suggestions[0].journalId)
    expect(result.status).toBe("matched")
    const queue = await listBankQueue(OWNER, book.companyId, { status: ["imported"] })
    expect(queue.length).toBe(0)
  })

  it("refuses a match whose amount does not agree with the statement", async () => {
    const book = await openBooks({ opening: 0 })
    const bank = await linked(book)
    const customer = await createCustomer(OWNER, book.companyId, { name: "Mismatch Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ description: "work", qty: 1, unitPrice: 900_00 }],
    })
    const { recordPayment } = await import("@/lib/books/sales")
    const payment = await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-03-05",
      amount: 900_00,
      applications: [{ invoiceId: invoice.id, amount: 900_00 }],
    })
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-05,Harborline,300.00\n`)
    const [txn] = await listBankQueue(OWNER, book.companyId)
    await expect(matchTransaction(OWNER, book.companyId, txn.id, payment.journalId)).rejects.toThrow(/does not move the bank account by the amount/)
  })

  it("excludes a bank fee the books do not care about", async () => {
    const book = await openBooks({ opening: 0 })
    const bank = await linked(book)
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Reversal,-1.00\n`)
    const [txn] = await listBankQueue(OWNER, book.companyId)
    await excludeTransaction(OWNER, book.companyId, txn.id, "duplicate of a bank-side correction")
    const queue = await listBankQueue(OWNER, book.companyId, { status: ["imported"] })
    expect(queue.length).toBe(0)
  })

  it("applies rules to a queue that was imported before the rule existed", async () => {
    const book = await openBooks({ opening: 0 })
    const bank = await linked(book)
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-02,Dock 14 rent,-2000.00\n`)
    await createBankRule(OWNER, book.companyId, {
      name: "Rent",
      conditions: [{ field: "description", op: "contains", value: "rent" }],
      actions: { accountId: book.accountId("6100") },
      autoApply: true,
    })
    const result = await applyRulesToQueue(OWNER, book.companyId, bank.id)
    expect(result.applied).toBe(1)
  })
})

describe("reconciliation math", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  /**
   * A statement that ties exactly: opening 10,000.00, one deposit of 500.00 in the
   * books and on the statement, one check for 200.00 in the books and on the
   * statement, closing 10,300.00.
   */
  async function scenario() {
    const book = await openBooks({ opening: 10_000_00 })
    const bank = await linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Deposit Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ description: "work", qty: 1, unitPrice: 500_00 }],
    })
    const { recordPayment } = await import("@/lib/books/sales")
    const payment = await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-03-10",
      amount: 500_00,
      applications: [{ invoiceId: invoice.id, amount: 500_00 }],
    })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Dock 14" })
    const bill = await createBill(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-03-01",
      lines: [{ description: "Rent", qty: 1, unitPrice: 200_00, accountId: book.accountId("6100") }],
    })
    const billPayment = await payBills(OWNER, book.companyId, {
      vendorId: vendor.id,
      date: "2026-03-20",
      applications: [{ billId: bill.id, amount: 200_00 }],
    })
    // The statement shows both movements.
    await importTransactions(
      OWNER,
      book.companyId,
      bank.id,
      `Date,Description,Amount\n2026-03-10,Deposit Co,500.00\n2026-03-20,Dock 14 rent,-200.00\n`,
    )
    const queue = await listBankQueue(OWNER, book.companyId)
    const suggestions = await suggestMatches(OWNER, book.companyId, bank.id)
    for (const suggestion of suggestions) await matchTransaction(OWNER, book.companyId, suggestion.bankTxnId, suggestion.journalId)
    return { book, bank, queue, payment, billPayment, closing: 10_300_00 }
  }

  it("balances when every statement line is in the books", async () => {
    const { book, bank, closing } = await scenario()
    const math = await reconciliationMath(book.companyId, bank.id, "2026-03-01", "2026-03-31", closing, [])
    expect(math.glBalance).toBe(closing)
    expect(math.uncleared).toBe(0)
    expect(math.outstanding).toBe(0)
    expect(math.reconciled).toBe(closing)
    expect(math.balanced).toBe(true)
    expect(math.difference).toBe(0)
  })

  it("shows a difference when the statement closing is wrong, and refuses to complete", async () => {
    const { book, bank } = await scenario()
    const recon = await startReconciliation(OWNER, book.companyId, {
      bankAccountId: bank.id,
      startDate: "2026-03-01",
      endDate: "2026-03-31",
      statementOpening: 10_000_00,
      statementClosing: 10_500_00,
    })
    expect(recon.math.balanced).toBe(false)
    expect(recon.math.difference).toBe(-200_00)
    await expect(completeReconciliation(OWNER, book.companyId, recon.id)).rejects.toThrow(/off by/)
  })

  it("counts a statement line with no journal as uncleared until it is booked", async () => {
    const { book, bank } = await scenario()
    await importTransactions(OWNER, book.companyId, bank.id, `Date,Description,Amount\n2026-03-25,Bank fee,-15.00\n`)
    // The fee is on the statement but not in the books yet.
    const math = await reconciliationMath(book.companyId, bank.id, "2026-03-01", "2026-03-31", 10_285_00, [])
    expect(math.glBalance).toBe(10_300_00)
    expect(math.uncleared).toBe(-15_00)
    expect(math.reconciled).toBe(10_285_00)
    expect(math.balanced).toBe(true)
  })

  it("counts a journal the statement never showed as outstanding", async () => {
    const { book, bank } = await scenario()
    // A check written and posted, but not yet presented at the bank.
    await recordTransfer(OWNER, book.companyId, {
      fromAccountId: book.accountId("1000"),
      toAccountId: book.accountId("1300"),
      date: "2026-03-28",
      amount: 150_00,
      memo: "Into inventory",
    })
    const math = await reconciliationMath(book.companyId, bank.id, "2026-03-01", "2026-03-31", 10_300_00, [])
    expect(math.glBalance).toBe(10_150_00)
    expect(math.outstanding).toBe(-150_00)
    expect(math.uncleared).toBe(0)
    // 10,150.00 - (-150.00) = 10,300.00, the statement's closing balance.
    expect(math.reconciled).toBe(10_300_00)
    expect(math.balanced).toBe(true)
  })

  it("completes a reconciliation that ties, and locks it afterwards", async () => {
    const { book, bank, closing } = await scenario()
    const recon = await startReconciliation(OWNER, book.companyId, {
      bankAccountId: bank.id,
      startDate: "2026-03-01",
      endDate: "2026-03-31",
      statementOpening: 10_000_00,
      statementClosing: closing,
    })
    let current = recon
    for (const txn of current.transactions) current = await setCleared(OWNER, book.companyId, recon.id, txn.id, true)
    expect(current.clearedIds.length).toBe(2)
    const completed = await completeReconciliation(OWNER, book.companyId, recon.id)
    expect(completed.status).toBe("completed")
    expect(completed.completedByName).toBe("Alan Angeloni")
    await expect(setCleared(OWNER, book.companyId, recon.id, current.transactions[0].id, false)).rejects.toThrow(/finished and locked/)
  })
})

describe("transfers", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("moves money between two accounts without touching income", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    await recordTransfer(OWNER, book.companyId, {
      fromAccountId: book.accountId("1000"),
      toAccountId: book.accountId("1020"),
      date: "2026-03-15",
      amount: 1_500_00,
    })
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "1000")?.balance).toBe(3_500_00)
    expect(tb.rows.find((row) => row.code === "1020")?.balance).toBe(1_500_00)
    expect(tb.rows.find((row) => row.code === "4000")).toBeUndefined()
    expect(tb.net).toBe(0)
  })

  it("refuses a transfer to the same account", async () => {
    const book = await openBooks({ opening: 5_000_00 })
    await expect(
      recordTransfer(OWNER, book.companyId, {
        fromAccountId: book.accountId("1000"),
        toAccountId: book.accountId("1000"),
        date: "2026-03-15",
        amount: 100,
      }),
    ).rejects.toThrow(/two different accounts/)
  })
})
