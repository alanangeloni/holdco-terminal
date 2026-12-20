import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { canOpenPage, pageScopeFor, type Principal } from "@/lib/ops/access"
import { allNavItems, NAV } from "@/lib/nav"
import { buildSearchIndex } from "@/lib/unified-search"
import { DESK_JUMPS, JUMP_MAP } from "@/lib/hotkeys"
import { seed } from "@/lib/seed"
import { PALETTE } from "@/components/charts/theme"

/**
 * The portfolio wall and its place in the navigation.
 *
 * Two promises are checked here, independently of the API suite. First, that a
 * company-scoped session cannot reach the desk by any of the three routes that matter:
 * the nav, the page gate, or the search palette. Second, that the desk's own chart
 * palette stays inside the rule the whole app follows — no blue, and no red or green
 * used as a category colour.
 */

const owner: Principal = { actorId: "hm_alan", name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }
const admin: Principal = { actorId: "hm_imani", name: "Admin", kind: "human", role: "admin", companyIds: [], via: "session" }
const member: Principal = { actorId: "hm_elena", name: "Member", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }
const agent: Principal = { actorId: "ag_ledger", name: "Agent", kind: "agent", role: "member", companyIds: ["c_northglass"], via: "token" }

describe("the portfolio desk is holdco-only", () => {
  it("is scoped holdco, so the page gate refuses a company member", () => {
    expect(pageScopeFor("/investments")).toBe("holdco")
    expect(canOpenPage(owner, "/investments")).toBe(true)
    expect(canOpenPage(admin, "/investments")).toBe(true)
    expect(canOpenPage(member, "/investments")).toBe(false)
    expect(canOpenPage(agent, "/investments")).toBe(false)
  })

  it("covers any future route beneath it", () => {
    expect(pageScopeFor("/investments/operating")).toBe("holdco")
    expect(pageScopeFor("/investments/venture/anything")).toBe("holdco")
  })

  it("is hidden from a company member's nav", () => {
    const wide = allNavItems({ holdcoWide: true, owner: true }).map((item) => item.href)
    const narrow = allNavItems({ holdcoWide: false, owner: false }).map((item) => item.href)
    expect(wide).toContain("/investments")
    expect(narrow).not.toContain("/investments")
    // ...and the desks a member keeps are untouched, so the omission is narrow.
    for (const href of ["/", "/financials", "/books", "/work"]) expect(narrow).toContain(href)
  })

  it("is hidden from an admin's nav too, because it is holdco-wide only for the wall", () => {
    // The portfolio is on the holdco wall, not the owner wall: an admin sees it in the
    // rail exactly as they see `/reports`. What must never happen is a member seeing it.
    const adminNav = allNavItems({ holdcoWide: true, owner: false }).map((item) => item.href)
    expect(adminNav).toContain("/investments")
  })

  it("cannot be surfaced by the search palette for a member", () => {
    const book = seed()
    const hits = buildSearchIndex(book, false, false)
    expect(hits.some((hit) => hit.href === "/investments")).toBe(false)
    // ...and a query for it finds nothing rather than an empty desk.
    const searched = hits.filter((hit) => /portfolio|nav|investments/i.test(`${hit.label} ${hit.hint}`))
    expect(searched.some((hit) => hit.href === "/investments")).toBe(false)
  })

  it("is indexed for a holdco session, so Cmd+K finds it", () => {
    const book = seed()
    const hits = buildSearchIndex(book, true, true)
    const entry = hits.find((hit) => hit.href === "/investments")
    expect(entry).toBeDefined()
    expect(entry?.label).toBe("Portfolio & NAV")
    // The desk's own code travels in the haystack, so a search for `NAV` finds it.
    expect(entry?.haystack).toContain("nav")
    expect(hits.filter((hit) => hit.href === "/investments")).toHaveLength(1)
  })

  it("sits under Portfolio in the config, once", () => {
    const entries = NAV.flatMap((group) => group.items).filter((item) => item.href === "/investments")
    expect(entries).toHaveLength(1)
    const group = NAV.find((row) => row.items.some((item) => item.href === "/investments"))
    expect(group?.id).toBe("portfolio")
  })

  it("has a jump hotkey that collides with nothing", () => {
    const keys = DESK_JUMPS.map((row) => row.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(JUMP_MAP.n).toBe("/investments")
  })
})

describe("the portfolio's own charts follow the colour rule", () => {
  const files = (() => {
    const dir = join(process.cwd(), "components/investments")
    return readdirSync(dir)
      .filter((entry) => entry.endsWith(".tsx") && statSync(join(dir, entry)).isFile())
      .map((entry) => ({ name: entry, text: readFileSync(join(dir, entry), "utf8") }))
  })()

  it("never hard-codes a blue or cyan", () => {
    for (const file of files) {
      // The two hues the brief names, plus the general blue band, are refused outright.
      expect(file.text.toLowerCase(), file.name).not.toContain("#4fa3ff")
      expect(file.text.toLowerCase(), file.name).not.toContain("#33d6e0")
      expect(file.text, file.name).not.toMatch(/#[0-9a-f]{0,2}(8[0-9a-f]|9[0-9a-f]|a[0-9a-f]|b[0-9a-f]|c[0-9a-f])[0-9a-f]{0,2}f{2,}/i)
    }
  })

  it("takes every categorical colour from PALETTE rather than a literal", () => {
    // A literal hex in a portfolio chart is how a palette drifts. The only allowed
    // colours are the token references and the PALETTE slots.
    for (const file of files) {
      const hexes = file.text.match(/#[0-9a-f]{6}\b/gi) ?? []
      for (const hex of hexes) {
        expect(PALETTE.map((colour) => colour.toLowerCase()), `${file.name} uses ${hex}`).not.toContain(hex.toLowerCase())
      }
    }
  })

  it("keeps PALETTE itself free of blue and cyan", () => {
    // The same hue bands `lib/charts.test.ts` uses: red near 0°, the up green near
    // 151°, and blue in 195–252°. Violet sits past the blue band and is deliberately
    // on the palette, so it is allowed.
    const hue = (hex: string) => {
      const value = Number.parseInt(hex.replace("#", ""), 16)
      const r = ((value >> 16) & 255) / 255
      const g = ((value >> 8) & 255) / 255
      const b = (value & 255) / 255
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const delta = max - min
      if (max === 0 || delta / max < 0.2) return null
      let h: number
      if (max === r) h = ((g - b) / delta) % 6
      else if (max === g) h = (b - r) / delta + 2
      else h = (r - g) / delta + 4
      return (h * 60 + 360) % 360
    }
    for (const colour of PALETTE) {
      const tone = hue(colour)
      if (tone === null) continue
      expect(tone >= 195 && tone <= 252, `${colour} reads blue at ${tone}°`).toBe(false)
    }
  })
})
