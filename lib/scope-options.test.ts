import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { healthTone, scopeLabel, scopeOptions, scopeTargets } from "./scope-options"

/**
 * The scope switcher and the saved navigation preferences.
 *
 * The switcher's whole job is to respect the wall: a holdco-wide session gets a
 * holdco row and every company, and a company member gets exactly their own
 * companies and no holdco row at all.
 */

const book = seed()

describe("the global scope switcher", () => {
  it("offers a holdco row and every company to a holdco-wide session", () => {
    const rows = scopeOptions(book, null)
    expect(rows[0].holdcoWide).toBe(true)
    expect(rows[0].name).toBe("HoldCo-Wide")
    expect(rows.length).toBe(book.companies.length + 1)
    expect(new Set(rows.slice(1).map((row) => row.id))).toEqual(new Set(book.companies.map((company) => company.id)))
  })

  it("locks a company member to their own companies and hides the holdco row", () => {
    const rows = scopeOptions(book, ["c_vesper"])
    expect(rows.some((row) => row.holdcoWide)).toBe(false)
    expect(rows.map((row) => row.id)).toEqual(["c_vesper"])
  })

  it("never lists a company outside the member's scope", () => {
    const rows = scopeTargets(book, ["c_vesper"])
    const ids = rows.map((row) => row.id)
    expect(ids).toEqual(["c_vesper"])
    expect(ids).not.toContain("c_helio")
  })

  it("gives every row a real revenue reading and the three destinations", () => {
    for (const row of scopeOptions(book, null)) {
      expect(Number.isFinite(row.revenue), row.id).toBe(true)
      expect(row.href.startsWith("/companies/") || row.href === "/holdings", row.id).toBe(true)
      expect(row.booksHref.startsWith("/books"), row.id).toBe(true)
      expect(row.biHref.startsWith("/bi"), row.id).toBe(true)
    }
  })

  it("orders the companies by revenue, largest first", () => {
    const rows = scopeTargets(book, null)
    for (let index = 1; index < rows.length; index += 1) {
      expect(rows[index - 1].revenue).toBeGreaterThanOrEqual(rows[index].revenue)
    }
  })

  it("labels the pill with the whole book, or the member's own company", () => {
    expect(scopeLabel({ companyIds: null }, book)).toBe("HOLDCO-WIDE")
    const one = book.companies[0]
    expect(scopeLabel({ companyIds: [one.id] }, book)).toBe(one.name.toUpperCase())
    expect(scopeLabel({ companyIds: [] }, book)).toBe("NO COMPANY")
  })

  it("tones the health dot inside the terminal palette, never blue", () => {
    expect(healthTone("grow")).toBe("up")
    expect(healthTone("hold")).toBe("warn")
    expect(healthTone("fix")).toBe("down")
    expect(healthTone("stop")).toBe("down")
    for (const tier of ["grow", "hold", "fix", "stop"]) expect(healthTone(tier)).not.toBe("idle")
  })
})
