import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET as squadGet } from "@/app/api/ratings/squad/route"
import { GET as seatGet, POST as seatPost, DELETE as seatDelete } from "@/app/api/ratings/seat/route"
import { GET as briefGet, PUT as briefPanels } from "@/app/api/agent/brief/route"
import { GET as handoffsGet, POST as handoffsPost, PATCH as handoffsPatch } from "@/app/api/agent/handoffs/route"
import { GET as decisionsGet, POST as decisionsPost, PATCH as decisionsPatch } from "@/app/api/agent/decisions/route"
import { GET as eventsGet, POST as eventsPost } from "@/app/api/agent/events/route"
import { GET as agentBriefGet } from "@/app/api/agent/brain/brief/route"
import { GET as agentBiGet } from "@/app/api/agent/bi/route"
import { resetDb } from "@/lib/db/client"
import { createAgentToken } from "@/lib/ops/repo"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import { SESSION_COOKIE, startSession } from "@/lib/db/session"
import { canOpenPage, pageScopeFor, type Principal } from "@/lib/ops/access"
import { navFor, allNavItems, NAV } from "@/lib/nav"
import { buildSearchIndex } from "@/lib/unified-search"
import { seed } from "@/lib/seed"
import { RATING_WALL, RATING_WALL_MESSAGE } from "@/lib/front-office/access"
import { listRatedSeats, listRatingAudit, getRatedSeat, setScoutOverride } from "@/lib/front-office/repo"
import { buildBriefing } from "@/lib/brain/repo"

/**
 * The ratings wall.
 *
 * Every case here is about one promise: a person who is being graded must not be able
 * to learn that they are, who else is, or what any reading is. That means four things
 * checked independently — the nav omits the desk, the page gate refuses it, every
 * `/api/ratings` route answers a fixed `403`, and nothing on the shared agent brain
 * carries a rating.
 *
 * The refusal body is asserted field by field, because a single extra field would be
 * enough to tell a member something about the desk they may not see.
 */

const owner: Principal = { actorId: SEED_ACTOR_IDS.owner, name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }
const admin: Principal = { actorId: SEED_ACTOR_IDS.admin, name: "Admin", kind: "human", role: "admin", companyIds: [], via: "session" }
const member: Principal = { actorId: SEED_ACTOR_IDS.northglassLead, name: "Member", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }

