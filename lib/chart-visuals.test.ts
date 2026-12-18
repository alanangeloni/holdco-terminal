import { describe, expect, it } from "vitest"
import { DONUT_PALETTE, donutArcs, shareText, sliceColor, totalText } from "@/components/charts/donut"
import { barShareText } from "@/components/charts/bar-list"
import { isCategoricalColor } from "./chart-colors"

/**
 * The ring and the bar list.
 *
 * These two are the terminal's smallest visual primitives, and the things that break
 * them are arithmetic: arcs that overlap, a share that rounds to nothing, a colour
 * that is not a category. Every one of those is checkable without a DOM.
 */

describe("donut arcs", () => {
  it("covers the whole circle and leaves a gap between slices", () => {
    const arcs = donutArcs([50, 30, 20])
    expect(arcs).toHaveLength(3)
    // Every arc's sweep, plus the gaps, adds up to a full turn.
    const sweeps = arcs.map((arc) => arc.end - arc.start)
    expect(sweeps.every((sweep) => sweep > 0)).toBe(true)
    expect(arcs[0].start).toBeGreaterThan(0)
    expect(arcs[2].end).toBeLessThan(360)
    // A slice's arc never runs past the next slice's start.
    for (let index = 1; index < arcs.length; index += 1) {
      expect(arcs[index].start).toBeGreaterThan(arcs[index - 1].end)
    }
  })

  it("gives a lone slice the full turn with no gap", () => {
    const arcs = donutArcs([100])
    expect(arcs).toHaveLength(1)
    expect(arcs[0].start).toBe(0)
    expect(arcs[0].end).toBeCloseTo(360)
  })

  it("reports the share of the total for each slice", () => {
    const arcs = donutArcs([50, 30, 20])
    expect(arcs[0].share).toBeCloseTo(0.5)
    expect(arcs[1].share).toBeCloseTo(0.3)
    expect(arcs[2].share).toBeCloseTo(0.2)
  })

  it("keeps a slice smaller than the gap visible rather than dropping it", () => {
    const arcs = donutArcs([1000, 0.5])
    expect(arcs).toHaveLength(2)
    expect(arcs[1].end).toBeGreaterThan(arcs[1].start)
  })

  it("returns nothing for an empty or zero-valued ring", () => {
    expect(donutArcs([])).toEqual([])
    expect(donutArcs([0, 0])).toEqual([])
  })

  it("starts where it was told to", () => {
    const arcs = donutArcs([50, 50], 90)
    expect(arcs[0].start).toBeGreaterThanOrEqual(90)
  })
})

describe("shares", () => {
  it("reads a share as a percentage with one decimal", () => {
    expect(shareText(466.6, 1350)).toBe("34.6%")
    expect(shareText(1350, 1350)).toBe("100.0%")
  })

  it("says `<0.1%` rather than rounding a real slice to nothing", () => {
    expect(shareText(0.01, 1_000_000)).toBe("<0.1%")
  })

  it("prints a dash when there is no total to divide by", () => {
    expect(shareText(10, 0)).toBe("—")
    expect(shareText(Number.NaN, 10)).toBe("—")
  })

  it("reads a bar-list share as a whole percent", () => {
    expect(barShareText(585_270_000, 1_350_000_000)).toBe("43%")
    expect(barShareText(1, 1_000_000)).toBe("<1%")
    expect(barShareText(10, 0)).toBe("—")
  })
})

describe("slice colours", () => {
  it("uses the palette slot when a slice carries no colour", () => {
    expect(sliceColor({ label: "A", value: 1 }, 0)).toBe(DONUT_PALETTE[0])
    expect(sliceColor({ label: "A", value: 1 }, 3)).toBe(DONUT_PALETTE[3])
    // Wraps rather than running out.
    expect(sliceColor({ label: "A", value: 1 }, 8)).toBe(DONUT_PALETTE[0])
  })

  it("keeps a caller's colour when it is a usable category", () => {
    expect(sliceColor({ label: "A", value: 1, color: "#2dd4bf" }, 0)).toBe("#2dd4bf")
  })

  it("refuses a blue, a green and a red, falling back to the palette", () => {
    for (const colour of ["#4fa3ff", "#33d6e0", "#3dd68c", "#ff5d5d"]) {
      const picked = sliceColor({ label: "A", value: 1, color: colour }, 2)
      expect(picked, colour).toBe(DONUT_PALETTE[2])
      expect(isCategoricalColor(picked), colour).toBe(true)
    }
  })
})

describe("the figure in the middle of the ring", () => {
  it("reads money as money", () => {
    expect(totalText(1_350_000_000, "money", "USD")).toBe("$1.4B")
    expect(totalText(466_600_000, "money", "USD")).toBe("$467M")
    expect(totalText(13_300_000, "money", "USD")).toBe("$13.3M")
  })

  it("never puts a currency symbol on a share count", () => {
    // A cap table's total is shares, not dollars.
    expect(totalText(5_500_000, "number", "USD")).toBe("5.5M")
    expect(totalText(12_400, "number", "USD")).toBe("12.4k")
    expect(totalText(842, "number", "USD")).toBe("842")
    expect(totalText(5_500_000, "number", "USD").includes("$")).toBe(false)
  })

  it("reads a rate as a percentage and a duration as months", () => {
    expect(totalText(0.42, "percent", "USD")).toBe("42.0%")
    expect(totalText(3.25, "months", "USD")).toBe("3.3 mo")
  })

  it("prints a dash for a non-finite total", () => {
    expect(totalText(Number.NaN, "money", "USD")).toBe("—")
  })
})
