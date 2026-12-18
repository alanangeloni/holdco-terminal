import { describe, expect, it } from "vitest"
import { canOpenPage, canSeeChannel, canSeeCompany, companyScope, filterScoped, inScope, isHoldcoWide, pageScopeFor, type Principal } from "./access"

const owner: Principal = { actorId: "a_owner", name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }
const admin: Principal = { actorId: "a_admin", name: "Admin", kind: "human", role: "admin", companyIds: ["c_a"], via: "session" }
const member: Principal = { actorId: "a_member", name: "Member", kind: "human", role: "member", companyIds: ["c_a"], via: "session" }
const agent: Principal = { actorId: "a_agent", name: "Agent", kind: "agent", role: "member", companyIds: ["c_b"], via: "token" }
const orphan: Principal = { actorId: "a_orphan", name: "Orphan", kind: "human", role: "member", companyIds: [], via: "session" }

describe("holdco-wide roles", () => {
  it("treats owners and admins as holdco-wide", () => {
    expect(isHoldcoWide(owner)).toBe(true)
    expect(isHoldcoWide(admin)).toBe(true)
    expect(isHoldcoWide(member)).toBe(false)
    expect(companyScope(owner)).toBeNull()
    expect(companyScope(admin)).toBeNull()
  })

  it("never widens a member", () => {
    expect(companyScope(member)).toEqual(["c_a"])
    expect(companyScope(orphan)).toEqual([])
  })
})

describe("company walls", () => {
  it("lets a member reach only their own company", () => {
    expect(canSeeCompany(member, "c_a")).toBe(true)
    expect(canSeeCompany(member, "c_b")).toBe(false)
    expect(canSeeCompany(member, null)).toBe(false)
  })

  it("lets an agent reach only the company on its token", () => {
    expect(canSeeCompany(agent, "c_b")).toBe(true)
    expect(canSeeCompany(agent, "c_a")).toBe(false)
  })

  it("keeps a member with no company from reading anything", () => {
    expect(inScope([], "c_a")).toBe(false)
    expect(inScope([], null)).toBe(false)
  })

  it("filters rows a member may not see and leaves holdco-level rows out", () => {
    const rows = [
      { id: "1", companyId: "c_a" },
      { id: "2", companyId: "c_b" },
      { id: "3", companyId: null },
    ]
    expect(filterScoped(member, rows).map((row) => row.id)).toEqual(["1"])
    expect(filterScoped(owner, rows)).toHaveLength(3)
    expect(filterScoped(orphan, rows)).toEqual([])
  })
})

describe("channel walls", () => {
  it("hides a holdco channel from a member", () => {
    expect(canSeeChannel(member, { companyId: null })).toBe(false)
    expect(canSeeChannel(owner, { companyId: null })).toBe(true)
  })

  it("hides another company's channel from a member and an agent", () => {
    expect(canSeeChannel(member, { companyId: "c_a" })).toBe(true)
    expect(canSeeChannel(member, { companyId: "c_b" })).toBe(false)
    expect(canSeeChannel(agent, { companyId: "c_b" })).toBe(true)
    expect(canSeeChannel(agent, { companyId: "c_a" })).toBe(false)
  })
})

describe("page walls", () => {
  it("classifies the rollup desks as holdco-only", () => {
    for (const path of ["/owner", "/demand", "/week", "/capital", "/ideas", "/holdings", "/treasury", "/board-pack"]) {
      expect(pageScopeFor(path)).toBe("holdco")
      expect(canOpenPage(owner, path)).toBe(true)
      expect(canOpenPage(member, path)).toBe(false)
    }
  })

  it("lets a member into the report studio for their own company", () => {
    // The studio is a company page: a member opens it for their own company, and the
    // server refuses the holdco scope inside it. The printable board pack, which
    // rolls every company up, stays holdco-only.
    expect(pageScopeFor("/reports")).toBe("company")
    expect(canOpenPage(member, "/reports")).toBe(true)
    expect(canOpenPage(owner, "/reports")).toBe(true)
    expect(canOpenPage(member, "/board-pack")).toBe(false)
  })

  it("lets a member into the company books and the command center", () => {
    for (const path of ["/", "/alerts", "/people", "/financials", "/customers", "/vendors", "/audience", "/assets", "/work", "/wiki", "/corporate", "/scorecard", "/operations/who", "/operations/tasks", "/operations/collab", "/operations/team", "/operations/activity"]) {
      expect(canOpenPage(member, path)).toBe(true)
    }
  })

  it("keeps a company page and a holdco page apart", () => {
    expect(pageScopeFor("/companies/c_a")).toBe("company")
    expect(pageScopeFor("/companies/c_a?tab=treasury")).toBe("company")
    expect(pageScopeFor("/holdings/h_northgate")).toBe("holdco")
    expect(canOpenPage(member, "/holdings/h_northgate")).toBe(false)
  })

  it("leaves the style picker and the switcher open", () => {
    expect(canOpenPage(member, "/styles")).toBe(true)
  })

  it("falls back to a company page for an unknown nested path", () => {
    expect(pageScopeFor("/operations/team/hm_alan")).toBe("company")
  })
})
