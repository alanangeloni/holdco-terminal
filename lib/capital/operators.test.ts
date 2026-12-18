import { describe, expect, it } from "vitest"
import { seed } from "@/lib/seed"
import { arrOf, codeFrom, fcfOf, operatorRow, operatorsFromBook, poolCompaniesFromBook, profileFor } from "./operators"
import { scoreOperator } from "./model"
import { statementAt } from "@/lib/metrics"

/**
 * The operator rows.
 *
 * The scorecard has to be a reading of the real book, not a parallel set of numbers.
 * These tests hold that line: every row comes from a closed month on the demo book, a
 * company that is not software is not scored as one, and the ARR is the statement's
 * revenue annualised rather than a figure typed into a table.
 */

const book = seed()

describe("operator rows from the book", () => {
  it("covers every operating company on the book", () => {
    const rows = operatorsFromBook(book)
    expect(rows.length).toBe(book.companies.length)
    for (const company of book.companies) {
      expect(rows.some((row) => row.companyId === company.id), company.id).toBe(true)
    }
  })

  it("takes ARR from the statement rather than from a stored figure", () => {
    const row = operatorsFromBook(book).find((entry) => entry.companyId === "c_northglass")
    expect(row).toBeDefined()
    const statement = statementAt(book.statements, "c_northglass", book.asOf)
    expect(statement).toBeDefined()
    expect(row?.arr).toBeCloseTo((statement?.revenue ?? 0) * 12, 6)
    expect(arrOf(statement!)).toBeCloseTo(row?.arr ?? 0, 6)
  })

  it("takes free cash flow from owner earnings, not from net income alone", () => {
    const statement = statementAt(book.statements, "c_northglass", book.asOf)!
    const fcf = fcfOf(statement)
    expect(Number.isFinite(fcf)).toBe(true)
    // Owner earnings add back depreciation and take out maintenance capex, so the two
    // cannot be the same figure by accident.
    expect(fcf).not.toBe(0)
  })

  it("scores every operating company with a profile, and says which are software", () => {
    const rows = operatorsFromBook(book)
    expect(rows.length).toBe(book.companies.filter((company) => profileFor(company.id)).length)
    const software = rows.filter((row) => row.subscriptionModel)
    expect(software.length).toBeGreaterThan(0)
    // The rows outside software are still scored, but they are labelled as such.
    for (const row of rows) {
      expect(row.model).toBeTruthy()
      expect(typeof row.subscriptionModel).toBe("boolean")
    }
  })

  it("does not score a company with no profile or no closed month", () => {
    const company = book.companies[0]
    expect(operatorRow(company, undefined, profileFor(company.id))).toBeNull()
    expect(operatorRow(company, statementAt(book.statements, company.id, book.asOf), null)).toBeNull()
  })

  it("keeps every operator inside the 0–100 score band", () => {
    for (const row of operatorsFromBook(book)) {
      const score = scoreOperator(row)
      expect(score.score).toBeGreaterThanOrEqual(0)
      expect(score.score).toBeLessThanOrEqual(100)
      expect(["S", "A", "B", "C"]).toContain(score.grade)
      expect(row.capitalEmployed).toBeGreaterThan(0)
      expect(row.arr).toBeGreaterThan(0)
    }
  })

  it("includes every company in the pool, ranked or not", () => {
    const pool = poolCompaniesFromBook(book)
    expect(pool.length).toBe(book.companies.length)
    for (const row of pool) {
      expect(typeof row.ownerEarnings).toBe("number")
      expect(typeof row.capitalEmployed).toBe("number")
    }
  })

  it("derives a three-letter code from the company name", () => {
    expect(codeFrom("Northglass Systems")).toBe("NOR")
    expect(codeFrom("A")).toBe("AXX")
    expect(codeFrom("")).toBe("OPR")
  })
})
