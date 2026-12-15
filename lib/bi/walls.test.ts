import { describe, expect, it } from "vitest"
import type { Principal } from "@/lib/ops/access"
import { BiWallError, COMPANY_WALL, COMPANY_WALL_MESSAGE, isBiWallError, wallBody } from "./access"
import { answerFallback } from "./fallback"
import { buildContext, findCompany, visibleCompanyIds } from "./context"
import { formatMetric, findMetric, getMetric, listMetrics } from "./metrics"
import { resolvePoint, resolveWindow } from "./periods"
import { isDirectional, isPaletteColor } from "./palette"
import { listTools, resolveCompanies, runTool } from "./tools"

/**
 * The walls.
 *
 * Every case here is about the tool layer, not the prompt: a member or an agent token
 * asking about a company outside its wall must get a refusal — no figure, no citation,
 * no chart, no table, and nothing about the company it could not already see.
 *
 * A refusal is a thrown `BiWallError` with a fixed message and reason code. A company
 * that does not exist and a company the caller may not read throw the identical error,
 * so no wording and no field can confirm whether a name is on the book.
 */

const owner: Principal = { actorId: "hm_alan", name: "Alan", kind: "human", role: "owner", companyIds: [], via: "session" }
const admin: Principal = { actorId: "hm_imani", name: "Imani", kind: "human", role: "admin", companyIds: [], via: "session" }
const member: Principal = { actorId: "hm_elena", name: "Elena", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }
const agent: Principal = { actorId: "ag_ledger", name: "Ledger Clerk", kind: "agent", role: "member", companyIds: ["c_northglass"], via: "token" }
const orphan: Principal = { actorId: "hm_nobody", name: "Nobody", kind: "human", role: "member", companyIds: [], via: "session" }

/** What a refusal must look like, wherever it surfaces. */
function expectRefused(run: () => unknown) {
  let thrown: unknown
  try {
    run()
  } catch (error) {
    thrown = error
  }
  expect(isBiWallError(thrown)).toBe(true)
  const error = thrown as BiWallError
  expect(error.status).toBe(403)
  expect(error.code).toBe("forbidden")
  expect(error.reason).toBe(COMPANY_WALL)
  expect(error.message).toBe(COMPANY_WALL_MESSAGE)
  // The fixed sentence names no company, carries no id, and lists no alternatives.
  expect(error.message).not.toMatch(/Helio|Vesper|Lumen|Atlas|Kite|c_/)
  return error
}

describe("the context is narrowed before a tool sees it", () => {
  it("gives an owner every company", () => {
    const context = buildContext(owner)
    expect(context.holdcoWide).toBe(true)
    expect(context.companies.length).toBeGreaterThan(1)
    expect(context.scope).toBeNull()
  })

  it("gives a member only their own company", () => {
    const context = buildContext(member)
    expect(context.holdcoWide).toBe(false)
    expect(context.companies.map((company) => company.id)).toEqual(["c_northglass"])
    expect(context.statements.every((row) => row.companyId === "c_northglass")).toBe(true)
    expect(context.alerts.every((alert) => alert.companyId === "c_northglass")).toBe(true)
  })

  it("gives an agent token only its company", () => {
    expect(buildContext(agent).companies.map((company) => company.id)).toEqual(["c_northglass"])
  })

  it("gives a member with no company nothing at all", () => {
    const context = buildContext(orphan)
    expect(context.companies).toEqual([])
    expect(visibleCompanyIds(context)).toEqual([])
    expect(context.statements).toEqual([])
    expect(context.alerts).toEqual([])
  })

  it("resolves a name only inside the wall", () => {
    const context = buildContext(member)
    expect(findCompany(context, "Northglass")?.id).toBe("c_northglass")
    expect(findCompany(context, "Helio")).toBeNull()
    expect(findCompany(context, "Helio Freight")).toBeNull()
  })

  it("keeps every derived alert input inside the wall", () => {
    // A covenant, a filing or a risk from another company would leak through the
    // alert feed if the derivation were handed the whole book.
    for (const alert of buildContext(member).alerts) expect(alert.companyId).toBe("c_northglass")
  })
})

