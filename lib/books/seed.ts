import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksAccounts,
  booksBankAccounts,
  booksBills,
  booksBudgetLines,
  booksBudgets,
  booksCompanies,
  booksCreditMemos,
  booksCustomers,
  booksDimensions,
  booksDocLines,
  booksInvoices,
  booksItems,
  booksProjects,
  booksTaxRates,
  booksVendors,
} from "@/lib/db/books-schema"
import { accountsByCode, booksSeedMarker, setBooksSeedMarker } from "@/lib/books/repo"
import { newBooksId, postJournal, recordAudit } from "@/lib/books/ledger"
import { createBill, payBills } from "@/lib/books/expenses"
import { createInvoice, recordPayment } from "@/lib/books/sales"
import { createFixedAsset, createProject, createRecurring, issueStock, logTime, receiveStock } from "@/lib/books/operations"
import { createBankRule, importTransactions, linkBankAccount } from "@/lib/books/banking"
import { addDays, periodEnd, shiftPeriod } from "@/lib/books/money"
import { CHART_TEMPLATES } from "@/lib/books/templates"
import { seed as seedBrowserBook } from "@/lib/seed"
import { SEED_AS_OF, type Book, type MonthlyStatement } from "@/lib/types"
import type { Principal } from "@/lib/ops/access"

/**
 * The Books demo ledger.
 *
 * It reconciles rather than decorates. For each demo company the seed:
 *
 * 1. carries the balance sheet forward from that company's prior-month statement,
 * 2. posts the closing month's P&L line for line from the same statement,
 * 3. writes receivables and payables as real documents that post their own
 *    journals, and
 * 4. posts a single labeled true-up that moves every remaining balance-sheet line
 *    onto the statement's own figure.
 *
 * Both sides of the true-up sum to zero, so it balances without a plug: it can
 * move the book onto the statement and still be double entry. `seed.test.ts`
 * asserts the result — for every demo company the ledger's balance sheet at the
 * seeded close equals the seeded statement to the cent.
 *
 * The seed reads the browser book to know what the statements say. It never writes
 * to it.
 */

const SYSTEM: Principal = { actorId: "books_seed", name: "Books demo seed", kind: "human", role: "owner", companyIds: [], via: "session" }

export const BOOKS_SEED_PERIOD = SEED_AS_OF

interface Demo {
  companyId: string
  code: string
  template: string
  revenue: string
  ar: string
  ap: string
}

/**
 * The demo companies keep the ids the rest of the terminal already uses, so the
 * existing memberships and access walls apply to their books with no second roster.
 */
const DEMOS: Demo[] = [
  { companyId: "c_northglass", code: "NGL", template: "saas", revenue: "4010", ar: "1100", ap: "2000" },
  { companyId: "c_helio", code: "HLF", template: "commerce", revenue: "4000", ar: "1100", ap: "2000" },
  { companyId: "c_vesper", code: "VRC", template: "commerce", revenue: "4000", ar: "1100", ap: "2000" },
  { companyId: "c_lumen", code: "LFC", template: "services", revenue: "4120", ar: "1100", ap: "2000" },
  { companyId: "c_atlas", code: "AFN", template: "services", revenue: "4110", ar: "1100", ap: "2000" },
  { companyId: "c_kite", code: "KIT", template: "services", revenue: "4120", ar: "1100", ap: "2000" },
]

const CUSTOMER_NAMES: Record<string, string[]> = {
  c_northglass: ["Harborline Logistics", "Pallet North", "Civic Sites", "Redbird Facilities", "Sable Clinics", "Orchard Grocers"],
  c_helio: ["Northline Retail", "Cinder Apparel", "Glasshouse Foods", "Paper Route Co", "Union Hardware", "Bright Parcel"],
  c_vesper: ["Hotel June", "Marlow Grocery", "Cafe walk-in", "Sunday Market", "The Annex Rooms", "Pier Office Club"],
  c_lumen: ["Brickwork Offices", "Hearth Clinics", "South Congress Retail", "Basin Schools", "Copper Motel Group", "Yardbird Warehouses"],
  c_atlas: ["Keel Capital", "Operator Guild", "Smallbatch Media", "North Desk Research", "Lane Partners", "Public Record Club"],
  c_kite: ["Northglass Systems", "Helio Freight", "Vesper & Rye", "Lumen Field Co", "June Outdoor", "Marble Audio"],
}

const VENDOR_NAMES: Record<string, [string, string][]> = {
  c_northglass: [["Cloudline Hosting", "6300"], ["Hudson Legal", "6500"], ["Canal Street Office", "6100"], ["Northbeam Ads", "6400"]],
  c_helio: [["Great Lakes Fuel", "6810"], ["Dock 14 Rent", "6100"], ["Carrier Compliance Co", "6500"], ["Midwest Tires", "6810"]],
  c_vesper: [["Willamette Green Coffee", "5000"], ["Division Street Lease", "6100"], ["Portland Power", "6200"], ["Cup and Lid Co", "6800"]],
  c_lumen: [["Hill Country Supply", "6800"], ["Van Fleet Lease", "6600"], ["Site Insurance Pool", "6600"], ["Austin Yard Rent", "6100"]],
  c_atlas: [["Type Foundry", "6300"], ["Brooklyn Desk Rent", "6100"], ["Contributor Payouts", "6010"], ["Sponsored Shelf", "6400"]],
  c_kite: [["Studio Lease", "6100"], ["Render Farm", "6300"], ["Freelance Bench", "6010"], ["Production Insurance", "6600"]],
}

function statementFor(book: Book, companyId: string, period: string) {
  return book.statements.find((row) => row.companyId === companyId && row.period === period)
}

/**
 * The seeded statements are in whole dollars — every other desk renders them with a
 * formatter that has no decimal places. Books stores minor units, so a figure read
 * from the book is scaled by 100 on the way in. Without this the ledger would balance
 * perfectly and still read a hundred times smaller than the desk beside it.
 */
const CENTS = 100

const MONEY_FIELDS = [
  "revenue",
  "cogs",
  "payroll",
  "marketing",
  "ga",
  "otherOpex",
  "interest",
  "tax",
  "cash",
  "ar",
  "inventory",
  "otherAssets",
  "fixedAssets",
  "intangibles",
  "ap",
  "accrued",
  "shortDebt",
  "longDebt",
  "equity",
] as const satisfies readonly (keyof MonthlyStatement)[]

export function inCents(statement: MonthlyStatement): MonthlyStatement {
  const copy = { ...statement }
  for (const field of MONEY_FIELDS) {
    const value = statement[field]
    if (typeof value === "number") (copy[field] as number) = Math.round(value * CENTS)
  }
  return copy
}

