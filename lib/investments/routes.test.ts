import { describe, expect, it, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { GET as portfolioGet } from "@/app/api/investments/route"
import { GET as snapshotsGet, POST as snapshotsPost } from "@/app/api/investments/snapshots/route"
import { GET as operatingGet } from "@/app/api/investments/operating/route"
import { GET as publicGet, PATCH as publicPatch, PUT as publicPut } from "@/app/api/investments/public/route"
import { GET as ventureGet, PATCH as venturePatch } from "@/app/api/investments/venture/route"
import { POST as importPost, DELETE as importDelete } from "@/app/api/investments/import/route"
import { POST as marksPost } from "@/app/api/investments/marks/route"
import { resetDb } from "@/lib/db/client"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import { SESSION_COOKIE, startSession } from "@/lib/db/session"
import { forgetInvestmentsSeed } from "@/lib/investments/seed"
import { resetInvestments } from "@/lib/investments/migrate"
import { seedPortfolio } from "@/lib/investments/seed"
import { rollUp } from "@/lib/investments/nav"

/**
 * The portfolio wall, over the real routes.
 *
 * The promise is narrow and absolute: the holdco's own portfolio never reaches a
 * company member or an agent token, and no `/api/investments/*` endpoint can be
 * talked into returning it. Every case here calls the actual handler, so a wall that
 * lives in the wrong layer — or a route added without one — fails here rather than in
 * a browser.
 */

let seeded = false

async function ensure() {
  if (seeded) return
  await resetDb()
  await seedOps(true)
  await resetInvestments()
  forgetInvestmentsSeed()
  seeded = true
}

beforeEach(async () => {
  await ensure()
})

type Init = { method?: string; body?: string; headers?: Record<string, string> }

async function sessionCookie(actorId: string) {
  await ensure()
  const { id } = await startSession(actorId)
  return `${SESSION_COOKIE}=${id}`
}

function request(path: string, cookie: string, init: Init = {}) {
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { cookie, "content-type": "application/json", ...(init.headers ?? {}) },
  })
}

function anonymous(path: string, init: Init = {}) {
  return new NextRequest(`http://localhost${path}`, { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } })
}

async function call<A extends unknown[]>(handler: (...args: A) => Promise<Response>, ...args: A) {
  const response = await handler(...args)
  const body = await response.json()
  return { status: response.status, body }
}

/** Every handler, so the wall is proven across the whole surface and not one route. */
const READS: { name: string; handler: (request: Request) => Promise<Response> }[] = [
  { name: "portfolio", handler: portfolioGet },
  { name: "snapshots", handler: snapshotsGet },
  { name: "operating", handler: operatingGet },
  { name: "public", handler: publicGet },
  { name: "venture", handler: ventureGet },
]

describe("the portfolio is refused to a company member", () => {
  it("answers 403 from every read route", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    for (const route of READS) {
      const { status, body } = await call(route.handler, request(`/api/investments/${route.name}`, cookie))
      expect(status, route.name).toBe(403)
      expect(body.code, route.name).toBe("forbidden")
    }
  })

  it("answers 403 from every write route", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const writes = [
      await call(publicPatch, request("/api/investments/public", cookie, { method: "PATCH", body: JSON.stringify({ id: "pub_meridian", markCents: 1 }) })),
      await call(publicPut, request("/api/investments/public", cookie, { method: "PUT", body: JSON.stringify({ ticker: "ZZZZ", name: "Zed" }) })),
      await call(venturePatch, request("/api/investments/venture", cookie, { method: "PATCH", body: JSON.stringify({ id: "ven_01", currentMarkCents: 1 }) })),
      await call(importPost, request("/api/investments/import", cookie, { method: "POST", body: JSON.stringify({ kind: "public", csv: "Ticker,Shares\nAAAA,1" }) })),
      await call(importDelete, request("/api/investments/import?sleeve=public&id=pub_meridian", cookie, { method: "DELETE" })),
      await call(marksPost, request("/api/investments/marks", cookie, { method: "POST", body: JSON.stringify({ holdingKind: "public", holdingId: "pub_meridian", valueCents: 1 }) })),
      await call(snapshotsPost, request("/api/investments/snapshots", cookie, { method: "POST", body: "{}" })),
    ]
    for (const { status, body } of writes) {
      expect(status).toBe(403)
      expect(body.code).toBe("forbidden")
    }
  })

  it("lets an admin in, because the wall is the same holdco wall /reports uses", async () => {
    // The wall is `isHoldcoWide`, exactly as `/reports` and `/corporate/structure`
    // use it: an admin is holdco-wide and reads the portfolio. Only a company-scoped
    // session — a member, or an agent token — is refused.
    const cookie = await sessionCookie(SEED_ACTOR_IDS.admin)
    const { status } = await call(portfolioGet, request("/api/investments", cookie))
    expect(status).toBe(200)
  })

  it("refuses an agent token", async () => {
    const { createAgentToken } = await import("@/lib/ops/repo")
    const owner = { actorId: SEED_ACTOR_IDS.owner, name: "Owner", kind: "human" as const, role: "owner" as const, companyIds: [], via: "session" as const }
    const { token } = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "portfolio wall")
    const response = await portfolioGet(new NextRequest("http://localhost/api/investments", { headers: { authorization: `Bearer ${token}` } }))
    expect(response.status).toBe(403)
  })

  it("refuses a request with no session at all", async () => {
    const response = await portfolioGet(anonymous("/api/investments"))
    expect([401, 403]).toContain(response.status)
  })

  it("carries no figure, company or holding in the refusal", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const { body } = await call(portfolioGet, request("/api/investments", cookie))
    const text = JSON.stringify(body)
    for (const name of ["Northglass", "Helio", "Vesper", "Lumen", "Meridian", "Calder"]) {
      expect(text, name).not.toContain(name)
    }
    expect(text).not.toMatch(/c_[a-z]+/)
    expect(text).not.toMatch(/\$\d/)
    expect(Object.keys(body).sort()).toEqual(["code", "error"])
  })
})

