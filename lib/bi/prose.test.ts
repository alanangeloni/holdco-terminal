import { describe, expect, it } from "vitest"
import type { Principal } from "@/lib/ops/access"
import { buildContext } from "./context"
import { answerFallback } from "./fallback"
import { getMetric, findMetric } from "./metrics"
import { runTool } from "./tools"

/**
 * The prose.
 *
 * A correct figure behind a wrong sentence is still a wrong answer, so these cases
 * check what the desk actually says: the verdict follows the metric's own good
 * direction, a cost ranking does not read as a win, and a shared person is not
 * counted twice in a headcount.
 */

const owner: Principal = { actorId: "hm_alan", name: "Alan", kind: "human", role: "owner", companyIds: [], via: "session" }

describe("the metric registry states which way is good", () => {
  it("marks revenue as good up and expenses as good down", () => {
    expect(getMetric("revenue")?.goodDirection).toBe("up")
    expect(getMetric("grossMargin")?.goodDirection).toBe("up")
    expect(getMetric("expenses")?.goodDirection).toBe("down")
    expect(getMetric("runway")?.goodDirection).toBe("up")
  })

  it("leaves a metric with no unambiguous direction without one", () => {
    expect(getMetric("ar")?.goodDirection).toBeUndefined()
    expect(getMetric("ap")?.goodDirection).toBeUndefined()
  })
})

describe("the trend verdict", () => {
  it("calls a rise in revenue the right direction", () => {
    const answer = answerFallback("Plot revenue for Northglass Systems last 12 months", buildContext(owner))
    expect(answer.text).toMatch(/up \d/)
    expect(answer.text).toMatch(/right way|right direction/)
  })

  it("calls a fall in margin the wrong direction", () => {
    const answer = answerFallback("Margin trend for Northglass Systems last 12 months", buildContext(owner))
    // The seed compresses Northglass margin, so the verdict must say so.
    expect(answer.text).toMatch(/fall/i)
    expect(answer.text).toMatch(/wrong way|wrong direction/)
  })

  it("does not repeat the verdict after every series", () => {
    const answer = answerFallback(
      "Plot revenue for Northglass Systems, Helio Freight and Vesper & Rye last 12 months",
      buildContext(owner),
    )
    const verdicts = answer.text.match(/right way|wrong way/g) ?? []
    expect(verdicts).toHaveLength(1)
  })
})

describe("a cost ranking does not read as a win", () => {
  it("says highest and lowest rather than leads", () => {
    const answer = answerFallback("Compare expenses YTD", buildContext(owner))
    expect(answer.text).toMatch(/highest/i)
    expect(answer.text).toMatch(/lowest/i)
    expect(answer.text).not.toMatch(/\bleads\b/)
  })

  it("states the window it summed", () => {
    const answer = answerFallback("Compare expenses YTD", buildContext(owner))
    const context = buildContext(owner)
    expect(answer.text).toMatch(new RegExp(`Jan ${context.asOf.slice(0, 4)}`))
  })
})

describe("headcount counts a shared person once", () => {
  it("reports the distinct total, not the sum of the columns", () => {
    const context = buildContext(owner)
    const result = runTool("headcount_summary", context, {})
    const rows = result.table?.rows ?? []
    const summed = rows.reduce((sum, row) => sum + Number(row.value ?? 0), 0)
    const total = (result.data as { total: number }).total
    // Someone is allocated across companies in the seed, so the distinct total is
    // strictly less than the sum of the per-company columns.
    expect(total).toBeLessThan(summed)
    expect(result.summary).toContain(String(total))
  })

  it("says it counts once", () => {
    const context = buildContext(owner)
    const result = runTool("headcount_summary", context, {})
    expect(result.summary).toMatch(/counted once/i)
  })
})

describe("runway prose", () => {
  it("agrees with itself on one company", () => {
    const result = runTool("runway_summary", buildContext(owner), {})
    if (result.summary.startsWith("One")) {
      expect(result.summary).toMatch(/is inside/)
    } else {
      expect(result.summary).toMatch(/Every company in scope/)
    }
  })
})

describe("the compare chart and its prose agree on the leader", () => {
  it("names the same company the first bar carries", () => {
    const context = buildContext(owner)
    const result = runTool("compare_companies", context, { metric: "revenue", period: "ytd" })
    const firstBar = result.chart?.periods[0]
    expect(firstBar).toBeTruthy()
    expect(result.summary).toContain(firstBar as string)
  })
})

describe("the plain-English registry lookup still holds after the direction change", () => {
  it("resolves the phrases the desk advertises", () => {
    for (const phrase of ["revenue", "expenses", "margin", "net income", "cash", "runway", "headcount", "pipeline"]) {
      expect(findMetric(phrase)).not.toBeNull()
    }
  })

  it("does not read net income as revenue", () => {
    expect(findMetric("net income")).toBe(getMetric("netIncome"))
    expect(findMetric("what was net income")).toBe(getMetric("netIncome"))
  })
})
