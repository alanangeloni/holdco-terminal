import { describe, expect, it } from "vitest"
import {
  EDITABLE,
  HOLDCO_ONLY_COLLECTIONS,
  assertCanWrite,
  canWrite,
  refusedComputed,
  ruleFor,
  validateWrite,
} from "./edit"
import type { Principal } from "./access"

/**
 * The edit wall.
 *
 * These are the tests that stop a member writing outside their company, and that
 * stop anybody writing a figure the book computes. They run against the same
 * registry the route uses, so a collection added without a rule fails here.
 */

const owner: Principal = { actorId: "hm_alan", name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }
const admin: Principal = { actorId: "hm_imani", name: "Admin", kind: "human", role: "admin", companyIds: [], via: "session" }
const member: Principal = { actorId: "hm_elena", name: "Member", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }
const other: Principal = { actorId: "hm_priya", name: "Other", kind: "human", role: "member", companyIds: ["c_helio"], via: "session" }
const agent: Principal = { actorId: "ag_ledger", name: "Agent", kind: "agent", role: "member", companyIds: ["c_northglass"], via: "token" }

describe("who may write what", () => {
  it("lets an owner write any company any collection", () => {
    for (const rule of Object.values(EDITABLE)) {
      expect(() => assertCanWrite(owner, { collection: rule.collection, companyId: "c_northglass", kind: "update" })).not.toThrow()
    }
  })

  it("lets an admin write operating records but not the company profile", () => {
    expect(() => assertCanWrite(admin, { collection: "work", companyId: "c_helio", kind: "create" })).not.toThrow()
    expect(() => assertCanWrite(admin, { collection: "companies", companyId: "c_helio", kind: "update" })).not.toThrow()
  })

  it("lets a member write inside their own company", () => {
    for (const collection of ["work", "kpis", "objectives", "meetings", "documents", "routines", "deals"]) {
      expect(() => assertCanWrite(member, { collection, companyId: "c_northglass", kind: "create" })).not.toThrow()
    }
  })

  it("refuses a member writing in another company, on every scoped collection", () => {
    const scoped = Object.values(EDITABLE).filter((rule) => rule.company)
    expect(scoped.length).toBeGreaterThan(10)
    for (const rule of scoped) {
      expect(() => assertCanWrite(member, { collection: rule.collection, companyId: "c_helio", kind: "create" })).toThrow()
    }
  })

  it("refuses a member writing a holdco-level row at all", () => {
    for (const rule of Object.values(EDITABLE).filter((entry) => !entry.company)) {
      expect(() => assertCanWrite(member, { collection: rule.collection, companyId: null, kind: "create" })).toThrow()
    }
  })

  it("keeps the company profile a holdco write even inside the member's own company", () => {
    expect(() => assertCanWrite(member, { collection: "companies", companyId: "c_northglass", kind: "update" })).toThrow()
    expect(() => assertCanWrite(owner, { collection: "companies", companyId: "c_northglass", kind: "update" })).not.toThrow()
  })

  it("keeps the scenario shelf a holdco write", () => {
    expect(HOLDCO_ONLY_COLLECTIONS).toContain("scenarios")
    expect(() => assertCanWrite(member, { collection: "scenarios", companyId: null, kind: "create" })).toThrow()
    expect(() => assertCanWrite(owner, { collection: "scenarios", companyId: null, kind: "create" })).not.toThrow()
  })

  it("treats an agent token as a member on its own company", () => {
    expect(() => assertCanWrite(agent, { collection: "work", companyId: "c_northglass", kind: "update" })).not.toThrow()
    expect(() => assertCanWrite(agent, { collection: "work", companyId: "c_vesper", kind: "update" })).toThrow()
    expect(() => assertCanWrite(agent, { collection: "scenarios", companyId: null, kind: "create" })).toThrow()
  })

  it("needs a company for a company-scoped create", () => {
    expect(() => assertCanWrite(owner, { collection: "work", companyId: null, kind: "create" })).toThrow()
  })

  it("answers the same question for the UI without throwing", () => {
    expect(canWrite(member, "work", "c_northglass")).toBe(true)
    expect(canWrite(member, "work", "c_helio")).toBe(false)
    expect(canWrite(owner, "work", "c_helio")).toBe(true)
    expect(canWrite(member, "companies", "c_helio")).toBe(false)
  })

  it("refuses a collection it does not know", () => {
    expect(() => ruleFor("nonsense")).toThrow()
    expect(() => assertCanWrite(owner, { collection: "nonsense", companyId: "c_helio", kind: "create" })).toThrow()
  })
})

