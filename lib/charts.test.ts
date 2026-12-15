import { describe, expect, it } from "vitest"
import {
  CATEGORICAL,
  bulletModel,
  categoricalColor,
  compactMoneyTick,
  csvOfTable,
  deltaChip,
  deltaOf,
  deltaTone,
  formatValue,
  labelIndices,
  legendOpacity,
  niceTicks,
  percentTick,
  periodTick,
  sharedDomain,
  sliceSpan,
  splitScenario,
  tableRows,
  targetInRange,
  toggleSeries,
  visibleAnnotations,
  zeroBaseline,
} from "./chart-model"
import { PALETTE } from "@/components/charts/theme"

/**
 * The chart model is the part of the charting that a screenshot cannot check:
 * that an axis reads in round numbers, that a delta chip is green when the number
 * went the good way, and that no categorical series is ever red, green or blue.
 */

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

describe("the categorical palette", () => {
  it("is never red, green or blue", () => {
    for (const entry of CATEGORICAL) {
      const tone = hue(entry.fallback)
      if (tone === null) continue // slate and white carry no hue worth flagging
      // Red sits near 0°, the up green near 151°, and blue in 195–252°. Violet at
      // about 255° sits just past the blue band and is deliberately on the palette.
      expect(tone >= 345 || tone <= 18, `${entry.name} at ${tone}° reads as down`).toBe(false)
      expect(tone >= 130 && tone <= 168, `${entry.name} at ${tone}° reads as up`).toBe(false)
      expect(tone >= 195 && tone <= 252, `${entry.name} at ${tone}° reads as blue`).toBe(false)
    }
  })

  it("carries the same eight hue families the analyst desk draws with", () => {
    const names = CATEGORICAL.map((entry) => entry.name)
    expect(new Set(names)).toEqual(new Set(["amber", "violet", "teal", "pink", "slate", "lime", "orange", "white"]))
    expect(names).toHaveLength(8)
  })

  it("exposes the same eight colours the charts read from the tokens", () => {
    expect(PALETTE).toHaveLength(8)
    for (const colour of PALETTE) {
      const tone = hue(colour)
      if (tone === null) continue
      expect(tone >= 195 && tone <= 252, `${colour} is blue`).toBe(false)
      expect(tone >= 130 && tone <= 168, `${colour} reads as up`).toBe(false)
      expect(tone >= 345 || tone <= 18, `${colour} reads as down`).toBe(false)
    }
  })

  it("wraps rather than running out", () => {
    expect(categoricalColor(PALETTE, 0)).toBe(PALETTE[0])
    expect(categoricalColor(PALETTE, 8)).toBe(PALETTE[0])
    expect(categoricalColor(PALETTE, 9)).toBe(PALETTE[1])
  })
})

describe("axis ticks", () => {
  it("rounds the domain and keeps the ticks on round numbers", () => {
    const { ticks } = niceTicks(0, 1_237_412, 4)
    expect(ticks[0]).toBe(0)
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(1_237_412)
    for (const tick of ticks) {
      // A tidy axis only ever lands on a multiple of a round step.
      expect(tick % 100_000 === 0 || tick % 250_000 === 0 || tick % 500_000 === 0).toBe(true)
    }
  })

  it("keeps zero in a domain that crosses it", () => {
    const { ticks } = niceTicks(-40_000, 90_000, 4)
    expect(zeroBaseline(ticks)).toBe(true)
  })

  it("survives a flat series", () => {
    const { ticks } = niceTicks(0, 0, 4)
    expect(ticks.length).toBeGreaterThan(1)
    expect(ticks.every((tick) => Number.isFinite(tick))).toBe(true)
  })

  it("never stacks labels on a narrow chart", () => {
    const kept = labelIndices(12, 220, 52)
    expect(kept.length).toBeLessThanOrEqual(5)
    expect(kept[kept.length - 1]).toBe(11)
    // Nothing repeats, so nothing overlaps.
    expect(new Set(kept).size).toBe(kept.length)
  })

  it("keeps every label when there is room", () => {
    expect(labelIndices(4, 900, 52)).toEqual([0, 1, 2, 3])
  })
})

