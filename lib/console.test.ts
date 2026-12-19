import { describe, expect, it } from "vitest"
import { groupEntries, rankEntries, scoreEntry, stepIndex, type ConsoleEntry } from "./console"

const entries: ConsoleEntry[] = [
  { id: "a", group: "Companies", code: "NGL", label: "Northglass Systems", hint: "Vertical software" },
  { id: "b", group: "Companies", code: "HLF", label: "Helio Freight", hint: "Logistics" },
  { id: "c", group: "Desks", code: "CAP", label: "Capital", hint: "Capital allocation, ROIC, and hurdle rates" },
  { id: "d", group: "Agents", code: "AGC", label: "Ledger Clerk", hint: "Close assistant" },
]

describe("command console", () => {
  it("keeps every entry in order when the query is empty", () => {
    expect(rankEntries(entries, "")).toEqual(entries)
    expect(rankEntries(entries, "   ")).toEqual(entries)
    expect(scoreEntry(entries[0], "")).toBe(1)
  })

  it("ranks a label prefix above a substring and above a hint-only match", () => {
    expect(scoreEntry(entries[0], "north")).toBeGreaterThan(scoreEntry(entries[0], "glass"))
    expect(scoreEntry(entries[0], "glass")).toBeGreaterThan(scoreEntry(entries[0], "software"))
    expect(scoreEntry(entries[1], "freight")).toBeGreaterThan(0)
    expect(scoreEntry(entries[1], "zzz")).toBe(0)
  })

  it("matches a short desk code exactly", () => {
    // "cap" is also a label prefix on Capital, which correctly outranks the code.
    expect(scoreEntry(entries[2], "cap")).toBe(80)
    // "hlf" only exists as a code, so the code match is what finds the row.
    expect(scoreEntry(entries[1], "hlf")).toBe(70)
    expect(rankEntries(entries, "hlf").map((entry) => entry.id)).toEqual(["b"])
  })

  it("drops entries that do not match at all", () => {
    expect(rankEntries(entries, "north").map((entry) => entry.id)).toEqual(["a"])
    expect(rankEntries(entries, "zzzz")).toEqual([])
  })

  it("groups in arrival order without dropping a row", () => {
    const grouped = groupEntries(entries)
    expect(grouped.map((group) => group.group)).toEqual(["Companies", "Desks", "Agents"])
    expect(grouped.flatMap((group) => group.entries)).toHaveLength(entries.length)
  })

  it("wraps arrow movement at both ends", () => {
    expect(stepIndex(0, -1, 4)).toBe(3)
    expect(stepIndex(3, 1, 4)).toBe(0)
    expect(stepIndex(1, 1, 4)).toBe(2)
    expect(stepIndex(0, 1, 0)).toBe(0)
  })
})
