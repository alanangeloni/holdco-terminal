import { describe, expect, it } from "vitest"
import { NAV, allNavItems, navFor } from "./nav"
import {
  DEFAULT_PINS,
  FAMILIES,
  activeGroupId,
  deskForPath,
  deskMatches,
  familyForPath,
  familyTabs,
  filterDesks,
  pushRecentDesk,
  resolveOpenSections,
  resolvePinned,
  resolveRecent,
  toggleOpenSection,
  togglePinned,
  trailFor,
} from "./nav-desks"

/**
 * The rail's shape.
 *
 * Three promises are pinned here: the rail is built from the one desk config,
 * the accordion and the pins persist the operator's choice rather than resetting
 * it, and the walls hold in every derived list — tabs, pinned, recent, trail and
 * the live filter — not only in the rail itself.
 */

const OWNER = { holdcoWide: true, owner: true }
const ADMIN = { holdcoWide: true, owner: false }
const MEMBER = { holdcoWide: false, owner: false }

const hrefs = (items: { href: string }[]) => items.map((item) => item.href)

describe("the desk families", () => {
  it("names only desks that exist in the one nav config", () => {
    const known = new Set(NAV.flatMap((group) => group.items.map((item) => item.href)))
    for (const family of FAMILIES) {
      expect(family.tabs.length, family.label).toBeGreaterThan(0)
      for (const href of family.tabs) expect(known.has(href), `${family.label}: ${href}`).toBe(true)
    }
  })

  it("puts every desk in the family of the section it is listed under", () => {
    for (const family of FAMILIES) {
      for (const href of family.tabs) {
        const desk = allNavItems(true).find((item) => item.href === href)
        expect(desk?.groupId, href).toBe(family.id)
      }
    }
  })

  it("lists no desk twice across families", () => {
    const all = FAMILIES.flatMap((family) => family.tabs)
    expect(all.length).toBe(new Set(all).size)
  })

  it("puts the capital and deals desks in their sections' strips", () => {
    // `FAMILIES` is a curated set of lateral moves, not an exhaustive list — a few
    // desks (collab, team, activity, hiring, kpis) are deliberately rail-only. So the
    // guard is the desks this pass added: each must be reachable from the strip of the
    // section it sits in, or it lands in the rail and the palette while being invisible
    // one click away.
    const portfolio = FAMILIES.find((family) => family.id === "portfolio")!
    const portfolioTabs = hrefs(familyTabs(portfolio, OWNER))
    expect(portfolioTabs).toContain("/deals")
    // It must sit beside the other portfolio desks, not at the end of the list.
    expect(portfolioTabs.indexOf("/deals")).toBeGreaterThan(portfolioTabs.indexOf("/holdings"))
    expect(portfolioTabs.indexOf("/deals")).toBeLessThan(portfolioTabs.indexOf("/ideas"))

    const money = FAMILIES.find((family) => family.id === "money")!
    expect(hrefs(familyTabs(money, OWNER))).toContain("/capital")
  })

  it("drops the deals strip from a company member's portfolio", () => {
    const portfolio = FAMILIES.find((family) => family.id === "portfolio")!
    const tabs = hrefs(familyTabs(portfolio, MEMBER))
    expect(tabs).not.toContain("/deals")
    expect(tabs).not.toContain("/investments")
  })

  it("resolves the family and the section a desk sits in", () => {
    expect(familyForPath("/books")?.id).toBe("money")
    expect(familyForPath("/books/c/c_vesper")?.id).toBe("money")
    expect(familyForPath("/")?.id).toBe("command")
    expect(familyForPath("/front-office/cards")?.id).toBe("people")
    expect(familyForPath("/meetings")?.id).toBe("corporate")
    expect(activeGroupId("/financials")).toBe("money")
    expect(activeGroupId("/operations/agent-brain")).toBe("people")
  })

  it("resolves a detail page to its parent desk", () => {
    expect(deskForPath("/companies/c_vesper")?.href).toBe("/holdings")
    expect(deskForPath("/operations/tasks/t_1")?.href).toBe("/operations/tasks")
    expect(deskForPath("/books/c/c_vesper/ledger")?.href).toBe("/books")
  })

  it("has no family for a path no desk owns", () => {
    expect(familyForPath("/switch")).toBeNull()
    expect(deskForPath("/switch")).toBeNull()
  })
})

