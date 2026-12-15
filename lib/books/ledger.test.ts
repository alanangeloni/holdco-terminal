import { beforeEach, describe, expect, it } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { OWNER, openBooks, principal } from "@/lib/books/testing"
import {
  checkLines,
  closePeriod,
  getJournal,
  listJournals,
  postJournal,
  reopenPeriod,
  reverseJournal,
  voidJournal,
} from "@/lib/books/ledger"
import { assertBooksCapability, booksRoleFor } from "@/lib/books/access"
import { balanceSheet, trialBalance } from "@/lib/books/query"
import { setBooksRole } from "@/lib/books/repo"
import { shiftPeriod } from "@/lib/books/money"

describe("double-entry validation", () => {
  it("accepts a balanced two-line entry", () => {
    const check = checkLines([
      { accountId: "a", debit: 1000 },
      { accountId: "b", credit: 1000 },
    ])
    expect(check.ok).toBe(true)
    expect(check.difference).toBe(0)
  })

  it("rejects an entry where debits and credits disagree", () => {
    const check = checkLines([
      { accountId: "a", debit: 1000 },
      { accountId: "b", credit: 900 },
    ])
    expect(check.ok).toBe(false)
    expect(check.difference).toBe(100)
    expect(check.problems.join(" ")).toContain("do not equal credits")
  })

  it("rejects a one-sided line, a negative line, and an empty line", () => {
    expect(checkLines([{ accountId: "a", debit: 5, credit: 5 }, { accountId: "b", credit: 5, debit: 5 }]).ok).toBe(false)
    expect(checkLines([{ accountId: "a", debit: -5 }, { accountId: "b", credit: -5 }]).ok).toBe(false)
    expect(checkLines([{ accountId: "a" }, { accountId: "b", credit: 0 }]).ok).toBe(false)
  })

  it("rejects a single-line entry", () => {
    const check = checkLines([{ accountId: "a", debit: 0, credit: 0 }])
    expect(check.ok).toBe(false)
    expect(check.problems.join(" ")).toContain("at least two lines")
  })
})

describe("posting", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("posts a balanced journal and shows it on the trial balance", async () => {
    const book = await openBooks({ opening: 0 })
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-02-04",
      memo: "Customer paid on account",
      lines: [
        { accountId: book.accountId("1000"), debit: 250_00 },
        { accountId: book.accountId("4000"), credit: 250_00 },
      ],
    })
    expect(posted.status).toBe("posted")
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.totalDebit).toBe(tb.totalCredit)
    expect(tb.net).toBe(0)
    const cash = tb.rows.find((row) => row.code === "1000")
    expect(cash?.balance).toBe(250_00)
  })

  it("refuses a journal touching another company's chart", async () => {
    const a = await openBooks({ opening: 0 })
    const b = await openBooks({ opening: 0 })
    await expect(
      postJournal(OWNER, {
        companyId: a.companyId,
        date: "2026-02-04",
        memo: "cross company",
        lines: [
          { accountId: a.accountId("1000"), debit: 100 },
          { accountId: b.accountId("4000"), credit: 100 },
        ],
      }),
    ).rejects.toThrow(/not on this company's chart/)
  })

  it("refuses an unbalanced posting and writes nothing", async () => {
    const book = await openBooks({ opening: 0 })
    await expect(
      postJournal(OWNER, {
        companyId: book.companyId,
        date: "2026-02-04",
        memo: "bad",
        lines: [
          { accountId: book.accountId("1000"), debit: 500 },
          { accountId: book.accountId("4000"), credit: 400 },
        ],
      }),
    ).rejects.toThrow(/do not equal credits/)
    const journals = await listJournals(OWNER, book.companyId)
    expect(journals.length).toBe(0)
  })

  it("keeps every posted journal balanced on a longer sequence", async () => {
    const book = await openBooks({ opening: 0 })
    const scenarios = [
      [
        { accountId: book.accountId("1100"), debit: 1_000_00 },
        { accountId: book.accountId("4000"), credit: 1_000_00 },
      ],
      [
        { accountId: book.accountId("5000"), debit: 400_00 },
        { accountId: book.accountId("2000"), credit: 400_00 },
      ],
      [
        { accountId: book.accountId("1000"), debit: 1_000_00 },
        { accountId: book.accountId("1100"), credit: 1_000_00 },
      ],
      [
        { accountId: book.accountId("2000"), debit: 400_00 },
        { accountId: book.accountId("1000"), credit: 400_00 },
      ],
    ]
    for (const [index, lines] of scenarios.entries()) {
      await postJournal(OWNER, { companyId: book.companyId, date: `2026-02-0${index + 1}`, memo: `step ${index}`, lines })
    }
    const journals = await listJournals(OWNER, book.companyId)
    expect(journals.length).toBe(4)
    for (const journal of journals) {
      const debit = journal.lines.reduce((sum, line) => sum + line.debit, 0)
      const credit = journal.lines.reduce((sum, line) => sum + line.credit, 0)
      expect(debit).toBe(credit)
      expect(debit).toBeGreaterThan(0)
    }
    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(tb.balanced).toBe(true)
    expect(tb.net).toBe(0)
    const sheet = await balanceSheet(OWNER, { companyId: book.companyId, asOf: "2026-02-28" })
    expect(sheet.balanced).toBe(true)
  })

  it("records an audit row for every posting", async () => {
    const book = await openBooks({ opening: 0 })
    await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-03-01",
      memo: "audit check",
      lines: [
        { accountId: book.accountId("1000"), debit: 10_00 },
        { accountId: book.accountId("3000"), credit: 10_00 },
      ],
    })
    const { listAudit } = await import("@/lib/books/repo")
    const audit = await listAudit(OWNER, book.companyId)
    expect(audit.some((row) => row.action === "journal.posted")).toBe(true)
  })
})

