import { describe, expect, it } from "vitest"
import { DESK_JUMPS, HOTKEY_GROUPS, JUMP_MAP, JUMP_WINDOW_MS } from "@/lib/hotkeys"
import { allNavItems, navFor } from "@/lib/nav"
import { FAMILIES, familyTabs, deskForPath, trailFor } from "@/lib/nav-desks"
import { canOpenPage, pageScopeFor } from "@/lib/ops/access"

/**
 * The CRM's place in the shell.
 *
 * The desk has to be reachable by the rail, the family strip, the palette and a
 * `G`-then-letter jump, and it must not steal a letter another desk already owns.
 * These tests read the one hotkey table rather than a copy, so a future jump cannot
 * silently collide with `G C`.
 */

const OWNER = { holdcoWide: true, owner: true }
const MEMBER = { holdcoWide: false, owner: false }

describe("the CRM's jump key", () => {
  it("is wired and points at the CRM desk", () => {
    expect(JUMP_MAP.c).toBe("/crm")
    const row = DESK_JUMPS.find((entry) => entry.key === "c")
    expect(row?.label).toBe("CRM and agents")
  })

  it("collides with no other jump letter or desk", () => {
    const letters = DESK_JUMPS.map((row) => row.key)
    expect(new Set(letters).size).toBe(letters.length)
    // One letter, one href: a second desk cannot share the key.
    const hrefs = DESK_JUMPS.filter((row) => row.key === "c").map((row) => row.href)
    expect(hrefs).toEqual(["/crm"])
    // And no other letter already points at the CRM.
    expect(DESK_JUMPS.filter((row) => row.href === "/crm")).toHaveLength(1)
  })

  it("does not steal a key the shell owns for something else", () => {
    // The shell's own keys are documented separately; none of them is a bare jump.
    const shellKeys = new Set(["k", "j", "l", "?"])
    for (const row of DESK_JUMPS) expect(shellKeys.has(row.key), row.key).toBe(false)
  })

  it("keeps the jump window in the range the shell documents", () => {
    expect(JUMP_WINDOW_MS).toBeGreaterThanOrEqual(600)
    expect(JUMP_WINDOW_MS).toBeLessThanOrEqual(1500)
  })

  it("documents the CRM jump in the sheet", () => {
    const jumps = HOTKEY_GROUPS.find((group) => group.title === "Desk jumps")
    const labels = jumps?.rows.map((row) => row.label) ?? []
    expect(labels).toContain("CRM and agents")
  })
})

describe("the CRM in the rail and the family strip", () => {
  it("is listed once, under Operations", () => {
    const entries = allNavItems(true).filter((item) => item.href === "/crm")
    expect(entries).toHaveLength(1)
    expect(entries[0].code).toBe("CRM")
    expect(entries[0].groupId).toBe("operations")
  })

  it("appears in the Operations family strip for both walls", () => {
    const operations = FAMILIES.find((family) => family.id === "operations")!
    expect(familyTabs(operations, OWNER).map((tab) => tab.href)).toContain("/crm")
    // A company member keeps the CRM, because it is a company desk.
    expect(familyTabs(operations, MEMBER).map((tab) => tab.href)).toContain("/crm")
  })

  it("resolves a detail path back to the CRM desk", () => {
    expect(deskForPath("/crm")?.href).toBe("/crm")
    expect(trailFor("/crm").map((crumb) => crumb.label)).toEqual(["HoldCo", "Operations", "CRM & agents"])
  })

  it("stays open to a member at the gate", () => {
    expect(pageScopeFor("/crm")).toBe("company")
    expect(canOpenPage({ actorId: "a", name: "M", kind: "human", role: "member", companyIds: ["c_vesper"], via: "session" }, "/crm")).toBe(true)
  })

  it("is present in the rail for a member, and not dropped as holdco-only", () => {
    const hrefs = navFor(MEMBER).flatMap((group) => group.items.map((item) => item.href))
    expect(hrefs).toContain("/crm")
  })
})