describe("resolving a company name", () => {
  it("returns the companies a caller may read", () => {
    const context = buildContext(owner)
    expect(resolveCompanies(context, ["Northglass Systems", "Helio Freight"]).companies.map((company) => company.id)).toEqual([
      "c_northglass",
      "c_helio",
    ])
  })

  it("resolves an empty request to the caller's whole scope", () => {
    expect(resolveCompanies(buildContext(member), undefined).companies.map((company) => company.id)).toEqual(["c_northglass"])
    expect(resolveCompanies(buildContext(member), []).companies.map((company) => company.id)).toEqual(["c_northglass"])
  })

  it("refuses a walled name", () => {
    expectRefused(() => resolveCompanies(buildContext(member), ["Helio Freight"]))
  })

  it("refuses a name that is not on the book with the identical error", () => {
    // This is the point of a fixed reason: the two are indistinguishable.
    const walled = expectRefused(() => resolveCompanies(buildContext(member), ["Helio Freight"]))
    const absent = expectRefused(() => resolveCompanies(buildContext(member), ["Fictional Holdings"]))
    expect(walled.message).toBe(absent.message)
    expect(walled.reason).toBe(absent.reason)
    expect(walled.status).toBe(absent.status)
  })

  it("refuses the whole request when one name in a list is walled", () => {
    // A partial answer would confirm which names were real, so there is no partial.
    expectRefused(() => resolveCompanies(buildContext(member), ["Northglass Systems", "Helio Freight"]))
  })
})

describe("a member asking about another company is refused", () => {
  it("refuses a plot of revenue", () => {
    expectRefused(() =>
      runTool("metric_series", buildContext(member), { metric: "revenue", companies: ["Helio Freight"] }),
    )
  })

  it("refuses a single-value read", () => {
    expectRefused(() =>
      runTool("metric_value", buildContext(member), { metric: "revenue", company: "Helio Freight", period: "2026-09" }),
    )
  })

  it("refuses a comparison that leans on another company", () => {
    expectRefused(() =>
      runTool("compare_companies", buildContext(member), {
        metric: "expenses",
        companies: ["Northglass Systems", "Helio Freight"],
        period: "ytd",
      }),
    )
  })

  it("refuses the alerts, KPIs, work, people, pipeline and runway of another company", () => {
    const context = buildContext(member)
    expectRefused(() => runTool("list_alerts", context, { company: "Kite & Co" }))
    expectRefused(() => runTool("list_kpis", context, { company: "Atlas Field Notes" }))
    expectRefused(() => runTool("list_work", context, { company: "Helio Freight" }))
    expectRefused(() => runTool("list_people", context, { company: "Helio Freight" }))
    expectRefused(() => runTool("pipeline_summary", context, { company: "Helio Freight" }))
    expectRefused(() => runTool("runway_summary", context, { companies: ["Helio Freight"] }))
    expectRefused(() => runTool("company_snapshot", context, { company: "Helio Freight" }))
  })

  it("refuses every chart tool asked about a company outside the wall", () => {
    const context = buildContext(member)
    for (const tool of ["metric_series", "metric_trend", "compare_companies", "runway_summary", "headcount_summary"]) {
      expectRefused(() =>
        runTool(tool, context, { metric: "revenue", companies: ["Helio Freight", "Vesper & Rye"], period: "last 6 months" }),
      )
    }
    expectRefused(() => runTool("company_snapshot", context, { company: "Helio Freight" }))
  })

  it("still answers about its own company, with a citation to the page", () => {
    const result = runTool("metric_value", buildContext(member), { metric: "revenue", company: "Northglass Systems", period: "2026-09" })
    expect(result.ok).toBe(true)
    expect(result.citations?.[0].href).toBe("/companies/c_northglass?tab=statements")
    expect(result.citations?.[0].companyId).toBe("c_northglass")
  })
})

describe("an agent token asking about another company is refused", () => {
  it("refuses a plot beyond its company", () => {
    expectRefused(() =>
      runTool("metric_series", buildContext(agent), { metric: "revenue", companies: ["Helio Freight", "Lumen Field Co"] }),
    )
  })

  it("refuses a lookup beyond its company", () => {
    expectRefused(() => runTool("metric_value", buildContext(agent), { metric: "cash", company: "Kite & Co" }))
  })

  it("cannot reach a holdco-wide listing", () => {
    const result = runTool("list_companies", buildContext(agent), {})
    expect(result.table?.rows.map((row) => row.name)).toEqual(["Northglass Systems"])
  })
})

describe("a member with no company gets an empty book, not a wall", () => {
  it("answers 'nothing to read' rather than refusing", () => {
    // Nothing was named, so nothing was refused. The book is simply empty.
    const result = runTool("metric_series", buildContext(orphan), { metric: "revenue" })
    expect(result.ok).toBe(false)
    expect(result.error).toBe("empty_scope")
    expect(result.summary).toMatch(/no companies are assigned/i)
  })

  it("lists no companies rather than all of them", () => {
    const result = runTool("list_companies", buildContext(orphan), {})
    expect(result.table?.rows ?? []).toEqual([])
    expect(result.citations ?? []).toEqual([])
  })

  it("still refuses a company it was asked for", () => {
    expectRefused(() => runTool("metric_value", buildContext(orphan), { metric: "revenue", company: "Northglass Systems" }))
  })
})

