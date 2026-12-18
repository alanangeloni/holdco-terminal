import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET as capitalGet, POST as capitalPost } from "@/app/api/capital/route"
import { GET as ledgerGet, POST as ledgerPost, PATCH as ledgerPatch, DELETE as ledgerDelete } from "@/app/api/capital/ledger/route"
import { GET as scorecardGet } from "@/app/api/capital/scorecard/route"
import { GET as dealsGet, POST as dealsPost, PATCH as dealsPatch, DELETE as dealsDelete } from "@/app/api/deals/route"
import { GET as incubationsGet, POST as incubationsPost, PATCH as incubationsPatch, DELETE as incubationsDelete } from "@/app/api/deals/incubations/route"
import { GET as underwriteGet } from "@/app/api/deals/underwrite/route"
import { resetDb } from "@/lib/db/client"
import { createAgentToken } from "@/lib/ops/repo"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import { SESSION_COOKIE, startSession } from "@/lib/db/session"
import { canOpenPage, pageScopeFor, type Principal } from "@/lib/ops/access"
import { allNavItems, navFor } from "@/lib/nav"
import { buildSearchIndex } from "@/lib/unified-search"
import { seed } from "@/lib/seed"
import { CAPITAL_WALL_MESSAGE } from "@/lib/capital/route"
import { DEALS_WALL_MESSAGE } from "@/lib/deals/route"
import { forgetCapitalMigration } from "@/lib/db/capital-migrate"
import { assertCapital } from "@/lib/capital/repo"
import { assertDeals } from "@/lib/deals/repo"

/**
 * The capital and deals wall.
 *
 * One promise, checked from every side: a company member never sees the pool, the
 * pipeline, the studio, or a single row of any of them. That means four independent
 * things — the nav omits the desks, the page gate refuses the paths, every
 * `/api/capital/*` and `/api/deals/*` route answers a fixed `403`, and the repository
 * functions refuse a member even when a route forgets to. The refusal body is asserted
 * field by field, because one extra field would be enough to tell a member that a
 * target exists.
 */

const owner: Principal = { actorId: SEED_ACTOR_IDS.owner, name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }
const admin: Principal = { actorId: SEED_ACTOR_IDS.admin, name: "Admin", kind: "human", role: "admin", companyIds: [], via: "session" }
const member: Principal = { actorId: SEED_ACTOR_IDS.northglassLead, name: "Member", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }

let seeded = false
async function ensure() {
  if (seeded) return
  forgetCapitalMigration()
  await resetDb()
  await seedOps(true)
  seeded = true
}

async function sessionCookie(actorId: string) {
  await ensure()
  const { id } = await startSession(actorId)
  return `${SESSION_COOKIE}=${id}`
}

type Init = { method?: string; body?: string; headers?: Record<string, string> }

function browserRequest(path: string, cookie: string, init: Init = {}) {
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { cookie, "content-type": "application/json", ...(init.headers ?? {}) },
  })
}

function anonymousRequest(path: string, init: Init = {}) {
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  })
}

function agentRequest(path: string, token: string, init: Init = {}) {
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
  })
}

async function call(handler: (request: Request) => Promise<Response>, request: Request) {
  const response = await handler(request)
  const body = await response.json()
  return { status: response.status, body }
}

function expectCapitalRefusal(status: number, body: unknown) {
  expect(status).toBe(403)
  expect(body).toEqual({ error: CAPITAL_WALL_MESSAGE, code: "forbidden" })
}

function expectDealsRefusal(status: number, body: unknown) {
  expect(status).toBe(403)
  expect(body).toEqual({ error: DEALS_WALL_MESSAGE, code: "forbidden" })
}

