import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, openBooks, principal } from "@/lib/books/testing"
import {
  convertEstimateToInvoice,
  createCreditMemo,
  createCustomer,
  createEstimate,
  createInvoice,
  customerStatement,
  listInvoices,
  recordPayment,
  voidInvoice,
  voidPayment,
} from "@/lib/books/sales"
import { createTaxRate } from "@/lib/books/repo"
import { postJournal } from "@/lib/books/ledger"
import { createBill, createVendor, payBills, voidBill } from "@/lib/books/expenses"
import { apAging, arAging, balanceSheet, salesByCustomer, trialBalance } from "@/lib/books/query"

describe("invoices", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("posts a balanced journal and puts the total on accounts receivable", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Harborline" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-10",
      termsDays: 30,
      lines: [{ description: "February sites", qty: 2, unitPrice: 1_500_00 }],
    })
    expect(invoice.total).toBe(3_000_00)
    expect(invoice.status).toBe("open")
    expect(invoice.dueDate).toBe("2026-03-12")

    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.balanced).toBe(true)
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(3_000_00)
    expect(tb.rows.find((row) => row.code === "4000")?.balance).toBe(3_000_00)
  })

  it("adds sales tax to the total and credits the tax account", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Taxed Co" })
    const rate = await createTaxRate(OWNER, book.companyId, { name: "Portland", bps: 825, isDefault: true })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-10",
      lines: [{ description: "Goods", qty: 1, unitPrice: 1_000_00, taxRateId: rate.id }],
    })
    expect(invoice.subtotal).toBe(1_000_00)
    expect(invoice.taxTotal).toBe(82_50)
    expect(invoice.total).toBe(1_082_50)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.rows.find((row) => row.code === "2100")?.balance).toBe(82_50)
    expect(tb.net).toBe(0)
  })

  it("splits one invoice across two revenue lines and still balances", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Split Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-10",
      lines: [
        { description: "Retainer", qty: 1, unitPrice: 2_000_00, accountId: book.accountId("4110") },
        { description: "Project", qty: 3, unitPrice: 1_000_00, accountId: book.accountId("4120") },
      ],
    })
    expect(invoice.total).toBe(5_000_00)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.rows.find((row) => row.code === "4110")?.balance).toBe(2_000_00)
    expect(tb.rows.find((row) => row.code === "4120")?.balance).toBe(3_000_00)
    expect(tb.balanced).toBe(true)
  })

  it("rejects an invoice for a customer on another company's books", async () => {
    const a = await openBooks({ opening: 0 })
    const b = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, b.companyId, { name: "Other Co" })
    await expect(
      createInvoice(OWNER, a.companyId, {
        customerId: customer.id,
        issueDate: "2026-02-10",
        lines: [{ description: "x", qty: 1, unitPrice: 100 }],
      }),
    ).rejects.toThrow(/not on these books/)
  })

  it("voids an invoice, removes the receivable, and keeps the document", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Void Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-10",
      lines: [{ description: "work", qty: 1, unitPrice: 900_00 }],
    })
    await voidInvoice(OWNER, book.companyId, invoice.id, "wrong customer")
    const after = await listInvoices(OWNER, book.companyId)
    expect(after.length).toBe(1)
    expect(after[0].status).toBe("void")
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.rows.find((row) => row.code === "1100")?.balance ?? 0).toBe(0)
    expect(tb.balanced).toBe(true)
  })
})