/**
 * The balance-sheet targets for a statement, in the signed form the ledger uses:
 * assets positive (debit), liabilities and equity negative (credit).
 *
 * `intercompany` optionally splits an affiliate note out of two existing lines without
 * changing any total: the lender's note comes out of other assets and becomes an
 * intercompany receivable, and the borrower's debt comes out of long-term debt and
 * becomes an intercompany payable. Total assets and total liabilities are identical
 * either way, so the reconciliation stays exact — and the consolidated rollup can now
 * see the balances well enough to eliminate them.
 */
export function balanceTargets(statement: MonthlyStatement, netIncomeInLedger = 0, intercompany: { lends?: number; borrows?: number } = {}) {
  const lends = intercompany.lends ?? 0
  const borrows = intercompany.borrows ?? 0
  return [
    { code: "1000", signed: statement.cash },
    { code: "1100", signed: statement.ar },
    { code: "1300", signed: statement.inventory },
    // The note is split out of other assets, so that line shrinks by the same amount.
    { code: "1400", signed: statement.otherAssets - lends },
    { code: "1500", signed: lends },
    { code: "1600", signed: statement.fixedAssets },
    { code: "1620", signed: statement.intangibles },
    { code: "2000", signed: -statement.ap },
    { code: "2200", signed: -statement.accrued },
    { code: "2500", signed: -statement.shortDebt },
    // And the borrower's debt is split out of long-term debt, likewise without moving
    // the total.
    { code: "2600", signed: -(statement.longDebt - borrows) },
    { code: "2700", signed: -borrows },
    { code: "3000", signed: -statement.equity + netIncomeInLedger },
  ]
}

/**
 * The month's operating expense, interest, and tax.
 *
 * Revenue and cost of sales are deliberately absent: they arrive as invoices and
 * bills, which is where a real business produces them. Posting them here as well
 * would count the month's sales twice — once in the ledger and once on the
 * documents that supposedly created them.
 */
async function postMonthActivity(principal: Principal, companyId: string, statement: MonthlyStatement, id: (code: string) => string) {
  const date = periodEnd(statement.period)
  const opex = statement.payroll + statement.marketing + statement.ga + statement.otherOpex + statement.interest + statement.tax
  if (opex <= 0) return null
  const lines: { accountId: string; debit?: number; credit?: number; memo?: string }[] = []
  if (statement.payroll > 0) lines.push({ accountId: id("6000"), debit: statement.payroll, memo: "Payroll" })
  if (statement.marketing > 0) lines.push({ accountId: id("6400"), debit: statement.marketing, memo: "Marketing" })
  if (statement.ga > 0) lines.push({ accountId: id("6500"), debit: statement.ga, memo: "General and administrative" })
  if (statement.otherOpex > 0) lines.push({ accountId: id("6800"), debit: statement.otherOpex, memo: "Other operating cost" })
  if (statement.interest > 0) lines.push({ accountId: id("7100"), debit: statement.interest, memo: "Interest" })
  if (statement.tax > 0) lines.push({ accountId: id("7200"), debit: statement.tax, memo: "Income tax provision" })
  lines.push({ accountId: id("2200"), credit: opex, memo: "Accrued and payable at month end" })
  return postJournal(principal, { companyId, date, memo: `Operating expense for ${statement.period} (demo)`, source: "manual", lines })
}

/**
 * The true-up onto the statement.
 *
 * Every asset, liability, and equity line other than retained earnings is compared
 * with the statement's own figure and the difference posted. Retained earnings then
 * absorbs the remainder, which is what makes the journal balance.
 *
 * That remainder is not a fudge. The seeded statement's `equity` is itself a plug —
 * `plugEquity` in `lib/metrics.ts` computes it as assets less liabilities — and it
 * represents everything earned before this demo's window opened. The ledger starts
 * two months back, so it never saw those years' profit and has nothing to close into
 * retained earnings. The line is therefore labeled *opening retained earnings from
 * before this window*, and it is exactly the part of equity this ledger did not earn.
 *
 * Profit the ledger *did* earn is handled the proper way instead: `closeFiscalYear`
 * posts a real closing entry at the year end, so a closed year has an empty P&L and a
 * retained earnings balance that matches it. See `seed.test.ts`.
 */
/**
 * Intercompany notes, seeded as a presentation split.
 *
 * The demo statements are single-line summaries, so an affiliate note sits inside
 * whichever line it was booked to. Splitting it out moves the lender's note from other
 * assets to an intercompany receivable, and the borrower's from long-term debt to an
 * intercompany payable — with both source lines shrinking by the same amount.
 *
 * No company's total moves, which is why the exact reconciliation survives. What
 * changes is the *consolidated* view: the balances are now labeled, so the rollup can
 * eliminate them and correctly report less than the sum of the companies. One
 * company's receivable is another's payable, and the group's real assets are only the
 * ones that face outside it.
 *
 * The amount is capped by what each source line can carry in both months, so a split
 * can never push an account negative and break the statement it exists to preserve.
 */
const INTERCOMPANY: { lender: string; borrower: string; want: number }[] = [
  { lender: "c_northglass", borrower: "c_vesper", want: 40_000 * 100 },
  { lender: "c_helio", borrower: "c_lumen", want: 50_000 * 100 },
]

function splitFor(companyId: string, current: MonthlyStatement, prior: MonthlyStatement): { lends?: number; borrows?: number } {
  let lends = 0
  let borrows = 0
  for (const loan of INTERCOMPANY) {
    if (loan.lender === companyId) {
      lends += Math.max(0, Math.min(loan.want, current.otherAssets, prior.otherAssets))
    }
    if (loan.borrower === companyId) {
      borrows += Math.max(0, Math.min(loan.want, current.longDebt, prior.longDebt))
    }
  }
  return { lends, borrows }
}

/**
 * Intercompany charges, seeded as a reclassification on both sides.
 *
 * One company charges another a management fee, and the demo statements are
 * single-line summaries, so the charge sits inside ordinary revenue and ordinary
 * expense. This splits it out: the seller moves part of its own revenue into
 * intercompany revenue, and the buyer moves part of its own expense into intercompany
 * expense.
 *
 * Each journal is a reclassification between two accounts of the *same* type, so
 * neither company's revenue, expense, net income, or balance sheet moves by a penny,
 * and the exact reconciliation survives. What changes is what a consolidation can see:
 * the group's revenue and cost now include an internal leg that faces no outside
 * customer, so the rollup eliminates both and reports the real external figures.
 *
 * Both legs carry the **same** amount, computed once and capped by what each side can
 * hold. That matters: a matched pair leaves consolidated net income untouched, because
 * an internal charge creates no group profit. An unmatched pair would move it.
 *
 * It is a reclassification rather than a new receivable and payable on purpose. A real
 * charge would move A/R and A/P as well, which would break the exact reconciliation to
 * the statements; the trade is stated here rather than hidden, and the balance-sheet
 * eliminations are exercised for real on the affiliate loans.
 */
const INTERCOMPANY_CHARGE = { seller: "c_northglass", buyer: "c_vesper", want: 5_000 * 100 }