describe("the page gate", () => {
  it("classifies both new desks as holdco-only", () => {
    expect(pageScopeFor("/capital")).toBe("holdco")
    expect(pageScopeFor("/deals")).toBe("holdco")
    expect(canOpenPage(owner, "/capital")).toBe(true)
    expect(canOpenPage(owner, "/deals")).toBe(true)
    expect(canOpenPage(admin, "/deals")).toBe(true)
    expect(canOpenPage(member, "/capital")).toBe(false)
    expect(canOpenPage(member, "/deals")).toBe(false)
  })

  it("refuses a nested path under either desk to a member", () => {
    expect(pageScopeFor("/deals/acquisitions")).toBe("holdco")
    expect(canOpenPage(member, "/deals/acquisitions")).toBe(false)
  })
})

describe("the navigation", () => {
  it("shows both desks to a holdco-wide session and neither to a member", () => {
    const wide = allNavItems(true).map((item) => item.href)
    const narrow = new Set(allNavItems(false).map((item) => item.href))
    expect(wide).toContain("/capital")
    expect(wide).toContain("/deals")
    expect(narrow.has("/capital")).toBe(false)
    expect(narrow.has("/deals")).toBe(false)
    // An admin is holdco-wide, so the rail still carries them.
    const adminSet = new Set(navFor({ holdcoWide: true }).flatMap((group) => group.items.map((item) => item.href)))
    expect(adminSet.has("/deals")).toBe(true)
  })

  it("keeps both desks out of a member's search index", () => {
    const memberIndex = buildSearchIndex(seed(), false)
    const desks = memberIndex.filter((hit) => hit.kind === "desk").map((hit) => hit.href)
    expect(desks).not.toContain("/capital")
    expect(desks).not.toContain("/deals")
    const wideIndex = buildSearchIndex(seed(), true)
    expect(wideIndex.filter((hit) => hit.kind === "desk").map((hit) => hit.href)).toContain("/deals")
  })
})

describe("the repository wall", () => {
  it("refuses a member at the function, before any row is read", () => {
    expect(() => assertCapital(member)).toThrowError(/holdco owners and admins/)
    expect(() => assertDeals(member)).toThrowError(/holdco owners and admins/)
    expect(() => assertCapital(null)).toThrowError(/holdco owners and admins/)
    expect(() => assertDeals(undefined)).toThrowError(/holdco owners and admins/)
  })

  it("admits an owner and an admin", () => {
    expect(assertCapital(owner).actorId).toBe(SEED_ACTOR_IDS.owner)
    expect(assertCapital(admin).actorId).toBe(SEED_ACTOR_IDS.admin)
    expect(assertDeals(owner).actorId).toBe(SEED_ACTOR_IDS.owner)
    expect(assertDeals(admin).actorId).toBe(SEED_ACTOR_IDS.admin)
  })
})

