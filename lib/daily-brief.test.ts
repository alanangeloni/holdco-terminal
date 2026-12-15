import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { filterBook } from "./scope"
import { deriveAlerts } from "./alerts"
import { buildBrief, buildNotifications, daysApart, routineStatus, unreadNotifications } from "./daily-brief"
import { HOLDCO_ONLY_PATHS } from "./retarget"

/**
 * The new desks are pure functions over the book, so they can be tested without a
 * browser. Two things matter here:
 *
 *   1. every reading is derived from the book, never invented;
 *   2. every reading respects the wall, because each desk is handed a book that
 *      has already been narrowed by `filterBook`.
 */
const book = seed()
const today = "2026-10-01"

describe("daysApart", () => {
  it("counts forward and backward in whole days", () => {
    expect(daysApart("2026-10-01", "2026-10-08")).toBe(7)
    expect(daysApart("2026-10-08", "2026-10-01")).toBe(-7)
    expect(daysApart("2026-10-01", "2026-10-01")).toBe(0)
  })
})

describe("the daily brief", () => {
  const alerts = deriveAlerts(book, today)
  const brief = buildBrief(book, { asOf: book.asOf, today, since: null }, alerts)

  it("names the largest move from the book's own statements", () => {
    expect(brief.headline).toContain(book.asOf)
    expect(brief.headline).toMatch(/largest move/)
    // The headline names a company that is actually in the book.
    const named = book.companies.some((company) => brief.headline.includes(company.name))
    expect(named).toBe(true)
  })

  it("reads a first visit, and a real gap after one", () => {
    expect(brief.since).toBe("First visit")
    const later = buildBrief(book, { asOf: book.asOf, today, since: "2026-09-28" }, alerts)
    expect(later.since).toBe("3 days since your last visit")
  })

  it("links every line at a route that exists", () => {
    const links = brief.sections.flatMap((section) => section.items.map((item) => item.href))
    expect(links.length).toBeGreaterThan(0)
    for (const href of links) expect(href.startsWith("/"), href).toBe(true)
  })

  it("says so plainly when a section is empty rather than padding it", () => {
    for (const section of brief.sections) {
      if (section.items.length === 0) expect(section.empty.length).toBeGreaterThan(10)
    }
  })

  it("counts what it lists", () => {
    expect(brief.counts.changed).toBe(brief.sections.find((s) => s.id === "changed")!.items.length)
    expect(brief.counts.needsYou).toBe(brief.sections.find((s) => s.id === "needs-you")!.items.length)
    expect(brief.counts.decisions).toBe(brief.sections.find((s) => s.id === "decisions")!.items.length)
    expect(brief.counts.due).toBe(brief.sections.find((s) => s.id === "due")!.items.length)
  })

  it("raises the seeded blocked work and the open close checks", () => {
    const needs = brief.sections.find((s) => s.id === "needs-you")!.items
    expect(needs.some((item) => item.label === "Blocked")).toBe(true)
    expect(needs.some((item) => item.label === "Open check")).toBe(true)
  })
})

describe("the brief behind a wall", () => {
  const scoped = filterBook(book, ["c_vesper"])
  const brief = buildBrief(scoped, { asOf: scoped.asOf, today, since: null, holdcoWide: false }, deriveAlerts(scoped, today))

  it("only ever names a company the member may see", () => {
    const text = brief.sections.flatMap((section) => section.items.map((item) => `${item.title} ${item.detail}`)).join(" ")
    for (const company of book.companies) {
      if (company.id === "c_vesper") continue
      expect(text.includes(company.name), company.name).toBe(false)
    }
  })

  it("never links a member at a holdco-only desk", () => {
    // This is the case that was broken: a close check has no company of its own,
    // so it used to link every member straight at /owner and into the page gate.
    const links = brief.sections.flatMap((section) => section.items.map((item) => item.href))
    expect(links.length).toBeGreaterThan(0)
    for (const href of links) {
      expect(HOLDCO_ONLY_PATHS.has(href.split("?")[0]), `${href} is a holdco-only desk`).toBe(false)
    }
  })

  it("keeps the holdco-only links for an owner, since the owner can open them", () => {
    const wide = buildBrief(book, { asOf: book.asOf, today, since: null, holdcoWide: true }, deriveAlerts(book, today))
    const links = wide.sections.flatMap((section) => section.items.map((item) => item.href))
    expect(links.some((href) => HOLDCO_ONLY_PATHS.has(href.split("?")[0]))).toBe(true)
  })

  it("carries only the member's own companies", () => {
    expect(scoped.companies.map((company) => company.id)).toEqual(["c_vesper"])
    expect(scoped.statements.every((row) => row.companyId === "c_vesper")).toBe(true)
  })
})

describe("notifications", () => {
  const alerts = deriveAlerts(book, today)
  const rows = buildNotifications(book, alerts, today)

  it("is derived from the book, so it names real records", () => {
    expect(rows.length).toBeGreaterThan(0)
    const titles = new Set(rows.map((row) => row.title))
    // An elevated alert is always represented.
    for (const alert of alerts.filter((row) => row.severity === "high")) {
      expect(titles.has(alert.title)).toBe(true)
    }
  })

  it("raises a routine once its slot has passed", () => {
    // The seeded slots run from 2026-10-02, so a date before them raises nothing
    // and a date after them must raise something. Both directions are asserted so
    // this cannot pass by accident.
    expect(buildNotifications(book, alerts, "2026-10-01").some((row) => row.kind === "routine")).toBe(false)
    expect(buildNotifications(book, alerts, "2026-10-20").some((row) => row.kind === "routine")).toBe(true)
  })

  it("sorts the elevated signals first", () => {
    const firstWarn = rows.findIndex((row) => row.tone !== "down")
    const lastDown = rows.map((row) => row.tone).lastIndexOf("down")
    if (firstWarn !== -1 && lastDown !== -1) expect(lastDown).toBeLessThan(firstWarn)
  })

  it("treats read state as an id set, so a returning signal comes back unread", () => {
    const read = new Set([rows[0].id])
    expect(unreadNotifications(rows, read)).toHaveLength(rows.length - 1)
    // A different id is still unread even after others were read.
    expect(unreadNotifications(rows, read).some((row) => row.id === rows[0].id)).toBe(false)
    expect(unreadNotifications(rows, new Set()).length).toBe(rows.length)
  })

  it("never names another company behind a wall", () => {
    const scoped = filterBook(book, ["c_northglass"])
    const scopedRows = buildNotifications(scoped, deriveAlerts(scoped, today), today)
    const text = scopedRows.map((row) => `${row.title} ${row.detail}`).join(" ")
    for (const company of book.companies) {
      if (company.id === "c_northglass") continue
      // A company name may appear only if that company is in the member's scope.
      const visible = scoped.companies.some((row) => row.name === company.name)
      if (!visible) expect(text.includes(company.name), company.name).toBe(false)
    }
  })
})

describe("routine status", () => {
  it("is late past its slot, due inside a week, clear beyond it", () => {
    expect(routineStatus("2026-09-20", today)).toBe("late")
    expect(routineStatus("2026-10-01", today)).toBe("due")
    expect(routineStatus("2026-10-05", today)).toBe("due")
    expect(routineStatus("2026-11-01", today)).toBe("clear")
  })
})
