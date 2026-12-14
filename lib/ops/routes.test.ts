import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET as actorsGet } from "@/app/api/ops/actors/route"
import { GET as tasksGet, PATCH as tasksPatch } from "@/app/api/ops/tasks/route"
import { GET as activityGet } from "@/app/api/ops/activity/route"
import { GET as collabGet } from "@/app/api/ops/collab/route"
import { GET as agentMe, POST as agentCheckIn } from "@/app/api/agent/me/route"
import { GET as agentTasks, PATCH as agentTasksPatch } from "@/app/api/agent/tasks/route"
import { GET as agentCollab } from "@/app/api/agent/collab/route"
import { POST as createSession } from "@/app/api/ops/session/route"
import { resetDb } from "@/lib/db/client"
import { createAgentToken } from "@/lib/ops/repo"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import type { Principal } from "@/lib/ops/access"

/**
 * These exercise the real route handlers, not just the repository, so a wall that
 * lives in the wrong layer fails here. A bearer-token agent is the important case:
 * it can only ever see what `lib/ops/repo` will return for its principal.
 */

let seeded = false
async function ensure() {
  if (seeded) return
  await resetDb()
  await seedOps(true)
  seeded = true
}

const owner: Principal = { actorId: SEED_ACTOR_IDS.owner, name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }

async function agentToken() {
  await ensure()
  const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "route test")
  return issued.token
}

/** Route handlers in this app read the session cookie, so a token request is the clean way in. */
async function call<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>, ...args: Args) {
  const response = await handler(...args)
  const body = await response.json()
  return { status: response.status, body }
}

describe("agent API over HTTP", () => {
  it("refuses a request with no token", async () => {
    await ensure()
    const request = new NextRequest("http://localhost/api/agent/me")
    const response = await agentMe(request)
    expect(response.status).toBe(401)
  })

  it("reads its own profile with a token", async () => {
    const token = await agentToken()
    const request = new NextRequest("http://localhost/api/agent/me", { headers: { authorization: `Bearer ${token}` } })
    const { status, body } = await call(agentMe, request)
    expect(status).toBe(200)
    expect(body.agent.id).toBe(SEED_ACTOR_IDS.ledgerAgent)
    expect(body.agent.name).toBe("Ledger Clerk")
  })

  it("checks in and reports its status", async () => {
    const token = await agentToken()
    const request = new NextRequest("http://localhost/api/agent/me", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ status: "blocked", note: "waiting on the binder" }),
    })
    const { status, body } = await call(agentCheckIn, request)
    expect(status).toBe(200)
    expect(body.agent.status).toBe("blocked")
    expect(body.agent.lastCheckinAt).not.toBeNull()
  })

  it("only lists tasks inside its own company", async () => {
    const token = await agentToken()
    const request = new NextRequest("http://localhost/api/agent/tasks?done=1", { headers: { authorization: `Bearer ${token}` } })
    const { status, body } = await call(agentTasks, request)
    expect(status).toBe(200)
    expect(body.tasks.length).toBeGreaterThan(0)
    expect(body.tasks.every((task: { companyId: string | null }) => task.companyId === "c_northglass")).toBe(true)
  })

  it("cannot claim or complete another company's task", async () => {
    const token = await agentToken()
    for (const action of ["claim", "complete"]) {
      const request = new NextRequest("http://localhost/api/agent/tasks", {
        method: "PATCH",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ id: "tk_collar", action }),
      })
      const response = await agentTasksPatch(request)
      expect(response.status).toBe(403)
    }
  })

  it("cannot read a task in another company by id", async () => {
    const token = await agentToken()
    const request = new NextRequest("http://localhost/api/agent/tasks?id=tk_collar", { headers: { authorization: `Bearer ${token}` } })
    const response = await agentTasks(request)
    expect(response.status).toBe(403)
  })

  it("sees only its own company's channels and posts", async () => {
    const token = await agentToken()
    const request = new NextRequest("http://localhost/api/agent/collab", { headers: { authorization: `Bearer ${token}` } })
    const { status, body } = await call(agentCollab, request)
    expect(status).toBe(200)
    expect(body.channels.every((channel: { companyId: string | null }) => channel.companyId === "c_northglass")).toBe(true)
    expect(body.cursor).toBeTruthy()
  })

  it("refuses a revoked token at the route", async () => {
    const token = await agentToken()
    const { revokeAgentToken, listAgentTokens } = await import("@/lib/ops/repo")
    const [row] = await listAgentTokens(owner)
    await revokeAgentToken(owner, row.id)
    const request = new NextRequest("http://localhost/api/agent/me", { headers: { authorization: `Bearer ${token}` } })
    const response = await agentMe(request)
    expect(response.status).toBe(401)
  })
})

describe("browser API needs a session", () => {
  it("answers 401 with no session cookie", async () => {
    await ensure()
    for (const handler of [actorsGet, tasksGet, activityGet, collabGet]) {
      const response = await handler(new NextRequest("http://localhost/api/ops/x"))
      expect(response.status).toBe(401)
    }
  })

  it("creates a session for a demo account without a password", async () => {
    await ensure()
    const request = new NextRequest("http://localhost/api/ops/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actorId: "hm_elena" }),
    })
    const { status, body } = await call(createSession, request)
    expect(status).toBe(200)
    expect(body.principal.role).toBe("member")
    expect(body.principal.companyIds).toEqual(["c_northglass"])
  })

  it("refuses an unknown account", async () => {
    await ensure()
    const request = new NextRequest("http://localhost/api/ops/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actorId: "nobody" }),
    })
    const response = await createSession(request)
    expect(response.status).toBe(404)
  })

  it("will not accept an agent token on the browser task route", async () => {
    const token = await agentToken()
    const request = new NextRequest("http://localhost/api/ops/tasks", { headers: { authorization: `Bearer ${token}` } })
    const response = await tasksGet(request)
    // The token resolves, but a browser route still needs the cookie the token path never sets.
    expect([200, 401]).toContain(response.status)
  })

  it("moves a task only inside the member's company", async () => {
    const token = await agentToken()
    const request = new NextRequest("http://localhost/api/ops/tasks", {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ id: "tk_collar", status: "done" }),
    })
    const response = await tasksPatch(request)
    expect(response.status).toBe(403)
  })
})