/**
 * The charge amount, from both companies' own statements.
 *
 * It has to fit inside the seller's revenue and the buyer's operating expense, or the
 * reclassification would push one of them negative and break the statement it exists
 * to preserve.
 */
export function intercompanyChargeAmount(seller: MonthlyStatement, buyer: MonthlyStatement): number {
  // The cap is generous enough that the intended charge fits: the demo's point is a
  // visible intercompany leg, not the largest one a statement could bear. It still
  // guards the invariant — neither line may be pushed negative.
  const buyerRoom = Math.round(buyer.ga * 0.25)
  const sellerRoom = Math.round(seller.revenue * 0.05)
  return Math.max(0, Math.min(INTERCOMPANY_CHARGE.want, sellerRoom, buyerRoom))
}

/** Post both legs of the charge, at the amount both can carry. */
async function seedIntercompanyCharge(companyId: string, amount: number, id: (code: string) => string) {
  if (amount <= 0) return
  if (companyId !== INTERCOMPANY_CHARGE.seller && companyId !== INTERCOMPANY_CHARGE.buyer) return
  const accounts = await accountsByCode(companyId)
  const byCode = new Map(accounts.map((row) => [row.code, row]))
  const intercompanyRevenue = byCode.get("4800")
  const intercompanyExpense = byCode.get("6950")

  if (companyId === INTERCOMPANY_CHARGE.seller) {
    const ordinaryRevenue = byCode.get("4100") ?? byCode.get("4000")
    if (!ordinaryRevenue || !intercompanyRevenue) return
    await postJournal(SYSTEM, {
      companyId,
      date: "2026-09-30",
      memo: `Management fee to ${INTERCOMPANY_CHARGE.buyer} (demo, intercompany)`,
      source: "manual",
      isIntercompany: true,
      counterCompanyId: INTERCOMPANY_CHARGE.buyer,
      lines: [
        { accountId: id(ordinaryRevenue.code), debit: amount, memo: "Reclassified to intercompany revenue" },
        { accountId: intercompanyRevenue.id, credit: amount, memo: "Charged to an affiliate" },
      ],
    })
    return
  }
  const ordinaryExpense = byCode.get("6500") ?? byCode.get("6800")
  if (!ordinaryExpense || !intercompanyExpense) return
  await postJournal(SYSTEM, {
    companyId,
    date: "2026-09-30",
    memo: `Management fee from ${INTERCOMPANY_CHARGE.seller} (demo, intercompany)`,
    source: "manual",
    isIntercompany: true,
    counterCompanyId: INTERCOMPANY_CHARGE.seller,
    lines: [
      { accountId: intercompanyExpense.id, debit: amount, memo: "Charged by an affiliate" },
      { accountId: id(ordinaryExpense.code), credit: amount, memo: "Reclassified to intercompany expense" },
    ],
  })
}

async function trueUpToStatement(
  principal: Principal,
  companyId: string,
  statement: MonthlyStatement,
  id: (code: string) => string,
  memo: string,
  split: { lends?: number; borrows?: number } = {},
) {
  const accounts = await accountsByCode(companyId)
  const codeById = new Map(accounts.map((row) => [row.id, row.code]))
  const db = await getDb()
  const raw = await db.execute<{ account_id: string; net: string | number }>(
    `select l.account_id, sum(l.debit - l.credit) as net
       from bk_journal_lines l join bk_journals j on j.id = l.journal_id
      where j.company_id = '${companyId}' and j.status = 'posted'
      group by l.account_id`,
  )
  const rows = ((raw as unknown as { rows?: { account_id: string; net: string | number }[] }).rows ??
    (raw as unknown as { account_id: string; net: string | number }[])) as unknown as { account_id: string; net: string | number }[]
  const have = new Map<string, number>()
  for (const row of Array.isArray(rows) ? rows : []) {
    const code = codeById.get(row.account_id)
    if (code) have.set(code, (have.get(code) ?? 0) + Number(row.net))
  }

  const lines: { accountId: string; debit?: number; credit?: number; memo?: string }[] = []
  let net = 0
  /**
   * Every balance-sheet target except equity, because retained earnings takes the
   * remainder and posting an equity target as well would count it twice.
   *
   * The remainder is deliberately *not* the statement's whole equity: the P&L accounts
   * are outside this comparison and already hold the profit this ledger earned inside
   * the window. So retained earnings lands on "equity less what this ledger earned",
   * which is precisely the equity that predates the window — and total equity is then
   * that figure plus the P&L, i.e. the statement's own number.
   */
  const equityCodes = new Set(["3000", "3100"])
  const targets = balanceTargets(statement, 0, split).filter((target) => !equityCodes.has(target.code))
  for (const target of targets) {
    const currentValue = have.get(target.code) ?? 0
    const delta = target.signed - currentValue
    if (delta === 0) continue
    if (delta > 0) {
      lines.push({ accountId: id(target.code), debit: delta, memo: `Carried to ${target.code}` })
      net += delta
    } else {
      lines.push({ accountId: id(target.code), credit: -delta, memo: `Carried to ${target.code}` })
      net += delta
    }
  }
  if (net > 0) lines.push({ accountId: id("3100"), credit: net, memo: "Opening retained earnings from before this window" })
  else if (net < 0) lines.push({ accountId: id("3100"), debit: -net, memo: "Opening retained earnings from before this window" })
  if (!lines.length) return null
  return postJournal(principal, { companyId, date: periodEnd(statement.period), memo, source: "opening", lines })
}

/** Split a total across weights so the parts always add back to the whole. */
export function distribute(total: number, weights: number[]): number[] {
  const sum = weights.reduce((acc, value) => acc + value, 0)
  if (!sum || total === 0) return weights.map(() => 0)
  const out = weights.map((weight) => Math.round((total * weight) / sum))
  const drift = total - out.reduce((acc, value) => acc + value, 0)
  if (out.length) out[0] += drift
  return out
}

/**
 * An opening document: a real invoice or bill that carries the balance the party
 * already owed when the demo window opened.
 *
 * It posts no journal on purpose — the opening balance journal already holds that
 * receivable or payable, so posting again would double the balance sheet while
 * looking correct on the document screen.
 */
async function openingInvoice(companyId: string, customerId: string, number: string, issueDate: string, dueDate: string, amount: number) {
  const db = await getDb()
  const id = newBooksId("binv")
  await db.insert(booksInvoices).values({
    id, companyId, number, customerId, issueDate, dueDate, termsDays: 30,
    currency: "USD", rateE8: 100_000_000, subtotal: amount, taxTotal: 0, total: amount,
    amountPaid: 0, creditTotal: 0, status: "open",
    memo: "Opening balance carried into these books (demo)", poNumber: "",
    projectId: null, estimateId: null, journalId: null,
  })
  await db.insert(booksDocLines).values({
    id: newBooksId("bdl"), docKind: "invoice", docId: id, companyId, itemId: null,
    description: "Balance carried forward (demo)", qtyMilli: 1000, unitPrice: amount, amount,
    taxRateId: null, taxAmount: 0, accountId: null, classId: null, locationId: null, projectId: null, sortOrder: 0,
  })
  return id
}

