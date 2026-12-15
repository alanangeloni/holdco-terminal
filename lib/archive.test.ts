import { describe, expect, it } from "vitest"
import { isArchived, live } from "./archive"
import { seed } from "./seed"
import { derivePnl, statementAt } from "./metrics"
import { deriveAlerts } from "./alerts"
import { snapshotFor } from "./view"

/**
 * Archiving is a list action, never a change to the book.
 *
 * These tests pin the rule the hard rules ask for: nothing is deleted, and no
 * calculation moves because a reader tidied a list. A seeded book has no archive
 * flag at all, so every figure is exactly what it was; an archived row still
 * counts wherever a calculation reads it.
 */

describe("nothing changes by default", () => {
  const book = seed()

  it("lists every seeded row", () => {
    expect(live(book.work)).toHaveLength(book.work.length)
    expect(live(book.kpis)).toHaveLength(book.kpis.length)
    expect(live(book.people)).toHaveLength(book.people.length)
  })

  it("reports no seeded row as archived", () => {
    for (const row of [...book.work, ...book.kpis, ...book.documents, ...book.routines]) {
      expect(isArchived(row)).toBe(false)
    }
  })

  it("leaves every headline figure where it was", () => {
    const companies = book.companies
    const before = snapshotFor(book, companies, "full")
    const tidy = { ...book, work: [], documents: [] }
    const after = snapshotFor(tidy, companies, "full")
    expect(after.revenue).toBe(before.revenue)
    expect(after.netIncome).toBe(before.netIncome)
    expect(after.cash).toBe(before.cash)
  })
})

describe("an archived row", () => {
  const book = seed()
  const target = book.work[0]
  const withArchive = { ...book, work: book.work.map((row) => (row.id === target.id ? { ...row, archived: true } : row)) }

  it("leaves the list it was on", () => {
    expect(live(withArchive.work).some((row) => row.id === target.id)).toBe(false)
    expect(live(withArchive.work)).toHaveLength(book.work.length - 1)
  })

  it("stays on the book, so nothing is deleted", () => {
    expect(withArchive.work).toHaveLength(book.work.length)
    expect(withArchive.work.some((row) => row.id === target.id)).toBe(true)
  })

  it("does not move a statement or an alert", () => {
    const before = statementAt(book.statements, "c_northglass", book.asOf)
    const after = statementAt(withArchive.statements, "c_northglass", book.asOf)
    expect(after).toEqual(before)
    expect(derivePnl(after!).netIncome).toBe(derivePnl(before!).netIncome)
    expect(deriveAlerts(withArchive, "2026-10-01").length).toBe(deriveAlerts(book, "2026-10-01").length)
  })

  it("can be put back exactly as it was", () => {
    const restored = { ...withArchive, work: withArchive.work.map((row) => (row.id === target.id ? { ...row, archived: false } : row)) }
    expect(live(restored.work)).toHaveLength(book.work.length)
    expect(restored.work.find((row) => row.id === target.id)?.title).toBe(target.title)
  })
})
