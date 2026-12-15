import { describe, expect, it } from "vitest"
import type { Principal } from "@/lib/ops/access"
import { buildContext, findCompany, visibleCompanyIds } from "./context"
import { formatMetric, findMetric, getMetric, listMetrics } from "./metrics"
import { resolvePoint, resolveWindow } from "./periods"
import { isBlue } from "./palette"
import { listTools, runTool, toolNames } from "./tools"

/**
 * The walls.
 *
 * Every case here is about the tool layer, not the prompt: a member or an agent token
 * asking about a company outside its wall must get nothing — no figure, no citation,
 * no chart, no table, and no company the caller could not already see.
 *
 * The desk also must not confirm whether an unreadable name exists on the book, so a
 * refusal echoes the caller's own words rather than naming an id.
 */

const owner: Principal = { actorId: "hm_alan", name: "Alan", kind: "human", role: "owner", companyIds: [], via: "session" }
const admin: Principal = { actorId: "hm_imani", name: "Imani", kind: "human", role: "admin", companyIds: [], via: "session" }
const member: Principal = { actorId: "hm_elena", name: "Elena", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }
const agent: Principal = { actorId: "ag_ledger", name: "Ledger Clerk", kind: "agent", role: "member", companyIds: ["c_northglass"], via: "token" }
const orphan: Principal = { actorId: "hm_nobody", name: "Nobody", kind: "human", role: "member", companyIds: [], via: "session" }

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
    const context = buildContext(member)
    for (const alert of context.alerts) expect(alert.companyId).toBe("c_northglass")
  })
})