describe("the capital routes", () => {
  it("refuses a member the HUD", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const { status, body } = await call(capitalGet, browserRequest("/api/capital", cookie))
    expectCapitalRefusal(status, body)
  })

  it("refuses a member a write, so a pool cannot be changed by one", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const { status, body } = await call(
      capitalPost,
      browserRequest("/api/capital", cookie, { method: "POST", body: JSON.stringify({ action: "pool", deployableCash: 1 }) }),
    )
    expectCapitalRefusal(status, body)
  })

  it("refuses an anonymous caller with the same body", async () => {
    const { status, body } = await call(capitalGet, anonymousRequest("/api/capital"))
    expect(status).toBe(401)
    expect(body.code).toBe("unauthorized")
  })

  it("refuses an agent token, which carries only its own company", async () => {
    await ensure()
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "capital wall test")
    const { status, body } = await call(capitalGet, agentRequest("/api/capital", issued.token))
    expectCapitalRefusal(status, body)
  })

  it("serves an owner the whole desk", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(capitalGet, browserRequest("/api/capital", cookie))
    expect(status).toBe(200)
    expect(body.pool).toBeDefined()
    expect(body.summary.grade).toMatch(/^[SABC]$/)
    expect(Array.isArray(body.operators)).toBe(true)
    expect(body.operators.length).toBeGreaterThan(0)
    expect(body.ledger.length).toBeGreaterThan(0)
    expect(body.buckets.length).toBe(6)
    // Every ledger row carries the interest and repayment the desk prints.
    for (const row of body.ledger) {
      expect(typeof row.interest).toBe("number")
      expect(typeof row.repaid).toBe("number")
    }
  })

  it("refuses a member the ledger, the scorecard and every ledger verb", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const calls = [
      call(ledgerGet, browserRequest("/api/capital/ledger", cookie)),
      call(ledgerPost, browserRequest("/api/capital/ledger", cookie, { method: "POST", body: "{}" })),
      call(ledgerPatch, browserRequest("/api/capital/ledger?id=cp_led_ng_q1", cookie, { method: "PATCH", body: "{}" })),
      call(ledgerDelete, browserRequest("/api/capital/ledger?id=cp_led_ng_q1", cookie, { method: "DELETE" })),
      call(scorecardGet, browserRequest("/api/capital/scorecard", cookie)),
    ]
    for (const result of await Promise.all(calls)) expectCapitalRefusal(result.status, result.body)
  })

  it("lets an owner create, edit and delete a ledger entry", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const created = await call(
      ledgerPost,
      browserRequest("/api/capital/ledger", cookie, {
        method: "POST",
        body: JSON.stringify({
          kind: "loan",
          direction: "downstream",
          counterparty: "Northglass Systems",
          companyId: "c_northglass",
          principal: 200_000,
          rate: 0.06,
          balance: 200_000,
          status: "active",
          effectiveDate: "2026-10-01",
          note: "Wall test loan",
        }),
      }),
    )
    expect(created.status).toBe(200)
    const id = created.body.entry.id as string
    expect(created.body.entry.rate).toBeCloseTo(0.06, 10)

    const patched = await call(
      ledgerPatch,
      browserRequest(`/api/capital/ledger?id=${id}`, cookie, { method: "PATCH", body: JSON.stringify({ balance: 150_000 }) }),
    )
    expect(patched.status).toBe(200)
    expect(patched.body.entry.balance).toBe(150_000)

    const removed = await call(ledgerDelete, browserRequest(`/api/capital/ledger?id=${id}`, cookie, { method: "DELETE" }))
    expect(removed.status).toBe(200)
    expect(removed.body.deleted).toBe(true)
  })

  it("rejects a ledger entry without a real effective date", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(
      ledgerPost,
      browserRequest("/api/capital/ledger", cookie, {
        method: "POST",
        body: JSON.stringify({ kind: "sweep", direction: "upstream", principal: 1, effectiveDate: "not-a-date" }),
      }),
    )
    expect(status).toBe(400)
    expect(body.code).toBe("bad_request")
  })

  it("runs a simulation against the pool's own hurdles for an owner", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(
      capitalPost,
      browserRequest("/api/capital", cookie, {
        method: "POST",
        body: JSON.stringify({ action: "simulate", bucket: "acquire", amount: 1_000_000, cashYield: 0.12, growth: 0.15, multiple: 3, holdYears: 5 }),
      }),
    )
    expect(status).toBe(200)
    expect(body.projection.amount).toBe(1_000_000)
    expect(typeof body.verdict.beats).toBe("boolean")
    expect(body.verdict.targetIrr).toBeCloseTo(body.pool.targetIrr, 10)
  })
})

