import { describe, expect, it } from "vitest"
import { seed } from "@/lib/seed"
import { filterBook } from "@/lib/scope"
import { askHitFor, buildSearchIndex, searchAll } from "@/lib/unified-search"

/**
 * The analyst as a global-search result.
 *
 * Ctrl+K (the global search palette) offers whatever was typed to the analyst as
 * "Ask BI: <query>", ranked first, so a question can be asked rather than only
 * filed. It is an ordinary hit, so the palette's keyboard handling needs no special
 * case, and the wall holds because the desk it opens applies the same scoping every
 * other desk does.
 */

const book = seed()
const wide = buildSearchIndex(book, true)

describe("the ask hit", () => {
  it("offers the typed query as a question", () => {
    const hit = askHitFor("how did margin move")
    expect(hit).not.toBeNull()
    expect(hit?.kind).toBe("ask")
    expect(hit?.label).toBe("Ask BI: how did margin move")
    expect(hit?.code).toBe("ASK")
    expect(hit?.group).toBe("Ask the book")
  })

  it("carries the question in the href, encoded", () => {
    const hit = askHitFor("revenue for Vesper & Rye")
    expect(hit?.href.startsWith("/bi?q=")).toBe(true)
    expect(decodeURIComponent((hit?.href ?? "").replace("/bi?q=", ""))).toBe("revenue for Vesper & Rye")
  })

  it("is silent for an empty or one-character query", () => {
    expect(askHitFor("")).toBeNull()
    expect(askHitFor("   ")).toBeNull()
    expect(askHitFor("a")).toBeNull()
  })

  it("trims the question it carries", () => {
    expect(askHitFor("  plot revenue  ")?.label).toBe("Ask BI: plot revenue")
  })
})

describe("the ask hit in a ranked list", () => {
  it("comes first, ahead of a desk or a company with the same query", () => {
    const ask = askHitFor("revenue")
    const groups = searchAll(wide, "revenue", 60, ask ? [ask] : [])
    expect(groups[0]?.group).toBe("Ask the book")
    expect(groups[0]?.hits[0]?.kind).toBe("ask")
    // The ordinary results are still there behind it.
    expect(groups.length).toBeGreaterThan(1)
  })

  it("appears even when nothing on the book matches", () => {
    // The whole point: a question that is not a record can still be asked.
    const ask = askHitFor("why is runway shrinking")
    const groups = searchAll(wide, "why is runway shrinking", 60, ask ? [ask] : [])
    expect(groups.flatMap((group) => group.hits).map((hit) => hit.kind)).toEqual(["ask"])
  })

  it("is absent when no ask hit is supplied", () => {
    const groups = searchAll(wide, "revenue")
    expect(groups.flatMap((group) => group.hits).some((hit) => hit.kind === "ask")).toBe(false)
  })

  it("does not disturb the order of the ordinary results", () => {
    const plain = searchAll(wide, "treasury").flatMap((group) => group.hits).map((hit) => hit.id)
    const ask = askHitFor("treasury")
    const withAsk = searchAll(wide, "treasury", 60, ask ? [ask] : []).flatMap((group) => group.hits).filter((hit) => hit.kind !== "ask")
    expect(withAsk.map((hit) => hit.id)).toEqual(plain)
  })
})

describe("the ask hit respects nothing it should not", () => {
  it("is available to a walled member too, because the desk applies their scope", () => {
    // The palette does not gate the analyst: the desk does, from the principal. A
    // member can ask, and the answer covers only their own companies.
    const scoped = buildSearchIndex(filterBook(book, ["c_vesper"]), false)
    const ask = askHitFor("revenue")
    const groups = searchAll(scoped, "revenue", 60, ask ? [ask] : [])
    expect(groups[0]?.hits[0]?.kind).toBe("ask")
    expect(groups[0]?.hits[0]?.href).toBe("/bi?q=revenue")
  })

  it("does not index any company into the ask hit's own haystack", () => {
    // The hit carries only what the operator typed, so it cannot leak a name.
    const hit = askHitFor("margin")
    for (const company of book.companies) expect(hit?.haystack).not.toContain(company.name.toLowerCase())
  })
})