describe("the workspace sub-tab strip respects both walls", () => {
  it("gives the owner every People & Agents tab, front office included", () => {
    const people = FAMILIES.find((family) => family.id === "people")!
    const tabs = hrefs(familyTabs(people, OWNER))
    expect(tabs).toContain("/front-office")
    expect(tabs).toContain("/front-office/cards")
    expect(tabs).toContain("/operations/who")
  })

  it("omits front office and player cards for a holdco admin", () => {
    const people = FAMILIES.find((family) => family.id === "people")!
    const tabs = hrefs(familyTabs(people, ADMIN))
    expect(tabs).not.toContain("/front-office")
    expect(tabs).not.toContain("/front-office/cards")
    // ...and keeps everything an admin may open, so the omission is narrow.
    expect(tabs).toContain("/operations/agent-brain")
    expect(tabs).toContain("/scorecard")
  })

  it("omits front office and the holdco-only money desks for a company member", () => {
    const money = FAMILIES.find((family) => family.id === "money")!
    const tabs = hrefs(familyTabs(money, MEMBER))
    for (const walled of ["/treasury", "/capital", "/scenarios", "/owner"]) expect(tabs).not.toContain(walled)
    expect(tabs).toEqual(["/financials", "/books", "/customers", "/vendors"])

    const people = FAMILIES.find((family) => family.id === "people")!
    const peopleTabs = hrefs(familyTabs(people, MEMBER))
    expect(peopleTabs).not.toContain("/front-office")
    expect(peopleTabs).not.toContain("/front-office/cards")
  })

  it("never prints a rating desk label in a non-owner strip", () => {
    for (const scope of [ADMIN, MEMBER]) {
      const text = JSON.stringify(FAMILIES.flatMap((family) => familyTabs(family, scope)))
      expect(text).not.toMatch(/front office/i)
      expect(text).not.toMatch(/player card/i)
      expect(text).not.toMatch(/\bOVR\b/)
      expect(text).not.toMatch(/scout/i)
    }
  })
})

describe("the pinned desks", () => {
  it("pins the six daily desks for every session", () => {
    for (const scope of [OWNER, ADMIN, MEMBER]) {
      const pinned = hrefs(resolvePinned(null, scope))
      for (const href of ["/", "/books", "/financials", "/bi", "/operations/agent-brain"]) {
        expect(pinned, href).toContain(href)
      }
    }
  })

  it("adds the front office to the owner's defaults, and to nobody else's", () => {
    expect(hrefs(resolvePinned(null, OWNER))).toContain("/front-office")
    expect(hrefs(resolvePinned(null, ADMIN))).not.toContain("/front-office")
    expect(hrefs(resolvePinned(null, MEMBER))).not.toContain("/front-office")
  })

  it("drops a stored pin the session may not open, rather than rendering it", () => {
    const stored = ["/", "/front-office", "/holdings", "/treasury", "/nonsense"]
    expect(hrefs(resolvePinned(stored, MEMBER))).toEqual(["/"])
    expect(hrefs(resolvePinned(stored, ADMIN))).toEqual(["/", "/holdings", "/treasury"])
    expect(hrefs(resolvePinned(stored, OWNER))).toEqual(["/", "/front-office", "/holdings", "/treasury"])
  })

  it("treats an empty stored list as a real choice and keeps it empty", () => {
    expect(resolvePinned([], OWNER)).toEqual([])
  })

  it("keeps the operator's own order and does not duplicate a desk", () => {
    expect(hrefs(resolvePinned(["/books", "/", "/books"], OWNER))).toEqual(["/books", "/"])
  })

  it("toggles a desk in and out, keeping the order", () => {
    const once = togglePinned(["/", "/books"], "/bi")
    expect(once).toEqual(["/", "/books", "/bi"])
    expect(togglePinned(once, "/books")).toEqual(["/", "/bi"])
  })

  it("defaults to six or seven desks, not the whole rail", () => {
    expect(DEFAULT_PINS.length).toBe(7)
    expect(DEFAULT_PINS.length).toBeLessThan(allNavItems(OWNER).length)
  })
})

describe("the accordion's open sections", () => {
  it("opens only the section the reader is standing in when nothing is stored", () => {
    expect(resolveOpenSections(null, "money")).toEqual(["money"])
    expect(resolveOpenSections(null, null)).toEqual([])
  })

  it("respects a stored set, including an all-collapsed one", () => {
    expect(resolveOpenSections(["command", "money"], "corporate")).toEqual(["command", "money"])
    expect(resolveOpenSections([], "money")).toEqual([])
  })

  it("drops an id that no longer names a section", () => {
    expect(resolveOpenSections(["money", "gone"], "money")).toEqual(["money"])
    // A store that held only stale ids falls back to the active section rather
    // than leaving a blank rail.
    expect(resolveOpenSections(["gone", "also-gone"], "money")).toEqual(["money"])
  })

  it("toggles one section without disturbing the others", () => {
    expect(toggleOpenSection(["money"], "command")).toEqual(["money", "command"])
    expect(toggleOpenSection(["money", "command"], "money")).toEqual(["command"])
  })

  it("fits the whole rail on one screen by opening one section at a time", () => {
    // The default view: pinned six or seven, plus one section's desks.
    const scope = OWNER
    const open = resolveOpenSections(null, "money")
    const visible = open.reduce((sum, id) => {
      const group = navFor(scope).find((row) => row.id === id)
      return sum + (group?.items.length ?? 0)
    }, 0)
    expect(visible).toBeLessThanOrEqual(8)
  })
})