describe("a member asking about another company gets nothing", () => {
  /**
   * The invariant for a refusal: no figure, no chart, no table, no citation, and no
   * company id. The caller's own words may be echoed back — they typed them — but
   * nothing the book holds may come with them.
   */
  const nothingHeld = (result: { chart?: unknown; table?: unknown; citations?: unknown; data?: unknown }) => {
    expect(result.chart).toBeUndefined()
    expect(result.table).toBeUndefined()
    expect(result.citations ?? []).toEqual([])
    expect(result.data).toBeUndefined()
  }

  /** No company id but the caller's own may appear anywhere in a payload. */
  const expectNoForeignId = (result: unknown) => {
    const text = JSON.stringify(result)
    for (const id of ["c_helio", "c_vesper", "c_lumen", "c_atlas", "c_kite"]) expect(text).not.toContain(id)
  }

  it("cannot tell a walled company from one that does not exist", () => {
    // If these two answers differed, the desk would become an existence oracle: a
    // member could discover another company's name by asking about it.
    const context = buildContext(member)
    const walled = runTool("metric_value", context, { metric: "revenue", company: "Helio Freight" })
    const absent = runTool("metric_value", context, { metric: "revenue", company: "Fictional Holdings" })
    expect(walled.ok).toBe(false)
    expect(absent.ok).toBe(false)
    expect(walled.error).toBe(absent.error)
    // Both name only what the caller typed, in the same sentence shape.
    expect(walled.summary.replace("Helio Freight", "X")).toBe(absent.summary.replace("Fictional Holdings", "X"))
  })

  it("refuses a plot of revenue for a company they cannot see", () => {
    const context = buildContext(member)
    const result = runTool("metric_series", context, { metric: "revenue", companies: ["Helio Freight"] })
    expect(result.ok).toBe(false)
    expect(result.missing).toEqual(["Helio Freight"])
    expect(result.citations ?? []).toEqual([])
    expect(result.chart).toBeUndefined()
    expect(result.data).toBeUndefined()
    expect(result.summary).toMatch(/cannot read/i)
  })

  it("does not swap in the caller's own company for a name it cannot read", () => {
    // The dangerous failure would be answering about Northglass when Helio was asked
    // for: a substitution looks like an answer and hides the wall.
    const context = buildContext(member)
    const result = runTool("metric_series", context, { metric: "revenue", companies: ["Helio Freight"] })
    expect(result.chart).toBeUndefined()
    expect(JSON.stringify(result)).not.toContain("c_northglass")
  })

  it("refuses a single-value read of another company", () => {
    const context = buildContext(member)
    const result = runTool("metric_value", context, { metric: "revenue", company: "Helio Freight", period: "2026-09" })
    expect(result.ok).toBe(false)
    expect(result.missing).toEqual(["Helio Freight"])
    expect(result.citations ?? []).toEqual([])
    nothingHeld(result)
    expect(JSON.stringify(result)).not.toContain("c_helio")
  })

  it("answers the readable part of a comparison and flags the rest", () => {
    const context = buildContext(member)
    const result = runTool("compare_companies", context, {
      metric: "expenses",
      companies: ["Northglass Systems", "Helio Freight"],
      period: "ytd",
    })
    // Northglass is readable, so the answer stands for it. Helio contributes nothing.
    expect(result.ok).toBe(true)
    expect(result.missing).toEqual(["Helio Freight"])
    const text = JSON.stringify({ table: result.table, chart: result.chart, citations: result.citations })
    expect(text).not.toContain("Helio")
    expect(result.table?.rows.map((row) => row.company)).toEqual(["Northglass Systems"])
  })

  it("refuses the alerts of another company", () => {
    const result = runTool("list_alerts", buildContext(member), { company: "Kite & Co" })
    expect(result.ok).toBe(false)
    nothingHeld(result)
    expectNoForeignId(result)
  })

  it("refuses the KPIs of another company", () => {
    const result = runTool("list_kpis", buildContext(member), { company: "Atlas Field Notes" })
    expect(result.ok).toBe(false)
    nothingHeld(result)
    expectNoForeignId(result)
  })

  it("refuses the work of another company", () => {
    const result = runTool("list_work", buildContext(member), { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    nothingHeld(result)
    expectNoForeignId(result)
  })

  it("refuses the people of another company", () => {
    const result = runTool("list_people", buildContext(member), { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    nothingHeld(result)
    expectNoForeignId(result)
  })

  it("refuses the pipeline of another company", () => {
    const result = runTool("pipeline_summary", buildContext(member), { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    nothingHeld(result)
    expectNoForeignId(result)
  })

  it("refuses the runway of another company", () => {
    const result = runTool("runway_summary", buildContext(member), { companies: ["Helio Freight"] })
    expect(result.ok).toBe(false)
    nothingHeld(result)
    expectNoForeignId(result)
  })

  it("never returns a chart that includes a company outside the wall", () => {
    const context = buildContext(member)
    for (const tool of toolNames()) {
      if (!tool.startsWith("metric_") && tool !== "compare_companies") continue
      const result = runTool(tool, context, {
        metric: "revenue",
        companies: ["Helio Freight", "Vesper & Rye", "Northglass Systems"],
        period: "last 6 months",
      })
      const series = result.chart?.series ?? []
      expect(series.every((row) => !row.companyId || row.companyId === "c_northglass")).toBe(true)
      const cited = result.citations ?? []
      expect(cited.every((citation) => !citation.companyId || citation.companyId === "c_northglass")).toBe(true)
    }
  })
})

describe("an agent token asking about another company gets nothing", () => {
  it("refuses a plot beyond its company", () => {
    const context = buildContext(agent)
    const result = runTool("metric_series", context, { metric: "revenue", companies: ["Helio Freight", "Lumen Field Co"] })
    expect(result.ok).toBe(false)
    expect(result.missing).toEqual(["Helio Freight", "Lumen Field Co"])
    expect(result.chart).toBeUndefined()
  })

  it("refuses a lookup beyond its company", () => {
    const result = runTool("metric_value", buildContext(agent), { metric: "cash", company: "Kite & Co" })
    expect(result.ok).toBe(false)
    expect(result.data).toBeUndefined()
    expect(result.citations ?? []).toEqual([])
  })

  it("answers about its own company, with a citation to its page", () => {
    const result = runTool("metric_value", buildContext(agent), { metric: "revenue", company: "Northglass Systems", period: "2026-09" })
    expect(result.ok).toBe(true)
    expect(result.citations).toHaveLength(1)
    expect(result.citations?.[0].href).toBe("/companies/c_northglass?tab=statements")
    expect(result.citations?.[0].companyName).toBe("Northglass Systems")
  })

  it("cannot reach a holdco-wide listing", () => {
    const result = runTool("list_companies", buildContext(agent), {})
    expect(result.table?.rows.map((row) => row.name)).toEqual(["Northglass Systems"])
  })
})

describe("a member with no company gets an empty book", () => {
  it("refuses every company-scoped tool", () => {
    const context = buildContext(orphan)
    expect(runTool("metric_series", context, { metric: "revenue" }).ok).toBe(false)
    expect(runTool("headcount_summary", context, {}).ok).toBe(false)
    expect(runTool("runway_summary", context, {}).ok).toBe(false)
  })

  it("lists no companies rather than all of them", () => {
    const result = runTool("list_companies", buildContext(orphan), {})
    expect(result.table?.rows ?? []).toEqual([])
    expect(result.citations ?? []).toEqual([])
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
    const result = runTool("metric_series", context, { metric: "revenue", period: "last 6 months" })
    expect(result.chart?.series.length).toBe(context.companies.length)
  })

  it("still says plainly when a name matches nothing at all", () => {
    const result = runTool("metric_series", buildContext(owner), { metric: "revenue", companies: ["Not A Company"] })
    expect(result.ok).toBe(false)
    expect(result.missing).toEqual(["Not A Company"])
    expect(result.summary).toContain("Not A Company")
  })
})

describe("the tool layer never invents a number", () => {
  it("quotes a figure that matches the registry read exactly", () => {
    const context = buildContext(owner)
    const metric = getMetric("revenue")
    const company = context.companies.find((row) => row.id === "c_northglass")
    const result = runTool("metric_value", context, { metric: "revenue", company: "Northglass Systems", period: "2026-09" })
    expect(result.ok).toBe(true)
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
    expect(result.ok).toBe(true)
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
    expect(result.ok).toBe(true)
    expect(result.summary).toMatch(/revenue was/i)
    expect(result.summary).toMatch(/gross margin/i)
    expect(result.chart?.series.map((row) => row.companyId)).toEqual(["c_northglass"])
    expect(result.table?.rows.length).toBeGreaterThan(3)
    expect(result.citations?.length).toBeGreaterThan(3)
    for (const citation of result.citations ?? []) {
      expect(citation.href.startsWith("/companies/c_northglass")).toBe(true)
      expect(citation.period).toBe(context.asOf)
    }
  })

  it("refuses another company's snapshot for a member", () => {
    const result = runTool("company_snapshot", buildContext(member), { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    expect(result.chart).toBeUndefined()
    expect(result.table).toBeUndefined()
    expect(result.citations ?? []).toEqual([])
    expect(result.data).toBeUndefined()
    expect(JSON.stringify(result)).not.toContain("c_helio")
  })
})

describe("a point-in-time metric is read at the close, not summed", () => {
  it("collapses the window to one column for runway", () => {
    const result = runTool("metric_series", buildContext(owner), { metric: "runway", period: "last 6 months" })
    expect(result.ok).toBe(true)
    expect(result.chart?.periods).toHaveLength(1)
  })

  it("reports runway in months", () => {
    const result = runTool("runway_summary", buildContext(owner), {})
    expect(result.ok).toBe(true)
    expect(result.citations?.some((citation) => citation.metric === "runway" || citation.metric === "cash")).toBe(true)
  })
})

describe("no chart, table or citation carries a blue", () => {
  it("keeps every categorical colour on the non-blue palette", () => {
    const context = buildContext(owner)
    for (const metric of ["revenue", "expenses", "cash", "grossMargin"]) {
      const result = runTool("compare_companies", context, { metric, period: "ytd" })
      for (const color of result.chart?.pointColors ?? []) expect(isBlue(color)).toBe(false)
      for (const series of result.chart?.series ?? []) expect(isBlue(series.color)).toBe(false)
    }
  })
})
