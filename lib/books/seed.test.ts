import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, principal } from "@/lib/books/testing"
import { BOOKS_SEED_PERIOD, DEMOS, distribute, inCents, seedBooks } from "@/lib/books/seed"
import { apAging, arAging, balanceSheet, booksOverview, cashFlowStatement, companySummaries, profitAndLoss, trialBalance } from "@/lib/books/query"
import { listCompanies } from "@/lib/books/repo"
import { seed as seedBrowserBook } from "@/lib/seed"
import { SEED_AS_OF } from "@/lib/types"
import { periodEnd, shiftPeriod } from "@/lib/books/money"

/**
 * The point of these tests is the promise in the seed's header comment: the demo
 * ledger reconciles to the statements the rest of the terminal already shows. If
 * these pass, the Books figures cannot contradict the book.
 */
describe("demo seed", () => {
  beforeEach(async () => {
    await resetBooks()
    await seedBooks({ force: true })
  })

  it("opens one set of books per demo company, on the ids the terminal already uses", async () => {
    const companies = await listCompanies(OWNER)
    expect(companies.length).toBe(DEMOS.length)
    for (const demo of DEMOS) {
      expect(companies.some((company) => company.id === demo.companyId)).toBe(true)
    }
  })

  it("reconciles every demo company's balance sheet to that company's statement", async () => {
    const browser = seedBrowserBook()
    for (const demo of DEMOS) {
      const raw = browser.statements.find((row) => row.companyId === demo.companyId && row.period === SEED_AS_OF)
      expect(raw, `no statement for ${demo.companyId}`).toBeTruthy()
      // The book is in whole dollars; the ledger is in minor units.
      const statement = inCents(raw!)
      const sheet = await balanceSheet(OWNER, { companyId: demo.companyId, asOf: periodEnd(BOOKS_SEED_PERIOD) })
      expect(sheet.balanced, `${demo.companyId} balance sheet does not balance`).toBe(true)
      expect(sheet.assets, `${demo.companyId} assets`).toBe(statement.cash + statement.ar + statement.inventory + statement.otherAssets + statement.fixedAssets + statement.intangibles)
      expect(sheet.liabilities, `${demo.companyId} liabilities`).toBe(statement.ap + statement.accrued + statement.shortDebt + statement.longDebt)
      expect(sheet.equityTotal, `${demo.companyId} equity`).toBe(statement.equity)
    }
  })

  it("matches the seeded cash, receivable, and payable figures", async () => {
    const browser = seedBrowserBook()
    for (const demo of DEMOS) {
      const statement = inCents(browser.statements.find((row) => row.companyId === demo.companyId && row.period === SEED_AS_OF)!)
      const sheet = await balanceSheet(OWNER, { companyId: demo.companyId, asOf: periodEnd(BOOKS_SEED_PERIOD) })
      const find = (subtype: string) => sheet.sections.flatMap((section) => section.lines).filter((line) => line.subtype === subtype).reduce((sum, line) => sum + line.amount, 0)
      expect(find("cash"), `${demo.companyId} cash`).toBe(statement.cash)
      expect(find("receivable"), `${demo.companyId} A/R`).toBe(statement.ar)
      expect(find("payable"), `${demo.companyId} A/P`).toBe(statement.ap)
    }
  })

  it("nets every trial balance to zero and leaves no company out of balance", async () => {
    for (const demo of DEMOS) {
      const tb = await trialBalance(OWNER, { companyId: demo.companyId, asOf: periodEnd(BOOKS_SEED_PERIOD) })
      expect(tb.net, `${demo.companyId} trial balance`).toBe(0)
      expect(tb.balanced).toBe(true)
      expect(tb.totalDebit).toBe(tb.totalCredit)
    }
  })

  it("reports the closing month's profit in the same shape as the statement", async () => {
    const browser = seedBrowserBook()
    for (const demo of DEMOS) {
      const statement = inCents(browser.statements.find((row) => row.companyId === demo.companyId && row.period === SEED_AS_OF)!)
      const pnl = await profitAndLoss(OWNER, {
        companyId: demo.companyId,
        from: `${BOOKS_SEED_PERIOD}-01`,
        to: periodEnd(BOOKS_SEED_PERIOD),
        compare: "none",
      })
      // The seed posts the month's P&L from the statement, so revenue and net income
      // are the statement's own figures rather than a plausible-looking invention.
      const accountRevenue = pnl.sections.find((section) => section.key === "revenue")!.total
      expect(accountRevenue, `${demo.companyId} revenue`).toBe(statement.revenue)
      expect(pnl.netIncome, `${demo.companyId} net income`).toBe(statement.revenue - statement.cogs - statement.payroll - statement.marketing - statement.ga - statement.otherOpex - statement.interest - statement.tax)
    }
  })

  it("produces a cash flow statement whose three sections tie to the change in cash", async () => {
    for (const demo of DEMOS) {
      const from = `${shiftPeriod(BOOKS_SEED_PERIOD, -1)}-01`
      const flow = await cashFlowStatement(OWNER, { companyId: demo.companyId, from, to: periodEnd(BOOKS_SEED_PERIOD) })
      expect(flow.ties, `${demo.companyId} cash flow does not tie`).toBe(true)
      expect(flow.netChange).toBe(flow.actualChange)
      expect(flow.closingCash - flow.openingCash).toBe(flow.netChange)
    }
  })

  it("leaves demo documents on the books so the screens are not empty", async () => {
    const overview = await booksOverview(OWNER, { companyId: "c_northglass", period: BOOKS_SEED_PERIOD })
    expect(overview.ar).toBeGreaterThan(0)
    expect(overview.ap).toBeGreaterThan(0)
    expect(overview.balanced).toBe(true)
    expect(overview.unreviewedBankTxns).toBeGreaterThan(0)
  })

  it("scales the whole-dollar statements into minor units exactly once", async () => {
    // The rest of the terminal formats these figures with no decimal places, so the
    // seeded statements are dollars. If the ledger ever held dollars too, every Books
    // figure would read a hundred times smaller than the desk beside it.
    const browser = seedBrowserBook()
    for (const demo of DEMOS) {
      const dollars = browser.statements.find((row) => row.companyId === demo.companyId && row.period === SEED_AS_OF)!
      const pnl = await profitAndLoss(OWNER, {
        companyId: demo.companyId,
        from: `${BOOKS_SEED_PERIOD}-01`,
        to: periodEnd(BOOKS_SEED_PERIOD),
        compare: "none",
      })
      expect(pnl.revenue, `${demo.companyId} revenue is the statement in cents`).toBe(dollars.revenue * 100)
      expect(pnl.revenue / 100, `${demo.companyId} revenue in dollars`).toBe(dollars.revenue)
    }
  })

  it("ages the documents to exactly the receivable on the balance sheet", async () => {
    // A/R aging is read from the documents while the balance sheet is read from the
    // ledger. If the two disagree, a customer is being chased for a figure the books
    // do not carry — so this is asserted, not assumed.
    const browser = seedBrowserBook()
    for (const demo of DEMOS) {
      const statement = inCents(browser.statements.find((row) => row.companyId === demo.companyId && row.period === SEED_AS_OF)!)
      const aging = await arAging(OWNER, { companyId: demo.companyId, asOf: periodEnd(BOOKS_SEED_PERIOD) })
      expect(aging.totals.total, `${demo.companyId} A/R aging versus the balance sheet`).toBe(statement.ar)
    }
  })

  it("ages the bills to exactly the payable on the balance sheet", async () => {
    const browser = seedBrowserBook()
    for (const demo of DEMOS) {
      const statement = inCents(browser.statements.find((row) => row.companyId === demo.companyId && row.period === SEED_AS_OF)!)
      const aging = await apAging(OWNER, { companyId: demo.companyId, asOf: periodEnd(BOOKS_SEED_PERIOD) })
      expect(aging.totals.total, `${demo.companyId} A/P aging versus the balance sheet`).toBe(statement.ap)
    }
  })

  it("leaves a bank queue to work and a reconciliation that ties", async () => {
    const { listBankAccounts, listBankQueue, listReconciliations, getReconciliation } = await import("@/lib/books/banking")
    const banks = await listBankAccounts(OWNER, "c_helio")
    expect(banks.length).toBeGreaterThan(0)
    const queue = await listBankQueue(OWNER, "c_helio", { bankAccountId: banks[0].id })
    expect(queue.length).toBeGreaterThan(0)
    // Some lines are waiting for a person, which is what the review queue is for.
    expect(queue.some((row) => row.status === "imported")).toBe(true)
    const runs = await listReconciliations(OWNER, "c_helio", banks[0].id)
    expect(runs.length).toBeGreaterThan(0)
    const recon = await getReconciliation(OWNER, "c_helio", runs[0].id)
    expect(recon.math.balanced, `reconciliation does not tie: ${JSON.stringify(recon.math)}`).toBe(true)
    expect(recon.math.difference).toBe(0)
  })

  it("marks every demo row as demo data", async () => {
    const companies = await listCompanies(OWNER)
    expect(companies.every((company) => company.isDemo)).toBe(true)
  })

  it("runs once, so a reviewer's edits survive a restart", async () => {
    const again = await seedBooks()
    expect(again.seeded).toBe(false)
  })
})

