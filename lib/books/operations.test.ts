import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, openBooks } from "@/lib/books/testing"
import {
  advanceDate,
  consumeFifo,
  createFixedAsset,
  createProject,
  createRecurring,
  dueRecurring,
  inventoryValuation,
  invoiceTime,
  issueStock,
  listFixedAssets,
  logTime,
  monthlyDepreciation,
  projectCosting,
  receiveStock,
  runDepreciation,
  runRecurring,
  saveBudget,
} from "@/lib/books/operations"
import { createItem, createTaxRate } from "@/lib/books/repo"
import { createCustomer, createInvoice } from "@/lib/books/sales"
import { balanceSheet, budgetVsActual, trialBalance } from "@/lib/books/query"

describe("straight-line depreciation math", () => {
  it("spreads the base evenly and lands exactly on salvage", () => {
    const { monthly } = monthlyDepreciation(12_000_00, 0, 60)
    expect(monthly).toBe(200_00)
    expect(monthly * 60).toBe(12_000_00)
  })

  it("puts the remainder in the final month so nothing is lost to rounding", () => {
    const cost = 1_000_00
    const salvage = 100_00
    const life = 7
    const { monthly, lastMonth } = monthlyDepreciation(cost, salvage, life)
    const base = cost - salvage
    // The even rate floors, so a life of even payments would fall short of the base.
    expect(monthly * life).toBeLessThan(base)
    expect(lastMonth).toBeGreaterThan(monthly)
    // Monthly for every month but the last, then the remainder, lands exactly on the base.
    expect(monthly * (life - 1) + lastMonth).toBe(base)
    expect(monthly * life + (lastMonth - monthly)).toBe(base)
  })

  it("never depreciates below salvage", () => {
    const { monthly, lastMonth } = monthlyDepreciation(500_00, 500_00, 24)
    expect(monthly).toBe(0)
    expect(lastMonth).toBe(0)
  })
})

describe("depreciation runs", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("charges one month and leaves net book value at cost minus the charge", async () => {
    const book = await openBooks({ opening: 50_000_00 })
    const asset = await createFixedAsset(OWNER, book.companyId, {
      name: "Forklift",
      acquiredOn: "2026-01-01",
      cost: 12_000_00,
      salvage: 0,
      lifeMonths: 60,
    })
    const run = await runDepreciation(OWNER, book.companyId, "2026-01")
    expect(run.posted.length).toBe(1)
    expect(run.total).toBe(200_00)
    const [listed] = await listFixedAssets(OWNER, book.companyId)
    expect(listed.charged).toBe(200_00)
    expect(listed.netBookValue).toBe(12_000_00 - 200_00)
    expect(asset.netBookValue).toBe(12_000_00)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-01-31" })
    expect(tb.rows.find((row) => row.code === "7000")?.balance).toBe(200_00)
    expect(tb.rows.find((row) => row.code === "1690")?.balance).toBe(-200_00)
    expect(tb.balanced).toBe(true)
  })

  it("does not charge the same month twice", async () => {
    const book = await openBooks({ opening: 50_000_00 })
    await createFixedAsset(OWNER, book.companyId, { name: "Van", acquiredOn: "2026-01-01", cost: 6_000_00, lifeMonths: 60 })
    await runDepreciation(OWNER, book.companyId, "2026-02")
    const second = await runDepreciation(OWNER, book.companyId, "2026-02")
    expect(second.posted.length).toBe(0)
    expect(second.skipped.length).toBe(1)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.rows.find((row) => row.code === "7000")?.balance).toBe(100_00)
  })

  it("reaches salvage exactly after the full life", async () => {
    const book = await openBooks({ opening: 50_000_00 })
    await createFixedAsset(OWNER, book.companyId, { name: "Roaster", acquiredOn: "2026-01-01", cost: 1_000_00, salvage: 100_00, lifeMonths: 7 })
    for (let month = 1; month <= 7; month += 1) {
      await runDepreciation(OWNER, book.companyId, `2026-${String(month).padStart(2, "0")}`)
    }
    const [asset] = await listFixedAssets(OWNER, book.companyId)
    expect(asset.charged).toBe(900_00)
    expect(asset.netBookValue).toBe(100_00)
  })
})