describe("tick text", () => {
  it("reads money as a person would say it", () => {
    expect(compactMoneyTick(1_200_000)).toBe("$1.2M")
    expect(compactMoneyTick(-340_000)).toBe("-$340k")
    expect(compactMoneyTick(0)).toBe("$0")
    expect(compactMoneyTick(842)).toBe("$842")
    expect(compactMoneyTick(2_500_000_000)).toBe("$2.5B")
  })

  it("reads a rate as a percentage with no trailing zeros", () => {
    expect(percentTick(0.42)).toBe("42%")
    expect(percentTick(0.1234)).toBe("12.3%")
    expect(percentTick(-0.05)).toBe("-5%")
  })

  it("reads a month as `Sep 26` and a day as `Sep 14`", () => {
    expect(periodTick("2026-09")).toBe("Sep 26")
    expect(periodTick("2026-09-14")).toBe("Sep 14")
    expect(periodTick("not-a-period")).toBe("not-a-period")
  })

  it("formats by kind, and labels months as months", () => {
    expect(formatValue(3.25, "months")).toBe("3.3 mo")
    expect(formatValue(0.5034, "percent")).toBe("50.3%")
    expect(formatValue(12_000_000, "money")).toBe("$12M")
  })
})

describe("delta chips", () => {
  it("is green when the number moved the good way", () => {
    expect(deltaTone(0.05, "up")).toBe("up")
    expect(deltaTone(-0.05, "up")).toBe("down")
    // Runway is better when it goes up; burn is better when it goes down.
    expect(deltaTone(-0.05, "down")).toBe("up")
    expect(deltaTone(0.05, "down")).toBe("down")
  })

  it("reads flat when nothing moved", () => {
    expect(deltaTone(0, "up")).toBe("flat")
    expect(deltaTone(null, "up")).toBe("flat")
  })

  it("prints a chip with a sign and a tone", () => {
    expect(deltaChip(0.042, "up")).toEqual({ text: "+4.2%", tone: "up" })
    expect(deltaChip(-0.018, "up")).toEqual({ text: "−1.8%", tone: "down" })
    expect(deltaChip(null).tone).toBe("flat")
  })

  it("needs a prior point before it claims a change", () => {
    expect(deltaOf(100, 0)).toBeNull()
    expect(deltaOf(100, null)).toBeNull()
    expect(deltaOf(110, 100)).toBeCloseTo(0.1)
  })
})

describe("legend state", () => {
  it("toggles a series in and out without losing its place", () => {
    expect(toggleSeries([], "a")).toEqual(["a"])
    expect(toggleSeries(["a"], "a")).toEqual([])
  })

  it("dims the others while one is hovered, and the hidden ones stay dim", () => {
    expect(legendOpacity("a", "a", [])).toBe(1)
    expect(legendOpacity("b", "a", [])).toBeLessThan(1)
    expect(legendOpacity("a", null, [])).toBe(1)
    expect(legendOpacity("a", null, ["a"])).toBeLessThan(0.3)
  })
})

describe("the table behind a chart", () => {
  const data = [
    { period: "2026-07", revenue: 100, margin: 0.4 },
    { period: "2026-08", revenue: 120, margin: 0.42 },
  ]
  const series = [
    { key: "revenue", name: "Revenue" },
    { key: "margin", name: "Gross margin" },
  ]

  it("carries every series for every period", () => {
    const rows = tableRows(data, series, "money")
    expect(rows).toHaveLength(2)
    expect(rows[1].values.map((value) => value.key)).toEqual(["revenue", "margin"])
  })

  it("exports the same numbers the table shows", () => {
    const csv = csvOfTable(tableRows(data, series, "money"))
    const [header, first] = csv.split("\n")
    expect(header).toBe("Period,Revenue,Gross margin")
    expect(first.startsWith("2026-07,")).toBe(true)
    expect(first).toContain("100")
  })

  it("quotes a value with a comma in it", () => {
    const csv = csvOfTable([{ period: "2026-07", values: [{ key: "a", name: "A", value: 12000, text: "$12,000" }] }])
    expect(csv.split("\n")[1]).toBe('2026-07,"$12,000"')
  })
})