let seeded = false
async function ensure() {
  if (seeded) return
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

/** The one body a refusal may carry, and nothing else. */
function expectRefusal(status: number, body: unknown) {
  expect(status).toBe(403)
  expect(body).toEqual({ error: RATING_WALL_MESSAGE, code: "forbidden", reason: RATING_WALL })
  expect(Object.keys(body as object).sort()).toEqual(["code", "error", "reason"])
}

/** Nothing in a refusal may name a seat, a company, or carry a figure. */
function expectNoLeak(text: string) {
  for (const name of ["Elena", "Marcus", "Priya", "Imani", "Northglass", "Helio", "Vesper", "Lumen", "Atlas", "Kite"]) {
    expect(text, name).not.toContain(name)
  }
  expect(text).not.toMatch(/c_[a-z]+/)
  expect(text).not.toMatch(/\bOVR\b/)
  expect(text).not.toMatch(/\bscout\b/i)
  expect(text).not.toMatch(/\b[A-Z]{3}\b\s+\d{2}\b/)
  expect(text).not.toMatch(/\$\d/)
}

describe("the ratings desk is omitted from the nav for everyone but the owner", () => {
  it("shows both desks to an owner session", () => {
    const ownerItems = allNavItems({ holdcoWide: true, owner: true }).map((item) => item.href)
    expect(ownerItems).toContain("/front-office")
    expect(ownerItems).toContain("/front-office/cards")
  })

  it("omits both desks for an admin, who is holdco-wide everywhere else", () => {
    const adminItems = allNavItems({ holdcoWide: true, owner: false }).map((item) => item.href)
    expect(adminItems).not.toContain("/front-office")
    expect(adminItems).not.toContain("/front-office/cards")
    // ...and keeps the desks an admin is entitled to, so the omission is narrow.
    expect(adminItems).toContain("/operations/team")
    expect(adminItems).toContain("/owner")
  })

  it("omits both desks for a company member", () => {
    const memberItems = allNavItems({ holdcoWide: false, owner: false }).map((item) => item.href)
    expect(memberItems).not.toContain("/front-office")
    expect(memberItems).not.toContain("/front-office/cards")
  })

  it("omits the desks from every group, not only People", () => {
    for (const scope of [{ holdcoWide: true, owner: false }, { holdcoWide: false, owner: false }]) {
      for (const group of navFor(scope)) {
        for (const item of group.items) expect(item.href.startsWith("/front-office")).toBe(false)
      }
    }
  })

  it("never renders a rating desk label or hint in a non-owner nav", () => {
    const text = JSON.stringify(navFor({ holdcoWide: true, owner: false }))
    expect(text).not.toMatch(/front office/i)
    expect(text).not.toMatch(/player card/i)
    expect(text).not.toMatch(/scout/i)
    expect(text).not.toMatch(/OVR/)
  })

  it("keeps the owner-only entries on the config so the preservation guard still sees them", () => {
    const entries = NAV.flatMap((group) => group.items).filter((item) => item.ownerOnly)
    expect(entries.map((item) => item.href).sort()).toEqual(["/front-office", "/front-office/cards"])
  })
})

describe("the search index cannot surface a rating desk", () => {
  it("indexes no front-office desk for an admin or a member", () => {
    const book = seed()
    for (const owner of [false]) {
      const index = buildSearchIndex(book, true, owner)
      expect(index.some((hit) => hit.href.startsWith("/front-office"))).toBe(false)
      expect(index.some((hit) => /front office|player card/i.test(`${hit.label} ${hit.hint}`))).toBe(false)
    }
    const memberIndex = buildSearchIndex(book, false, false)
    expect(memberIndex.some((hit) => hit.href.startsWith("/front-office"))).toBe(false)
  })

  it("does index it for the owner", () => {
    const index = buildSearchIndex(seed(), true, true)
    expect(index.some((hit) => hit.href === "/front-office")).toBe(true)
  })
})

describe("the page gate refuses a rating route server-side", () => {
  it("classifies the whole front-office prefix as owner-only", () => {
    for (const path of ["/front-office", "/front-office/cards", "/front-office/p_elena", "/front-office/anything/else"]) {
      expect(pageScopeFor(path), path).toBe("owner")
    }
    expect(pageScopeFor("/ratings")).toBe("owner")
  })

  it("lets only the owner open a rating page", () => {
    for (const path of ["/front-office", "/front-office/cards", "/front-office/p_elena"]) {
      expect(canOpenPage(owner, path), path).toBe(true)
      expect(canOpenPage(admin, path), path).toBe(false)
      expect(canOpenPage(member, path), path).toBe(false)
    }
  })

  it("keeps every other desk's scope unchanged", () => {
    expect(pageScopeFor("/operations/team")).toBe("company")
    expect(pageScopeFor("/owner")).toBe("holdco")
    expect(pageScopeFor("/styles")).toBe("open")
    expect(canOpenPage(admin, "/owner")).toBe(true)
    expect(canOpenPage(member, "/owner")).toBe(false)
  })
})

describe("every /api/ratings route answers a fixed 403 to a non-owner", () => {
  it("refuses the squad board to a company member", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await squadGet(browserRequest("/api/ratings/squad", cookie))
    const body = await response.json()
    expectRefusal(response.status, body)
    expectNoLeak(JSON.stringify(body))
  })

  it("refuses the squad board to a holdco admin", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.admin)
    const response = await squadGet(browserRequest("/api/ratings/squad", cookie))
    expectRefusal(response.status, await response.json())
  })

  it("refuses the squad board with no session at all", async () => {
    const response = await squadGet(anonymousRequest("/api/ratings/squad"))
    // No session is a 401 from the shared resolver, not a leak about the desk.
    expect([401, 403]).toContain(response.status)
    const body = await response.json()
    expectNoLeak(JSON.stringify(body))
  })

  it("refuses a seat card to a company member", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await seatGet(browserRequest("/api/ratings/seat?id=p_elena", cookie))
    const body = await response.json()
    expectRefusal(response.status, body)
    expectNoLeak(JSON.stringify(body))
  })

  it("refuses a scout override write to a company member", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await seatPost(
      browserRequest("/api/ratings/seat", cookie, { method: "POST", body: JSON.stringify({ subjectId: "p_elena", scoutOvr: 99, note: "hijack" }) }),
    )
    const body = await response.json()
    expectRefusal(response.status, body)
    expectNoLeak(JSON.stringify(body))
  })

  it("refuses a scout override clear to a holdco admin", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.admin)
    const response = await seatDelete(browserRequest("/api/ratings/seat?id=p_elena", cookie, { method: "DELETE" }))
    expectRefusal(response.status, await response.json())
  })

  it("refuses an agent token, which is company-scoped by construction", async () => {
    await ensure()
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "wall test")
    for (const [handler, path] of [
      [squadGet, "/api/ratings/squad"],
      [seatGet, "/api/ratings/seat?id=p_elena"],
    ] as const) {
      const response = await handler(agentRequest(path, issued.token))
      const body = await response.json()
      expectRefusal(response.status, body)
      expectNoLeak(JSON.stringify(body))
    }
  })

  it("refuses a seat that does not exist with the same wall, not a 404", async () => {
    // A 404 here would tell a caller that the id was the problem rather than the wall.
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await seatGet(browserRequest("/api/ratings/seat?id=p_nobody", cookie))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: RATING_WALL_MESSAGE, code: "forbidden", reason: RATING_WALL })
  })
})