describe("FIFO inventory", () => {
  it("takes the oldest layer first", () => {
    const result = consumeFifo(
      [
        { id: "b", acquiredOn: "2026-02-01", remainingMilli: 5_000, unitCost: 1_200 },
        { id: "a", acquiredOn: "2026-01-01", remainingMilli: 10_000, unitCost: 1_000 },
      ],
      12_000,
    )
    expect(result.consumed[0].layerId).toBe("a")
    expect(result.consumed[0].qtyMilli).toBe(10_000)
    expect(result.consumed[1].layerId).toBe("b")
    expect(result.consumed[1].qtyMilli).toBe(2_000)
    // 10 units at 10.00 plus 2 units at 12.00.
    expect(result.cost).toBe(10_000 + 2_400)
    expect(result.shortfallMilli).toBe(0)
  })

  it("reports a shortfall rather than inventing stock", () => {
    const result = consumeFifo([{ id: "a", acquiredOn: "2026-01-01", remainingMilli: 3_000, unitCost: 500 }], 5_000)
    expect(result.cost).toBe(1_500)
    expect(result.shortfallMilli).toBe(2_000)
  })

  it("skips exhausted layers", () => {
    const result = consumeFifo(
      [
        { id: "a", acquiredOn: "2026-01-01", remainingMilli: 0, unitCost: 100 },
        { id: "b", acquiredOn: "2026-02-01", remainingMilli: 2_000, unitCost: 200 },
      ],
      1_000,
    )
    expect(result.consumed.length).toBe(1)
    expect(result.consumed[0].layerId).toBe("b")
    expect(result.cost).toBe(200)
  })
})

describe("inventory posting", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("receives and issues stock, and the item value follows the FIFO cost", async () => {
    const book = await openBooks({ opening: 10_000_00 })
    const item = await createItem(OWNER, book.companyId, {
      name: "Beans",
      kind: "inventory",
      salesPrice: 20_00,
      trackInventory: true,
      inventoryAssetAccountId: book.accountId("1300"),
      expenseAccountId: book.accountId("5000"),
    })
    await receiveStock(OWNER, book.companyId, { itemId: item.id, qtyMilli: 10_000, unitCost: 1_000, date: "2026-01-01" })
    await receiveStock(OWNER, book.companyId, { itemId: item.id, qtyMilli: 10_000, unitCost: 1_500, date: "2026-02-01" })
    const issued = await issueStock(OWNER, book.companyId, { itemId: item.id, qtyMilli: 15_000, date: "2026-03-01" })
    // 10 at 10.00 then 5 at 15.00.
    expect(issued.cost).toBe(10_000 + 7_500)
    const valuation = await inventoryValuation(OWNER, book.companyId)
    expect(valuation[0].qtyMilli).toBe(5_000)
    expect(valuation[0].value).toBe(7_500)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "1300")?.balance).toBe(7_500)
    expect(tb.rows.find((row) => row.code === "5000")?.balance).toBe(17_500)
    expect(tb.balanced).toBe(true)
  })

  it("refuses an issue larger than what is on hand", async () => {
    const book = await openBooks({ opening: 10_000_00 })
    const item = await createItem(OWNER, book.companyId, {
      name: "Lids",
      kind: "inventory",
      salesPrice: 1_00,
      trackInventory: true,
      inventoryAssetAccountId: book.accountId("1300"),
    })
    await receiveStock(OWNER, book.companyId, { itemId: item.id, qtyMilli: 1_000, unitCost: 100 })
    await expect(issueStock(OWNER, book.companyId, { itemId: item.id, qtyMilli: 2_000 })).rejects.toThrow(/on hand/)
  })
})

describe("recurring templates", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("advances the schedule by frequency", () => {
    expect(advanceDate("2026-01-31", "monthly", 1)).toBe("2026-02-28")
    expect(advanceDate("2026-01-15", "quarterly", 1)).toBe("2026-04-15")
    expect(advanceDate("2026-01-15", "yearly", 1)).toBe("2027-01-15")
    expect(advanceDate("2026-01-15", "weekly", 2)).toBe("2026-01-29")
  })

  it("creates an invoice from a template and moves the next date on", async () => {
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
    const noneDue = await dueRecurring(OWNER, book.companyId, "2026-03-31")
    expect(noneDue.length).toBe(0)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-03-31" })
    expect(tb.rows.find((row) => row.code === "1100")?.balance).toBe(2_000_00)
  })

  it("posts a recurring journal and stops after its end date", async () => {
    const book = await openBooks({ opening: 0 })
    await createRecurring(OWNER, book.companyId, {
      kind: "journal",
      name: "Monthly accrual",
      frequency: "monthly",
      nextDate: "2026-03-31",
      endDate: "2026-03-31",
      payload: {
        memo: "Accrued utilities",
        journalLines: [
          { accountId: book.accountId("6200"), debit: 400_00 },
          { accountId: book.accountId("2200"), credit: 400_00 },
        ],
      },
    })
    const due = await dueRecurring(OWNER, book.companyId, "2026-03-31")
    await runRecurring(OWNER, book.companyId, due[0].id)
    const after = await dueRecurring(OWNER, book.companyId, "2026-12-31")
    expect(after.length).toBe(0)
  })
})