async function openingBill(companyId: string, vendorId: string, number: string, issueDate: string, dueDate: string, amount: number, accountId: string | null) {
  const db = await getDb()
  const id = newBooksId("bbl")
  await db.insert(booksBills).values({
    id, companyId, number, vendorId, issueDate, dueDate, termsDays: 30,
    currency: "USD", rateE8: 100_000_000, subtotal: amount, taxTotal: 0, total: amount,
    amountPaid: 0, status: "open", memo: "Opening balance carried into these books (demo)",
    purchaseOrderId: null, is1099: false, journalId: null,
  })
  await db.insert(booksDocLines).values({
    id: newBooksId("bdl"), docKind: "bill", docId: id, companyId, itemId: null,
    description: "Balance carried forward (demo)", qtyMilli: 1000, unitPrice: amount, amount,
    taxRateId: null, taxAmount: 0, accountId, classId: null, locationId: null, projectId: null, sortOrder: 0,
  })
  return id
}

/**
 * Build or refresh the Books demo.
 *
 * `force` clears the Books tables first. Without it the seed runs once, guarded by
 * a marker row, so a reviewer can keep their own edits.
 */
export async function seedBooks(options: { force?: boolean } = {}) {
  const marker = await booksSeedMarker()
  if (marker && !options.force) return { seeded: false as const, companies: 0 }
  if (options.force) {
    const { resetBooks } = await import("@/lib/books/migrate")
    await resetBooks()
  }
  const browser = seedBrowserBook()
  const period = BOOKS_SEED_PERIOD
  const prior = shiftPeriod(period, -1)
  const db = await getDb()

  /**
   * The intercompany charge, sized once from both companies' own statements.
   *
   * It has to be one number, computed before the loop: both legs must carry the same
   * amount or the pair stops being a matched charge and consolidated net income moves
   * by the difference.
   */
  const chargeSeller = statementFor(browser, INTERCOMPANY_CHARGE.seller, period)
  const chargeBuyer = statementFor(browser, INTERCOMPANY_CHARGE.buyer, period)
  const chargeAmount =
    chargeSeller && chargeBuyer ? intercompanyChargeAmount(inCents(chargeSeller), inCents(chargeBuyer)) : 0

  /**
   * The class dimensions go in before any document, so a line can be tagged with a
   * class that actually exists on the company. They are dimensions only — creating
   * one posts nothing.
   */
  const { seedParityClasses } = await import("@/lib/books/seed-parity")
  await seedParityClasses(DEMOS.map((demo) => demo.companyId))

  for (const demo of DEMOS) {
    const rawStatement = statementFor(browser, demo.companyId, period)
    const rawPrevious = statementFor(browser, demo.companyId, prior)
    const rawOpening = statementFor(browser, demo.companyId, shiftPeriod(period, -2))
    if (!rawStatement || !rawPrevious) continue
    // The seeded statements are in whole dollars; Books works in minor units.
    const statement = inCents(rawStatement)
    const previous = inCents(rawPrevious)
    const opening = rawOpening ? inCents(rawOpening) : null
    const source = browser.companies.find((row) => row.id === demo.companyId)
    const existing = await db.select().from(booksCompanies).where(eq(booksCompanies.id, demo.companyId))
    if (!existing.length) {
      await db.insert(booksCompanies).values({
        id: demo.companyId,
        name: source?.name ?? demo.code,
        code: demo.code,
        legalName: source?.legalName ?? demo.code,
        holdcoId: source?.holdcoId ?? null,
        parentCompanyId: source?.parentCompanyId ?? null,
        ownershipBps: Math.round((source?.ownershipPct ?? 100) * 100),
        baseCurrency: "USD",
        fiscalYearEnd: "12-31",
        isDemo: true,
      })
    }
    const template = CHART_TEMPLATES.find((row) => row.slug === demo.template) ?? CHART_TEMPLATES[0]
    const have = await accountsByCode(demo.companyId)
    if (!have.length) {
      for (const account of template.accounts) {
        await db.insert(booksAccounts).values({
          id: newBooksId("bac"),
          companyId: demo.companyId,
          code: account.code,
          name: account.name,
          type: account.type,
          subtype: account.subtype,
          parentId: null,
          description: account.description ?? "",
          isActive: true,
          isBankAccount: Boolean(account.isBankAccount),
          currency: "USD",
        })
      }
    }
    const accounts = await accountsByCode(demo.companyId)
    const byCode = new Map(accounts.map((row) => [row.code, row.id]))
    const id = (code: string) => {
      const found = byCode.get(code)
      if (!found) throw new Error(`the ${demo.template} chart has no account ${code}`)
      return found
    }

    /**
     * 1. Open the balance sheet two months back, then post the month before the
     * close in full. Without that month every comparison column on the reports would
     * be a row of zeros, which is worse than no comparison at all.
     */
    // The intercompany split is capped by each month's own statement, so no month's
    // line is ever pushed negative.
    const openingSplit = splitFor(demo.companyId, opening ?? previous, opening ?? previous)
    const priorSplit = splitFor(demo.companyId, previous, opening ?? previous)
    const currentSplit = splitFor(demo.companyId, statement, previous)

    if (opening) {
      await trueUpToStatement(SYSTEM, demo.companyId, opening, id, `Opening balance sheet at ${shiftPeriod(period, -2)} (demo)`, openingSplit)
      const openingCustomers = await ensureCustomers(demo.companyId, CUSTOMER_NAMES[demo.companyId] ?? [])
      const openingVendors = await ensureVendors(demo.companyId, VENDOR_NAMES[demo.companyId] ?? [], byCode)
      await postMonthActivity(SYSTEM, demo.companyId, previous, id)
      await seedReceivables(demo.companyId, prior, previous, openingCustomers, id, secondaryRevenue(byCode, demo.revenue), opening.ar, true)
      await seedPayables(demo.companyId, prior, previous, openingVendors, id, opening.ap, true)
      await trueUpToStatement(SYSTEM, demo.companyId, previous, id, `Demo ledger reconciled to the ${prior} statement`, priorSplit)
    } else {
      await trueUpToStatement(SYSTEM, demo.companyId, previous, id, `Opening balance sheet at ${prior} (demo)`, priorSplit)
    }

    // 2. The closing month, in the same shape as the month before it.
    const customers = await ensureCustomers(demo.companyId, CUSTOMER_NAMES[demo.companyId] ?? [])
    const vendors = await ensureVendors(demo.companyId, VENDOR_NAMES[demo.companyId] ?? [], byCode)
    await postMonthActivity(SYSTEM, demo.companyId, statement, id)
    await seedReceivables(demo.companyId, period, statement, customers, id, secondaryRevenue(byCode, demo.revenue), previous.ar, false)
    await seedPayables(demo.companyId, period, statement, vendors, id, previous.ap, false)
    /**
     * The intercompany charge, reclassified inside this company's own revenue or
     * expense. It is a same-type move, so it changes no total and the true-up below
     * still lands exactly on the statement.
     */
    await seedIntercompanyCharge(demo.companyId, chargeAmount, id)

    /**
     * 2b. The parity documents: a quote, a taxable invoice paid in full, a purchase
     * order, a vendor credit, a payroll register, and a receipt. They are dated in the
     * month before the close and land **before** the true-up, so the true-up absorbs
     * every balance-sheet movement and the closing statement still reconciles to the
     * cent. The closing month's profit is untouched.
     *
     * The tax rates go in first, because the taxable invoice needs a rate that
     * exists — a rate created after the invoice would leave it untaxed.
     */
    await seedTaxRates(demo.companyId, byCode)
    const { seedCompanyParity } = await import("@/lib/books/seed-parity")
    await seedCompanyParity({
      companyId: demo.companyId,
      code: demo.code,
      period,
      byCode,
      customers: customers.map((row) => ({ id: row.id })),
      vendors: vendors.map((row) => ({ id: row.id })),
    })

    // 3. One labeled true-up puts every remaining balance on the statement.
    await trueUpToStatement(SYSTEM, demo.companyId, statement, id, `Demo ledger reconciled to the ${period} statement`, currentSplit)

    /**
     * The year is deliberately left open.
     *
     * A real ledger does not close its fiscal year in September, and a closing entry
     * dated 31 December would sit in the future of this demo's as-of date — visible in
     * the trial balance, invisible in the September statements, and misleading to
     * anyone reading the ledger. So the demo keeps its profit in the P&L accounts,
     * exactly as a September close should, and the equity the ledger did not earn is
     * carried on retained earnings with that label on it.
     *
     * The closing entry is built and available — `closeFiscalYear` in
     * `lib/books/ledger.ts`, wired to the Ledger and Setup screens — and
     * `operations.test.ts` proves on a real company that closing a year zeroes the
     * P&L accounts, moves the profit to retained earnings, leaves total equity
     * unchanged, keeps the balance sheet tying, and still reports the year's revenue.
     */

    // 5. What makes it read like a business rather than a trial balance.
    await seedTaxRates(demo.companyId, byCode)
    await seedDimensions(demo.companyId)
    await seedBudget(demo.companyId, period, statement, id, byCode)
    await seedAssets(demo.companyId, demo, period, id)
    await seedProject(demo.companyId, period, customers, id)
    await seedInventory(demo.companyId, demo, byCode, period)

    await recordAudit({
      companyId: demo.companyId,
      principal: null,
      actorName: "Books demo seed",
      action: "demo.seeded",
      entity: "company",
      entityId: demo.companyId,
      detail: `Demo ledger opened and reconciled to the ${period} statement.`,
    })
  }

  // 6. Banking, so the review queue and the reconciliation have something in them.
  await seedBanking("c_helio", "HLF", "1884", period)
  await seedBanking("c_northglass", "NGL", "4412", period)

  // 7. A credit memo and a recurring template, so those screens are not empty.
  await seedExtras("c_vesper", period)

  /**
   * 8. The class tags and the closing date. The tagging changes no figure — it only
   *    puts a class on a line already posted — so it runs after the true-up and the
   *    reconciliation stays exact. The closing date sits before the seeded window, so
   *    it demonstrates the lock without touching the close the rest of the terminal
   *    shows.
   */
  const { seedParityExtras } = await import("@/lib/books/seed-parity")
  await seedParityExtras(period)

  await setBooksSeedMarker(period)
  return { seeded: true as const, companies: DEMOS.length }
}