describe("payments and applications", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  async function invoiced(book: Awaited<ReturnType<typeof openBooks>>, amount: number, description = "work") {
    const customer = await createCustomer(OWNER, book.companyId, { name: "Payer Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-01",
      termsDays: 30,
      lines: [{ description, qty: 1, unitPrice: amount }],
    })
    return { customer, invoice }
  }

  it("marks an invoice paid and clears it from A/R aging", async () => {
    const book = await openBooks({ opening: 0 })
    const { customer, invoice } = await invoiced(book, 1_200_00)
    await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-02-20",
      amount: 1_200_00,
      applications: [{ invoiceId: invoice.id, amount: 1_200_00 }],
    })
    const [after] = await listInvoices(OWNER, book.companyId)
    expect(after.status).toBe("paid")
    expect(after.amountPaid).toBe(1_200_00)
    const aging = await arAging(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(aging.totals.total).toBe(0)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    // The account keeps its activity but nets to zero, which is what a trial balance should show.
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(0)
    expect(tb.rows.find((row) => row.code === "1000")?.balance).toBe(1_200_00)
    expect(tb.balanced).toBe(true)
  })

  it("supports a partial payment and leaves the invoice partial", async () => {
    const book = await openBooks({ opening: 0 })
    const { customer, invoice } = await invoiced(book, 1_000_00)
    await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-02-20",
      amount: 400_00,
      applications: [{ invoiceId: invoice.id, amount: 400_00 }],
    })
    const [after] = await listInvoices(OWNER, book.companyId)
    expect(after.status).toBe("partial")
    const aging = await arAging(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(aging.totals.total).toBe(600_00)
  })

  it("refuses to apply more than the invoice is open for", async () => {
    const book = await openBooks({ opening: 0 })
    const { customer, invoice } = await invoiced(book, 500_00)
    await expect(
      recordPayment(OWNER, book.companyId, {
        customerId: customer.id,
        date: "2026-02-20",
        amount: 900_00,
        applications: [{ invoiceId: invoice.id, amount: 900_00 }],
      }),
    ).rejects.toThrow(/only has/)
  })

  it("splits one payment across two invoices", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Two Bills Co" })
    const first = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-01",
      lines: [{ description: "one", qty: 1, unitPrice: 300_00 }],
    })
    const second = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-02",
      lines: [{ description: "two", qty: 1, unitPrice: 700_00 }],
    })
    await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-02-20",
      amount: 1_000_00,
      applications: [
        { invoiceId: first.id, amount: 300_00 },
        { invoiceId: second.id, amount: 700_00 },
      ],
    })
    const invoices = await listInvoices(OWNER, book.companyId)
    expect(invoices.every((invoice) => invoice.status === "paid")).toBe(true)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(0)
    expect(tb.net).toBe(0)
  })

  it("voids a payment and reopens the invoice it paid", async () => {
    const book = await openBooks({ opening: 0 })
    const { customer, invoice } = await invoiced(book, 800_00)
    const payment = await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-02-20",
      amount: 800_00,
      applications: [{ invoiceId: invoice.id, amount: 800_00 }],
    })
    await voidPayment(OWNER, book.companyId, payment.id, "cheque bounced")
    const [after] = await listInvoices(OWNER, book.companyId)
    expect(after.status).toBe("open")
    expect(after.amountPaid).toBe(0)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(800_00)
    expect(tb.rows.find((row) => row.code === "1000")).toBeUndefined()
  })

  it("leaves an unapplied payment as a credit on the customer account", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Prepay Co" })
    await recordPayment(OWNER, book.companyId, { customerId: customer.id, date: "2026-02-20", amount: 250_00 })
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    // The receivable goes negative: that is a customer credit, and it is visible.
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(-250_00)
    expect(tb.balanced).toBe(true)
  })
})

describe("credit memos", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("credits a customer and reduces the invoice it applies to", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Meno Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-01",
      lines: [{ description: "work", qty: 1, unitPrice: 1_000_00 }],
    })
    await createCreditMemo(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-02-15",
      amount: 150_00,
      reason: "service credit",
      invoices: [{ invoiceId: invoice.id, amount: 150_00 }],
    })
    const [after] = await listInvoices(OWNER, book.companyId)
    expect(after.creditTotal).toBe(150_00)
    expect(after.status).toBe("partial")
    const aging = await arAging(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(aging.totals.total).toBe(850_00)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.balanced).toBe(true)
  })
})

describe("estimates", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("carries every line from an estimate into the invoice", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Est Co" })
    const estimate = await createEstimate(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-01",
      lines: [
        { description: "Discovery", qty: 10, unitPrice: 200_00 },
        { description: "Build", qty: 1, unitPrice: 5_000_00 },
      ],
    })
    expect(estimate.total).toBe(7_000_00)
    const invoice = await convertEstimateToInvoice(OWNER, book.companyId, estimate.id, { issueDate: "2026-03-01" })
    expect(invoice.total).toBe(7_000_00)
    expect(invoice.lines.length).toBe(2)
    expect(invoice.estimateId).toBe(estimate.id)
    await expect(convertEstimateToInvoice(OWNER, book.companyId, estimate.id)).rejects.toThrow(/already become an invoice/)
  })
})

