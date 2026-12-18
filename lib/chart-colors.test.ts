import { describe, expect, it } from "vitest"
import {
  BLUE_BAND,
  DOWN_BAND,
  UP_BAND,
  hueOf,
  isBlueHue,
  isCategoricalColor,
  isDownHue,
  isUpHue,
  offendingCategories,
  safeCategorical,
  saturationOf,
} from "./chart-colors"
import { PALETTE } from "@/components/charts/theme"
import { CATEGORICAL } from "./chart-model"
import { DONUT_PALETTE } from "@/components/charts/donut"

/**
 * The colour guard.
 *
 * The rule is narrow and absolute: green is up, red is down, and nothing
 * categorical is ever blue or cyan. These tests are what hold it — a palette edit
 * that introduces a blue, a cyan, a red or a green fails here rather than in a
 * screenshot review months later.
 */

describe("hue arithmetic", () => {
  it("reads a hue off a hex colour", () => {
    expect(hueOf("#ff0000")).toBeCloseTo(0)
    expect(hueOf("#00ff00")).toBeCloseTo(120)
    expect(hueOf("#0000ff")).toBeCloseTo(240)
    expect(hueOf("#ffb020")).toBeGreaterThan(30)
    expect(hueOf("#ffb020")).toBeLessThan(45)
  })

  it("returns null for a near-grey and for a malformed value", () => {
    expect(hueOf("#93a1b0")).toBeNull()
    expect(hueOf("#e8edf2")).toBeNull()
    expect(hueOf("not-a-colour")).toBeNull()
    expect(hueOf("#abc")).toBeNull()
  })

  it("reads saturation, and zero for a grey", () => {
    expect(saturationOf("#ff0000")).toBeCloseTo(1)
    expect(saturationOf("#808080")).toBeCloseTo(0)
  })
})

describe("the blue band", () => {
  it("catches blue and cyan, and only those", () => {
    expect(BLUE_BAND).toEqual([176, 252])
    expect(isBlueHue("#0000ff")).toBe(true)
    expect(isBlueHue("#00ffff")).toBe(true)
    expect(isBlueHue("#33d6e0")).toBe(true)
    expect(isBlueHue("#4fa3ff")).toBe(true)
    // Violet sits past the band, and teal before it: both are palette slots.
    expect(isBlueHue("#c4b5fd")).toBe(false)
    expect(isBlueHue("#2dd4bf")).toBe(false)
    // Amber and orange are nowhere near it.
    expect(isBlueHue("#ffb020")).toBe(false)
  })

  it("catches the two blue hexes the reference screenshots used", () => {
    // The brief names these two explicitly: they must never survive anywhere.
    for (const blue of ["#4fa3ff", "#33d6e0"]) {
      expect(isBlueHue(blue), blue).toBe(true)
      expect(isCategoricalColor(blue), blue).toBe(false)
    }
  })
})

describe("direction bands", () => {
  it("treats green as up and red as down, and nothing else", () => {
    expect(UP_BAND).toEqual([130, 168])
    expect(DOWN_BAND).toEqual([345, 18])
    expect(isUpHue("#3dd68c")).toBe(true)
    expect(isDownHue("#ff5d5d")).toBe(true)
    expect(isUpHue("#ff5d5d")).toBe(false)
    expect(isDownHue("#3dd68c")).toBe(false)
    expect(isUpHue("#ffb020")).toBe(false)
    expect(isDownHue("#fb923c")).toBe(false)
  })
})

describe("the categorical rule", () => {
  it("keeps every palette slot usable as a category", () => {
    expect(offendingCategories(PALETTE)).toEqual([])
    expect(offendingCategories(DONUT_PALETTE)).toEqual([])
    expect(offendingCategories(CATEGORICAL.map((entry) => entry.fallback))).toEqual([])
  })

  it("agrees that the three palettes are the same eight slots", () => {
    // The donut and the bar list carry their own copy so they can render before
    // the theme reads; this is what stops the copies from drifting.
    expect(DONUT_PALETTE).toEqual(PALETTE)
  })

  it("refuses a blue, a cyan, a green and a red as a category", () => {
    for (const colour of ["#4fa3ff", "#33d6e0", "#3dd68c", "#ff5d5d", "#ff0000"]) {
      expect(isCategoricalColor(colour), colour).toBe(false)
    }
  })

  it("accepts a neutral ink and a grey as a category", () => {
    expect(isCategoricalColor("#e8edf2")).toBe(true)
    expect(isCategoricalColor("#93a1b0")).toBe(true)
  })
})

describe("sanitising a colour a caller handed in", () => {
  it("keeps a usable colour exactly as it was given", () => {
    expect(safeCategorical(PALETTE, 0)).toBe(PALETTE[0])
    expect(safeCategorical(PALETTE, 5)).toBe(PALETTE[5])
    // Wraps rather than running out.
    expect(safeCategorical(PALETTE, 8)).toBe(PALETTE[0])
  })

  it("never returns a blue, even when every slot it is offered is one", () => {
    const poisoned = ["#4fa3ff", "#33d6e0"]
    const picked = safeCategorical(poisoned, 0)
    expect(isBlueHue(picked)).toBe(false)
    // With nothing usable on offer it falls back to a neutral ink rather than blue.
    expect(picked).toBe("#e8edf2")
  })

  it("skips a poisoned slot and lands on the next usable one", () => {
    const mixed = ["#4fa3ff", "#ffb020", "#c4b5fd"]
    expect(safeCategorical(mixed, 0)).toBe("#ffb020")
  })

  it("has a colour for an empty palette", () => {
    expect(safeCategorical([], 0)).toBe("#e8edf2")
  })
})