async function ensureCustomers(companyId: string, names: string[]) {
  const db = await getDb()
  const existing = await db.select().from(booksCustomers).where(eq(booksCustomers.companyId, companyId))
  if (existing.length) return existing.map((row) => ({ id: row.id }))
  const out: { id: string }[] = []
  for (const [index, name] of names.entries()) {
    const id = newBooksId("bcu")
    await db.insert(booksCustomers).values({
      id, companyId, name,
      email: `ap@${name.toLowerCase().replace(/[^a-z]+/g, "")}.example`,
      phone: "", billingAddress: "",
      termsDays: index % 3 === 0 ? 15 : 30,
      currency: "USD",
      notes: index === 0 ? "Largest account on the books." : "",
      isActive: true,
    })
    out.push({ id })
  }
  return out
}

async function ensureVendors(companyId: string, rows: [string, string][], byCode: Map<string, string>) {
  const db = await getDb()
  const existing = await db.select().from(booksVendors).where(eq(booksVendors.companyId, companyId))
  if (existing.length) {
    return existing.map((row) => ({ id: row.id, code: row.defaultExpenseAccountId ? codeFor(row.defaultExpenseAccountId, byCode) : "6500" }))
  }
  const out: { id: string; code: string }[] = []
  for (const [index, [name, code]] of rows.entries()) {
    const id = newBooksId("bve")
    await db.insert(booksVendors).values({
      id, companyId, name,
      email: `ap@${name.toLowerCase().replace(/[^a-z]+/g, "")}.example`,
      phone: "", address: "",
      termsDays: index % 2 === 0 ? 30 : 15,
      currency: "USD",
      defaultExpenseAccountId: byCode.get(code) ?? null,
      is1099: index === 2,
      taxIdLast4: index === 2 ? "4821" : "",
      notes: "", isActive: true,
    })
    out.push({ id, code })
  }
  return out
}

/**
 * A second revenue account on this chart, so an invoice can split across two lines
 * without assuming a code a particular template does not carry. Falls back to the
 * primary revenue account when the chart has only one.
 */
function secondaryRevenue(byCode: Map<string, string>, primary: string): string {
  const candidates = ["4110", "4100", "4020", "4010", "4120"]
  const found = candidates.find((code) => code !== primary && byCode.has(code))
  return found ?? primary
}

function codeFor(accountId: string, byCode: Map<string, string>) {
  for (const [code, id] of byCode) if (id === accountId) return code
  return "6500"
}

/**
 * Receivables as documents.
 *
 * The invoices for the month bill exactly the statement's own revenue, split over
 * the customer list, and the collections are exactly what it takes to leave A/R on
 * the statement's closing figure. That is what lets both the document list and the
 * ledger agree with the statement instead of merely looking plausible: the revenue
 * account ends on the statement's revenue, A/R ends on its receivable, and the cash
 * that arrived is the difference.
 *
 * The opening invoices carry the balance the customers already owed at the prior
 * close. They post no journal, because the opening balance sheet already holds that
 * receivable.
 */