describe("owners and admins see the whole book", () => {
  it("plots every company for an owner", () => {
    const context = buildContext(owner)
    const result = runTool("metric_series", context, { metric: "revenue", period: "last 6 months" })
    expect(result.ok).toBe(true)
    expect(result.chart?.series.length).toBe(context.companies.length)
  })

  it("treats an admin exactly like an owner", () => {
    const context = buildContext(admin)
    expect(runTool("metric_series", context, { metric: "revenue", period: "last 6 months" }).chart?.series.length).toBe(
      context.companies.length,
    )
  })
})

describe("the refusal body", () => {
  it("carries a fixed sentence, the status and the reason, and nothing else", () => {
    const body = wallBody()
    expect(body).toEqual({ error: COMPANY_WALL_MESSAGE, code: "forbidden", reason: COMPANY_WALL })
    expect(Object.keys(body).sort()).toEqual(["code", "error", "reason"])
  })

  it("never carries a company the caller could not already see", () => {
    const text = JSON.stringify(wallBody(new BiWallError()))
    for (const name of ["Helio", "Vesper", "Lumen", "Atlas", "Kite"]) expect(text).not.toContain(name)
    expect(text).not.toMatch(/c_/)
  })
})

describe("basic mode refuses too", () => {
  it("throws the fixed refusal rather than answering", () => {
    expectRefused(() => answerFallback("plot revenue for Helio Freight", buildContext(member)))
  })

  it("cannot tell a walled company from one that does not exist", () => {
    const context = buildContext(member)
    const walled = expectRefused(() => answerFallback("plot revenue for Helio Freight", context))
    const absent = expectRefused(() => answerFallback("plot revenue for Fictional Holdings", context))
    expect(walled.message).toBe(absent.message)
    expect(walled.reason).toBe(absent.reason)
  })

  it("refuses the whole request when one name in a list is walled", () => {
    expectRefused(() => answerFallback("plot revenue for Northglass Systems and Helio Freight", buildContext(member)))
  })
})

describe("the tool layer never invents a number", () => {
  it("quotes a figure that matches the registry read exactly", () => {
    const context = buildContext(owner)
    const metric = getMetric("revenue")
    const company = context.companies.find((row) => row.id === "c_northglass")
    const result = runTool("metric_value", context, { metric: "revenue", company: "Northglass Systems", period: "2026-09" })
    const citation = result.citations?.[0]
    expect(citation?.value).toBe(metric?.read(context, company!, "2026-09"))
    expect(citation?.display).toBe(formatMetric(metric!, citation!.value, context.currency))
  })

  it("reports a missing month rather than a zero", () => {
    const result = runTool("metric_value", buildContext(owner), { metric: "revenue", company: "Northglass Systems", period: "2019-01" })
    expect(result.ok).toBe(false)
    expect(result.summary).toMatch(/no revenue/i)
    expect(result.data).toBeUndefined()
  })

  it("never reads a future month", () => {
    const context = buildContext(owner)
    const result = runTool("metric_series", context, { metric: "revenue", period: "2026-01 to 2030-12" })
    for (const period of result.chart?.periods ?? []) expect(period <= context.asOf).toBe(true)
  })

  it("says so when a metric does not exist", () => {
    const result = runTool("metric_series", buildContext(owner), { metric: "ebitda margin magic" })
    expect(result.ok).toBe(false)
    expect(result.summary).toMatch(/no metric called/i)
  })

  it("refuses an unknown tool", () => {
    const result = runTool("delete_everything", buildContext(owner), {})
    expect(result.ok).toBe(false)
    expect(result.error).toBe("unknown_tool")
  })
})

