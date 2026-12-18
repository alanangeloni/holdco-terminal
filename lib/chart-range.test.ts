import { describe, expect, it } from "vitest"
import {
  DEFAULT_TIMEFRAME,
  TIMEFRAMES,
  heroDeltaText,
  heroFigure,
  isDailySeries,
  isMonthlySeries,
  isTimeframe,
  periodTimestamp,
  rangeDelta,
  sliceChartSpec,
  sliceTimeframe,
  sparkValues,
  timeframeLabel,
  timeframeNote,
  windowIndices,
} from "./chart-range"

/**
 * The timeframe model is the part of the hero chart a screenshot cannot check:
 * that `1M` really is one month and not one point, that `YTD` starts in January,
 * that a window never runs past the close the desk is reporting, and that a change
 * reads green when the window ended higher than it opened.
 */

const monthly = Array.from({ length: 72 }, (_, index) => {
  const year = 2020 + Math.floor(index / 12)
  const month = String((index % 12) + 1).padStart(2, "0")
  return { period: `${year}-${month}`, value: 100 + index }
})

const daily = Array.from({ length: 60 }, (_, index) => {
  const cursor = new Date(Date.UTC(2026, 3, 1) + index * 86_400_000)
  return { period: cursor.toISOString().slice(0, 10), value: 50 + index }
})