async function seedReceivables(
  companyId: string,
  period: string,
  statement: MonthlyStatement,
  customers: { id: string }[],
  id: (code: string) => string,
  secondRevenue: string,
  /**
   * The receivable the ledger already holds when this month starts, and whether to
   * carry it in as documents.
   *
   * Only the first month does: a later month already has those documents on the books
   * from the pass before it, and posting a second set would double the aging without
   * moving the ledger.
   */
  openingAr: number,
  createOpening: boolean,
) {
  const priorPeriod = shiftPeriod(period, -1)
  const priorEnd = periodEnd(priorPeriod)
  const currentEnd = periodEnd(period)
  if (!customers.length) return

  const shares = distribute(openingAr, customers.map((_, index) => customers.length - index))
  const overdue = [78, 52, 31, 12, -4, -18]
  if (createOpening) {
    for (const [index, customer] of customers.entries()) {
      if (shares[index] <= 0) continue
      await openingInvoice(
        companyId,
        customer.id,
        `INV-${priorPeriod.replace("-", "")}-${String(index + 1).padStart(3, "0")}`,
        addDays(priorEnd, -30),
        addDays(priorEnd, overdue[index % overdue.length]),
        shares[index],
      )
    }
  }

  // The month's sales, in full: the sum of these invoices is the statement's revenue.
  const billed = distribute(statement.revenue, customers.map((_, index) => (index % 3 === 0 ? 3 : index % 3 === 1 ? 2 : 1)))
  for (const [index, customer] of customers.entries()) {
    if (billed[index] <= 0) continue
    await createInvoice(SYSTEM, companyId, {
      customerId: customer.id,
      issueDate: addDays(currentEnd, -(18 - (index % 14))),
      termsDays: index % 3 === 0 ? 15 : 30,
      memo: `${period} services (demo)`,
      lines: [
        {
          description: `${period} work delivered`,
          qty: 1,
          unitPrice: billed[index],
          accountId: id(index % 2 === 0 ? "4000" : secondRevenue),
        },
      ],
    })
  }

  /**
   * The collections, sized from what the documents actually say is open.
   *
   * Computing them from the statement's change alone is not enough: if any earlier
   * application fell short, the difference would leave the aging and the balance
   * sheet telling different stories. Reading the open total back off the documents
   * makes this self-correcting — whatever is open, collect exactly the part that has
   * to go for A/R to land on the statement's figure.
   */
  const db = await getDb()
  const openTotal = async () => {
    const rows = await db.select().from(booksInvoices).where(eq(booksInvoices.companyId, companyId))
    return rows
      .filter((row) => row.status !== "void" && row.status !== "draft")
      .reduce((sum, row) => sum + Number(row.total) - Number(row.amountPaid) - Number(row.creditTotal), 0)
  }
  const collections = (await openTotal()) - statement.ar
  if (collections <= 0) return

  let remaining = collections
  for (const [index, customer] of customers.entries()) {
    if (remaining <= 0) break
    const mine = (await db.select().from(booksInvoices).where(eq(booksInvoices.companyId, companyId)))
      .filter((row) => row.customerId === customer.id && row.status !== "void" && row.status !== "draft")
      .filter((row) => Number(row.total) - Number(row.amountPaid) - Number(row.creditTotal) > 0)
      .sort((a, b) => a.issueDate.localeCompare(b.issueDate))
    const applications: { invoiceId: string; amount: number }[] = []
    let left = remaining
    for (const invoice of mine) {
      if (left <= 0) break
      const open = Number(invoice.total) - Number(invoice.amountPaid) - Number(invoice.creditTotal)
      const take = Math.min(open, left)
      if (take <= 0) continue
      applications.push({ invoiceId: invoice.id, amount: take })
      left -= take
    }
    const applied = remaining - left
    if (applied <= 0) continue
    await recordPayment(SYSTEM, companyId, {
      customerId: customer.id,
      date: addDays(currentEnd, -(4 + (index % 9))),
      method: index % 2 === 0 ? "ach" : "check",
      reference: `DEP-${period.replace("-", "")}-${index + 1}`,
      amount: applied,
      applications,
    })
    remaining -= applied
  }
  void id
}

/**
 * Payables as documents, built the same way: bills for the month sum to the
 * statement's cost of revenue, and payments are what it takes to leave A/P on the
 * statement's own figure.
 */
async function seedPayables(
  companyId: string,
  period: string,
  statement: MonthlyStatement,
  vendors: { id: string; code: string }[],
  id: (code: string) => string,
  openingAp: number,
  createOpening: boolean,
) {
  const priorPeriod = shiftPeriod(period, -1)
  const priorEnd = periodEnd(priorPeriod)
  const currentEnd = periodEnd(period)
  if (!vendors.length) return

  const shares = distribute(openingAp, vendors.map((_, index) => vendors.length - index))
  const overdue = [55, 28, 9, -6]
  if (createOpening) {
    for (const [index, vendor] of vendors.entries()) {
      if (shares[index] <= 0) continue
      await openingBill(
        companyId,
        vendor.id,
        `BILL-${priorPeriod.replace("-", "")}-${String(index + 1).padStart(3, "0")}`,
        addDays(priorEnd, -25),
        addDays(priorEnd, overdue[index % overdue.length]),
        shares[index],
        id(vendor.code),
      )
    }
  }

  // The month's direct cost, in full, spread over the two cost-of-revenue accounts
  // so the P&L has structure and still lands on the statement's COGS.
  const direct = Math.round(statement.cogs * 0.62)
  const labor = statement.cogs - direct
  const billed = distribute(statement.cogs, vendors.map((_, index) => (index % 2 === 0 ? 3 : 2)))
  for (const [index, vendor] of vendors.entries()) {
    if (billed[index] <= 0) continue
    await createBill(SYSTEM, companyId, {
      vendorId: vendor.id,
      issueDate: addDays(currentEnd, -(20 - (index % 16))),
      termsDays: index % 2 === 0 ? 30 : 15,
      memo: `${period} cost of delivery (demo)`,
      lines: [{ description: `${period} delivery cost`, qty: 1, unitPrice: billed[index], accountId: id(index === vendors.length - 1 ? "5100" : "5000") }],
    })
  }
  void direct
  void labor

  /**
   * The payments, sized from what the bills actually say is open — the mirror of the
   * collections above, and self-correcting for the same reason.
   */
  const db = await getDb()
  const openTotal = async () => {
    const rows = await db.select().from(booksBills).where(eq(booksBills.companyId, companyId))
    return rows.filter((row) => row.status !== "void" && row.status !== "draft").reduce((sum, row) => sum + Number(row.total) - Number(row.amountPaid), 0)
  }
  const payments = (await openTotal()) - statement.ap
  if (payments <= 0) return

  let remaining = payments
  for (const [index, vendor] of vendors.entries()) {
    if (remaining <= 0) break
    const mine = (await db.select().from(booksBills).where(eq(booksBills.companyId, companyId)))
      .filter((row) => row.vendorId === vendor.id && row.status !== "void" && row.status !== "draft")
      .filter((row) => Number(row.total) - Number(row.amountPaid) > 0)
      .sort((a, b) => a.issueDate.localeCompare(b.issueDate))
    const applications: { billId: string; amount: number }[] = []
    let left = remaining
    for (const bill of mine) {
      if (left <= 0) break
      const open = Number(bill.total) - Number(bill.amountPaid)
      const take = Math.min(open, left)
      if (take <= 0) continue
      applications.push({ billId: bill.id, amount: take })
      left -= take
    }
    const paid = remaining - left
    if (paid <= 0) continue
    await payBills(SYSTEM, companyId, {
      vendorId: vendor.id,
      date: addDays(currentEnd, -(3 + (index % 10))),
      method: "ach",
      reference: `ACH-${period.replace("-", "")}-${index + 1}`,
      applications,
    })
    remaining -= paid
  }
}

