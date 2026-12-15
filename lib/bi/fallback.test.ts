import { describe, expect, it } from "vitest"
import { COMPANY_WALL, COMPANY_WALL_MESSAGE, isBiWallError, type BiWallError } from "./access"
import type { Principal } from "@/lib/ops/access"
import { buildContext } from "./context"
import { answerFallback, fallbackEvents, helpText, parseFallback } from "./fallback"
import { suggestionsFor } from "./suggestions"


/**
 * A question against a walled company must throw the fixed refusal. The status code
 * and the sentence are all a caller ever sees; nothing about the company comes back.
 */
function expectRefused(question: string, context: ReturnType<typeof buildContext>) {
  let thrown: unknown
  try {
    answerFallback(question, context)
  } catch (error) {
    thrown = error
  }
  expect(isBiWallError(thrown)).toBe(true)
  const error = thrown as BiWallError
  expect(error.status).toBe(403)
  expect(error.reason).toBe(COMPANY_WALL)
  expect(error.message).toBe(COMPANY_WALL_MESSAGE)
  return error
}

/**
 * The basic-mode parser.
 *
 * With no model key the desk must still answer the common questions, and it must
 * fail honestly on the rest rather than inventing an intent. These cases are the
 * contract the "AI offline, basic mode" badge promises.
 */

const owner: Principal = { actorId: "hm_alan", name: "Alan", kind: "human", role: "owner", companyIds: [], via: "session" }
const member: Principal = { actorId: "hm_elena", name: "Elena", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }

describe("plot intents", () => {
  it("plots revenue for three named companies", () => {
    const context = buildContext(owner)
    const intent = parseFallback("Plot revenue for Northglass Systems, Helio Freight and Vesper & Rye", context)
    expect(intent?.tool).toBe("metric_series")
    expect(intent?.input.metric).toBe("revenue")
    expect(intent?.input.companies).toEqual(["Northglass Systems", "Helio Freight", "Vesper & Rye"])
  })

  it("plots revenue with no company named, meaning the whole scope", () => {
    const context = buildContext(owner)
    const intent = parseFallback("plot revenue", context)
    expect(intent?.tool).toBe("metric_series")
    expect(intent?.input.companies).toEqual([])
  })

  it("recognises a company by its first word", () => {
    const context = buildContext(owner)
    const intent = parseFallback("plot revenue for Northglass and Helio over 6 months", context)
    expect(intent?.input.companies).toEqual(["Northglass Systems", "Helio Freight"])
  })

  it("carries a trailing month count through to the tool", () => {
    const context = buildContext(owner)
    const intent = parseFallback("plot revenue for Northglass Systems last 3 months", context)
    expect(intent?.input.period).toBe("last 3 months")
  })
})

describe("compare intents", () => {
  it("compares expenses YTD", () => {
    const context = buildContext(owner)
    const intent = parseFallback("Compare expenses YTD", context)
    expect(intent?.tool).toBe("compare_companies")
    expect(intent?.input.metric).toBe("expenses")
    expect(intent?.input.period).toBe("YTD")
  })

  it("ranks cash by company", () => {
    const context = buildContext(owner)
    const intent = parseFallback("rank cash by company", context)
    expect(intent?.tool).toBe("compare_companies")
    expect(intent?.input.metric).toBe("cash")
  })

  it("compares two companies on margin over a window", () => {
    const context = buildContext(owner)
    const intent = parseFallback("compare gross margin Northglass vs Helio last 6 months", context)
    expect(intent?.input.metric).toBe("grossMargin")
    expect(intent?.input.companies).toEqual(["Northglass Systems", "Helio Freight"])
  })
})

describe("trend intents", () => {
  it("reads a margin trend as a trend, not a comparison", () => {
    const context = buildContext(owner)
    const intent = parseFallback("margin trend for Northglass Systems and Helio Freight", context)
    expect(intent?.tool).toBe("metric_trend")
    expect(intent?.input.metric).toBe("grossMargin")
  })

  it("reads 'is margin improving' as a trend", () => {
    const context = buildContext(owner)
    const intent = parseFallback("is margin improving", context)
    expect(intent?.tool).toBe("metric_trend")
  })
})

describe("lookup intents", () => {
  it("reads one figure for one company", () => {
    const context = buildContext(owner)
    const intent = parseFallback("What was net income for Northglass Systems in 2026-08", context)
    expect(intent?.tool).toBe("metric_value")
    expect(intent?.input.company).toBe("Northglass Systems")
    expect(intent?.input.period).toBe("2026-08")
  })

  it("falls back to the close when no month is given", () => {
    const context = buildContext(owner)
    const answer = answerFallback("net income for Northglass Systems", context)
    expect(answer.text).toMatch(/net income/i)
    expect(answer.citations?.length).toBe(1)
  })
})