describe("the portfolio opens for the owner", () => {
  it("returns the live roll-up and the persisted series", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(portfolioGet, request("/api/investments", cookie))
    expect(status).toBe(200)
    expect(body.rollUp.navCents).toBeGreaterThan(0)
    expect(body.rollUp.assetsCents).toBeGreaterThan(body.rollUp.navCents)
    expect(body.series.length).toBeGreaterThan(1)
    expect(body.returns.map((row: { timeframe: string }) => row.timeframe)).toHaveLength(10)
    expect(body.counts.venture).toBeGreaterThanOrEqual(30)
  })

  it("stores a coherent snapshot row for every point in the series", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { body } = await call(portfolioGet, request("/api/investments", cookie))
    expect(body.snapshots).toHaveLength(body.series.length)
    for (const row of body.snapshots) {
      // Every stored row is internally consistent, so a historical point can be read
      // without recomputing anything: NAV is assets less debt, and assets is the sum
      // of the sleeves that row recorded.
      expect(row.navCents).toBe(row.assetsCents - row.debtCents)
      const sleeveTotal = Object.values(row.lines as Record<string, number>).reduce((sum, value) => sum + value, 0)
      expect(sleeveTotal).toBe(row.assetsCents)
      expect(row.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it("ends the series at the newest mark and measures every return from there", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { body } = await call(portfolioGet, request("/api/investments", cookie))
    const newest = body.series[body.series.length - 1].date
    for (const row of body.returns) {
      expect(row.to, row.timeframe).toBe(newest)
    }
    // The trailing month and week are readable rather than empty, because the seed
    // records weekly snapshots and not only month ends.
    const month = body.returns.find((row: { timeframe: string }) => row.timeframe === "1M")
    expect(month.value).not.toBeNull()
  })

  it("never adds an operating company's cash or debt a second time", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { body } = await call(portfolioGet, request("/api/investments", cookie))
    // The cash sleeve is only the holdco's own cash; the operating marks hold theirs.
    expect(body.rollUp.operatingCashExcludedCents).toBeGreaterThan(0)
    expect(body.rollUp.operatingDebtExcludedCents).toBeGreaterThan(0)
    const cashFromSleeve = body.rollUp.lines.find((line: { id: string }) => line.id === "cash").valueCents
    expect(body.rollUp.cashCents).toBe(cashFromSleeve)
  })

  it("agrees with a roll-up computed from the seeded portfolio directly", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { body } = await call(portfolioGet, request("/api/investments", cookie))
    const demo = rollUp(seedPortfolio(), { ownershipFor: () => null })
    // The seeded demo and the route read the same rows, so the assets agree to the cent.
    expect(body.rollUp.assetsCents).toBe(demo.assetsCents)
    expect(body.rollUp.debtCents).toBe(demo.debtCents)
  })

  it("serves the operating sleeve with a mark on every row", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(operatingGet, request("/api/investments/operating", cookie))
    expect(status).toBe(200)
    expect(body.rows.length).toBeGreaterThan(0)
    for (const row of body.rows) {
      expect(["market", "formula", "round", "manual"]).toContain(row.mark.basis)
      expect(row.ownershipBps).toBeGreaterThan(0)
      expect(row.mark.ownerCents).toBeGreaterThanOrEqual(0)
      expect(row.description.length).toBeGreaterThan(4)
    }
  })

  it("serves the public sleeve with weight, gain and income", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { body } = await call(publicGet, request("/api/investments/public", cookie))
    expect(body.rows.length).toBeGreaterThan(0)
    for (const row of body.rows) {
      expect(row.weightBps).toBeGreaterThanOrEqual(0)
      expect(typeof row.gainPct).not.toBe("undefined")
      expect(row.markAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it("serves the venture sleeve with MOIC, DPI, RVPI and TVPI", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const { body } = await call(ventureGet, request("/api/investments/venture", cookie))
    expect(body.rows.length).toBeGreaterThanOrEqual(30)
    expect(body.metrics.moic).toBeGreaterThan(0)
    expect(body.metrics.tvpi).toBeCloseTo(body.metrics.dpi + body.metrics.rvpi)
    expect(body.byStage.length).toBeGreaterThan(1)
    expect(body.byVintage.length).toBeGreaterThan(1)
  })
})

