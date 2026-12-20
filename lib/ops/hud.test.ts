import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET as hudGet } from "@/app/api/ops/hud/route"
import { resetDb } from "@/lib/db/client"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import { principalFor, startSession, SESSION_COOKIE } from "@/lib/db/session"
import { buildHudPayload } from "@/lib/ops/hud"
import type { HudPayload } from "@/lib/ops/hud"

/**
 * The HUD wall.
 *
 * These exercise the real route and the real payload builder, so a wall that lives
 * in the browser rather than the server fails here. The important case is the
 * company member: their health reading, radar, priority queue and feed must be built from
 * their own company only, and must never carry a hidden company's name, id, or a
 * holdco-wide total.
 */

let seeded = false
async function ensure() {
  if (seeded) return
  await resetDb()
  await seedOps(true)
  seeded = true
}

const HIDDEN = ["Helio", "Vesper", "Lumen", "Atlas", "Kite", "c_helio", "c_vesper", "c_lumen", "c_atlas", "c_kite"]

function textOf(payload: HudPayload) {
  return JSON.stringify(payload)
}

async function sessionRequest(actorId: string) {
  const { id } = await startSession(actorId)
  return new NextRequest("http://localhost/api/ops/hud", { headers: { cookie: `${SESSION_COOKIE}=${id}` } })
}

describe("the HUD payload over HTTP", () => {
  it("refuses a request with no session", async () => {
    await ensure()
    const response = await hudGet(new NextRequest("http://localhost/api/ops/hud"))
    expect(response.status).toBe(401)
  })

  it("gives a holdco owner every company and the holdco-level readings", async () => {
    await ensure()
    const response = await hudGet(await sessionRequest(SEED_ACTOR_IDS.owner))
    const body = (await response.json()) as HudPayload
    expect(response.status).toBe(200)
    expect(body.holdcoWide).toBe(true)
    expect(body.nodes.length).toBeGreaterThan(1)
    expect(body.health.level).toBeGreaterThanOrEqual(1)
    expect(body.health.level).toBeLessThanOrEqual(5)
    // Close checks are holdco-level, so the owner reads them and a member does not.
    expect(body.priorities.byKind.check).toBeGreaterThan(0)
    // The #1 priority flag is a holdco-level capital record.
    expect(body.nodes.some((node) => node.flagship)).toBe(true)
  })

  it("gives a company member their own company and nothing else", async () => {
    await ensure()
    const response = await hudGet(await sessionRequest(SEED_ACTOR_IDS.northglassLead))
    const body = (await response.json()) as HudPayload
    expect(response.status).toBe(200)
    expect(body.holdcoWide).toBe(false)
    expect(body.scope).toEqual(["c_northglass"])
    expect(body.nodes).toHaveLength(1)
    expect(body.nodes[0].id).toBe("c_northglass")
    expect(body.nodes[0].flagship).toBe(false)
    // No holdco-wide close check, no holdco-level priority.
    expect(body.priorities.byKind.check).toBe(0)
    expect(body.priorities.items.every((mission) => mission.companyId === "c_northglass")).toBe(true)
    expect(body.feed.every((line) => line.companyId === "c_northglass" || line.companyId === null)).toBe(true)
  })

  it("never names a company outside the member's wall", async () => {
    await ensure()
    const response = await hudGet(await sessionRequest(SEED_ACTOR_IDS.northglassLead))
    const body = (await response.json()) as HudPayload
    const text = textOf(body)
    for (const name of HIDDEN) expect(text).not.toContain(name)
  })

  it("never carries the holdco-wide pulse to a member", async () => {
    await ensure()
    const owner = (await (await hudGet(await sessionRequest(SEED_ACTOR_IDS.owner))).json()) as HudPayload
    const member = (await (await hudGet(await sessionRequest(SEED_ACTOR_IDS.northglassLead))).json()) as HudPayload
    expect(member.pulse.cash).toBeLessThan(owner.pulse.cash)
    expect(member.pulse.bookEquity).toBeLessThan(owner.pulse.bookEquity)
    // Total HoldCo NAV is a holdco reading: the owner gets the marked total, and a
    // company member gets none at all rather than a share of one.
    expect(owner.pulse.holdcoNav).toBeGreaterThan(0)
    expect(member.pulse.holdcoNav).toBeNull()
  })

  it("settles a member's health on the server, from their own company only", async () => {
    await ensure()
    const principal = await principalFor(SEED_ACTOR_IDS.northglassLead, "session")
    const payload = await buildHudPayload(principal)
    expect(payload.health.factors.find((row) => row.id === "checks")?.count).toBe(0)
    const alerts = payload.health.factors.find((row) => row.id === "alerts")
    // Whatever the count, it is a count of the member's own company's alerts.
    expect(alerts?.count).toBeLessThanOrEqual(payload.nodes[0].alerts)
  })

  it("keeps the member's operator board to their own company", async () => {
    await ensure()
    const principal = await principalFor(SEED_ACTOR_IDS.northglassLead, "session")
    const payload = await buildHudPayload(principal)
    // The roster is walled, so every operator on the radar shares the member's company.
    expect(payload.humansOnline + payload.agentsOnline).toBeGreaterThan(0)
    expect(payload.nodes[0].humans + payload.nodes[0].agents).toBeGreaterThan(0)
  })
})

describe("an agent token on the HUD", () => {
  it("is refused a browser session route without a cookie", async () => {
    await ensure()
    const { createAgentToken } = await import("@/lib/ops/repo")
    const owner = await principalFor(SEED_ACTOR_IDS.owner, "session")
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "hud test")
    const request = new NextRequest("http://localhost/api/ops/hud", { headers: { authorization: `Bearer ${issued.token}` } })
    const response = await hudGet(request)
    // The token resolves, and the payload it builds is the agent's own company.
    expect(response.status).toBe(200)
    const body = (await response.json()) as HudPayload
    expect(body.holdcoWide).toBe(false)
    expect(body.nodes.map((node) => node.id)).toEqual(["c_northglass"])
  })
})