describe("A/R aging math", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("buckets each invoice by days past due at the as-of date", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Aging Co" })
    const make = (issueDate: string, dueDate: string, amount: number) =>
      createInvoice(OWNER, book.companyId, {
        customerId: customer.id,
        issueDate,
        dueDate,
        lines: [{ description: "work", qty: 1, unitPrice: amount }],
      })
    // As of 2026-06-30.
    await make("2026-06-20", "2026-07-20", 100_00) // not yet due -> current
    await make("2026-05-01", "2026-06-01", 200_00) // 29 days late -> 1-30
    await make("2026-04-01", "2026-05-01", 300_00) // 60 days late -> 31-60
    await make("2026-03-01", "2026-04-01", 400_00) // 90 days late -> 61-90
    await make("2026-01-01", "2026-02-01", 500_00) // 149 days late -> 90+

    const aging = await arAging(OWNER, { companyId: book.companyId, asOf: "2026-06-30" })
    expect(aging.totals.current).toBe(100_00)
    expect(aging.totals.d1_30).toBe(200_00)
    expect(aging.totals.d31_60).toBe(300_00)
    expect(aging.totals.d61_90).toBe(400_00)
    expect(aging.totals.d90_plus).toBe(500_00)
    expect(aging.totals.total).toBe(1_500_00)
  })

  it("leaves draft and void invoices out of aging", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Clean Co" })
    await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-06-20",
      lines: [{ description: "draft", qty: 1, unitPrice: 100_00 }],
      post: false,
    })
    const real = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-06-20",
      lines: [{ description: "real", qty: 1, unitPrice: 400_00 }],
    })
    await voidInvoice(OWNER, book.companyId, real.id, "noise")
    const aging = await arAging(OWNER, { companyId: book.companyId, asOf: "2026-06-30" })
    expect(aging.totals.total).toBe(0)
  })
})

describe("bills and A/P", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("posts a bill against an expense account and ages it", async () => {
    const book = await openBooks({ opening: 0 })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Cloudline", is1099: false })
    const bill = await createBill(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-01-15",
      dueDate: "2026-02-14",
      lines: [{ description: "Hosting", qty: 1, unitPrice: 640_00, accountId: book.accountId("6300") }],
    })
    expect(bill.total).toBe(640_00)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-01-31" })
    expect(tb.rows.find((row) => row.code === "6300")?.balance).toBe(640_00)
    expect(tb.rows.find((row) => row.code === "2000")?.balance).toBe(640_00)
    expect(tb.net).toBe(0)

    const aging = await apAging(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(aging.totals.d31_60).toBe(640_00)
    expect(aging.totals.total).toBe(640_00)
  })

  it("pays a bill and clears it from A/P aging", async () => {
    const book = await openBooks({ opening: 100_000_00 })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Dock 14" })
    const bill = await createBill(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-01-15",
      lines: [{ description: "Rent", qty: 1, unitPrice: 2_000_00, accountId: book.accountId("6100") }],
    })
    await payBills(OWNER, book.companyId, {
      vendorId: vendor.id,
      date: "2026-01-31",
      applications: [{ billId: bill.id, amount: 2_000_00 }],
    })
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-01-31" })
    expect(tb.rows.find((row) => row.code === "2000")?.balance).toBe(0)
    expect(tb.rows.find((row) => row.code === "1000")?.balance).toBe(98_000_00)
    const aging = await apAging(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(aging.totals.total).toBe(0)
    const sheet = await balanceSheet(OWNER, { companyId: book.companyId, asOf: "2026-01-31" })
    expect(sheet.balanced).toBe(true)
  })

  it("voids a bill and removes the payable", async () => {
    const book = await openBooks({ opening: 0 })
    const vendor = await createVendor(OWNER, book.companyId, { name: "Mistake Inc" })
    const bill = await createBill(OWNER, book.companyId, {
      vendorId: vendor.id,
      issueDate: "2026-01-15",
      lines: [{ description: "dup", qty: 1, unitPrice: 300_00, accountId: book.accountId("6500") }],
    })
    await voidBill(OWNER, book.companyId, bill.id, "duplicate entry")
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-01-31" })
    expect(tb.rows.find((row) => row.code === "2000")?.balance ?? 0).toBe(0)
    expect(tb.net).toBe(0)
  })
})