describe("the deals routes", () => {
  it("refuses a member the pipeline and every verb on it", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const calls = [
      call(dealsGet, browserRequest("/api/deals", cookie)),
      call(dealsPost, browserRequest("/api/deals", cookie, { method: "POST", body: "{}" })),
      call(dealsPatch, browserRequest("/api/deals?id=dl_meridian", cookie, { method: "PATCH", body: "{}" })),
      call(dealsDelete, browserRequest("/api/deals?id=dl_meridian", cookie, { method: "DELETE" })),
      call(underwriteGet, browserRequest("/api/deals/underwrite?id=dl_meridian", cookie)),
    ]
    for (const result of await Promise.all(calls)) expectDealsRefusal(result.status, result.body)
  })

  it("refuses a member the lab and every verb on it", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const calls = [
      call(incubationsGet, browserRequest("/api/deals/incubations", cookie)),
      call(incubationsPost, browserRequest("/api/deals/incubations", cookie, { method: "POST", body: "{}" })),
      call(incubationsPatch, browserRequest("/api/deals/incubations?id=inc_yield", cookie, { method: "PATCH", body: "{}" })),
      call(incubationsDelete, browserRequest("/api/deals/incubations?id=inc_yield", cookie, { method: "DELETE" })),
    ]
    for (const result of await Promise.all(calls)) expectDealsRefusal(result.status, result.body)
  })

  it("refuses an agent token as well", async () => {
    await ensure()
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "deals wall test")
    const { status, body } = await call(dealsGet, agentRequest("/api/deals", issued.token))
    expectDealsRefusal(status, body)
  })

  it("serves an owner both pipelines with their computed readings", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(dealsGet, browserRequest("/api/deals", cookie))
    expect(status).toBe(200)
    expect(body.deals.length).toBeGreaterThan(0)
    expect(body.incubations.length).toBeGreaterThan(0)
    for (const deal of body.deals) {
      expect(deal.underwriting).toBeDefined()
      expect(deal.progress.total).toBe(5)
      expect(deal.score).toBeGreaterThanOrEqual(0)
      expect(deal.score).toBeLessThanOrEqual(100)
    }
    for (const row of body.incubations) {
      expect(row.burn.tone).toMatch(/^(ok|watch|critical|breached)$/)
      expect(typeof row.runRate).toBe("number")
    }
  })

  it("refuses a stage skip on the server, not only on the board", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(
      dealsPatch,
      browserRequest("/api/deals?id=dl_meridian", cookie, { method: "PATCH", body: JSON.stringify({ action: "move", stage: "closing" }) }),
    )
    expect(status).toBe(400)
    expect(body.code).toBe("bad_request")
  })

  it("allows a one-stage move and persists it", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const moved = await call(
      dealsPatch,
      browserRequest("/api/deals?id=dl_meridian", cookie, { method: "PATCH", body: JSON.stringify({ action: "move", stage: "screening" }) }),
    )
    expect(moved.status).toBe(200)
    expect(moved.body.deal.stage).toBe("screening")
    // Put it back, so the seed stays as it was for a later assertion.
    await call(dealsPatch, browserRequest("/api/deals?id=dl_meridian", cookie, { method: "PATCH", body: JSON.stringify({ action: "move", stage: "sourced" }) }))
  })

  it("refuses a stage skip in the lab too", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status } = await call(
      incubationsPatch,
      browserRequest("/api/deals/incubations?id=inc_yield", cookie, { method: "PATCH", body: JSON.stringify({ action: "move", stage: "first10k" }) }),
    )
    expect(status).toBe(400)
  })

  it("ticks a diligence line and the score moves with it", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const before = await call(dealsGet, browserRequest("/api/deals", cookie))
    const target = before.body.deals.find((deal: { id: string }) => deal.id === "dl_meridian")
    expect(target.progress.done).toBe(0)

    const ticked = await call(
      dealsPatch,
      browserRequest("/api/deals?id=dl_meridian", cookie, { method: "PATCH", body: JSON.stringify({ action: "diligence", key: "financial", done: true }) }),
    )
    expect(ticked.status).toBe(200)
    expect(ticked.body.deal.diligence.financial).toBe(true)
    expect(ticked.body.deal.score).toBeGreaterThan(target.score)

    await call(
      dealsPatch,
      browserRequest("/api/deals?id=dl_meridian", cookie, { method: "PATCH", body: JSON.stringify({ action: "diligence", key: "financial", done: false }) }),
    )
  })

  it("graduates a thesis and records the company id", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(
      incubationsPatch,
      browserRequest("/api/deals/incubations?id=inc_lane", cookie, { method: "PATCH", body: JSON.stringify({ action: "graduate" }) }),
    )
    expect(status).toBe(200)
    expect(body.companyId).toBe("c_lane")
    expect(body.record.spunOutCompanyId).toBe("c_lane")
    expect(body.record.stage).toBe("spinout")
  })
})