describe("summary intents", () => {
  it("reads alerts", () => {
    const context = buildContext(owner)
    expect(parseFallback("what are the alerts", context)?.tool).toBe("list_alerts")
  })

  it("reads cash and runway", () => {
    const context = buildContext(owner)
    expect(parseFallback("what is cash and runway by company", context)?.tool).toBe("runway_summary")
  })

  it("reads runway alone", () => {
    const context = buildContext(owner)
    expect(parseFallback("which companies are short on runway", context)?.tool).toBe("runway_summary")
  })

  it("reads the pipeline", () => {
    const context = buildContext(owner)
    expect(parseFallback("what is in the pipeline", context)?.tool).toBe("pipeline_summary")
  })

  it("reads headcount", () => {
    const context = buildContext(owner)
    expect(parseFallback("what is headcount by company", context)?.tool).toBe("headcount_summary")
  })

  it("reads the scorecard", () => {
    const context = buildContext(owner)
    expect(parseFallback("show me the scorecard", context)?.tool).toBe("list_kpis")
  })

  it("lists the companies in scope", () => {
    const context = buildContext(owner)
    expect(parseFallback("which companies are in scope", context)?.tool).toBe("list_companies")
  })

  it("reads 'how is X doing' as a whole-company snapshot", () => {
    const context = buildContext(owner)
    const intent = parseFallback("How is Northglass Systems doing", context)
    expect(intent?.tool).toBe("company_snapshot")
    expect(intent?.input.company).toBe("Northglass Systems")
  })

  it("sends a walled snapshot question to the tool, which refuses it", () => {
    const context = buildContext(member)
    expect(parseFallback("How is Helio Freight doing", context)?.tool).toBe("company_snapshot")
    expectRefused("How is Helio Freight doing", context)
  })
})

describe("the parser fails honestly", () => {
  it("returns null rather than guessing an intent", () => {
    const context = buildContext(owner)
    expect(parseFallback("how should I feel about the third quarter", context)).toBeNull()
    expect(parseFallback("", context)).toBeNull()
  })

  it("offers help with real metric names when it cannot parse", () => {
    const context = buildContext(owner)
    const answer = answerFallback("tell me a joke", context)
    expect(answer.charts).toEqual([])
    expect(answer.text).toBe(helpText(context))
    expect(answer.text).toMatch(/plot revenue/i)
    expect(answer.text).toMatch(/metrics I can read/i)
  })
})

describe("basic mode respects the wall", () => {
  it("refuses a company the member cannot see", () => {
    expectRefused("plot revenue for Helio Freight", buildContext(member))
  })

  it("cannot tell a walled company from one that does not exist", () => {
    const context = buildContext(member)
    const walled = expectRefused("plot revenue for Helio Freight", context)
    const absent = expectRefused("plot revenue for Fictional Holdings", context)
    expect(walled.message).toBe(absent.message)
    expect(walled.reason).toBe(absent.reason)
  })

  it("still answers about the member's own company", () => {
    const context = buildContext(member)
    const answer = answerFallback("plot revenue for Northglass Systems", context)
    expect(answer.charts).toHaveLength(1)
    expect(answer.charts[0].series.map((row) => row.name)).toEqual(["Northglass Systems"])
  })

  it("refuses the whole request when one name is walled", () => {
    // No partial answer: a chart of the readable company alone would confirm which
    // name was real.
    expectRefused("plot revenue for Northglass Systems and Helio Freight", buildContext(member))
  })

  it("never adds another company to a scope-wide plot for a member", () => {
    const context = buildContext(member)
    const answer = answerFallback("plot revenue", context)
    expect(answer.charts[0].series).toHaveLength(1)
    expect(answer.charts[0].series[0].companyId).toBe("c_northglass")
  })
})

describe("the event envelope", () => {
  it("emits text, the chart, and the citations in that order", () => {
    const context = buildContext(owner)
    const answer = answerFallback("plot revenue for Northglass Systems, Helio Freight", context)
    const events = fallbackEvents(answer)
    const types = events.map((event) => event.type)
    expect(types).toContain("text")
    expect(types).toContain("chart")
    expect(types).toContain("citations")
    expect(types.indexOf("text")).toBeLessThan(types.indexOf("chart"))
  })

  it("is never reached for a refused request, because nothing is emitted", () => {
    // The wall throws before an answer exists, so there is no envelope to send.
    expectRefused("plot revenue for Helio Freight", buildContext(member))
  })
})

describe("suggestions", () => {
  it("offers prompts that parse, built from the caller's own companies", () => {
    const context = buildContext(owner)
    const suggestions = suggestionsFor(context.companies.map((company) => company.name))
    expect(suggestions.length).toBeGreaterThan(4)
    for (const suggestion of suggestions) {
      expect(parseFallback(suggestion.prompt, context)).not.toBeNull()
    }
  })

  it("never offers a member a prompt naming a company they cannot read", () => {
    const context = buildContext(member)
    const suggestions = suggestionsFor(context.companies.map((company) => company.name))
    const text = suggestions.map((suggestion) => suggestion.prompt).join(" ")
    for (const name of ["Helio", "Vesper", "Lumen", "Atlas", "Kite"]) expect(text).not.toContain(name)
    // And every prompt it does offer answers rather than refusing.
    for (const suggestion of suggestions) {
      const answer = answerFallback(suggestion.prompt, context)
      expect(answer.notice ?? "").not.toMatch(/could not read/i)
    }
  })
})