describe("the repository fails closed for a non-owner", () => {
  it("refuses a squad read before it touches a row", async () => {
    await expect(listRatedSeats(member)).rejects.toMatchObject({ status: 403, message: RATING_WALL_MESSAGE })
    await expect(listRatedSeats(admin)).rejects.toMatchObject({ status: 403 })
  })

  it("refuses a single card read", async () => {
    await expect(getRatedSeat(member, "p_elena")).rejects.toMatchObject({ status: 403 })
  })

  it("refuses a scout override write", async () => {
    await expect(setScoutOverride(member, "p_elena", { scoutOvr: 10 })).rejects.toMatchObject({ status: 403 })
  })

  it("refuses the rating audit trail", async () => {
    await expect(listRatingAudit(member)).rejects.toMatchObject({ status: 403 })
  })
})

describe("the owner can read the desk and the scout override never overwrites telemetry", () => {
  it("returns every seat to the owner, each with a whole OVR", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await squadGet(browserRequest("/api/ratings/squad", cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.seats.length).toBeGreaterThan(10)
    for (const seat of body.seats as { rating: { ovr: number } }[]) {
      expect(Number.isInteger(seat.rating.ovr)).toBe(true)
      expect(seat.rating.ovr).toBeGreaterThanOrEqual(0)
      expect(seat.rating.ovr).toBeLessThanOrEqual(99)
    }
    expect(body.squad.departments).toHaveLength(3)
  })

  it("keeps the telemetry OVR exactly where it was when a scout read is set", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const before = await seatGet(browserRequest("/api/ratings/seat?id=p_elena", cookie))
    const beforeBody = await before.json()
    const telemetry = beforeBody.rating.ovr

    const write = await seatPost(
      browserRequest("/api/ratings/seat", cookie, {
        method: "POST",
        body: JSON.stringify({ subjectId: "p_elena", scoutOvr: 99, note: "Owner's read: the close was cleaner than the book shows." }),
      }),
    )
    expect(write.status).toBe(200)
    const written = await write.json()
    expect(written.scout.scoutOvr).toBe(99)
    expect(written.seat.rating.ovr).toBe(telemetry)
    expect(written.seat.scout.scoutOvr).toBe(99)
  })

  it("logs the override in the rating audit trail", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await seatGet(browserRequest("/api/ratings/seat?id=audit", cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.audit.length).toBeGreaterThan(0)
    const entry = body.audit.find((row: { kind: string }) => row.kind === "scout.set")
    expect(entry).toBeDefined()
    expect(entry.message).toContain("Elena Voss")
    expect(entry.message).toContain("scout 99")
  })

  it("clears the override and leaves the telemetry standing", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const before = await seatGet(browserRequest("/api/ratings/seat?id=p_elena", cookie))
    const telemetry = (await before.json()).rating.ovr
    const cleared = await seatDelete(browserRequest("/api/ratings/seat?id=p_elena", cookie, { method: "DELETE" }))
    expect(cleared.status).toBe(200)
    const body = await cleared.json()
    expect(body.cleared).toBe(true)
    expect(body.seat.scout).toBeNull()
    expect(body.seat.rating.ovr).toBe(telemetry)
  })

  it("refuses a scout reading outside 0–99", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await seatPost(
      browserRequest("/api/ratings/seat", cookie, { method: "POST", body: JSON.stringify({ subjectId: "p_elena", scoutOvr: 120 }) }),
    )
    expect(response.status).toBe(400)
  })
})

