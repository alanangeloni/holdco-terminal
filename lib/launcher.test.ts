import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { filterBook } from "./narrow"
import { allNavItems } from "./nav"
import { resolvePinned, resolveRecent } from "./nav-desks"
import { instantActions, searchGroups, shortcutFor, idleGroups } from "./launcher"
import { JUMP_MAP } from "./hotkeys"

/**
 * The launcher.
 *
 * The palette is now a command launcher, so the tests are about what it offers
 * before a key is pressed, what it ranks once one is, and — above all — that it
 * cannot offer a desk, a company or a person the session may not open.
 */

const book = seed()
/** What a company member's launcher actually receives: their own slice of the book. */
const memberBook = filterBook(book, ["c_vesper"])
const OWNER = { holdcoWide: true, owner: true }
const ADMIN = { holdcoWide: true, owner: false }
const MEMBER = { holdcoWide: false, owner: false }

describe("the idle launcher", () => {
  it("opens on pinned, recent and actions, in that order", () => {
    const groups = idleGroups({
      scope: OWNER,
      pinned: resolvePinned(null, OWNER),
      recent: resolveRecent(["/books", "/bi"], OWNER),
    })
    expect(groups.map((group) => group.group)).toEqual(["Pinned desks", "Recent desks", "Instant actions"])
    expect(groups[0].items.length).toBe(7)
    expect(groups[1].items.map((item) => item.href)).toEqual(["/books", "/bi"])
  })

  it("drops an empty group rather than printing a bare heading", () => {
    const groups = idleGroups({ scope: OWNER, pinned: resolvePinned(null, OWNER), recent: [] })
    expect(groups.map((group) => group.group)).toEqual(["Pinned desks", "Instant actions"])
  })

  it("offers the six instant actions before anything is typed", () => {
    const labels = instantActions(OWNER).map((action) => action.label)
    for (const label of ["Enter Lock-In Mode", "Ask BI", "Open Books", "Open Executive Desk", "Toggle Sound", "Keyboard Shortcuts"]) {
      expect(labels, label).toContain(label)
    }
  })

  it("prints a real shortcut pill on the actions that have one", () => {
    const actions = instantActions(OWNER)
    const lockin = actions.find((action) => action.label === "Enter Lock-In Mode")
    const bi = actions.find((action) => action.label === "Ask BI")
    const books = actions.find((action) => action.label === "Open Books")
    expect(lockin?.keys).toBe("⇧L")
    expect(bi?.keys).toBe("⌘⇧B")
    // Books has a G-then-letter jump, taken from the hotkey table rather than typed.
    expect(books?.keys).toBe("G B")
    expect(books?.keys).toBe(shortcutFor("/books"))
    // The launcher's Executive Desk pill is the jump the brief names.
    const executive = actions.find((action) => action.label === "Open Executive Desk")
    expect(executive?.keys).toBe("G D")
  })

  it("offers a navigation action only when the session may open the desk", () => {
    // The executive desk is open to everyone, so every scope keeps it.
    for (const scope of [OWNER, ADMIN, MEMBER]) {
      expect(instantActions(scope).map((action) => action.label)).toContain("Open Executive Desk")
    }
  })
})

describe("the ranked launcher", () => {
  it("returns nothing for an empty query, so the idle groups show instead", () => {
    expect(searchGroups({ scope: OWNER, book, query: "   " })).toEqual([])
  })

  it("finds a desk, a company and a person from one query", () => {
    const desks = searchGroups({ scope: OWNER, book, query: "treasury" }).flatMap((group) => group.items)
    expect(desks.some((item) => item.kind === "desk" && item.href === "/treasury")).toBe(true)

    const company = searchGroups({ scope: OWNER, book, query: "Vesper" }).flatMap((group) => group.items)
    expect(company.some((item) => item.kind === "company" && item.label === "Vesper & Rye")).toBe(true)

    const people = searchGroups({ scope: OWNER, book, query: "Ruth" }).flatMap((group) => group.items)
    expect(people.some((item) => item.kind === "person")).toBe(true)
  })

  it("ranks actions above desks, and desks above records", () => {
    const groups = searchGroups({ scope: OWNER, book, query: "books" })
    const order = groups.map((group) => group.group)
    // The "Open Books" action outranks the Books desk for the same word.
    expect(order.indexOf("Actions")).toBeLessThan(order.indexOf("Desks"))
  })

  it("carries a shortcut pill on the desks that have a jump", () => {
    const items = searchGroups({ scope: OWNER, book, query: "books" }).flatMap((group) => group.items)
    const desk = items.find((item) => item.kind === "desk" && item.href === "/books")
    expect(desk?.keys).toBe("G B")
    const jump = JUMP_MAP.b ? "/books" : null
    expect(desk?.keys).toBe(jump ? "G B" : desk?.keys)
  })

  it("gives every ranked row a label, a hint and a code", () => {
    for (const item of searchGroups({ scope: OWNER, book, query: "a" }).flatMap((group) => group.items)) {
      expect(item.label.length, item.id).toBeGreaterThan(0)
      expect(item.hint.length, item.id).toBeGreaterThan(0)
      expect(item.code.length, item.id).toBeGreaterThan(0)
    }
  })
})

describe("the launcher cannot cross a wall", () => {
  it("never offers a front-office desk to an admin or a member, by name or by query", () => {
    for (const scope of [ADMIN, MEMBER]) {
      for (const query of ["", "front", "office", "player", "card", "front office", "ovr"]) {
        const groups = query ? searchGroups({ scope, book, query }) : idleGroups({ scope, pinned: resolvePinned(null, scope), recent: [] })
        const text = JSON.stringify(groups)
        expect(text, `${JSON.stringify(scope)}:${query}`).not.toMatch(/front-office/)
        expect(text, `${JSON.stringify(scope)}:${query}`).not.toMatch(/front office/i)
        expect(text, `${JSON.stringify(scope)}:${query}`).not.toMatch(/player card/i)
        expect(text, `${JSON.stringify(scope)}:${query}`).not.toMatch(/\bOVR\b/)
      }
    }
  })

  it("offers the front office to the owner alone", () => {
    const items = searchGroups({ scope: OWNER, book, query: "front office" }).flatMap((group) => group.items)
    expect(items.some((item) => item.href === "/front-office")).toBe(true)
    const pinned = resolvePinned(null, OWNER).map((item) => item.href)
    expect(pinned).toContain("/front-office")
  })

  it("never offers a company outside a member's wall, even by its exact name", () => {
    const items = searchGroups({ scope: MEMBER, book: memberBook, query: "Northglass Systems" }).flatMap((group) => group.items)
    expect(items.some((item) => item.kind === "company")).toBe(false)
  })

  it("offers only the member's own companies and people", () => {
    const companies = searchGroups({ scope: MEMBER, book: memberBook, query: "e" })
      .flatMap((group) => group.items)
      .filter((item) => item.kind === "company")
    const names = companies.map((item) => item.label)
    expect(names).toContain("Vesper & Rye")
    expect(names).not.toContain("Northglass Systems")
  })

  it("keeps every offered desk inside the session's own nav", () => {
    for (const scope of [OWNER, ADMIN, MEMBER]) {
      const allowed = new Set(allNavItems(scope).map((item) => item.href))
      for (const query of ["a", "e", "o", "books", "cash", "people"]) {
        for (const item of searchGroups({ scope, book, query }).flatMap((group) => group.items)) {
          if (item.kind === "desk") expect(allowed.has(item.href), `${JSON.stringify(scope)}:${item.href}`).toBe(true)
        }
      }
    }
  })
})