describe("writes go into the ledger", () => {
  it("appends a public mark and moves the stored price", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const before = await call(publicGet, request("/api/investments/public", cookie))
    const target = before.body.rows[0]
    const { status, body } = await call(
      publicPatch,
      request("/api/investments/public", cookie, {
        method: "PATCH",
        body: JSON.stringify({ id: target.id, markCents: 12_345, source: "Test mark", note: "test" }),
      }),
    )
    expect(status).toBe(200)
    expect(body.mark.valueCents).toBe(12_345)
    const after = await call(publicGet, request("/api/investments/public", cookie))
    const moved = after.body.rows.find((row: { id: string }) => row.id === target.id)
    expect(moved.markCents).toBe(12_345)
  })

  it("records a NAV snapshot that matches the live roll-up", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const live = await call(portfolioGet, request("/api/investments", cookie))
    const { status, body } = await call(
      snapshotsPost,
      request("/api/investments/snapshots", cookie, { method: "POST", body: JSON.stringify({ date: "2026-12-18" }) }),
    )
    expect(status).toBe(200)
    expect(body.snapshot.navCents).toBe(live.body.rollUp.navCents)
    expect(body.snapshot.date).toBe("2026-12-18")
  })

  it("replaces the same day's snapshot rather than appending a second", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    await call(snapshotsPost, request("/api/investments/snapshots", cookie, { method: "POST", body: JSON.stringify({ date: "2026-12-17" }) }))
    await call(snapshotsPost, request("/api/investments/snapshots", cookie, { method: "POST", body: JSON.stringify({ date: "2026-12-17" }) }))
    const { body } = await call(snapshotsGet, request("/api/investments/snapshots", cookie))
    expect(body.snapshots.filter((row: { date: string }) => row.date === "2026-12-17")).toHaveLength(1)
  })

  it("appends a mark to the history rather than rewriting it", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const venture = await call(ventureGet, request("/api/investments/venture", cookie))
    const target = venture.body.rows.find((row: { status: string }) => row.status === "active")
    const before = target.history.length
    await call(
      venturePatch,
      request("/api/investments/venture", cookie, {
        method: "PATCH",
        body: JSON.stringify({ id: target.id, currentMarkCents: 1_234_500, basis: "manual", note: "test mark" }),
      }),
    )
    const after = await call(ventureGet, request("/api/investments/venture", cookie))
    const updated = after.body.rows.find((row: { id: string }) => row.id === target.id)
    expect(updated.history.length).toBe(before + 1)
    expect(updated.currentMarkCents).toBe(1_234_500)
  })
})

describe("the import endpoint previews before it writes", () => {
  it("returns a preview and writes nothing without commit", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const before = await call(publicGet, request("/api/investments/public", cookie))
    const { status, body } = await call(
      importPost,
      request("/api/investments/import", cookie, {
        method: "POST",
        body: JSON.stringify({ kind: "public", csv: "Ticker,Shares,Mark\nZZZZ,100,10" }),
      }),
    )
    expect(status).toBe(200)
    expect(body.preview.clean).toBe(true)
    expect(body.written).toBe(0)
    const after = await call(publicGet, request("/api/investments/public", cookie))
    expect(after.body.rows.length).toBe(before.body.rows.length)
  })

  it("writes the rows on commit, and refuses a dirty preview", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const good = await call(
      importPost,
      request("/api/investments/import", cookie, {
        method: "POST",
        body: JSON.stringify({ kind: "public", csv: "Ticker,Shares,Mark\nZZZZ,100,10", commit: true }),
      }),
    )
    expect(good.status).toBe(200)
    expect(good.body.written).toBe(1)

    const bad = await call(
      importPost,
      request("/api/investments/import", cookie, {
        method: "POST",
        body: JSON.stringify({ kind: "public", csv: "Ticker,Shares\n,0", commit: true }),
      }),
    )
    expect(bad.body.written).toBe(0)
    expect(bad.body.error).toBeTruthy()
  })
})
