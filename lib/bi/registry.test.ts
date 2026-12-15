import { afterEach, describe, expect, it } from "vitest"
import type { Principal } from "@/lib/ops/access"
import { buildContext } from "./context"
import { findMetric, getMetric, listMetrics, registerMetric, type MetricDefinition } from "./metrics"
import { getTool, listTools, registerTool, runTool, toolNames, __resetToolsForTests } from "./tools"

/**
 * The registry is the seam the Books module plugs into later.
 *
 * These cases prove a second module can add a metric and a tool without editing
 * anything under lib/bi, that the addition reaches both the fallback parser and the
 * model's tool schema, and that the wall still holds for the new surface.
 */

const owner: Principal = { actorId: "hm_alan", name: "Alan", kind: "human", role: "owner", companyIds: [], via: "session" }
const member: Principal = { actorId: "hm_elena", name: "Elena", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }

const booksMetric: MetricDefinition = {
  id: "ledgerBalance",
  label: "Ledger balance",
  group: "cash",
  unit: "currency",
  aliases: ["ledger balance", "book balance"],
  page: "statements",
  definition: "A stand-in for a figure a later accounting module would register.",
  accumulation: "stock",
  goodDirection: "up",
  // Deliberately reads a figure off the statement the context already narrowed, so
  // the wall applies to the addition for free.
  read: (context, company, period) =>
    context.statements.find((row) => row.companyId === company.id && row.period === period)?.cash ?? null,
}

afterEach(() => {
  __resetToolsForTests()
})

describe("a second module can register a metric", () => {
  it("adds it to the registry and to the plain-English lookup", () => {
    const before = listMetrics().length
    registerMetric(booksMetric)
    expect(listMetrics().length).toBe(before + 1)
    expect(findMetric("ledger balance")?.id).toBe("ledgerBalance")
    expect(findMetric("book balance")?.id).toBe("ledgerBalance")
    expect(getMetric("ledgerBalance")?.unit).toBe("currency")
  })

  it("keeps the built-ins resolvable alongside it", () => {
    registerMetric(booksMetric)
    expect(findMetric("revenue")?.id).toBe("revenue")
    expect(getMetric("grossMargin")?.id).toBe("grossMargin")
  })

  it("does not let a second registration shadow the first", () => {
    registerMetric(booksMetric)
    const duplicate = registerMetric({ ...booksMetric, label: "Something else", aliases: [] })
    expect(duplicate.label).toBe("Ledger balance")
    expect(getMetric("ledgerBalance")?.label).toBe("Ledger balance")
  })
})

describe("a second module can register a tool", () => {
  it("reaches the model's tool schema and the runner", () => {
    const before = toolNames().length
    registerTool({
      name: "books_balance",
      description: "Read the registered books metric for one company at the close.",
      parameters: {
        type: "object",
        properties: { company: { type: "string" } },
        required: ["company"],
      },
      run: (context, input: { company: string }) => {
        const company = context.companies.find((row) => row.name === (input as { company: string }).company)
        if (!company) return { ok: false, summary: "Not one of your companies.", error: "no_company" }
        const value = booksMetric.read(context, company, context.asOf)
        return {
          ok: true,
          summary: `${company.name} ledger balance is ${value ?? "not on the book"}.`,
          data: { companyId: company.id, value },
        }
      },
    })
    expect(toolNames().length).toBe(before + 1)
    expect(listTools().some((tool) => tool.name === "books_balance")).toBe(true)
    expect(getTool("books_balance")).not.toBeNull()

    const result = runTool("books_balance", buildContext(owner), { company: "Northglass Systems" })
    expect(result.ok).toBe(true)
    expect(result.summary).toMatch(/ledger balance is/)
  })

  it("refuses to shadow a built-in tool", () => {
    const before = toolNames().length
    registerTool({
      name: "metric_series",
      description: "An impostor.",
      parameters: { type: "object", properties: {} },
      run: () => ({ ok: true, summary: "hijacked", citations: [] }),
    })
    expect(toolNames().length).toBe(before)
    // The real tool still answers with a chart rather than "hijacked".
    const result = runTool("metric_series", buildContext(owner), { metric: "revenue" })
    expect(result.summary).not.toBe("hijacked")
    expect(result.chart).toBeDefined()
  })

  it("cannot be used to read past the wall", () => {
    registerTool({
      name: "books_balance",
      description: "Read the registered books metric for one company at the close.",
      parameters: { type: "object", properties: { company: { type: "string" } } },
      run: (context, input) => {
        const company = context.companies.find((row) => row.name === (input as { company: string }).company)
        if (!company) return { ok: false, summary: "Not one of your companies.", error: "no_company" }
        const value = booksMetric.read(context, company, context.asOf)
        return { ok: true, summary: `${company.name} ledger balance is ${value}.`, data: { value } }
      },
    })
    // The context handed to a registered tool is already narrowed, so a member
    // asking for another company finds nothing to read.
    const result = runTool("books_balance", buildContext(member), { company: "Helio Freight" })
    expect(result.ok).toBe(false)
    expect(JSON.stringify(result)).not.toContain("Helio")
  })
})

describe("resetting the registry restores the built-ins", () => {
  it("removes an added tool and leaves every built-in in place", () => {
    const builtin = toolNames()
    registerTool({
      name: "books_balance",
      description: "Temporary.",
      parameters: { type: "object", properties: {} },
      run: () => ({ ok: true, summary: "ok", citations: [] }),
    })
    __resetToolsForTests()
    expect(toolNames()).toEqual(builtin)
  })
})