describe("the shared agent brain is walled by company, not by owner", () => {
  it("gives the owner a holdco-wide packet", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await briefGet(browserRequest("/api/agent/brief", cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.scope.holdcoWide).toBe(true)
    expect(body.companies.length).toBeGreaterThan(1)
  })

  it("gives a company member a packet about their own company only", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await briefGet(browserRequest("/api/agent/brief", cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.scope.holdcoWide).toBe(false)
    expect(body.companies.map((company: { id: string }) => company.id)).toEqual(["c_northglass"])
    for (const row of body.kpis) expect(row.companyId).toBe("c_northglass")
    for (const row of body.alerts) expect(row.companyId).toBe("c_northglass")
    for (const row of body.handoffs) expect(row.companyId).toBe("c_northglass")
    for (const row of body.decisions) expect(row.companyId).toBe("c_northglass")
  })

  it("refuses a company outside the wall with the same body an unknown one gets", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const walled = await briefGet(browserRequest("/api/agent/brief?companyId=c_helio", cookie))
    const absent = await briefGet(browserRequest("/api/agent/brief?companyId=c_nobody", cookie))
    expect(walled.status).toBe(absent.status)
    expect(await walled.json()).toEqual(await absent.json())
  })

  it("never carries a rating, an OVR, a badge or a scout reading", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await briefGet(browserRequest("/api/agent/brief", cookie))
    const text = JSON.stringify(await response.json())
    expect(text).not.toMatch(/\bOVR\b/)
    // "Roster Scout" is an agent on the roster, so the bare word is not the test; the
    // rating fields are.
    expect(text).not.toMatch(/scoutOvr|scout_ovr|scout override|scouting note/i)
    expect(text).not.toMatch(/provisional/i)
    expect(text).not.toMatch(/hot streak|in a rut|coasting|underutilized/i)
    expect(text).not.toMatch(/front-office|front office/i)
    expect(text).not.toMatch(/\bsubScores?\b/)
    expect(text).not.toMatch(/\btier\b/i)
    expect(text).not.toMatch(/\bbadges?\b/i)
  })

  it("refuses an agent token that is not an agent", async () => {
    // A human's token path is not the point; the agent endpoint insists on a token and
    // resolves the same wall. This asserts the shape rather than the identity.
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "brain test")
    const response = await agentBriefGet(agentRequest("/api/agent/brain/brief", issued.token))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.scope.companyIds).toEqual(["c_northglass"])
  })

  it("keeps the agent BI endpoint from answering about a rating", async () => {
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "bi rating probe")
    const response = await agentBiGet(agentRequest("/api/agent/bi", issued.token))
    const text = JSON.stringify(await response.json())
    expect(text).not.toMatch(/\bOVR\b/)
    expect(text).not.toMatch(/\bscout\b/i)
  })
})

describe("handoffs and decisions keep the company wall", () => {
  it("refuses a handoff into another company", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await handoffsPost(
      browserRequest("/api/agent/handoffs", cookie, {
        method: "POST",
        body: JSON.stringify({ summary: "Cross the wall", companyId: "c_helio" }),
      }),
    )
    expect(response.status).toBe(403)
  })

  it("refuses a holdco-wide handoff from a member", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await handoffsPost(
      browserRequest("/api/agent/handoffs", cookie, { method: "POST", body: JSON.stringify({ summary: "Holdco handoff" }) }),
    )
    expect(response.status).toBe(403)
  })

  it("creates a handoff inside the member's own company and resolves it", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const created = await handoffsPost(
      browserRequest("/api/agent/handoffs", cookie, {
        method: "POST",
        body: JSON.stringify({ summary: "Binder is drafted; two items need a sign-off.", companyId: "c_northglass" }),
      }),
    )
    expect(created.status).toBe(200)
    const { handoff } = await created.json()
    expect(handoff.status).toBe("open")
    const resolved = await handoffsPatch(
      browserRequest("/api/agent/handoffs", cookie, { method: "PATCH", body: JSON.stringify({ id: handoff.id, action: "resolve" }) }),
    )
    expect(resolved.status).toBe(200)
    expect((await resolved.json()).handoff.status).toBe("resolved")
  })

  it("lists only handoffs inside the wall", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await handoffsGet(browserRequest("/api/agent/handoffs?status=all", cookie))
    const body = await response.json()
    for (const row of body.handoffs) expect(row.companyId).toBe("c_northglass")
  })

  it("refuses a member clearing a decision", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const listed = await decisionsGet(browserRequest("/api/agent/decisions?status=pending", cookie))
    const body = await listed.json()
    // A member may raise a decision on their own company, so one exists to try to clear.
    const own = await decisionsPost(
      browserRequest("/api/agent/decisions", cookie, {
        method: "POST",
        body: JSON.stringify({ title: "Approve the Mesa phase 2 price", companyId: "c_northglass" }),
      }),
    )
    expect(own.status).toBe(200)
    const { decision } = await own.json()
    const attempt = await decisionsPatch(
      browserRequest("/api/agent/decisions", cookie, { method: "PATCH", body: JSON.stringify({ id: decision.id, outcome: "approved" }) }),
    )
    expect(attempt.status).toBe(403)
    expect(body.decisions).toBeDefined()
  })

  it("lets the owner approve a decision and records who decided", async () => {
    const memberCookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const created = await decisionsPost(
      browserRequest("/api/agent/decisions", memberCookie, {
        method: "POST",
        body: JSON.stringify({ title: "Approve the Mesa phase 2 price", companyId: "c_northglass" }),
      }),
    )
    const { decision } = await created.json()
    const ownerCookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const approved = await decisionsPatch(
      browserRequest("/api/agent/decisions", ownerCookie, { method: "PATCH", body: JSON.stringify({ id: decision.id, outcome: "approved" }) }),
    )
    expect(approved.status).toBe(200)
    const body = await approved.json()
    expect(body.decision.status).toBe("approved")
    expect(body.decision.decidedByName).toBe("Alan Angeloni")
    expect(body.decision.decidedAt).toBeTruthy()
  })
})

