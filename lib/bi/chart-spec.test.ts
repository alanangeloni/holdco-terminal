import { describe, expect, it } from "vitest"
import { chartCsv, chartTable, formatChartValue, validateChartSpec, ChartSpecError, slug } from "./chart-spec"
import { isBlue, isDirectional, isPaletteColor, BI_PALETTE } from "./palette"
import type { ChartSpec } from "./types"

const base = () => ({
  title: "Revenue",
  kind: "line",
  unit: "currency",
  periods: ["2026-07", "2026-08", "2026-09"],
  series: [
    { key: "a", name: "Northglass", values: [100, 110, 120] },
    { key: "b", name: "Helio", values: [80, null, 95] },
  ],
})

describe("chart spec validation", () => {
  it("accepts a well-formed spec and fills the palette", () => {
    const chart = validateChartSpec(base())
    expect(chart.series).toHaveLength(2)
    expect(chart.series[0].color).toBe(BI_PALETTE[0])
    expect(chart.series[1].color).toBe(BI_PALETTE[1])
    expect(chart.id).toBe("chart_revenue")
  })

  it("rejects a titleless chart", () => {
    expect(() => validateChartSpec({ ...base(), title: "" })).toThrow(ChartSpecError)
  })

  it("rejects an unknown kind or unit", () => {
    expect(() => validateChartSpec({ ...base(), kind: "pie" })).toThrow(/Unknown chart kind/)
    expect(() => validateChartSpec({ ...base(), unit: "dollars" })).toThrow(/Unknown chart unit/)
  })

  it("rejects a ragged series", () => {
    const spec = base()
    spec.series[0].values = [1, 2]
    expect(() => validateChartSpec(spec)).toThrow(/2 values for 3 periods/)
  })

  it("rejects unsorted or repeated periods", () => {
    expect(() => validateChartSpec({ ...base(), periods: ["2026-09", "2026-07", "2026-08"] })).toThrow(/ascending/)
    expect(() => validateChartSpec({ ...base(), periods: ["2026-07", "2026-07", "2026-08"] })).toThrow(/must not repeat/)
  })

  it("rejects a period that is not a month on a time axis", () => {
    expect(() => validateChartSpec({ ...base(), periods: ["July", "2026-08", "2026-09"] })).toThrow(/YYYY-MM/)
    expect(() => validateChartSpec({ ...base(), kind: "area", periods: ["July", "2026-08", "2026-09"] })).toThrow(/YYYY-MM/)
  })

  it("allows a ranked bar to carry category labels instead of months", () => {
    const chart = validateChartSpec({
      title: "Revenue by company",
      kind: "bar",
      unit: "currency",
      periods: ["Northglass Systems", "Helio Freight"],
      series: [
        { key: "a", name: "Northglass Systems", values: [120, null] },
        { key: "b", name: "Helio Freight", values: [null, 80] },
      ],
    })
    expect(chart.periods).toEqual(["Northglass Systems", "Helio Freight"])
  })

  it("refuses an empty axis point", () => {
    expect(() => validateChartSpec({ ...base(), periods: ["", "2026-08"] , series: [{ key: "a", name: "a", values: [1, 2] }] })).toThrow(/empty/)
  })

  it("rejects a stack of one series", () => {
    const spec = { ...base(), kind: "stacked", series: [{ key: "a", name: "Only", values: [1, 2, 3] }] }
    expect(() => validateChartSpec(spec)).toThrow(/at least two series/)
  })

  it("rejects duplicate series keys", () => {
    const spec = base()
    spec.series[1].key = "a"
    expect(() => validateChartSpec(spec)).toThrow(/keys must be unique/)
  })

  it("replaces a blue series colour with the palette", () => {
    const chart = validateChartSpec({
      ...base(),
      series: [{ key: "a", name: "Blue on purpose", color: "#2563eb", values: [1, 2, 3] }],
    })
    expect(isBlue(chart.series[0].color)).toBe(false)
    expect(chart.series[0].color).toBe(BI_PALETTE[0])
  })

  it("replaces a red or green series colour, which would read as a direction", () => {
    for (const supplied of ["#ff5d5d", "#3dd68c"]) {
      const chart = validateChartSpec({
        ...base(),
        series: [{ key: "a", name: "Directional on purpose", color: supplied, values: [1, 2, 3] }],
      })
      expect(chart.series[0].color).toBe(BI_PALETTE[0])
      expect(isDirectional(chart.series[0].color)).toBe(false)
    }
  })

  it("keeps an on-palette colour the caller supplied", () => {
    const chart = validateChartSpec({
      ...base(),
      series: [{ key: "a", name: "Teal", color: "#2dd4bf", values: [1, 2, 3] }],
    })
    expect(chart.series[0].color).toBe("#2dd4bf")
  })

  it("keeps nulls, which is how a gap is drawn", () => {
    const chart = validateChartSpec(base())
    expect(chart.series[1].values).toEqual([80, null, 95])
  })
})