describe("recent desks", () => {
  it("keeps the last four, current desk first out", () => {
    const recent = ["/", "/books", "/financials", "/bi", "/holdings", "/work"]
    expect(hrefs(resolveRecent(recent, OWNER, "/"))).toEqual(["/books", "/financials", "/bi", "/holdings"])
  })

  it("drops a walled desk and de-duplicates", () => {
    expect(hrefs(resolveRecent(["/treasury", "/treasury", "/books"], MEMBER))).toEqual(["/books"])
  })

  it("records a visit most recent first and caps the history", () => {
    expect(pushRecentDesk(["/books", "/"], "/bi")).toEqual(["/bi", "/books", "/"])
    expect(pushRecentDesk(["/a", "/b", "/c"], "/a", 3)).toEqual(["/a", "/b", "/c"])
    expect(pushRecentDesk(["/a", "/b", "/c"], "/d", 3)).toEqual(["/d", "/a", "/b"])
  })
})

describe("breadcrumbs", () => {
  it("reads HoldCo › section › desk", () => {
    expect(trailFor("/books").map((crumb) => crumb.label)).toEqual(["HoldCo", "Money", "Books"])
    expect(trailFor("/financials").map((crumb) => crumb.label)).toEqual(["HoldCo", "Money", "Statements"])
    expect(trailFor("/operations/who").map((crumb) => crumb.label)).toEqual(["HoldCo", "People & Agents", "Team board"])
    expect(trailFor("/").map((crumb) => crumb.label)).toEqual(["HoldCo", "Command", "Executive desk"])
  })

  it("keeps the parent desk in the trail of a detail page", () => {
    expect(trailFor("/books/c/c_vesper").map((crumb) => crumb.label)).toEqual(["HoldCo", "Money", "Books", "Company books"])
    expect(trailFor("/companies/c_vesper").map((crumb) => crumb.label)).toEqual(["HoldCo", "Portfolio", "Holdings", "Company"])
  })

  it("gives the root a link and the current desk none", () => {
    const trail = trailFor("/books")
    expect(trail[0].href).toBe("/")
    expect(trail[trail.length - 1].href).toBeUndefined()
  })

  it("falls back to a readable leaf for a path no desk owns", () => {
    expect(trailFor("/switch").map((crumb) => crumb.label)).toEqual(["HoldCo", "switch"])
  })
})

describe("the rail's live filter", () => {
  it("matches a label, a code and a hint", () => {
    expect(filterDesks(OWNER, "books").flatMap((group) => hrefs(group.items))).toContain("/books")
    expect(filterDesks(OWNER, "BKS").flatMap((group) => hrefs(group.items))).toContain("/books")
    expect(filterDesks(OWNER, "double-entry").flatMap((group) => hrefs(group.items))).toContain("/books")
  })

  it("fuzzy-matches a subsequence of the label", () => {
    expect(deskMatches({ label: "Statements", code: "P&L", hint: "" }, "stmt")).toBe(true)
    expect(deskMatches({ label: "Statements", code: "P&L", hint: "" }, "zzzqqq")).toBe(false)
  })

  it("returns every desk for an empty query, grouped by section", () => {
    const groups = filterDesks(MEMBER, "")
    expect(groups.flatMap((group) => group.items).length).toBe(allNavItems(MEMBER).length)
    expect(groups.every((group) => group.items.length > 0)).toBe(true)
  })

  it("never surfaces a walled desk to a non-owner, even by name", () => {
    for (const scope of [ADMIN, MEMBER]) {
      const all = filterDesks(scope, "")
      const text = JSON.stringify(all)
      expect(text).not.toMatch(/front office/i)
      expect(text).not.toMatch(/player card/i)
      expect(hrefs(all.flatMap((group) => group.items))).not.toContain("/front-office")
      expect(hrefs(all.flatMap((group) => group.items))).not.toContain("/front-office/cards")
    }
  })
})
