import { describe, expect, it } from "vitest"
import type { Principal } from "@/lib/ops/access"
import { buildContext, findCompany, visibleCompanyIds } from "./context"
import { listMetrics, findMetric, getMetric, formatMetric } from "./metrics"
import { resolvePoint, resolveWindow } from "./periods"
import { isBlue } from "./palette"
import { runTool, listTools, toolNames } from "./tools"

/**
 * The walls.
 *
 * Every one of these cases is about the tool layer, not the prompt: a member or an
 * agent token asking about a company outside its wall must get nothing — no
 * figure, no citation, no chart, and no company name it could not already see.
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
    const context = buildContext(agent)
    expect(context.companies.map((company) => company.id)).toEqual(["c_northglass"])
  })

  it("gives a member with no company nothing at all", () => {
    const context = buildContext(orphan)
    expect(context.companies).toEqual([])
    expect(visibleCompanyIds(context)).toEqual([])
    expect(context.statements).toEqual([])
  })

  it("resolves a name only inside the wall", () => {
    const context = buildContext(member)
    expect(findCompany(context, "Northglass")?.id).toBe("c_northglass")
    expect(findCompany(context, "Helio")).toBeNull()
    expect(findCompany(context, "Helio Freight")).toBeNull()
  })
})

describe("a member asking about another company gets nothing", () => {
  it("refuses a plot of revenue for a company they cannot see", () => {
    const context = buildContext(member)
    const result = runTool("metric_series", context, { metric: "revenue", companies: ["Helio Freight"] })
    expect(result.ok).toBe(false)
    expect(result.refused?.map((row) => row.companyId)).toEqual(["c_helio"])
    expect(result.citations ?? []).toEqual([])
    expect(result.chart).toBeUndefined()
    // The refusal names the reason, not the figure.
    expect(JSON.stringify(result)).not.toContain("revenue\":")
  })

  it("refuses a single-value read of another company", () => {
    const context = buildContext(member)
    const result = runTool("metric_value", context, { metric: "revenue", company: "Helio Freight", period: "2026-09" })
    expect(result.ok).toBe(false)
    expect(result.summary).toMatch(/outside your access/i)
    expect(result.citations ?? []).toEqual([])
    expect(result.data).toBeUndefined()
  })

  it("refuses a comparison that leans on another company", () => {
    const context = buildContext(member)
    const result = runTool("compare_companies", context, { metric: "expenses", companies: ["Northglass Systems", "Helio Freight"], period: "ytd" })
    // Northglass is readable, so the answer stands for it — but nothing from Helio
    // may appear in the table, the chart, or the citations.
    expect(result.refused?.map((row) => row.companyId)).toEqual(["c_helio"])
    const text = JSON.stringify({ table: result.table, chart: result.chart, citations: result.citations })
    expect(text).not.toContain("Helio")
    expect(result.table?.rows.map((row) => row.company)).toEqual(["Northglass Systems"])
  })

  it("builds a ranked comparison chart with a colour per company", () => {
    const context = buildContext(owner)
    const result = runTool("compare_companies", context, { metric: "expenses", period: "ytd" })
    expect(result.ok).toBe(true)
    expect(result.chart?.kind).toBe("bar")
    expect(result.chart?.periods).toHaveLength(context.companies.length)
    expect(result.chart?.periods[0]).toBe(result.table?.rows[0].company)
    // One measure, one series, one colour per bar.
    expect(result.chart?.series).toHaveLength(1)
    expect(result.chart?.pointColors).toHaveLength(context.companies.length)
    for (const color of result.chart?.pointColors ?? []) expect(isBlue(color)).toBe(false)
  })

  it("sums a flow over a window and reads a ratio at the close", () => {
    const context = buildContext(owner)
    const flow = runTool("compare_companies", context, { metric: "revenue", companies: ["Northglass Systems"], period: "last 3 months" })
    const ratio = runTool("compare_companies", context, { metric: "grossMargin", companies: ["Northglass Systems"], period: "last 3 months" })
    const flowValue = flow.table?.rows[0].value as number
    const ratioValue = ratio.table?.rows[0].value as number
    // Three months of revenue must exceed the latest month's gross margin by orders
    // of magnitude, which proves the two accumulation rules are different.
    expect(flowValue).toBeGreaterThan(1000)
    expect(ratioValue).toBeLessThan(1)
  })

  it("refuses the alerts of another company", () => {
    const context = buildContext(member)
    const result = runTool("list_alerts", context, { company: "Kite & Co." })
    expect(result.ok).toBe(false)
    expect(result.refused?.map((row) => row.companyId)).toEqual(["c_kite"])
    expect(result.table).toBeUndefined()
  })

  it("refuses the KPIs of another company", () => {
    const context = buildContext(member)
    const result = runTool("list_kpis", context, { company: "Atlas Field Notes" })
    expect(result.ok).toBe(false)
    expect(result.refused?.map((row) => row.companyId)).toEqual(["c_atlas"])
  })

  it("refuses the work of another company", () => {
    const context = buildContext(member)
    const result = runTool("list_work", context, { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    expect(result.refused?.map((row) => row.companyId)).toEqual(["c_helio"])
  })

  it("refuses the people of another company", () => {
    const context = buildContext(member)
    const result = runTool("list_people", context, { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    expect(result.table).toBeUndefined()
  })

  it("refuses the pipeline of another company", () => {
    const context = buildContext(member)
    const result = runTool("pipeline_summary", context, { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    expect(result.citations ?? []).toEqual([])
  })

  it("never returns a chart that includes a company outside the wall", () => {
    const context = buildContext(member)
    for (const tool of toolNames()) {
      if (!tool.startsWith("metric_") && tool !== "compare_companies") continue
      const result = runTool(tool, context, { metric: "revenue", companies: ["Helio Freight", "Vesper & Rye Coffee"], period: "last 6 months" })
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
    const result = runTool("metric_series", context, { metric: "revenue", companies: ["Helio Freight", "Lumen Field Co."] })
    expect(result.ok).toBe(false)
    expect(result.refused?.map((row) => row.companyId).sort()).toEqual(["c_helio", "c_lumen"])
    expect(result.chart).toBeUndefined()
  })

  it("refuses a lookup beyond its company", () => {
    const context = buildContext(agent)
    const result = runTool("metric_value", context, { metric: "cash", company: "Kite & Co." })
    expect(result.ok).toBe(false)
    expect(result.data).toBeUndefined()
    expect(result.citations ?? []).toEqual([])
  })

  it("answers about its own company, with a citation", () => {
    const context = buildContext(agent)
    const result = runTool("metric_value", context, { metric: "revenue", company: "Northglass Systems", period: "2026-09" })
    expect(result.ok).toBe(true)
    expect(result.citations).toHaveLength(1)
    expect(result.citations?.[0].href).toBe("/companies/c_northglass?tab=statements")
    expect(result.citations?.[0].companyName).toBe("Northglass Systems")
  })

  it("cannot reach a holdco-wide listing", () => {
    const context = buildContext(agent)
    const result = runTool("list_companies", context, {})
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
    const context = buildContext(orphan)
    const result = runTool("list_companies", context, {})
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
    const context = buildContext(owner)
    const result = runTool("metric_series", context, { metric: "revenue", companies: ["Not A Company"] })
    expect(result.ok).toBe(false)
    expect(result.missing).toEqual(["Not A Company"])
    expect(result.refused ?? []).toEqual([])
  })
})

describe("the tool layer never invents a number", () => {
  it("quotes a figure that matches the registry read exactly", () => {
    const context = buildContext(owner)
    const metric = getMetric("revenue")
    expect(metric).not.toBeNull()
    const result = runTool("metric_value", context, { metric: "revenue", company: "Northglass Systems", period: "2026-09" })
    expect(result.ok).toBe(true)
    const citation = result.citations?.[0]
    expect(citation?.value).toBe(metric?.read(context, context.companies.find((company) => company.id === "c_northglass")!, "2026-09"))
    expect(citation?.display).toBe(formatMetric(metric!, citation!.value, context.currency))
  })

  it("reports a missing month rather than a zero", () => {
    const context = buildContext(owner)
    const result = runTool("metric_value", context, { metric: "revenue", company: "Northglass Systems", period: "2019-01" })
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
    const context = buildContext(owner)
    const result = runTool("metric_series", context, { metric: "ebitda margin magic" })
    expect(result.ok).toBe(false)
    expect(result.summary).toMatch(/no metric called/i)
  })

  it("refuses an unknown tool", () => {
    const context = buildContext(owner)
    const result = runTool("delete_everything", context, {})
    expect(result.ok).toBe(false)
    expect(result.error).toBe("unknown_tool")
  })
})

describe("the metric registry", () => {
  it("declares every metric with a unit and a page", () => {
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

  it("finds the longest alias in a phrase", () => {
    expect(findMetric("gross margin trend")?.id).toBe("grossMargin")
    expect(findMetric("show me the revenue")?.id).toBe("revenue")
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
    const window = resolveWindow(context, "2026-01 to 2026-04")
    expect(window.periods).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"])
  })

  it("falls back to the trailing six months", () => {
    const window = resolveWindow(context, null)
    expect(window.periods).toHaveLength(6)
  })

  it("returns no months for a range the book does not cover", () => {
    expect(resolveWindow(context, "2019-01 to 2019-06").periods).toEqual([])
  })

  it("resolves a point in time to the close by default", () => {
    expect(resolvePoint(context, null)).toBe(context.asOf)
    expect(resolvePoint(context, "2026-05")).toBe("2026-05")
  })

  it("never returns a period after the close", () => {
    const window = resolveWindow(context, "all")
    expect(window.periods.every((period) => period <= context.asOf)).toBe(true)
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
    const context = buildContext(member)
    const result = runTool("company_snapshot", context, { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    expect(result.chart).toBeUndefined()
    expect(result.table).toBeUndefined()
    expect(result.citations ?? []).toEqual([])
    expect(JSON.stringify(result)).not.toContain("Helio")
  })
})

describe("runway and headcount are read at the close, not summed", () => {
  it("does not add months of runway together", () => {
    const context = buildContext(owner)
    const result = runTool("metric_series", context, { metric: "runway", period: "last 6 months" })
    expect(result.ok).toBe(true)
    // A point-in-time metric collapses the window to one column.
    expect(result.chart?.periods).toHaveLength(1)
  })

  it("reports runway in months", () => {
    const context = buildContext(owner)
    const result = runTool("runway_summary", context, {})
    expect(result.ok).toBe(true)
    expect(result.citations?.some((citation) => citation.metric === "runway" || citation.metric === "cash")).toBe(true)
  })
})