describe("void instead of delete", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("voids a posted journal, keeps the row, and removes its effect from the books", async () => {
    const book = await openBooks({ opening: 0 })
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-04-02",
      memo: "to be voided",
      lines: [
        { accountId: book.accountId("1000"), debit: 900_00 },
        { accountId: book.accountId("4000"), credit: 900_00 },
      ],
    })
    const before = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-04-30" })
    expect(before.rows.find((row) => row.code === "1000")?.balance).toBe(900_00)

    await voidJournal(OWNER, book.companyId, posted.id, "posted to the wrong company")

    const after = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-04-30" })
    expect(after.rows.find((row) => row.code === "1000")).toBeUndefined()
    expect(after.balanced).toBe(true)

    // The journal and its lines are still on the books, marked void.
    const journal = await getJournal(OWNER, book.companyId, posted.id)
    expect(journal.status).toBe("voided")
    expect(journal.voidReason).toContain("wrong company")
    expect(journal.lines.length).toBe(2)
    const all = await listJournals(OWNER, book.companyId)
    expect(all.length).toBe(1)
  })

  it("refuses to void the same journal twice", async () => {
    const book = await openBooks({ opening: 0 })
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-04-02",
      memo: "void twice",
      lines: [
        { accountId: book.accountId("1000"), debit: 50_00 },
        { accountId: book.accountId("4000"), credit: 50_00 },
      ],
    })
    await voidJournal(OWNER, book.companyId, posted.id, "first")
    await expect(voidJournal(OWNER, book.companyId, posted.id, "second")).rejects.toThrow(/already void/)
  })

  it("reverses a posted journal with a mirrored entry, and the two net to zero", async () => {
    const book = await openBooks({ opening: 0 })
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-05-10",
      memo: "accrual",
      lines: [
        { accountId: book.accountId("6200"), debit: 300_00 },
        { accountId: book.accountId("2200"), credit: 300_00 },
      ],
    })
    const reversal = await reverseJournal(OWNER, book.companyId, posted.id, { date: "2026-06-01", memo: "reverse the accrual" })
    expect(reversal.period).toBe("2026-06")
    const reversalJournal = await getJournal(OWNER, book.companyId, reversal.id)
    const original = await getJournal(OWNER, book.companyId, posted.id)
    expect(reversalJournal.reversesJournalId).toBe(posted.id)
    expect(original.reversedByJournalId).toBe(reversal.id)
    // Same accounts, opposite sides.
    expect(reversalJournal.lines.find((line) => line.accountId === book.accountId("6200"))?.credit).toBe(300_00)
    expect(reversalJournal.lines.find((line) => line.accountId === book.accountId("2200"))?.debit).toBe(300_00)

    const tb = await trialBalance(OWNER, { companyId: book.companyId, asOf: "2026-06-30" })
    // The pair stays visible with its activity, but nets to nothing.
    expect(tb.rows.find((row) => row.code === "6200")?.balance).toBe(0)
    expect(tb.rows.find((row) => row.code === "2200")?.balance).toBe(0)
    expect(tb.rows.find((row) => row.code === "6200")?.debit).toBe(300_00)
    expect(tb.rows.find((row) => row.code === "6200")?.credit).toBe(300_00)
    expect(tb.net).toBe(0)
    const sheet = await balanceSheet(OWNER, { companyId: book.companyId, asOf: "2026-06-30" })
    expect(sheet.liabilities).toBe(0)
  })
})