describe("the metric registry", () => {
  it("declares every metric with a unit and a definition", () => {
    for (const metric of listMetrics()) {
      expect(metric.unit).toMatch(/currency|percent|months|count/)
      expect(metric.definition.length).toBeGreaterThan(10)
      expect(metric.aliases.length).toBeGreaterThan(0)
    }
  })

  it("resolves plain English to the right metric", () => {
    expect(findMetric("gross margin")?.id).toBe("grossMargin")
    expect(findMetric("top line")?.id).toBe("revenue")
    expect(findMetric("profit")?.id).toBe("netIncome")
    expect(findMetric("headcount")?.id).toBe("headcount")
    expect(findMetric("burn runway")?.id).toBe("runway")
  })

  it("does not read net income as revenue", () => {
    expect(findMetric("net income")?.id).toBe("netIncome")
  })

  it("finds a metric inside a phrase without guessing past an unknown word", () => {
    expect(findMetric("gross margin trend")?.id).toBe("grossMargin")
    expect(findMetric("show me the revenue")?.id).toBe("revenue")
    expect(findMetric("ebitda margin magic")).toBeNull()
  })

  it("returns null rather than guessing", () => {
    expect(findMetric("")).toBeNull()
    expect(findMetric("zzzz")).toBeNull()
  })

  it("exposes every tool with a JSON schema", () => {
    for (const tool of listTools()) {
      expect(tool.parameters).toMatchObject({ type: "object" })
      expect(tool.description.length).toBeGreaterThan(20)
    }
  })
})

describe("period windows", () => {
  const context = buildContext(owner)

  it("reads YTD from the book's own as-of month", () => {
    const window = resolveWindow(context, "ytd")
    expect(window.periods.length).toBeGreaterThan(0)
    expect(window.periods.every((period) => period.startsWith(context.asOf.slice(0, 4)))).toBe(true)
    expect(window.periods.every((period) => period <= context.asOf)).toBe(true)
  })

  it("reads a trailing month count", () => {
    const window = resolveWindow(context, "last 3 months")
    expect(window.periods).toHaveLength(3)
    expect(window.periods.at(-1)).toBe(context.asOf)
  })

  it("reads an explicit range", () => {
    expect(resolveWindow(context, "2026-01 to 2026-04").periods).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"])
  })

  it("falls back to the trailing six months", () => {
    expect(resolveWindow(context, null).periods).toHaveLength(6)
  })

  it("returns no months for a range the book does not cover", () => {
    expect(resolveWindow(context, "2019-01 to 2019-06").periods).toEqual([])
  })

  it("resolves a point in time to the close by default", () => {
    expect(resolvePoint(context, null)).toBe(context.asOf)
    expect(resolvePoint(context, "2026-05")).toBe("2026-05")
  })

  it("never returns a period after the close", () => {
    expect(resolveWindow(context, "all").periods.every((period) => period <= context.asOf)).toBe(true)
  })
})

describe("the company snapshot", () => {
  it("reads the whole check-in for one company with a chart and citations", () => {
    const context = buildContext(owner)
    const result = runTool("company_snapshot", context, { company: "Northglass Systems" })
    expect(result.summary).toMatch(/revenue was/i)
    expect(result.chart?.series.map((row) => row.companyId)).toEqual(["c_northglass"])
    expect(result.table?.rows.length).toBeGreaterThan(3)
    expect(result.citations?.length).toBeGreaterThan(3)
    for (const citation of result.citations ?? []) {
      expect(citation.href.startsWith("/companies/c_northglass")).toBe(true)
      expect(citation.period).toBe(context.asOf)
    }
  })
})

describe("a point-in-time metric is read at the close, not summed", () => {
  it("collapses the window to one column for runway", () => {
    expect(runTool("metric_series", buildContext(owner), { metric: "runway", period: "last 6 months" }).chart?.periods).toHaveLength(1)
  })

  it("reports runway in months", () => {
    const result = runTool("runway_summary", buildContext(owner), {})
    expect(result.citations?.some((citation) => citation.metric === "runway" || citation.metric === "cash")).toBe(true)
  })
})

describe("no chart carries a blue, and none carries a delta colour", () => {
  it("keeps every categorical colour usable", () => {
    const context = buildContext(owner)
    for (const metric of ["revenue", "expenses", "cash", "grossMargin", "headcount"]) {
      const result = runTool("compare_companies", context, { metric, period: "ytd" })
      for (const color of result.chart?.pointColors ?? []) expect(isPaletteColor(color)).toBe(true)
      for (const series of result.chart?.series ?? []) expect(isPaletteColor(series.color)).toBe(true)
    }
  })

  it("never draws a company in the green or red that mean up and down", () => {
    // Alan reads red as down and green as up, so a company must never wear either.
    const result = runTool("metric_series", buildContext(owner), { metric: "revenue", period: "last 6 months" })
    for (const series of result.chart?.series ?? []) {
      expect(isDirectional(series.color), `${series.name} wears a delta colour`).toBe(false)
    }
  })
})