describe("time tracking and project costing", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("bills unbilled time onto an invoice and marks the entries billed", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Project Co" })
    const project = await createProject(OWNER, book.companyId, { name: "Site rebuild", customerId: customer.id, budgetAmount: 10_000_00 })
    await logTime(OWNER, book.companyId, { projectId: project.id, date: "2026-03-02", minutes: 120, rateCents: 15_000, personName: "Nora" })
    await logTime(OWNER, book.companyId, { projectId: project.id, date: "2026-03-03", minutes: 60, rateCents: 15_000, personName: "Nora" })
    await logTime(OWNER, book.companyId, { projectId: project.id, date: "2026-03-04", minutes: 60, rateCents: 20_000, personName: "Owen" })
    const costing = await projectCosting(OWNER, book.companyId, project.id)
    expect(costing.minutes).toBe(240)
    // 3 hours at 150.00 plus 1 hour at 200.00.
    expect(costing.value).toBe(45_000 + 20_000)
    expect(costing.unbilledValue).toBe(65_000)

    const invoice = await invoiceTime(OWNER, book.companyId, project.id, { issueDate: "2026-03-31" })
    expect(invoice.total).toBe(65_000)
    expect(invoice.lines.length).toBe(2)

    const after = await projectCosting(OWNER, book.companyId, project.id)
    expect(after.unbilledValue).toBe(0)
    expect(after.billedValue).toBe(65_000)

    // Nothing left to bill a second time.
    await expect(invoiceTime(OWNER, book.companyId, project.id)).rejects.toThrow(/no unbilled time/)
  })
})

describe("budget versus actual", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("compares the budget with the posted actuals", async () => {
    const book = await openBooks({ opening: 0 })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Budget Co" })
    await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-03-05",
      lines: [{ description: "March", qty: 1, unitPrice: 5_000_00 }],
    })
    await saveBudget(OWNER, book.companyId, {
      period: "2026-03",
      lines: [
        { accountId: book.accountId("4000"), amount: 6_000_00 },
        { accountId: book.accountId("6300"), amount: 500_00 },
      ],
    })
    const result = await budgetVsActual(OWNER, { companyId: book.companyId, from: "2026-03-01", to: "2026-03-31" })
    const revenue = result.rows.find((row) => row.code === "4000")
    expect(revenue?.budget).toBe(6_000_00)
    expect(revenue?.actual).toBe(5_000_00)
    expect(revenue?.variance).toBe(-1_000_00)
    const software = result.rows.find((row) => row.code === "6300")
    expect(software?.budget).toBe(500_00)
    expect(software?.actual).toBe(0)
  })
})

describe("balance sheet identity across a full month", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("stays balanced after a month of real activity", async () => {
    const book = await openBooks({ opening: 20_000_00 })
    const rate = await createTaxRate(OWNER, book.companyId, { name: "Tax", bps: 800, isDefault: true })
    const customer = await createCustomer(OWNER, book.companyId, { name: "Everything Co" })
    await createInvoice(OWNER, book.companyId, {
      customerId: customer.id,
      issueDate: "2026-04-02",
      lines: [{ description: "Work", qty: 4, unitPrice: 1_000_00, taxRateId: rate.id }],
    })
    await createFixedAsset(OWNER, book.companyId, { name: "Build-out", acquiredOn: "2026-04-05", cost: 4_000_00, lifeMonths: 40 })
    await runDepreciation(OWNER, book.companyId, "2026-04")
    await createItem(OWNER, book.companyId, { name: "Widget", kind: "inventory", salesPrice: 50_00, trackInventory: true, inventoryAssetAccountId: book.accountId("1300") })
    const sheet = await balanceSheet(OWNER, { companyId: book.companyId, asOf: "2026-04-30" })
    expect(sheet.balanced).toBe(true)
    expect(sheet.difference).toBe(0)
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-04-30" })
    expect(tb.net).toBe(0)
  })
})