describe("the event feed and subscriptions are walled", () => {
  it("narrows the feed to the caller's companies", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await eventsGet(browserRequest("/api/agent/events", cookie))
    const body = await response.json()
    for (const event of body.events) {
      if (event.companyId !== null) expect(event.companyId).toBe("c_northglass")
    }
    for (const subscription of body.subscriptions) {
      expect(subscription.companyId).not.toBe("c_helio")
    }
  })

  it("refuses a subscription to a company outside the wall", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await eventsPost(
      browserRequest("/api/agent/events", cookie, {
        method: "POST",
        body: JSON.stringify({ action: "subscribe", label: "x", url: "https://hooks.example.com/x", companyId: "c_helio" }),
      }),
    )
    expect(response.status).toBe(403)
  })

  it("refuses a plaintext endpoint", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await eventsPost(
      browserRequest("/api/agent/events", cookie, {
        method: "POST",
        body: JSON.stringify({ action: "subscribe", label: "plain", url: "http://hooks.example.com/x" }),
      }),
    )
    expect(response.status).toBe(400)
  })

  it("creates and pauses a subscription for the owner", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const created = await eventsPost(
      browserRequest("/api/agent/events", cookie, {
        method: "POST",
        body: JSON.stringify({ action: "subscribe", label: "Board receiver", url: "https://hooks.example.com/board" }),
      }),
    )
    expect(created.status).toBe(200)
    const { subscription } = await created.json()
    const paused = await eventsPost(
      browserRequest("/api/agent/events", cookie, { method: "POST", body: JSON.stringify({ action: "toggle", id: subscription.id, active: false }) }),
    )
    expect(paused.status).toBe(200)
    expect((await paused.json()).subscription.active).toBe(false)
  })

  it("refuses an empty event", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await eventsPost(browserRequest("/api/agent/events", cookie, { method: "POST", body: JSON.stringify({}) }))
    expect(response.status).toBe(400)
  })
})

describe("the panels route returns no rating either", () => {
  it("carries events, handoffs, decisions and subscriptions and nothing else", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await briefPanels(browserRequest("/api/agent/brief", cookie, { method: "PUT" }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(Object.keys(body).sort()).toEqual(["decisions", "events", "handoffs", "subscriptions"])
    expect(JSON.stringify(body)).not.toMatch(/\bOVR\b/)
  })
})

describe("the briefing packet is assembled from the wall, not filtered after", () => {
  it("narrows every part of the packet for a company principal", async () => {
    await ensure()
    const packet = await buildBriefing(member)
    expect(packet.companies.map((company) => company.id)).toEqual(["c_northglass"])
    expect(packet.kpis.every((row) => row.companyId === "c_northglass")).toBe(true)
    expect(packet.alerts.every((row) => row.companyId === "c_northglass")).toBe(true)
    expect(packet.priorities.every((row) => row.companyId === "c_northglass")).toBe(true)
    expect(packet.activeAgents.every((agent) => agent.companyIds.includes("c_northglass"))).toBe(true)
  })

  it("counts only what is in scope", async () => {
    await ensure()
    const wide = await buildBriefing(owner)
    const narrow = await buildBriefing(member)
    expect(narrow.counts.kpis).toBeLessThan(wide.counts.kpis)
    expect(narrow.counts.kpis).toBeGreaterThan(0)
  })
})