describe("member scope over the seeded books", () => {
  beforeEach(async () => {
    await resetBooks()
    await seedBooks({ force: true })
  })

  it("shows a member only their own company's numbers", async () => {
    const elena = principal({ actorId: "hm_elena", companyIds: ["c_northglass"], name: "Elena Voss" })
    const sheet = await balanceSheet(elena, { asOf: periodEnd(BOOKS_SEED_PERIOD) })
    const browser = seedBrowserBook()
    const northglass = inCents(browser.statements.find((row) => row.companyId === "c_northglass" && row.period === SEED_AS_OF)!)
    expect(sheet.assets).toBe(northglass.cash + northglass.ar + northglass.inventory + northglass.otherAssets + northglass.fixedAssets + northglass.intangibles)
    // And nothing from a company they are not in.
    const summary = await companySummaries(elena, { from: `${BOOKS_SEED_PERIOD}-01`, to: periodEnd(BOOKS_SEED_PERIOD) })
    expect(summary.map((row) => row.companyId)).toEqual(["c_northglass"])
  })

  it("refuses a member the consolidated view", async () => {
    const elena = principal({ actorId: "hm_elena", companyIds: ["c_northglass"], name: "Elena Voss" })
    await expect(profitAndLoss(elena, { consolidated: true, from: `${BOOKS_SEED_PERIOD}-01`, to: periodEnd(BOOKS_SEED_PERIOD) })).rejects.toThrow(/holdco owners and admins/)
  })

  it("gives the owner every company and a consolidated rollup", async () => {
    const summary = await companySummaries(OWNER, { from: `${BOOKS_SEED_PERIOD}-01`, to: periodEnd(BOOKS_SEED_PERIOD) })
    expect(summary.length).toBe(DEMOS.length)
    const consolidated = await profitAndLoss(OWNER, { consolidated: true, from: `${BOOKS_SEED_PERIOD}-01`, to: periodEnd(BOOKS_SEED_PERIOD), compare: "none" })
    const sum = summary.reduce((total, row) => total + row.revenue, 0)
    expect(consolidated.revenue).toBe(sum)
  })

  it("puts every company's balance sheet in balance on the consolidated view", async () => {
    const sheet = await balanceSheet(OWNER, { consolidated: true, asOf: periodEnd(BOOKS_SEED_PERIOD) })
    expect(sheet.balanced).toBe(true)
    expect(sheet.difference).toBe(0)
  })
})

describe("distribute", () => {
  it("always adds back to the total", () => {
    for (const total of [0, 1, 7, 99, 100_00, 123_456]) {
      const parts = distribute(total, [3, 2, 1])
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total)
    }
  })
})