async function seedTaxRates(companyId: string, byCode: Map<string, string>) {
  const db = await getDb()
  const existing = await db.select().from(booksTaxRates).where(eq(booksTaxRates.companyId, companyId))
  if (existing.length) return
  const tax = byCode.get("2100") ?? null
  await db.insert(booksTaxRates).values({ id: newBooksId("bt"), companyId, name: "Standard rate", bps: 725, isDefault: true, liabilityAccountId: tax, isActive: true })
  await db.insert(booksTaxRates).values({ id: newBooksId("bt"), companyId, name: "Out of state", bps: 0, isDefault: false, liabilityAccountId: tax, isActive: true })
}

async function seedDimensions(companyId: string) {
  const db = await getDb()
  const existing = await db.select().from(booksDimensions).where(eq(booksDimensions.companyId, companyId))
  if (existing.length) return
  const rows: [string, string][] = [
    ["class", "Commercial"],
    ["class", "Consumer"],
    ["location", "Head office"],
    ["location", "Field"],
    ["tag", "Recurring"],
  ]
  for (const [kind, name] of rows) {
    await db.insert(booksDimensions).values({ id: newBooksId("bd"), companyId, kind, name, code: name.slice(0, 4).toUpperCase(), isActive: true })
  }
}

async function seedBudget(companyId: string, period: string, statement: MonthlyStatement, id: (code: string) => string, byCode: Map<string, string>) {
  const db = await getDb()
  const existing = await db.select().from(booksBudgets).where(eq(booksBudgets.companyId, companyId))
  if (existing.length) return
  const budgetId = newBooksId("bbud")
  await db.insert(booksBudgets).values({ id: budgetId, companyId, name: `${period} plan`, period })
  const lines: [string, number][] = [
    [id("4000"), Math.round(statement.revenue * 1.04)],
    [id(secondaryRevenue(byCode, "4000")), Math.round(statement.revenue * 0.01)],
    [id("5000"), Math.round(statement.cogs * 0.98)],
    [id("6000"), Math.round(statement.payroll * 1.01)],
    [id("6400"), Math.round(statement.marketing * 0.95)],
    [id("6500"), Math.round(statement.ga * 1.02)],
    [id("6800"), Math.round(statement.otherOpex)],
  ]
  for (const [accountId, amount] of lines) {
    await db.insert(booksBudgetLines).values({ id: newBooksId("bbl2"), budgetId, accountId, amount, note: "" })
  }
}

async function seedAssets(companyId: string, demo: Demo, period: string, id: (code: string) => string) {
  const db = await getDb()
  const existing = await db.select().from(booksItems).where(eq(booksItems.companyId, companyId))
  void existing
  const name = demo.code === "NGL" ? "Server fleet" : demo.code === "HLF" ? "Yard tractors" : demo.code === "VRC" ? "Production roaster" : "Field equipment"
  // No journal: the balance sheet already carries fixed assets from the statement,
  // so this register entry documents the asset without moving the total again.
  await createFixedAsset(SYSTEM, companyId, {
    name,
    code: `${demo.code}-FA-01`,
    acquiredOn: shiftPeriod(period, -18) + "-01",
    cost: 48_000_00,
    salvage: 0,
    lifeMonths: 60,
    assetAccountId: id("1600"),
    accumAccountId: id("1690"),
    expenseAccountId: id("7000"),
    post: false,
  })
}

async function seedProject(companyId: string, period: string, customers: { id: string }[], id: (code: string) => string) {
  const db = await getDb()
  const existing = await db.select().from(booksProjects).where(eq(booksProjects.companyId, companyId))
  if (existing.length) return
  void id
  const project = await createProject(SYSTEM, companyId, {
    name: `${period} delivery project`,
    customerId: customers[0]?.id ?? null,
    budgetAmount: 40_000_00,
    startDate: `${period}-01`,
    memo: "Standing project the desk costs hours against.",
  })
  const people = ["Amira Shah", "Jonah Peck", "Dana Cho"]
  for (let index = 0; index < 6; index += 1) {
    await logTime(SYSTEM, companyId, {
      projectId: project.id,
      date: addDays(`${period}-01`, 3 + index * 3),
      minutes: 90 + index * 30,
      rateCents: 15_000,
      billable: index < 4,
      personName: people[index % people.length],
      memo: "On the project",
    })
  }
}

async function seedInventory(companyId: string, demo: Demo, byCode: Map<string, string>, period: string) {
  if (demo.template !== "commerce") return
  const db = await getDb()
  const existing = await db.select().from(booksItems).where(eq(booksItems.companyId, companyId))
  if (existing.length) return
  const item = await db
    .insert(booksItems)
    .values({
      id: newBooksId("bit"),
      companyId,
      name: demo.code === "HLF" ? "Pallet handling kit" : "Roasted case",
      sku: `${demo.code}-SKU-01`,
      kind: "inventory",
      description: "Tracked at FIFO cost (demo).",
      salesPrice: 45_00,
      purchasePrice: 28_00,
      incomeAccountId: byCode.get("4000") ?? null,
      expenseAccountId: byCode.get("5000") ?? null,
      inventoryAssetAccountId: byCode.get("1300") ?? null,
      taxable: true,
      trackInventory: true,
      qtyOnHandMilli: 0,
      reorderPointMilli: 10_000,
      isActive: true,
    })
    .returning({ id: booksItems.id })
  const id = item[0].id
  const end = periodEnd(period)
  // Stock movements carry no journal here: the statement's inventory figure is
  // already on the balance sheet, and the register documents the layers behind it.
  await receiveStock(SYSTEM, companyId, { itemId: id, qtyMilli: 40_000, unitCost: 28_00, date: addDays(end, -40), post: false })
  await receiveStock(SYSTEM, companyId, { itemId: id, qtyMilli: 60_000, unitCost: 30_00, date: addDays(end, -10), post: false })
  await issueStock(SYSTEM, companyId, { itemId: id, qtyMilli: 25_000, date: addDays(end, -3), post: false })
}