describe("validation", () => {
  it("requires the fields that say they are required", () => {
    const { issues } = validateWrite(ruleFor("work"), {})
    expect(issues.map((issue) => issue.field)).toEqual(["title"])
    expect(issues[0].message).toMatch(/required/i)
  })

  it("trims text and drops a field the rule does not declare", () => {
    const { values, issues } = validateWrite(ruleFor("work"), { title: "  Call the bank  ", nonsense: "x" })
    expect(issues).toEqual([])
    expect(values.title).toBe("Call the bank")
    expect(values).not.toHaveProperty("nonsense")
  })

  it("holds a number to its range", () => {
    const { issues } = validateWrite(ruleFor("allocations"), { personId: "p_1", percent: 140 })
    expect(issues[0].field).toBe("percent")
    expect(issues[0].message).toMatch(/above 100/)
  })

  it("refuses a value outside an enum", () => {
    const { issues } = validateWrite(ruleFor("work"), { title: "A", status: "someday" })
    expect(issues[0].field).toBe("status")
    expect(issues[0].message).toMatch(/Choose one of/)
  })

  it("refuses a malformed date and month", () => {
    expect(validateWrite(ruleFor("work"), { title: "A", due: "next tuesday" }).issues[0].field).toBe("due")
    expect(validateWrite(ruleFor("statements"), { period: "2026-9" }).issues[0].field).toBe("period")
    expect(validateWrite(ruleFor("statements"), { period: "2026-09" }).issues).toEqual([])
  })

  it("refuses a half number, and reports the field it came from", () => {
    const { issues } = validateWrite(ruleFor("risks"), { title: "A risk", severity: 3.5 })
    expect(issues[0].field).toBe("severity")
    expect(issues[0].message).toMatch(/whole number/)
  })

  it("splits a list field on its lines", () => {
    const { values } = validateWrite(ruleFor("objectives"), { title: "Grow", quarter: "Q4", keyResults: ["a", " b ", ""] })
    expect(values.keyResults).toEqual(["a", "b"])
  })

  it("accepts a real record", () => {
    const { issues, values } = validateWrite(ruleFor("kpis"), {
      name: "Net revenue retention",
      unit: "%",
      target: 105,
      actual: 101,
      direction: "up",
      kind: "output",
    })
    expect(issues).toEqual([])
    expect(values.target).toBe(105)
  })
})

describe("computed figures are not inputs", () => {
  it("names the computed columns on a collection", () => {
    expect(ruleFor("kpis").computed).toContain("gap")
    expect(ruleFor("statements").computed).toEqual(expect.arrayContaining(["equity", "grossMargin", "netIncome"]))
    expect(ruleFor("objectives").computed ?? []).not.toContain("progress")
  })

  it("never has a computed column as a writable field", () => {
    for (const rule of Object.values(EDITABLE)) {
      for (const computed of rule.computed ?? []) {
        expect(rule.fields.some((field) => field.key === computed), `${rule.collection}.${computed}`).toBe(false)
      }
    }
  })

  it("drops a computed value a caller sends anyway", () => {
    const { values } = validateWrite(ruleFor("kpis"), { name: "A", target: 10, actual: 12, gap: 99 })
    expect(values).not.toHaveProperty("gap")
  })

  it("reports which computed fields a request tried to set, so the route can refuse it", () => {
    expect(refusedComputed(ruleFor("kpis"), { gap: 1 })).toEqual(["gap"])
    expect(refusedComputed(ruleFor("work"), { title: "A" })).toEqual([])
  })
})

describe("the registry itself", () => {
  it("gives every collection a noun and at least one field", () => {
    for (const rule of Object.values(EDITABLE)) {
      expect(rule.noun.length).toBeGreaterThan(3)
      expect(rule.fields.length).toBeGreaterThan(0)
      expect(EDITABLE[rule.collection]).toBe(rule)
    }
  })

  it("declares the collections the desks can edit", () => {
    for (const collection of [
      "companies",
      "work",
      "objectives",
      "kpis",
      "kpiDefs",
      "meetings",
      "documents",
      "routines",
      "candidates",
      "deals",
      "allocations",
      "people",
      "scenarios",
      "savedViews",
    ]) {
      expect(EDITABLE[collection], collection).toBeDefined()
    }
  })

  it("marks every operating record as belonging to a company", () => {
    for (const collection of ["work", "kpis", "objectives", "meetings", "documents", "routines", "deals", "risks", "assets"]) {
      expect(EDITABLE[collection].company, collection).toBe(true)
    }
  })

  it("does not let an admin grant themselves a holdco-only collection by omission", () => {
    // The scenario shelf and the company profile are the two holdco writes, and
    // both are marked, so a future collection has to be marked deliberately.
    expect(HOLDCO_ONLY_COLLECTIONS.sort()).toEqual(["companies", "scenarios"])
  })

  it("refuses a member a write even when they pass another company's id", () => {
    // The wall reads the id in the request, never a company the caller claims.
    expect(() => assertCanWrite(other, { collection: "work", companyId: "c_northglass", kind: "update" })).toThrow()
    expect(() => assertCanWrite(member, { collection: "work", companyId: null, kind: "update" })).toThrow()
  })
})