describe("palette", () => {
  it("carries no blue", () => {
    for (const color of BI_PALETTE) expect(isBlue(color)).toBe(false)
  })

  it("is a flat set of eight readable slots", () => {
    expect(new Set(BI_PALETTE).size).toBe(BI_PALETTE.length)
    expect(BI_PALETTE).toHaveLength(8)
  })

  it("carries no pure red or pure green, which would read as down or up", () => {
    for (const color of BI_PALETTE) {
      expect(isDirectional(color), `${color} reads as a delta`).toBe(false)
      expect(isPaletteColor(color), `${color} is not a usable categorical colour`).toBe(true)
    }
  })

  it("holds its boundaries: violet-255 and teal-172 are palette, red-0 and green-151 are not", () => {
    // The bands are adjacent, so pin the edges rather than only the members.
    expect(isBlue("#a78bfa")).toBe(false) // violet 255°, just past the blue band
    expect(isDirectional("#a78bfa")).toBe(false)
    expect(isBlue("#2dd4bf")).toBe(false) // teal 172°, clear of both bands
    expect(isDirectional("#2dd4bf")).toBe(false)
    expect(isDirectional("#ff5d5d")).toBe(true) // red 0°
    expect(isDirectional("#3dd68c")).toBe(true) // green 151°
    expect(isBlue("#2563eb")).toBe(true) // blue 221°
    expect(isBlue("#0ea5e9")).toBe(true) // blue 199°
  })

  it("spots the terminal's own up and down pair as directional", () => {
    expect(isDirectional("#3dd68c")).toBe(true) // the up green
    expect(isDirectional("#ff5d5d")).toBe(true) // the down red
    expect(isDirectional("#a3e635")).toBe(false) // lime, a palette slot
    expect(isDirectional("#2dd4bf")).toBe(false) // teal, a palette slot
    expect(isDirectional("#8b95a3")).toBe(false) // slate, no hue
  })

  it("spots a blue and ignores a non-blue", () => {
    expect(isBlue("#1d4ed8")).toBe(true)
    expect(isBlue("#0ea5e9")).toBe(true)
    expect(isBlue("#f5a524")).toBe(false)
    expect(isBlue("#3dd68c")).toBe(false)
    expect(isBlue("not-a-colour")).toBe(false)
  })
})

describe("chart to table and csv", () => {
  const chart = validateChartSpec(base()) as ChartSpec

  it("flattens to one row per period", () => {
    const table = chartTable(chart)
    expect(table.rows).toHaveLength(3)
    expect(table.rows[1]).toEqual({ period: "2026-08", a: 110, b: null })
  })

  it("exports a csv with a header row", () => {
    const csv = chartCsv(chart)
    const [header, first] = csv.split("\n")
    expect(header).toBe("period,Northglass,Helio")
    expect(first).toBe("2026-07,100,80")
  })

  it("leaves a gap empty in the csv rather than writing null", () => {
    expect(chartCsv(chart).split("\n")[2]).toBe("2026-08,110,")
  })

  it("formats a unit for the axis", () => {
    expect(formatChartValue("percent", 0.421)).toBe("42.1%")
    expect(formatChartValue("months", 8.25)).toBe("8.3 mo")
    expect(formatChartValue("currency", 1200)).toBe("$1,200")
    expect(formatChartValue("currency", null)).toBe("—")
  })

  it("slugs a title to a stable id", () => {
    expect(slug("Revenue · 3 companies")).toBe("revenue-3-companies")
    expect(slug("")).toBe("chart")
  })
})

describe("a spec round-tripped through JSON still validates", () => {
  it("holds every rule when it comes back from a stored pin", () => {
    // JSON round-trip is how a pinned chart comes back from the database, so the
    // same rules must hold on the second pass as on the first.
    const chart = validateChartSpec(JSON.parse(JSON.stringify(base())))
    expect(chart.series).toHaveLength(2)
    expect(chart.periods).toEqual(["2026-07", "2026-08", "2026-09"])
  })
})
