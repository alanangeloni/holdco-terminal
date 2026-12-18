import { describe, expect, it } from "vitest"
import { DESK_JUMPS, HOTKEY_GROUPS, JUMP_MAP, JUMP_WINDOW_MS } from "./hotkeys"
import { allNavItems } from "./nav"

/**
 * The hotkey table is the single source of truth for the sheet and the shell's
 * listener. These tests keep the two from drifting: every jump points at a desk
 * that exists, no letter is used twice, and every key the sheet prints is one the
 * shell actually answers to.
 */
describe("the hotkey table", () => {
  it("points every desk jump at a real desk", () => {
    const desks = new Set(allNavItems(true).map((item) => item.href))
    for (const jump of DESK_JUMPS) {
      expect(desks.has(jump.href), `${jump.key} -> ${jump.href}`).toBe(true)
      expect(jump.label.length).toBeGreaterThan(2)
    }
  })

  it("uses each jump letter once", () => {
    const keys = DESK_JUMPS.map((row) => row.key)
    expect(new Set(keys).size).toBe(keys.length)
    // The map the shell listens on is derived from the same table, not a copy.
    expect(Object.keys(JUMP_MAP).sort()).toEqual([...keys].sort())
  })

  it("gives the portfolio desk its own jump, with no collision", () => {
    const portfolio = DESK_JUMPS.find((row) => row.href === "/investments")
    expect(portfolio).toBeDefined()
    expect(portfolio?.key).toBe("n")
    expect(portfolio?.label).toBe("Portfolio & NAV")
    // Uniqueness across the whole map, stated as a count rather than a spot check.
    const holders = DESK_JUMPS.filter((row) => row.key === "n")
    expect(holders).toHaveLength(1)
    expect(JUMP_MAP.n).toBe("/investments")
    // No other jump may point at the portfolio, or one desk would answer to two keys.
    expect(DESK_JUMPS.filter((row) => row.href === "/investments")).toHaveLength(1)
  })

  it("keeps the capital and deals jumps on distinct, documented letters", () => {
    // The two desks this pass added. `a` was already the allocation jump; `m` is the
    // one letter that names the acquisition desk without colliding with anything —
    // including `n` (portfolio) and `p` (reports), which landed in the same window.
    const capital = DESK_JUMPS.find((row) => row.href === "/capital")
    const deals = DESK_JUMPS.find((row) => row.href === "/deals")
    expect(capital?.key).toBe("a")
    expect(deals?.key).toBe("m")
    expect(capital?.key).not.toBe(deals?.key)
    // And no other desk has claimed `m`.
    expect(DESK_JUMPS.filter((row) => row.key === "m")).toHaveLength(1)
    // Every jump letter is a single lowercase character the shell can match.
    for (const row of DESK_JUMPS) {
      expect(row.key).toMatch(/^[a-z]$/)
    }
  })

  it("waits long enough for a second key but not so long it surprises", () => {
    expect(JUMP_WINDOW_MS).toBeGreaterThanOrEqual(600)
    expect(JUMP_WINDOW_MS).toBeLessThanOrEqual(1500)
  })

  it("documents the shell's own keys", () => {
    const labels = HOTKEY_GROUPS.flatMap((group) => group.rows.map((row) => row.label))
    for (const label of ["Search everything", "Command console", "Ask the BI analyst", "Lock In", "This sheet"]) {
      expect(labels).toContain(label)
    }
  })

  it("documents the Lock-In keys", () => {
    const lockin = HOTKEY_GROUPS.find((group) => group.title === "Lock-In")
    expect(lockin).toBeDefined()
    const labels = lockin?.rows.map((row) => row.label) ?? []
    expect(labels).toContain("Quick capture a task")
    expect(labels).toContain("Clear the active item")
    expect(labels).toContain("Start or stop the timer")
  })

  it("gives every row at least one key and a readable label", () => {
    for (const group of HOTKEY_GROUPS) {
      expect(group.rows.length).toBeGreaterThan(0)
      for (const row of group.rows) {
        expect(row.keys.length).toBeGreaterThan(0)
        expect(row.label.length).toBeGreaterThan(3)
      }
    }
  })
})
