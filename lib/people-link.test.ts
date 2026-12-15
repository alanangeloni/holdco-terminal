import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { filterBook } from "./scope"
import { kindMismatches, linkPeople, normaliseName, profileHref, SEED_ACTOR_DIRECTORY } from "./people-link"

/**
 * One register, two records, one link.
 *
 * The roster Actor is the identity; the book's PersonOrAgent holds the economics.
 * These tests pin the link rule and, just as importantly, that it never merges,
 * renames or drops a record when it cannot match one.
 */
const book = seed()

describe("the link rule", () => {
  it("matches on the exact name, ignoring case and extra whitespace", () => {
    const links = linkPeople(
      [{ id: "p1", name: "  Elena   VOSS ", kind: "person" }],
      [{ id: "hm_elena", name: "Elena Voss", kind: "human" }],
    )
    expect(links.links).toEqual({ p1: "hm_elena" })
    expect(links.unlinked).toEqual([])
  })

  it("refuses to guess between two roster entries with the same name", () => {
    const links = linkPeople(
      [{ id: "p1", name: "Sam Grey", kind: "person" }],
      [
        { id: "hm_one", name: "Sam Grey", kind: "human" },
        { id: "hm_two", name: "Sam Grey", kind: "human" },
      ],
    )
    expect(links.links).toEqual({})
    expect(links.ambiguous).toHaveLength(1)
    expect(links.ambiguous[0].candidates.sort()).toEqual(["hm_one", "hm_two"])
  })

  it("does not match on a partial or fuzzy name", () => {
    const links = linkPeople(
      [{ id: "p1", name: "Elena V.", kind: "person" }],
      [{ id: "hm_elena", name: "Elena Voss", kind: "human" }],
    )
    expect(links.links).toEqual({})
    expect(links.unlinked.map((row) => row.id)).toEqual(["p1"])
  })

  it("links across a person/agent disagreement rather than hiding it", () => {
    const links = linkPeople(
      [{ id: "p1", name: "Ledger Clerk", kind: "person" }],
      [{ id: "ag_ledger", name: "Ledger Clerk", kind: "agent" }],
    )
    expect(links.links).toEqual({ p1: "ag_ledger" })
    const mismatches = kindMismatches(
      [{ id: "p1", name: "Ledger Clerk", kind: "person" }],
      [{ id: "ag_ledger", name: "Ledger Clerk", kind: "agent" }],
      links.links,
    )
    expect(mismatches).toHaveLength(1)
  })

  it("normalises only whitespace and case, never punctuation", () => {
    expect(normaliseName("  A  B ")).toBe("a b")
    expect(normaliseName("O'Neil")).toBe("o'neil")
  })
})

describe("the seeded book", () => {
  const result = linkPeople(book.people, SEED_ACTOR_DIRECTORY)

  it("links every record whose name matches exactly, and nothing else", () => {
    expect(Object.keys(result.links).length).toBeGreaterThan(0)
    expect(result.ambiguous).toEqual([])
    for (const [bookId, actorId] of Object.entries(result.links)) {
      const person = book.people.find((row) => row.id === bookId)
      const actor = SEED_ACTOR_DIRECTORY.find((row) => row.id === actorId)
      expect(person, bookId).toBeDefined()
      expect(actor, actorId).toBeDefined()
      // The only justification for the link is the name.
      expect(normaliseName(person!.name)).toBe(normaliseName(actor!.name))
    }
  })

  it("stores that link on the person row, so a page can find it without the server", () => {
    for (const person of book.people) {
      expect(person.actorId ?? null).toBe(result.links[person.id] ?? null)
    }
  })

  it("leaves the unmatched records in place, unlinked, with their economics intact", () => {
    expect(result.unlinked.length).toBeGreaterThan(0)
    for (const person of result.unlinked) {
      // Still in the book...
      expect(book.people.some((row) => row.id === person.id)).toBe(true)
      // ...still carrying its cost...
      expect(typeof person.annualCost).toBe("number")
      expect(person.annualCost).toBeGreaterThan(0)
      // ...and explicitly unlinked rather than pointed at a guess.
      expect(person.actorId ?? null).toBeNull()
    }
  })

  it("never invents a link to an actor that is not on the roster", () => {
    const known = new Set(SEED_ACTOR_DIRECTORY.map((row) => row.id))
    for (const actorId of Object.values(result.links)) expect(known.has(actorId)).toBe(true)
  })

  it("agrees with the roster's own kind everywhere it links", () => {
    expect(kindMismatches(book.people, SEED_ACTOR_DIRECTORY, result.links)).toEqual([])
  })

  it("returns a profile href only for a linked record", () => {
    expect(profileHref("hm_elena")).toBe("/operations/team/hm_elena")
    expect(profileHref(null)).toBeNull()
    expect(profileHref(undefined)).toBeNull()
  })
})

describe("economics behind a wall", () => {
  it("only carries the people on the member's own companies", () => {
    const scoped = filterBook(book, ["c_vesper"])
    const people = scoped.people.map((row) => row.name)
    // Ruth and Leo sit at Vesper; the finance lead is allocated there too.
    expect(people).toContain("Ruth Okonkwo")
    expect(people).toContain("Leo Park")
    // Somebody who neither sits at nor is allocated to Vesper must not appear.
    expect(people).not.toContain("Owen Blake")
    expect(people.length).toBeLessThan(book.people.length)
  })

  it("keeps allocations to the member's own companies", () => {
    const scoped = filterBook(book, ["c_vesper"])
    expect(scoped.allocations.length).toBeGreaterThan(0)
    expect(scoped.allocations.every((row) => row.companyId === "c_vesper")).toBe(true)
  })

  it("does not leak another company's cost through the scoped book", () => {
    const scoped = filterBook(book, ["c_vesper"])
    const visible = new Set(scoped.people.map((row) => row.id))
    for (const allocation of scoped.allocations) expect(visible.has(allocation.personId)).toBe(true)
    // Every visible person still carries its cost: the wall filters rows, it does
    // not blank a figure.
    for (const person of scoped.people) expect(typeof person.annualCost).toBe("number")
  })
})