describe("the range bar", () => {
  it("offers every window from one day to all of it, in reading order", () => {
    expect(TIMEFRAMES).toEqual(["1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "ALL"])
    expect(TIMEFRAMES[0]).toBe("1D")
    expect(TIMEFRAMES[TIMEFRAMES.length - 1]).toBe("ALL")
    expect(DEFAULT_TIMEFRAME).toBe("1Y")
  })

  it("recognises a window and refuses anything else", () => {
    expect(isTimeframe("1Y")).toBe(true)
    expect(isTimeframe("12M")).toBe(false)
    expect(isTimeframe(null)).toBe(false)
    expect(isTimeframe(12)).toBe(false)
  })

  it("gives every button a label and a sentence", () => {
    for (const timeframe of TIMEFRAMES) {
      expect(timeframeLabel(timeframe)).toBe(timeframe)
      expect(timeframeNote(timeframe).length).toBeGreaterThan(6)
    }
    expect(timeframeNote("YTD")).toBe("the year to date")
  })
})

describe("period arithmetic", () => {
  it("reads a month as the first of it and a day as itself", () => {
    expect(periodTimestamp("2026-03")).toBe(Date.UTC(2026, 2, 1))
    expect(periodTimestamp("2026-03-14")).toBe(Date.UTC(2026, 2, 14))
    expect(periodTimestamp("not-a-period")).toBeNull()
  })

  it("tells a monthly axis from a daily one", () => {
    expect(isMonthlySeries(["2026-01", "2026-02"])).toBe(true)
    expect(isMonthlySeries(["2026-01-01", "2026-01-02"])).toBe(false)
    expect(isDailySeries(["2026-01-01", "2026-01-02"])).toBe(true)
    expect(isDailySeries(["2026-01", "2026-02"])).toBe(false)
    // An empty axis is neither, which keeps a caller from slicing nothing.
    expect(isMonthlySeries([])).toBe(false)
    expect(isDailySeries([])).toBe(false)
  })
})

describe("window slicing", () => {
  const periods = monthly.map((row) => row.period)

  it("takes the last N months for each month-counted window", () => {
    expect(windowIndices(periods, "1M")).toEqual({ start: 71, end: 71 })
    expect(windowIndices(periods, "3M")).toEqual({ start: 69, end: 71 })
    expect(windowIndices(periods, "6M")).toEqual({ start: 66, end: 71 })
    expect(windowIndices(periods, "1Y")).toEqual({ start: 60, end: 71 })
    expect(windowIndices(periods, "3Y")).toEqual({ start: 36, end: 71 })
    expect(windowIndices(periods, "5Y")).toEqual({ start: 12, end: 71 })
  })

  it("collapses a daily window on a monthly axis to the latest close", () => {
    // A monthly book cannot answer "one day" with a month of points, so 1D and 1W
    // both land on the single month the desk is reporting.
    expect(windowIndices(periods, "1D")).toEqual({ start: 71, end: 71 })
    expect(windowIndices(periods, "1W")).toEqual({ start: 71, end: 71 })
  })

  it("keeps every point for ALL", () => {
    expect(windowIndices(periods, "ALL")).toEqual({ start: 0, end: 71 })
  })

  it("starts YTD in January of the close year", () => {
    const window = windowIndices(periods, "YTD")
    expect(window.end).toBe(71)
    // 72 months from 2020-01 lands on 2025-12, so YTD is the twelve months of 2025.
    expect(periods[window.start]).toBe("2025-01")
    expect(window.end - window.start + 1).toBe(12)
  })

  it("starts YTD in January when the book carries a full year", () => {
    const full = Array.from({ length: 36 }, (_, index) => `2024-${String((index % 12) + 1).padStart(2, "0")}`)
    const window = windowIndices(full, "YTD")
    expect(full[window.start]).toBe("2024-01")
    expect(window.end).toBe(35)
  })

  it("never runs past the close the desk is reporting", () => {
    const withFuture = [...periods, "2027-01", "2027-02"]
    const window = windowIndices(withFuture, "3M", "2025-12")
    expect(window.end).toBe(71)
    expect(withFuture[window.end]).toBe("2025-12")
    expect(window.end - window.start + 1).toBe(3)
  })

  it("returns nothing when the close is before the first point", () => {
    expect(windowIndices(periods, "1Y", "2019-01")).toEqual({ start: 0, end: -1 })
    expect(windowIndices([], "1Y")).toEqual({ start: 0, end: -1 })
  })

  it("handles a daily axis with real days and weeks", () => {
    const dailyPeriods = daily.map((row) => row.period)
    const oneDay = windowIndices(dailyPeriods, "1D")
    expect(oneDay.end - oneDay.start + 1).toBe(1)
    const oneWeek = windowIndices(dailyPeriods, "1W")
    // A week ending on the last day is seven daily points, inclusive.
    expect(oneWeek.end - oneWeek.start + 1).toBe(7)
    const oneMonth = windowIndices(dailyPeriods, "1M")
    expect(oneMonth.end - oneMonth.start + 1).toBeGreaterThanOrEqual(28)
    expect(oneMonth.end - oneMonth.start + 1).toBeLessThanOrEqual(32)
  })

  it("slices the points themselves, not just the indices", () => {
    const sliced = sliceTimeframe(monthly, "3M")
    expect(sliced).toHaveLength(3)
    expect(sliced[0].period).toBe(monthly[69].period)
    expect(sliced[sliced.length - 1].period).toBe("2025-12")
    expect(sliceTimeframe(monthly, "ALL")).toHaveLength(monthly.length)
    expect(sliceTimeframe([], "1Y")).toEqual([])
  })

  it("never returns more points than it was given", () => {
    for (const timeframe of TIMEFRAMES) {
      expect(sliceTimeframe(monthly.slice(0, 4), timeframe).length).toBeLessThanOrEqual(4)
    }
  })
})

describe("the change across a window", () => {
  it("measures the window it was given, not the whole series", () => {
    const window = sliceTimeframe(monthly, "3M")
    const delta = rangeDelta(window, "value")
    expect(delta).not.toBeNull()
    expect(delta?.first).toBe(window[0].value)
    expect(delta?.last).toBe(window[window.length - 1].value)
    expect(delta?.change).toBe(2)
    expect(delta?.direction).toBe("up")
  })

  it("reads down when the window closed lower", () => {
    const delta = rangeDelta([{ value: 120 }, { value: 90 }], "value")
    expect(delta?.direction).toBe("down")
    expect(delta?.change).toBe(-30)
    expect(delta?.changePct).toBeCloseTo(-0.25)
  })

  it("refuses a percentage against an opening of zero", () => {
    const delta = rangeDelta([{ value: 0 }, { value: 40 }], "value")
    expect(delta?.change).toBe(40)
    expect(delta?.changePct).toBeNull()
    expect(delta?.direction).toBe("up")
  })

  it("is flat when nothing moved, and null when there is nothing to read", () => {
    expect(rangeDelta([{ value: 10 }, { value: 10 }], "value")?.direction).toBe("flat")
    expect(rangeDelta([], "value")).toBeNull()
    expect(rangeDelta([{ value: 1 }], "value")?.change).toBe(0)
  })

  it("ignores a non-numeric point rather than printing NaN", () => {
    const delta = rangeDelta([{ value: 10 }, { value: "n/a" }, { value: 30 }], "value")
    expect(delta?.first).toBe(10)
    expect(delta?.last).toBe(30)
    expect(delta?.change).toBe(20)
  })
})

describe("hero copy", () => {
  it("writes the whole figure, never an abbreviation", () => {
    expect(heroFigure(1_082_428_400)).toBe("$1,082,428,400")
    expect(heroFigure(0.42, "percent")).toBe("42%")
    expect(heroFigure(0.4231, "percent")).toBe("42.3%")
  })

  it("signs the change once and prints the percentage against the opening", () => {
    const up = rangeDelta([{ value: 1_000_000 }, { value: 1_032_000 }], "value")
    expect(heroDeltaText(up)).toBe("+$32,000 (+3.20%)")
    const down = rangeDelta([{ value: 1_000_000 }, { value: 980_000 }], "value")
    expect(heroDeltaText(down)).toBe("−$20,000 (−2.00%)")
  })

  it("omits the percentage when the window opened at zero", () => {
    const delta = rangeDelta([{ value: 0 }, { value: 5_000 }], "value")
    expect(heroDeltaText(delta)).toBe("+$5,000")
  })

  it("prints nothing for a missing window", () => {
    expect(heroDeltaText(null)).toBeNull()
  })

  it("sparklines only the points a hero chart is showing", () => {
    expect(sparkValues([{ value: 1 }, { value: 2 }, { value: "x" }], "value")).toEqual([1, 2])
  })
})

describe("a chart spec narrowed to a window", () => {
  const spec = {
    id: "chart",
    periods: ["2026-01", "2026-02", "2026-03", "2026-04"],
    series: [
      { key: "revenue", values: [10, 20, 30, 40] },
      { key: "cost", values: [4, 8, 12, 16] },
    ],
    pointColors: ["#ffb020", "#c4b5fd", "#2dd4bf", "#f472b6"],
  }

  it("keeps the axis, every series and the point colours in step", () => {
    const sliced = sliceChartSpec(spec, "3M")
    expect(sliced.periods).toEqual(["2026-02", "2026-03", "2026-04"])
    expect(sliced.series[0].values).toEqual([20, 30, 40])
    expect(sliced.series[1].values).toEqual([8, 12, 16])
    expect(sliced.pointColors).toEqual(["#c4b5fd", "#2dd4bf", "#f472b6"])
  })

  it("empties every array together when there is no window", () => {
    const sliced = sliceChartSpec(spec, "1Y", "2025-06")
    expect(sliced.periods).toEqual([])
    expect(sliced.series[0].values).toEqual([])
    expect(sliced.pointColors).toEqual([])
  })

  it("leaves a spec without point colours without the key", () => {
    const bare = { periods: ["2026-01"], series: [{ values: [1] }] }
    expect("pointColors" in sliceChartSpec(bare, "1Y")).toBe(false)
  })
})