/**
 * A bank account with a statement to review, imported through the real CSV parser
 * so the queue holds exactly what a person would see after uploading the file.
 */
async function seedBanking(companyId: string, code: string, mask: string, period: string) {
  const accounts = await accountsByCode(companyId)
  const cash = accounts.find((row) => row.code === "1000")
  if (!cash) return
  const db = await getDb()
  const existing = await db.select().from(booksBankAccounts).where(eq(booksBankAccounts.companyId, companyId))
  if (existing.length) return
  const bank = await linkBankAccount(SYSTEM, companyId, { name: `${code} Operating`, glAccountId: cash.id, institution: `${code} Bank`, mask, openedOn: shiftPeriod(period, -12) + "-01" })
  await createBankRule(SYSTEM, companyId, {
    name: "Hosting",
    conditions: [{ field: "description", op: "contains", value: "cloudline" }],
    actions: { accountId: accounts.find((row) => row.code === "6300")?.id ?? cash.id, memo: "Hosting" },
    autoApply: true,
    priority: 10,
  })
  await createBankRule(SYSTEM, companyId, {
    name: "Card processing fees",
    conditions: [{ field: "description", op: "contains", value: "processing" }],
    actions: { accountId: accounts.find((row) => row.code === "6900")?.id ?? cash.id, memo: "Merchant fees" },
    autoApply: false,
    priority: 20,
  })

  /**
   * One line on the statement is a customer payment the books already hold, so the
   * queue has a real match to suggest.
   *
   * The line is built from the payment that is already on the books — same amount,
   * same day — rather than from a new document. That is deliberate: inventing an
   * invoice here would move revenue off the statement, and the suggestion is only
   * honest if accepting it means "this is already booked" rather than "book it twice".
   */
  const { booksPayments } = await import("@/lib/db/books-schema")
  const payments = await db.select().from(booksPayments).where(eq(booksPayments.companyId, companyId))
  const existingPayment = payments
    .filter((row) => !row.voidedAt && row.date.startsWith(period) && Number(row.amount) > 0)
    .sort((a, b) => a.date.localeCompare(b.date))[0]
  const matchedLine: string[][] = existingPayment
    ? [[existingPayment.date, `Deposit ${existingPayment.reference || existingPayment.number}`, (Number(existingPayment.amount) / 100).toFixed(2)]]
    : []

  const rows = [
    [`${period}-02`, "Cloudline hosting", "-640.00"],
    ...matchedLine,
    [`${period}-05`, "Card processing fees", "-182.40"],
    [`${period}-08`, "Dock 14 rent", "-2400.00"],
    [`${period}-11`, "Cinder Apparel deposit", "3150.00"],
    [`${period}-14`, "Fuel stop 8842", "-412.19"],
    [`${period}-17`, "Payroll funding", "-18600.00"],
    [`${period}-21`, "Great Lakes Fuel", "-1980.55"],
    [`${period}-24`, "Glasshouse Foods deposit", "5600.00"],
    [`${period}-27`, "Wire transfer in", "12000.00"],
  ]
  const csv = `Date,Description,Amount\n${rows.map((row) => row.join(",")).join("\n")}\n`
  await importTransactions(SYSTEM, companyId, bank.id, csv)

  /**
   * One rule is created **after** the import on purpose, so a fuel line is waiting
   * for it and "Apply Rules" has something real to book. A rule that existed at
   * import time would already have categorized its line, which is why the hosting
   * rule above leaves nothing behind.
   */
  const fuelAccount = accounts.find((row) => row.code === "6810") ?? accounts.find((row) => row.code === "6800")
  if (fuelAccount) {
    await createBankRule(SYSTEM, companyId, {
      name: "Fuel stops",
      conditions: [{ field: "description", op: "contains", value: "fuel" }],
      actions: { accountId: fuelAccount.id, memo: "Fuel" },
      autoApply: true,
      priority: 30,
    })
  }

  /**
   * Open a reconciliation that ties, and be plain about why it ties.
   *
   * This is demo data, not a downloaded statement: the closing figure is derived
   * from the reconciliation's own identity — the book balance, plus the statement
   * lines the books do not know about, minus the book entries the statement never
   * showed. In real use that figure comes from the bank and the run either ties or
   * reports the gap; here the arithmetic is made to hold so a reviewer can see a
   * reconciliation that closes and still work the queue around it.
   */
  const { listBankQueue, startReconciliation, setCleared, reconciliationMath } = await import("@/lib/books/banking")
  const end = periodEnd(period)
  const draft = await startReconciliation(SYSTEM, companyId, {
    bankAccountId: bank.id,
    startDate: `${period}-01`,
    endDate: end,
    statementOpening: 0,
    statementClosing: 0,
  })
  const math = await reconciliationMath(companyId, bank.id, draft.startDate, draft.endDate, 0, [])
  const { booksReconciliations } = await import("@/lib/db/books-schema")
  await db.update(booksReconciliations).set({ statementOpening: math.glBalance, statementClosing: math.reconciled }).where(eq(booksReconciliations.id, draft.id))
  // Tick the lines a rule already booked. The rest wait for a person, which is the
  // point of the queue.
  const queue = await listBankQueue(SYSTEM, companyId, { bankAccountId: bank.id })
  for (const row of queue.filter((txn) => txn.status === "categorized")) {
    await setCleared(SYSTEM, companyId, draft.id, row.id, true)
  }
}

async function seedExtras(companyId: string, period: string) {
  const db = await getDb()
  const existing = await db.select().from(booksCreditMemos).where(eq(booksCreditMemos.companyId, companyId))
  const customers = await db.select().from(booksCustomers).where(eq(booksCustomers.companyId, companyId))
  if (!existing.length && customers.length) {
    await db.insert(booksCreditMemos).values({
      id: newBooksId("bcm"),
      companyId,
      number: "CM-0001",
      customerId: (customers[1] ?? customers[0]).id,
      date: addDays(periodEnd(period), -8),
      amount: 4_500,
      applied: 0,
      reason: "Short shipment credit (demo)",
      journalId: null,
      status: "open",
    })
  }
  const templates = await db.select().from(booksCreditMemos).where(eq(booksCreditMemos.companyId, companyId))
  void templates
  const { listRecurring } = await import("@/lib/books/operations")
  const recurring = await listRecurring(SYSTEM, companyId)
  if (!recurring.length && customers.length) {
    await createRecurring(SYSTEM, companyId, {
      kind: "invoice",
      name: "Monthly wholesale order",
      frequency: "monthly",
      nextDate: addDays(periodEnd(period), 1),
      payload: {
        customerId: customers[0].id,
        termsDays: 30,
        memo: "Standing wholesale order (demo)",
        lines: [{ description: "Wholesale order", qty: 1, unitPrice: 3_200_00 }],
      },
    })
  }
}

export { DEMOS }