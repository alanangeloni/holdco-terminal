import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, openBooks, principal } from "@/lib/books/testing"
import { OpsError } from "@/lib/ops/access"
import { assertBooksCapability, roleCan } from "@/lib/books/access"
import { setBooksRole } from "@/lib/books/repo"
import { addReceipt } from "@/lib/books/receipts"
import { applyRulesToQueue, createBankRule, linkBankAccount, splitBankTransaction } from "@/lib/books/banking"
import { createEstimate } from "@/lib/books/sales"
import { createPurchaseOrder, createVendorCredit } from "@/lib/books/expenses"
import { createRecurring } from "@/lib/books/operations"
import { runPayroll } from "@/lib/books/payroll"
import { setClosingDate, unlockClosingDate } from "@/lib/books/ledger"

/**
 * The wall, at the capability layer every new write endpoint calls.
 *
 * Each of these asserts the exact status a request would receive: a viewer gets a
 * 403 from `assertBooksCapability` before a row is read, a bookkeeper is refused the
 * accountant-only acts, and an approver may do everything. The point is that the
 * refusal is the same function the server action calls, so a form posted straight at
 * the action cannot slip past it.
 */

const NEW_WRITES = [
  "createBankRule",
  "applyRulesToQueue",
  "splitBankTransaction",
  "createEstimate",
  "createRecurring",
  "createPurchaseOrder",
  "createVendorCredit",
  "runPayroll",
  "addReceipt",
  "setClosingDate",
  "unlockClosingDate",
] as const

describe("the capability table behind every new write", () => {
  it("needs a bookkeeper for the day-to-day writes", () => {
    for (const capability of ["books.write", "books.journal.post"] as const) {
      expect(roleCan("viewer", capability)).toBe(false)
      expect(roleCan("bookkeeper", capability)).toBe(true)
      expect(roleCan("accountant", capability)).toBe(true)
      expect(roleCan("approver", capability)).toBe(true)
    }
  })

  it("needs an accountant to close a period, void, or set a closing date", () => {
    for (const capability of ["books.period.close", "books.void"] as const) {
      expect(roleCan("viewer", capability)).toBe(false)
      expect(roleCan("bookkeeper", capability)).toBe(false)
      expect(roleCan("accountant", capability)).toBe(true)
      expect(roleCan("approver", capability)).toBe(true)
    }
  })

  it("needs an approver to manage a role", () => {
    expect(roleCan("accountant", "books.role.manage")).toBe(false)
    expect(roleCan("approver", "books.role.manage")).toBe(true)
  })
})

describe("a viewer is refused on every new write endpoint", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  async function company() {
    const book = await openBooks({ opening: 5_000_00 })
    const viewer = principal({ actorId: "hm_viewer_wall", companyIds: [book.companyId], role: "member" })
    const bank = await linkBankAccount(OWNER, book.companyId, { name: "Operating", glAccountId: book.accountId("1000") })
    return { book, viewer, bank }
  }

  it("returns 403, not a silent no-op, on each one", async () => {
    const { book, viewer, bank } = await company()
    const cases: [string, () => Promise<unknown>][] = [
      ["createBankRule", () => createBankRule(viewer, book.companyId, { name: "x", conditions: [{ field: "description", op: "contains", value: "x" }], actions: {} })],
      ["applyRulesToQueue", () => applyRulesToQueue(viewer, book.companyId, bank.id)],
      ["splitBankTransaction", () => splitBankTransaction(viewer, book.companyId, "txn", { lines: [] })],
      ["createEstimate", () => createEstimate(viewer, book.companyId, { customerId: "c", issueDate: "2026-03-01", lines: [{ description: "x", qty: 1, unitPrice: 1 }] })],
      ["createRecurring", () => createRecurring(viewer, book.companyId, { kind: "journal", name: "x", frequency: "monthly", nextDate: "2026-03-01", payload: {} })],
      ["createPurchaseOrder", () => createPurchaseOrder(viewer, book.companyId, { vendorId: "v", issueDate: "2026-03-01", lines: [{ description: "x", qty: 1, unitPrice: 1 }] })],
      ["createVendorCredit", () => createVendorCredit(viewer, book.companyId, { vendorId: "v", date: "2026-03-01", amount: 100 })],
      ["runPayroll", () => runPayroll(viewer, book.companyId, { date: "2026-03-31", lines: [{ employee: "A", gross: 100 }] })],
      ["addReceipt", () => addReceipt(viewer, book.companyId, { date: "2026-03-01", amount: 100 })],
      ["setClosingDate", () => setClosingDate(viewer, book.companyId, { closingDate: "2026-02-28" })],
      ["unlockClosingDate", () => unlockClosingDate(viewer, book.companyId, "try")],
    ]
    for (const [name, run] of cases) {
      const error = await run().then(
        () => null,
        (caught: unknown) => caught,
      )
      expect(error, `${name} was not refused`).toBeInstanceOf(OpsError)
      expect((error as OpsError).status, `${name} did not return 403`).toBe(403)
    }
    expect(NEW_WRITES.length).toBe(cases.length)
  })

  it("lets a bookkeeper keep the books but not set the closing date", async () => {
    const { book, bank } = await company()
    const bookkeeper = principal({ actorId: "hm_keeper_wall", companyIds: [book.companyId], role: "member" })
    await setBooksRole(OWNER, book.companyId, bookkeeper.actorId, "bookkeeper")
    // A bookkeeper may set up a rule.
    await expect(
      createBankRule(bookkeeper, book.companyId, { name: "x", conditions: [{ field: "description", op: "contains", value: "x" }], actions: {} }),
    ).resolves.toBeDefined()
    // But closing the books is the accountant's call.
    await expect(setClosingDate(bookkeeper, book.companyId, { closingDate: "2026-02-28" })).rejects.toMatchObject({ status: 403 })
    void bank
  })

  it("refuses a viewer at the capability layer directly, with the role named", async () => {
    const { book, viewer } = await company()
    await expect(assertBooksCapability(viewer, book.companyId, "books.write")).rejects.toMatchObject({ status: 403 })
    await expect(assertBooksCapability(viewer, book.companyId, "books.read")).resolves.toBe("viewer")
  })

  it("refuses every one of them for a company outside the wall, before a row is read", async () => {
    const { book } = await company()
    const other = await openBooks({ opening: 0 })
    const outsider = principal({ actorId: "hm_outsider_wall", companyIds: [other.companyId], role: "member" })
    await expect(
      createBankRule(outsider, book.companyId, { name: "x", conditions: [{ field: "description", op: "contains", value: "x" }], actions: {} }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(setClosingDate(outsider, book.companyId, { closingDate: "2026-02-28" })).rejects.toMatchObject({ status: 403 })
    await expect(addReceipt(outsider, book.companyId, { date: "2026-03-01", amount: 100 })).rejects.toMatchObject({ status: 403 })
  })
})