describe("period close", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("rejects a new posting into a closed period", async () => {
    const book = await openBooks({ opening: 0 })
    await closePeriod(OWNER, book.companyId, "2026-03", "month end")
    await expect(
      postJournal(OWNER, {
        companyId: book.companyId,
        date: "2026-03-20",
        memo: "late entry",
        lines: [
          { accountId: book.accountId("1000"), debit: 10_00 },
          { accountId: book.accountId("4000"), credit: 10_00 },
        ],
      }),
    ).rejects.toThrow(/closed for 2026-03/)
  })

  it("rejects voiding a journal inside a closed period", async () => {
    const book = await openBooks({ opening: 0 })
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-03-11",
      memo: "closed month",
      lines: [
        { accountId: book.accountId("1000"), debit: 10_00 },
        { accountId: book.accountId("4000"), credit: 10_00 },
      ],
    })
    await closePeriod(OWNER, book.companyId, "2026-03")
    await expect(voidJournal(OWNER, book.companyId, posted.id, "should block")).rejects.toThrow(/closed for 2026-03/)
  })

  it("accepts the same posting again once the period is reopened", async () => {
    const book = await openBooks({ opening: 0 })
    await closePeriod(OWNER, book.companyId, "2026-03")
    await reopenPeriod(OWNER, book.companyId, "2026-03", "found a missing bill")
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: "2026-03-20",
      memo: "late entry that is now allowed",
      lines: [
        { accountId: book.accountId("1000"), debit: 10_00 },
        { accountId: book.accountId("4000"), credit: 10_00 },
      ],
    })
    expect(posted.status).toBe("posted")
  })

  it("leaves later periods open when an earlier one is closed", async () => {
    const book = await openBooks({ opening: 0 })
    await closePeriod(OWNER, book.companyId, "2026-03")
    const later = shiftPeriod("2026-03", 1)
    const posted = await postJournal(OWNER, {
      companyId: book.companyId,
      date: `${later}-05`,
      memo: "next month is fine",
      lines: [
        { accountId: book.accountId("1000"), debit: 10_00 },
        { accountId: book.accountId("4000"), credit: 10_00 },
      ],
    })
    expect(posted.period).toBe(later)
  })
})

describe("the books wall", () => {
  beforeEach(async () => {
    await resetBooks()
  })

  it("refuses a member the books of a company they are not in", async () => {
    const a = await openBooks({ opening: 0 })
    const outsider = principal({ actorId: "hm_test_outside", companyIds: [a.companyId], name: "Outsider" })
    const b = await openBooks({ opening: 0 })
    expect(await booksRoleFor(outsider, b.companyId)).toBeNull()
    await expect(assertBooksCapability(outsider, b.companyId, "books.read")).rejects.toThrow(/outside your access/)
  })

  it("makes a company member read-only by default", async () => {
    // The accounting default: a member can read their own companies' books and change
    // nothing until someone grants them a role. Reading is the safe default because it
    // is the one a member can do no harm with.
    const book = await openBooks({ opening: 0 })
    const member = principal({ actorId: "hm_test_member", companyIds: [book.companyId], name: "Member" })
    expect(await booksRoleFor(member, book.companyId)).toBe("viewer")
    await expect(assertBooksCapability(member, book.companyId, "books.read")).resolves.toBe("viewer")
    await expect(assertBooksCapability(member, book.companyId, "books.write")).rejects.toThrow(/bookkeeper role/)
    await expect(assertBooksCapability(member, book.companyId, "books.period.close")).rejects.toThrow(/accountant role/)
    await expect(
      postJournal(member, {
        companyId: book.companyId,
        date: "2026-03-02",
        memo: "a read-only member tries to post",
        lines: [
          { accountId: book.accountId("1000"), debit: 1 },
          { accountId: book.accountId("4000"), credit: 1 },
        ],
      }),
    ).rejects.toThrow(/bookkeeper role/)
  })

  it("lets a bookkeeper grant post but not close", async () => {
    const book = await openBooks({ opening: 0 })
    const bookkeeper = principal({ actorId: "hm_test_bk", companyIds: [book.companyId], name: "Bookkeeper" })
    await setBooksRole(OWNER, book.companyId, bookkeeper.actorId, "bookkeeper")
    await expect(assertBooksCapability(bookkeeper, book.companyId, "books.write")).resolves.toBe("bookkeeper")
    // Keeping the books and posting their journals are the same day's work.
    await expect(assertBooksCapability(bookkeeper, book.companyId, "books.journal.post")).resolves.toBe("bookkeeper")
    // Locking a month is the accountant's call.
    await expect(assertBooksCapability(bookkeeper, book.companyId, "books.period.close")).rejects.toThrow(/accountant role/)
    await expect(closePeriod(bookkeeper, book.companyId, "2026-03")).rejects.toThrow(/accountant role/)
  })

  it("lets an accountant close and void, and an approver grant roles too", async () => {
    const book = await openBooks({ opening: 0 })
    const accountant = principal({ actorId: "hm_test_acct", companyIds: [book.companyId], name: "Accountant" })
    await setBooksRole(OWNER, book.companyId, accountant.actorId, "accountant")
    await expect(assertBooksCapability(accountant, book.companyId, "books.period.close")).resolves.toBe("accountant")
    await expect(assertBooksCapability(accountant, book.companyId, "books.void")).resolves.toBe("accountant")
    // Granting a role is the approver's, not the accountant's.
    await expect(assertBooksCapability(accountant, book.companyId, "books.role.manage")).rejects.toThrow(/approver role/)
    await expect(closePeriod(accountant, book.companyId, "2026-03")).resolves.toBeTruthy()

    const approver = principal({ actorId: "hm_test_approver", companyIds: [book.companyId], name: "Approver" })
    await setBooksRole(OWNER, book.companyId, approver.actorId, "approver")
    await expect(assertBooksCapability(approver, book.companyId, "books.role.manage")).resolves.toBe("approver")
  })
})
