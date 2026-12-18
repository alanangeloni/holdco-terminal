import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { PALETTE } from "@/components/charts/theme"
import { BI_PALETTE, isBlue, isDirectional, isPaletteColor } from "@/lib/bi/palette"

/**
 * The colour rule.
 *
 * Green reads up, red reads down, and nothing in the workspace is blue or cyan.
 * The rule is checked three ways:
 *
 *  1. the shared categorical palette is not blue and not a delta colour;
 *  2. every colour a new workspace surface names literally is on the palette,
 *     the amber accent, the up/down pair, or a neutral;
 *  3. no new surface introduces a raw blue/cyan utility class.
 *
 * A literal hex is the only way a blue can slip in, so the scan covers hexes and
 * Tailwind's own blue family.
 */

const WORK_FILES = [
  "components/work/execution-hud.tsx",
  "components/work/chips.tsx",
  "components/work/kanban.tsx",
  "components/work/sprint-list.tsx",
  "components/work/spreadsheet.tsx",
  "components/work/timeline.tsx",
  "components/work/inspector.tsx",
  "components/work/workspace.tsx",
  "components/work/block-editor.tsx",
  "components/work/live-blocks.tsx",
  "components/work/page-tree.tsx",
  "components/work/wiki-workspace.tsx",
  "components/work/lock-in.tsx",
]

/** Blue and cyan families in Tailwind, which are banned outright. */
const BANNED_UTILITY = /\b(?:bg|text|border|from|to|via|ring|fill|stroke|decoration|shadow|outline|divide|placeholder|accent|caret)-(?:blue|cyan|sky|indigo|info)(?:-\d{2,3})?(?:\/\d{1,3})?\b/g

/** The eight palette hues plus the house accents. A literal must be one of these. */
const ALLOWED_HEX = new Set(
  [
    // The categorical palette.
    ...PALETTE,
    // The BI palette, which is the same eight families on the analyst side.
    ...BI_PALETTE,
    // The house accents and the up/down pair.
    "#ffb020",
    "#f5a524",
    "#3dd68c",
    "#ff5d5d",
    "#8aa0b4",
    "#93a1b0",
    // The violet slot at its darker reading, used for the review pill.
    "#c4b5fd",
    "#a78bfa",
  ].map((hex) => hex.toLowerCase()),
)

function sourceOf(file: string) {
  return readFileSync(join(process.cwd(), file), "utf8")
}

function hueOf(hex: string): number | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const value = Number.parseInt(match[1], 16)
  const r = ((value >> 16) & 255) / 255
  const g = ((value >> 8) & 255) / 255
  const b = (value & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  if (max === 0 || delta / max < 0.2) return null
  let hue: number
  if (max === r) hue = ((g - b) / delta) % 6
  else if (max === g) hue = (b - r) / delta + 2
  else hue = (r - g) / delta + 4
  return (hue * 60 + 360) % 360
}

describe("the shared categorical palette", () => {
  it("is never blue, never a delta colour, and never cyan", () => {
    for (const colour of PALETTE) {
      const hue = hueOf(colour)
      if (hue === null) continue
      expect(hue >= 180 && hue <= 195, `${colour} at ${hue}° reads as cyan`).toBe(false)
      expect(isBlue(colour), `${colour} is blue`).toBe(false)
      expect(isDirectional(colour), `${colour} reads as a direction`).toBe(false)
    }
  })

  it("carries the eight non-blue families the workspace draws with", () => {
    expect(PALETTE).toHaveLength(8)
    for (const colour of PALETTE) expect(isPaletteColor(colour), colour).toBe(true)
  })

  it("keeps the analyst palette on the same rule", () => {
    for (const colour of BI_PALETTE) {
      expect(isBlue(colour), colour).toBe(false)
      expect(isPaletteColor(colour), colour).toBe(true)
    }
  })
})

describe("every new workspace surface", () => {
  it("names no raw blue or cyan utility class", () => {
    for (const file of WORK_FILES) {
      const text = sourceOf(file)
      const found = text.match(BANNED_UTILITY) ?? []
      expect(found, `${file}: ${found.join(", ")}`).toEqual([])
    }
  })

  it("uses only palette, accent, delta or neutral hex literals", () => {
    for (const file of WORK_FILES) {
      const text = sourceOf(file)
      const hexes = [...text.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((match) => match[0].toLowerCase())
      for (const hex of hexes) {
        expect(ALLOWED_HEX.has(hex), `${file} names ${hex}`).toBe(true)
      }
    }
  })

  it("never names a blue hex even indirectly", () => {
    for (const file of WORK_FILES) {
      const text = sourceOf(file)
      for (const match of text.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        expect(isBlue(match[0]), `${file}: ${match[0]}`).toBe(false)
      }
    }
  })

  it("keeps the up/down semantics: green for up, red for down", () => {
    // The delta tones are the tokens, never a literal, so a style can retheme
    // them without any surface disagreeing.
    const chips = sourceOf("components/work/chips.tsx")
    expect(chips).toContain("text-up")
    expect(chips).toContain("text-down")
    const hud = sourceOf("components/work/execution-hud.tsx")
    expect(hud).toContain("text-up")
    expect(hud).toContain("text-down")
    expect(hud).toContain("bg-amber")
  })

  it("draws the amber accent from the token, not from a literal", () => {
    for (const file of WORK_FILES) {
      const text = sourceOf(file)
      if (!text.includes("amber")) continue
      // Any amber must be the Tailwind token or the CSS variable, never a hex.
      const amberHexes = [...text.matchAll(/#(?:ffb020|f5a524)/gi)]
      expect(amberHexes.length, file).toBe(0)
    }
  })
})

describe("the block editor's live blocks", () => {
  it("reads the same palette the charts do", () => {
    const live = sourceOf("components/work/live-blocks.tsx")
    // The live board uses the up token for shipped and the down token for a
    // blocked card, which is the same reading every other surface gives.
    expect(live).toContain("border-up")
    expect(live).toContain("border-down")
    expect(live).toContain("bg-amber")
  })
})
