import { describe, expect, it } from "vitest"
import { seed } from "./seed"
import { filterBook } from "./scope"
import { buildSearchIndex, scoreHit, searchAll, type SearchHit } from "./unified-search"

/**
 * Global search has two jobs, and both are tested here: it has to find everything a
 * person can legitimately see, and it must not find anything a wall hides. The index
 * is built from the scoped book, so the second half is the one that matters most.
 */
const book = seed()
const wide = buildSearchIndex(book, true)

function row(label: string, overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    id: label,
    kind: "desk",
    group: "g",
    code: "X",
    label,
    hint: "",
    href: "/x",
    haystack: label.toLowerCase(),
    ...overrides,
  }
}

describe("the index", () => {
  it("covers every kind of record a desk shows", () => {
    const kinds = new Set(wide.map((hit) => hit.kind))
    for (const kind of ["desk", "company", "person", "customer", "invoice", "vendor", "deal", "work", "decision", "document"] as const) {
      expect(kinds.has(kind), kind).toBe(true)
    }
  })

  it("links every hit inside the app, and gives every hit a label and a group", () => {
    for (const hit of wide) {
      expect(hit.href.startsWith("/"), hit.href).toBe(true)
      expect(hit.label.length, hit.id).toBeGreaterThan(0)
      expect(hit.group.length, hit.id).toBeGreaterThan(0)
    }
  })
})

describe("ranking", () => {
  it("orders exact, then prefix, then word prefix, then substring", () => {
    expect(scoreHit(row("Statements"), "statements")).toBe(0)
    expect(scoreHit(row("Statements archive"), "statements")).toBe(1)
    // "Quarterly statements" — the needle starts the second word.
    expect(scoreHit(row("Quarterly statements"), "statements")).toBe(2)
    // "Restatements" — the needle sits inside a word.
    expect(scoreHit(row("Restatements"), "statements")).toBe(3)
  })

  it("falls back to a fuzzy subsequence, and nothing at all for a non-match", () => {
    expect(scoreHit(row("Statements"), "stmt")).toBe(4)
    expect(scoreHit(row("Statements"), "zzzqqq")).toBe(-1)
    expect(searchAll(wide, "zzzqqqxx")).toEqual([])
  })

  it("finds a company by its exact name, with the company first", () => {
    const first = searchAll(wide, "Vesper & Rye")[0]?.hits[0]
    expect(first?.kind).toBe("company")
    expect(first?.label).toBe("Vesper & Rye")
  })

  it("finds a desk by label and by its short code", () => {
    expect(searchAll(wide, "treasury").some((group) => group.hits.some((hit) => hit.kind === "desk"))).toBe(true)
    expect(searchAll(wide, "CAP").some((group) => group.hits.some((hit) => hit.href === "/capital"))).toBe(true)
  })

  it("finds a meeting decision and a filed document", () => {
    expect(searchAll(wide, "Mesa").some((group) => group.hits.some((hit) => hit.kind === "decision"))).toBe(true)
    expect(searchAll(wide, "lease").some((group) => group.hits.some((hit) => hit.kind === "document"))).toBe(true)
  })

  it("returns groups in a stable order for the same query", () => {
    const a = searchAll(wide, "revenue").map((group) => group.group)
    const b = searchAll(wide, "revenue").map((group) => group.group)
    expect(a).toEqual(b)
  })
})

describe("search behind a wall", () => {
  const scoped = buildSearchIndex(filterBook(book, ["c_vesper"]), false)

  it("indexes only the company the member may see", () => {
    expect(scoped.filter((hit) => hit.kind === "company").map((hit) => hit.label)).toEqual(["Vesper & Rye"])
  })

  it("does not surface a hidden company, even asked for by its exact name", () => {
    // The strongest assertion: a real company, outside this member's wall, queried
    // by its exact name, must not appear as a company hit.
    const hits = searchAll(scoped, "Northglass Systems").flatMap((group) => group.hits).filter((hit) => hit.kind === "company")
    expect(hits).toEqual([])
  })

  it("does not index a holdco-only desk for a member", () => {
    const desks = scoped.filter((hit) => hit.kind === "desk").map((hit) => hit.href)
    for (const walled of ["/owner", "/treasury", "/capital", "/board-pack", "/holdings", "/scenarios"]) {
      expect(desks, walled).not.toContain(walled)
    }
    expect(desks).toContain("/financials")
    // Books is a company desk: a member can search their way to their own books. The
    // consolidated rollup inside it is refused by the server, not by the index.
    expect(desks).toContain("/books")
    // The report studio is a company desk too. Its holdco scope is refused by the
    // server, and the printable pack is the holdco-only entry that stays hidden.
    expect(desks).toContain("/reports")
    expect(desks).not.toContain("/board-pack")
  })

  it("keeps only the member's own people", () => {
    const people = scoped.filter((hit) => hit.kind === "person").map((hit) => hit.label)
    expect(people).toContain("Ruth Okonkwo")
    expect(people).not.toContain("Owen Blake")
  })
})