describe("document numbering", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("numbers each document kind with its own prefix", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Number Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-02-01",
      lines: [{ description: "work", qty: 1, unitPrice: 100_00 }],
    })
    expect(invoice.number).toMatch(/^INV-\d{4}$/)
    const payment = await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-02-02",
      amount: 100_00,
      applications: [{ invoiceId: invoice.id, amount: 100_00 }],
    })
    expect(payment.number).toMatch(/^PMT-\d{4}$/)
    const journal = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-02-03",
      memo: "numbering",
      lines: [
        { accountId: book.accountId("1000"), debit: 1 },
        { accountId: book.accountId("4000"), credit: 1 },
      ],
    })
    expect(journal.number).toMatch(/^JE-\d{4}$/)
    // Nothing anywhere in the app should carry an object's stringified form.
    expect(invoice.number).not.toContain("[object")
    expect(payment.number).not.toContain("[object")
    expect(journal.number).not.toContain("[object")
  })
})

describe("customer statements and sales by customer", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("runs a statement from invoices, payments, and credits in date order", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Statement Co" })
    const invoice = await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      lines: [{ description: "March", qty: 1, unitPrice: 1_000_00 }],
    })
    await recordPayment(OWNER, book.companyId, {
      customerId: customer.id,
      date: "2026-03-15",
      amount: 600_00,
      applications: [{ invoiceId: invoice.id, amount: 600_00 }],
    })
    await createCreditMemo(OWNER, book.companyId, { customerId: customer.id, date: "2026-03-20", amount: 100_00, reason: "goodwill" })
    const statement = await customerStatement(OWNER, book.companyId, customer.id, { from: "2026-03-01", to: "2026-03-31" })
    expect(statement.rows.length).toBe(3)
    expect(statement.closing).toBe(300_00)
    expect(statement.rows[0].kind).toBe("invoice")
    expect(statement.rows[1].kind).toBe("payment")
    expect(statement.rows[2].kind).toBe("credit")
  })

  it("ranks sales by customer and ignores drafts and voids", async () => {
    const book = await openBooks({ opening: 0 })
    const a = await createCustomer(OWNER, book.companyId, { name: "Big Co" })
    const b = await createCustomer(OWNER, book.companyId, { name: "Small Co" })
    await createInvoice(OWNER, book.companyId, { customerId: a.id, issueDate: "2026-03-01", lines: [{ description: "x", qty: 1, unitPrice: 5_000_00 }] })
    await createInvoice(OWNER, book.companyId, { customerId: b.id, issueDate: "2026-03-01", lines: [{ description: "x", qty: 1, unitPrice: 500_00 }] })
    const draft = await createInvoice(OWNER, book.companyId, { customerId: b.id, issueDate: "2026-03-01", lines: [{ description: "x", qty: 1, unitPrice: 9_000_00 }], post: false })
    await createInvoice(OWNER, book.companyId, { customerId: a.id, issueDate: "2026-03-02", lines: [{ description: "void me", qty: 1, unitPrice: 100_00 }] })
    const all = await listInvoices(OWNER, book.companyId)
    const voided = all.find((invoice) => invoice.total === 100_00)!
    await voidInvoice(OWNER, book.companyId, voided.id, "noise")
    void draft
    const rows = await salesByCustomer(OWNER, { companyId: book.companyId, from: "2026-03-01", to: "2026-03-31" })
    expect(rows[0].name).toBe("Big Co")
    expect(rows[0].amount).toBe(5_000_00)
    expect(rows.find((row) => row.name === "Small Co")?.amount).toBe(500_00)
  })
})

describe("member scoping on sales documents", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("never lists another company's invoices to a member", async () => {
    const a = await openBooks({ opening: 0 })
    const b = await openBooks({ opening: 0 })
    const customerA = await createCustomer(OWNER, a.companyId, { name: "A Co" })
    const customerB = await createCustomer(OWNER, b.companyId, { name: "B Co" })
    await createInvoice(OWNER, a.companyId, { customerId: customerA.id, issueDate: "2026-03-01", lines: [{ description: "a", qty: 1, unitPrice: 100_00 }] })
    await createInvoice(OWNER, b.companyId, { customerId: customerB.id, issueDate: "2026-03-01", lines: [{ description: "b", qty: 1, unitPrice: 200_00 }] })
    const memberA = principal({ actorId: "hm_member_a", companyIds: [a.companyId], name: "Member A" })
    const invoices = await listInvoices(memberA, a.companyId)
    expect(invoices.length).toBe(1)
    expect(invoices[0].total).toBe(100_00)
    await expect(listInvoices(memberA, b.companyId)).rejects.toThrow(/outside your access/)
  })
})
