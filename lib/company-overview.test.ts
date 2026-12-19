import { describe, expect, it } from "vitest"
import { seed as seedBook } from "./seed"
import {
  activeWork,
  companyOverview,
  concentrationFor,
  keyNumbers,
  kpisFor,
  teamFor,
  trend,
} from "./company-overview"
import { customerShares, ownerEarnings } from "./additions"
import { derivePnl, runway, statementAt } from "./metrics"
import { headcount, snapshotFor } from "./view"
import { COMPANY_OVERVIEW_SECTIONS, overviewSections } from "./overview-sections"

/**
 * The company overview.
 *
 * The page is a hub, so the rule that matters is that it never disagrees with a
 * desk: every figure it prints is the same number the desk that owns it computes.
 * These tests compare against those owning functions directly rather than against
 * hard-coded values, so a change to a calculation shows up here as a mismatch
 * instead of silently forking the two readings.
 */

const book = seedBook()
const company = book.companies.find((row) => row.id === "c_northglass")!

describe("the key numbers", () => {
  const numbers = keyNumbers(book, company)
  const snap = snapshotFor(book, [company], "full")
  const statement = statementAt(book.statements, company.id, book.asOf)
  const pnl = statement ? derivePnl(statement) : null

  it("reads revenue, margin and net income from the closed statement", () => {
    const revenue = numbers.readouts.find((row) => row.key === "revenue")
    const margin = numbers.readouts.find((row) => row.key === "grossMargin")
    const net = numbers.readouts.find((row) => row.key === "netIncome")
    expect(revenue?.value).toBe(snap.revenue)
    expect(margin?.value).toBeCloseTo(pnl?.grossMargin ?? 0)
    expect(net?.value).toBe(snap.netIncome)
  })

  it("reads cash and receivables from the balance sheet", () => {
    expect(numbers.readouts.find((row) => row.key === "cash")?.value).toBe(snap.cash)
    expect(numbers.readouts.find((row) => row.key === "ar")?.value).toBe(snap.ar)
  })

  it("reads runway from the same function Treasury uses", () => {
    const months = runway(book.statements, company.id, book.asOf)
    expect(numbers.readouts.find((row) => row.key === "runway")?.value).toBe(months)
  })

  it("reads headcount the way the unit board counts it", () => {
    expect(numbers.readouts.find((row) => row.key === "headcount")?.value).toBe(headcount(book, company.id))
  })

  it("reads owner earnings from the Owner Earnings desk", () => {
    expect(numbers.readouts.find((row) => row.key === "ownerEarnings")?.value).toBe(statement ? ownerEarnings(statement) : null)
  })

  it("measures every delta against the prior month", () => {
    expect(numbers.prior).toBe("2026-08")
    expect(numbers.asOf).toBe(book.asOf)
  })

  it("gives every readout a source and a link to the desk that owns it", () => {
    for (const readout of numbers.readouts) {
      expect(readout.source.length, readout.key).toBeGreaterThan(4)
      expect(readout.href.startsWith("/"), readout.key).toBe(true)
    }
  })

  it("points Books at that company's own books, and never at a modified route", () => {
    const overview = companyOverview(book, company, "2026-10-01")
    expect(overview.links.books).toBe(`/books/c/${company.id}`)
  })
})

describe("the trend", () => {
  it("keeps twelve months at most, all closed", () => {
    const points = trend(book, company)
    expect(points.length).toBeLessThanOrEqual(12)
    for (const point of points) expect(point.period <= book.asOf).toBe(true)
  })

  it("matches the statement for the same month", () => {
    const points = trend(book, company)
    const last = points[points.length - 1]
    const statement = statementAt(book.statements, company.id, last.period)
    expect(last.revenue).toBe(derivePnl(statement!).revenue)
    expect(last.cash).toBe(statement!.cash)
  })
})

describe("concentration", () => {
  it("agrees with the customers desk on who is largest", () => {
    const shares = customerShares(book, company.id)
    const concentration = concentrationFor(book, company)
    expect(concentration.topName).toBe(shares[0]?.name ?? null)
    expect(concentration.rows[0].amount).toBe(shares[0]?.amount ?? 0)
    expect(concentration.topShare).toBeLessThanOrEqual(1)
  })

  it("lists at most five customers", () => {
    expect(concentrationFor(book, company).rows.length).toBeLessThanOrEqual(5)
  })
})