describe("scenarios and annotations", () => {
  const points = [
    { period: "2026-07", revenue: 100 },
    { period: "2026-08", revenue: 110 },
    { period: "2026-09", revenue: 120 },
    { period: "2026-10", revenue: 130 },
  ]

  it("splits at the join and repeats the join in both halves", () => {
    const { actual, scenario, join } = splitScenario(points, "2026-09")
    expect(actual.map((row) => row.period)).toEqual(["2026-07", "2026-08", "2026-09"])
    expect(scenario.map((row) => row.period)).toEqual(["2026-09", "2026-10"])
    expect(join?.period).toBe("2026-09")
  })

  it("claims no scenario when there is no join", () => {
    const { actual, scenario } = splitScenario(points, null)
    expect(actual).toHaveLength(4)
    expect(scenario).toHaveLength(0)
  })

  it("drops an annotation that is not on the chart", () => {
    const marks = visibleAnnotations(points, [
      { period: "2026-08", label: "Close" },
      { period: "2027-01", label: "Budget" },
    ])
    expect(marks.map((mark) => mark.label)).toEqual(["Close"])
  })

  it("only draws a target that sits inside the axis", () => {
    expect(targetInRange([0, 50, 100], 80)).toBe(true)
    expect(targetInRange([0, 50, 100], 180)).toBe(false)
    expect(targetInRange([0, 50, 100], null)).toBe(false)
  })
})

describe("bullets and shared scales", () => {
  it("puts the reading and the target on one track that contains both", () => {
    const model = bulletModel(120, 100, "%")
    expect(model.onTarget).toBe(true)
    expect(model.percent).toBeGreaterThan(model.targetPercent)
    expect(model.percent).toBeLessThanOrEqual(100)
  })

  it("reads a lower-is-better KPI the right way round", () => {
    expect(bulletModel(12, 10, "%", "down").onTarget).toBe(false)
    expect(bulletModel(8, 10, "%", "down").onTarget).toBe(true)
  })

  it("gives every small multiple the same domain", () => {
    const domain = sharedDomain([{ values: [0, 100] }, { values: [0, 1_000_000] }])
    expect(domain.domain[1]).toBeGreaterThanOrEqual(1_000_000)
  })
})

describe("the period selector", () => {
  const points = Array.from({ length: 14 }, (_, index) => ({ period: `2025-${String((index % 12) + 1).padStart(2, "0")}` }))
  const monthly = Array.from({ length: 24 }, (_, index) => {
    const year = 2025 + Math.floor(index / 12)
    const month = String((index % 12) + 1).padStart(2, "0")
    return { period: `${year}-${month}` }
  })

  it("takes the last N months", () => {
    expect(sliceSpan(monthly, "3M")).toHaveLength(3)
    expect(sliceSpan(monthly, "6M")).toHaveLength(6)
    expect(sliceSpan(monthly, "12M")).toHaveLength(12)
  })

  it("starts at the year of the close for YTD, and keeps everything for ALL", () => {
    const ytd = sliceSpan(monthly, "YTD", "2026-06")
    expect(ytd[0].period).toBe("2026-01")
    expect(ytd[ytd.length - 1].period).toBe("2026-12")
    expect(sliceSpan(monthly, "ALL")).toHaveLength(24)
  })

  it("never returns more points than it was given", () => {
    expect(sliceSpan(points, "12M").length).toBeLessThanOrEqual(points.length)
  })
})
