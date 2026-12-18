import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { PALETTE } from "@/components/charts/theme"
import {
  HEALTH_TONE,
  LIFECYCLE_TONE,
  PRIORITY_TONE,
  STAGE_TONE,
  WORK_TONE,
  type StatusTone,
} from "./model"

/**
 * The colour rule, checked rather than promised.
 *
 * The desk may only draw green for up, red for down, and the eight categorical
 * slots for everything else. Nothing may be blue or cyan. These tests read the
 * tokens the browser would actually resolve — from `app/globals.css` — and the
 * tone table the CRM's pills are built from, so a new pill cannot quietly introduce
 * a blue.
 */

/** HSL hue of a `#rrggbb` colour, or `null` for a grey with no hue worth flagging. */
function hue(hex: string) {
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
  let h: number
  if (max === r) h = ((g - b) / delta) % 6
  else if (max === g) h = (b - r) / delta + 2
  else h = (r - g) / delta + 4
  return (h * 60 + 360) % 360
}

/**
 * Blue and cyan live here, and nothing on this desk may.
 *
 * The band matches the one `lib/charts.test.ts` already enforces: 195–252°, with the
 * violet slot at about 255° sitting deliberately just past it.
 */
const BLUE_BAND = [195, 252] as const
const isBlue = (tone: number) => tone >= BLUE_BAND[0] && tone <= BLUE_BAND[1]

/** The `--cat-n` tokens as the executive look defines them. */
function catTokens() {
  const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
  const root = css.slice(css.indexOf(':root,'), css.indexOf('[data-style="terminal"]'))
  const out: Record<string, string> = {}
  for (const match of root.matchAll(/--(cat-[1-8]):\s*(#[0-9a-fA-F]{6})/g)) out[match[1]] = match[2]
  for (const match of root.matchAll(/--(up|down|amber):\s*(#[0-9a-fA-F]{6})/g)) out[match[1]] = match[2]
  return out
}

describe("the CRM's palette", () => {
  const tokens = catTokens()

  it("reads the eight categorical tokens from the stylesheet", () => {
    for (let index = 1; index <= 8; index += 1) expect(tokens[`cat-${index}`], `cat-${index}`).toMatch(/^#[0-9a-f]{6}$/i)
    expect(tokens.up).toBeTruthy()
    expect(tokens.down).toBeTruthy()
    expect(tokens.amber).toBeTruthy()
  })

  it("never resolves a categorical token to blue or cyan", () => {
    for (const [name, hex] of Object.entries(tokens)) {
      const tone = hue(hex)
      if (tone === null) continue
      expect(isBlue(tone), `${name} ${hex} at ${tone.toFixed(0)}° reads as blue`).toBe(false)
    }
  })

  it("keeps the chart palette itself free of blue", () => {
    expect(PALETTE).toHaveLength(8)
    for (const colour of PALETTE) {
      const tone = hue(colour)
      if (tone === null) continue
      expect(isBlue(tone), `${colour} is blue`).toBe(false)
    }
  })

  it("maps every CRM tone to a token, and none of them to a blue", () => {
    const toneTokens: Record<StatusTone, string> = {
      up: "up",
      down: "down",
      warn: "amber",
      violet: "cat-2",
      orange: "cat-7",
      pink: "cat-4",
      neutral: "",
    }
    const used = new Set<StatusTone>([
      ...Object.values(WORK_TONE),
      ...Object.values(PRIORITY_TONE),
      ...Object.values(HEALTH_TONE),
      ...Object.values(LIFECYCLE_TONE),
      ...Object.values(STAGE_TONE),
    ])
    for (const tone of used) {
      const token = toneTokens[tone]
      if (!token) continue
      const hex = tokens[token]
      const reading = hue(hex)
      if (reading === null) continue
      expect(isBlue(reading), `${tone} -> ${token} is blue`).toBe(false)
    }
  })

  it("reads On Track and Done as up, and Blocked and Lost as down", () => {
    expect(WORK_TONE.on_track).toBe("up")
    expect(WORK_TONE.done).toBe("up")
    expect(WORK_TONE.blocked).toBe("down")
    expect(STAGE_TONE.won).toBe("up")
    expect(STAGE_TONE.lost).toBe("down")
    expect(HEALTH_TONE.healthy).toBe("up")
    expect(HEALTH_TONE.at_risk).toBe("down")
  })

  it("gives every status, priority, health and stage a tone", () => {
    expect(Object.keys(WORK_TONE)).toHaveLength(7)
    expect(Object.keys(PRIORITY_TONE)).toHaveLength(4)
    expect(Object.keys(HEALTH_TONE)).toHaveLength(3)
    expect(Object.keys(LIFECYCLE_TONE)).toHaveLength(5)
    expect(Object.keys(STAGE_TONE)).toHaveLength(7)
  })
})

describe("the CRM's source never names a blue", () => {
  const files = [
    "components/crm/ui.tsx",
    "components/crm/pipeline.tsx",
    "components/crm/accounts.tsx",
    "components/crm/board.tsx",
    "components/crm/forecast.tsx",
    "components/crm/automations.tsx",
    "components/crm/inspector.tsx",
    "components/crm/desk.tsx",
  ]

  it("does not reach for a blue Tailwind class or a hex literal", () => {
    for (const file of files) {
      const text = readFileSync(join(process.cwd(), file), "utf8")
      // No `text-blue-500`, `bg-cyan-400`, and no blue hex literal.
      expect(text, file).not.toMatch(/\b(?:text|bg|border|from|to|via)-(?:blue|cyan|sky|indigo)-\d{2,3}\b/)
      expect(text, file).not.toMatch(/#(?:[0-9a-f]{2})?(?:00[0-9a-f]{4}|[0-9a-f]{2}(?:7f|80|8f|9f)[0-9a-f]{3})/i)
    }
  })
})