describe("the team", () => {
  const team = teamFor(book, company)

  it("only counts active people allocated to this company", () => {
    const allocated = book.allocations.filter((row) => row.companyId === company.id && row.percent > 0)
    expect(team.lines.length).toBeLessThanOrEqual(allocated.length)
    for (const line of team.lines) expect(line.percent).toBeGreaterThan(0)
  })

  it("apportions cost by the allocation, not the whole salary", () => {
    for (const line of team.lines) {
      const person = book.people.find((row) => row.id === line.id)!
      expect(line.cost).toBe(Math.round((person.annualCost * line.percent) / 100))
    }
  })

  it("separates agents from people", () => {
    expect(team.agents + team.people).toBe(team.lines.length)
  })
})

describe("the rest of the hub", () => {
  it("puts blocked work before work in flight", () => {
    const rows = activeWork(book, company)
    const order = rows.map((row) => row.status)
    expect(order).toEqual([...order].sort((a, b) => ({ blocked: 0, doing: 1, backlog: 2 } as Record<string, number>)[a] - ({ blocked: 0, doing: 1, backlog: 2 } as Record<string, number>)[b] || 0))
    for (const row of rows) expect(row.status).not.toBe("done")
  })

  it("lists a company's KPIs, off target first", () => {
    const rows = kpisFor(book, company)
    expect(rows.length).toBe(book.kpis.filter((kpi) => kpi.companyId === company.id).length)
    const firstOff = rows.findIndex((row) => !row.onTarget)
    const firstOn = rows.findIndex((row) => row.onTarget)
    if (firstOff >= 0 && firstOn >= 0) expect(firstOff).toBeLessThan(firstOn)
  })

  it("only lists alerts for this company", () => {
    const overview = companyOverview(book, company, "2026-10-01")
    for (const alert of overview.alerts) expect(alert.companyId).toBe(company.id)
  })

  it("links every section to its canonical desk", () => {
    const overview = companyOverview(book, company, "2026-10-01")
    for (const href of Object.values(overview.links)) expect(href.startsWith("/")).toBe(true)
  })
})

describe("every section has an empty state and a home", () => {
  it("declares a section for each panel the overview draws", () => {
    const ids = COMPANY_OVERVIEW_SECTIONS.map((section) => section.id)
    expect(ids).toEqual(
      expect.arrayContaining(["numbers", "trends", "bridge", "kpis", "goals", "attention", "work", "decisions", "customers", "team", "documents", "activity"]),
    )
  })

  it("gives every section an empty sentence and a link", () => {
    for (const section of COMPANY_OVERVIEW_SECTIONS) {
      expect(section.empty.length, section.id).toBeGreaterThan(10)
      expect(section.href.startsWith("/"), section.id).toBe(true)
    }
  })

  it("resolves a section's home for a specific company", () => {
    const resolved = overviewSections(company.id)
    expect(resolved.find((section) => section.id === "work")?.href).toBe("/work")
    expect(resolved.find((section) => section.id === "trends")?.href).toBe(`/companies/${company.id}?tab=statements`)
  })
})

describe("the overview does not invent a figure", () => {
  it("only uses numbers that a desk can also produce", () => {
    const overview = companyOverview(book, company, "2026-10-01")
    const snap = snapshotFor(book, [company], "full")
    // Revenue, cash and net income are the three a reader would check first.
    expect(overview.numbers.readouts.find((row) => row.key === "revenue")?.value).toBe(snap.revenue)
    expect(overview.numbers.readouts.find((row) => row.key === "cash")?.value).toBe(snap.cash)
    expect(overview.numbers.readouts.find((row) => row.key === "netIncome")?.value).toBe(snap.netIncome)
  })

  it("works for every company on the seeded book", () => {
    for (const row of seedBook().companies) {
      const overview = companyOverview(book, row, "2026-10-01")
      expect(overview.company.id).toBe(row.id)
      expect(overview.numbers.readouts).toHaveLength(8)
    }
  })

  it("keeps the seed itself untouched", () => {
    expect(seedBook().companies.length).toBe(book.companies.length)
  })
})
