import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { hueOf, isBlueHue, saturationOf } from "./chart-colors"
import { PALETTE } from "@/components/charts/theme"
import { DONUT_PALETTE } from "@/components/charts/donut"

/**
 * The zero-blue invariant, checked against the source rather than the palette.
 *
 * A palette guard only covers the colours a chart is handed from the palette. The
 * harder failure is a literal: a `#4fa3ff` typed into a component, a `fill="cyan"`
 * in an SVG, a `text-info` class that resolves to a blue token. This suite walks the
 * code the terminal's charts and desks ship and fails on a blue or cyan literal, so
 * the rule holds everywhere rather than only where a chart happens to read it.
 *
 * Two things are deliberately out of scope, and both are stated rather than quietly
 * skipped:
 *
 * - Test files, because a guard has to name the colours it forbids.
 * - The alternate skins in `app/globals.css` (`windows` is navy, `blueprint` is a
 *   cyanotype). Those are historical looks the style picker still offers, and
 *   `lib/style.test.ts` asserts they survive. They are not chart colours and no
 *   series ever reads them. What this suite does check is the chart-facing token
 *   block: the eight categorical slots, the accent and the direction pair.
 */

const ROOT = process.cwd()

function walk(dir: string, out: string[] = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      if (entry === "node_modules" || entry === ".next" || entry === ".git") continue
      walk(full, out)
    } else if (/\.(tsx|ts)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

const SOURCES = [...walk(join(ROOT, "components")), ...walk(join(ROOT, "app")), ...walk(join(ROOT, "lib"))]

/**
 * The one model file that is allowed a blue: `lib/style.ts` names the alternate
 * skins' own colours so the style picker can preview them. Those looks — `windows`
 * with its navy, `blueprint` with its cyanotype — are historical and are asserted to
 * survive by `lib/style.test.ts`. They are not chart colours.
 */
const SKIN_DEFINITIONS = "lib/style.ts"

/** Every `#rrggbb` literal in a file, with the line it sits on. */
function hexLiterals(text: string) {
  const out: { hex: string; line: number }[] = []
  text.split("\n").forEach((content, index) => {
    for (const match of content.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
      out.push({ hex: match[0].toLowerCase(), line: index + 1 })
    }
  })
  return out
}

/**
 * True for a colour a reader would actually call blue.
 *
 * A terminal's surfaces are dark blue-greys — `#0b0f14`, `#121a22` — and they read
 * as near-black, not as blue. The rule is about a *series* or an *accent* reading as
 * blue, so a colour only fails here when it is vivid enough and bright enough to be
 * seen as one.
 */
function readsAsBlue(hex: string) {
  if (!isBlueHue(hex)) return false
  const match = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!match) return false
  const value = Number.parseInt(match[1], 16)
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((part) => part / 255)
  const max = Math.max(...channels)
  return saturationOf(hex) >= 0.45 && max >= 0.5
}

/**
 * Strip a line's comments, including the body of a block comment.
 *
 * A doc comment that explains the colour rule has to name the colours it forbids, so
 * the keyword check has to look at code only. Line comments and `/* … *\/` blocks
 * both come out; a line that is entirely a comment reduces to whitespace.
 */
function stripComments(line: string) {
  return line
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/.*$/, "")
    .replace(/^\s*\*.*$/, "")
}

describe("no blue or cyan in the chart and desk layer", () => {
  it("finds no blue hex literal in any shipped component, page or model", () => {
    const offenders: string[] = []
    for (const file of SOURCES) {
      const relative = file.replace(ROOT, "").replace(/^\//, "")
      if (relative === SKIN_DEFINITIONS) continue
      const text = readFileSync(file, "utf8")
      for (const { hex, line } of hexLiterals(text)) {
        if (readsAsBlue(hex)) offenders.push(`${file.replace(ROOT, "")}:${line} ${hex}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it("does not name a blue or cyan CSS colour keyword", () => {
    // The named colours are as forbidden as the hexes. The word is matched as a
    // whole token, so `blueprint` (a style id) and `BLUE_BAND` (the constant that
    // defines the band) are not hits.
    const banned = /(?:^|[^a-z-])(?:cyan|aqua|blue|dodgerblue|royalblue|steelblue|skyblue|deepskyblue|lightblue|midnightblue|navy)(?:[^a-z-]|$)/i
    const offenders: string[] = []
    for (const file of SOURCES) {
      const relative = file.replace(ROOT, "").replace(/^\//, "")
      if (relative === SKIN_DEFINITIONS) continue
      const text = readFileSync(file, "utf8")
      text.split("\n").forEach((content, index) => {
        // Only the code on a line matters: a comment explaining the rule is allowed
        // to name the colours it forbids.
        const stripped = stripComments(content)
        if (banned.test(stripped) && !/blueprint|BLUE_BAND|isBlueHue|blueBand/i.test(stripped)) {
          offenders.push(`${file.replace(ROOT, "")}:${index + 1} ${stripped.trim().slice(0, 90)}`)
        }
      })
    }
    expect(offenders).toEqual([])
  })

  it("does not carry the two hexes the reference screenshots used", () => {
    for (const file of SOURCES) {
      const text = readFileSync(file, "utf8").toLowerCase()
      expect(text.includes("#4fa3ff"), file).toBe(false)
      expect(text.includes("#33d6e0"), file).toBe(false)
    }
  })

  it("keeps the chart-facing tokens in globals.css clear of the blue band", () => {
    // The alternate skins are historical looks and are out of scope; the tokens the
    // default chart theme publishes are not. Those are the eight categorical slots
    // the charts read when no style overrides them.
    const css = readFileSync(join(ROOT, "app/globals.css"), "utf8")
    const block = css.slice(css.indexOf("[data-style=\"warroom\"]"), css.indexOf("[data-style=\"terminal\"]"))
    const declarations = [...block.matchAll(/--(cat-[1-8]|amber|up|down):\s*(#[0-9a-fA-F]{6})/g)].map((match) => ({
      token: match[1],
      hex: match[2].toLowerCase(),
    }))
    expect(declarations.length).toBe(11)
    const offenders = declarations.filter((entry) => entry.token.startsWith("cat-") && readsAsBlue(entry.hex))
    expect(offenders).toEqual([])
    // The direction pair is green and red, and the accent is amber.
    const defaults = new Map(declarations.map((entry) => [entry.token, entry.hex]))
    expect(defaults.get("amber")).toBe("#ffb020")
    expect(isBlueHue(defaults.get("up") ?? "#000000")).toBe(false)
    expect(isBlueHue(defaults.get("down") ?? "#000000")).toBe(false)
  })

  it("keeps every categorical slot clear of the blue band", () => {
    for (const colour of [...PALETTE, ...DONUT_PALETTE]) {
      const hue = hueOf(colour)
      if (hue === null) continue
      expect(hue >= 176 && hue <= 252, `${colour} at ${hue}° reads as blue`).toBe(false)
    }
  })
})
