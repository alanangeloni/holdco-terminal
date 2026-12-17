import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET as editGet, POST as editPost } from "@/app/api/ops/edit/route"
import { resetDb } from "@/lib/db/client"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import { startSession } from "@/lib/db/session"
import { SESSION_COOKIE } from "@/lib/db/session"
import { createAgentToken } from "@/lib/ops/repo"
import type { Principal } from "@/lib/ops/access"

/**
 * The edit route, end to end.
 *
 * These go through the real handler, so a wall that lives in the wrong layer — or
 * a validation that only runs in the browser — fails here. A member of one company
 * editing another company's record must get a 403 and no write; a computed column
 * must be refused even when the caller names it.
 */

let seeded = false
async function ensure() {
  if (seeded) return
  await resetDb()
  await seedOps(true)
  seeded = true
}

const owner: Principal = { actorId: SEED_ACTOR_IDS.owner, name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }

/** A signed-in browser session, which is how a member reaches the route. */
async function sessionFor(actorId: string) {
  await ensure()
  const session = await startSession(actorId)
  return session.id
}

function post(body: unknown, cookie?: string, bearer?: string) {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (cookie) headers.cookie = `${SESSION_COOKIE}=${cookie}`
  if (bearer) headers.authorization = `Bearer ${bearer}`
  return new NextRequest("http://localhost/api/ops/edit", { method: "POST", headers, body: JSON.stringify(body) })
}

async function call(request: NextRequest) {
  const response = await editPost(request)
  const body = await response.json()
  return { status: response.status, body }
}

describe("the edit route needs a session", () => {
  it("answers 401 with no cookie and no token", async () => {
    await ensure()
    const response = await editPost(post({ collection: "work", kind: "create", companyId: "c_northglass", values: { title: "x" } }))
    expect(response.status).toBe(401)
  })
})

describe("a member writes inside their own company", () => {
  it("creates a work item on their own company", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status, body } = await call(post({ collection: "work", kind: "create", companyId: "c_northglass", values: { title: "Call the bank", status: "doing" } }, cookie))
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.values.title).toBe("Call the bank")
    expect(body.values.status).toBe("doing")
  })

  it("updates one of their own rows", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status, body } = await call(post({ collection: "kpis", kind: "update", id: "kp_1", companyId: "c_northglass", values: { actual: 42 } }, cookie))
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.values.actual).toBe(42)
  })

  it("archives rather than deletes, and says so", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status, body } = await call(post({ collection: "work", kind: "archive", id: "wk_1", companyId: "c_northglass" }, cookie))
    expect(status).toBe(200)
    expect(body.kind).toBe("archive")
  })
})

describe("the wall refuses the rest", () => {
  it("refuses a member writing in another company", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status, body } = await call(post({ collection: "work", kind: "create", companyId: "c_helio", values: { title: "Not mine" } }, cookie))
    expect(status).toBe(403)
    expect(body.error).toMatch(/outside your access/i)
  })

  it("refuses a member updating another company's record even with the right id", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status } = await call(post({ collection: "work", kind: "update", id: "wk_other", companyId: "c_helio", values: { title: "Mine now" } }, cookie))
    expect(status).toBe(403)
  })

  it("refuses a member the company profile", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status } = await call(post({ collection: "companies", kind: "update", id: "c_northglass", companyId: "c_northglass", values: { name: "Renamed" } }, cookie))
    expect(status).toBe(403)
  })

  it("refuses a member a scenario", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status } = await call(post({ collection: "scenarios", kind: "create", values: { name: "Mine", horizon: 6 } }, cookie))
    expect(status).toBe(403)
  })

  it("refuses an agent token writing another company", async () => {
    await ensure()
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "edit wall")
    const { status } = await call(post({ collection: "work", kind: "create", companyId: "c_vesper", values: { title: "Out of scope" } }, undefined, issued.token))
    expect(status).toBe(403)
  })

  it("lets an owner write in any company", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.owner)
    const { status, body } = await call(post({ collection: "work", kind: "create", companyId: "c_helio", values: { title: "Owner task" } }, cookie))
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
  })
})

describe("validation runs on the server, not just the form", () => {
  it("returns a field-level issue and does not claim success", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status, body } = await call(post({ collection: "work", kind: "create", companyId: "c_northglass", values: { title: "" } }, cookie))
    expect(status).toBe(200)
    expect(body.ok).toBe(false)
    expect(body.issues[0].field).toBe("title")
  })

  it("refuses a number outside its range", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { body } = await call(post({ collection: "allocations", kind: "create", companyId: "c_northglass", values: { personId: "p_1", percent: 400 } }, cookie))
    expect(body.ok).toBe(false)
    expect(body.issues[0].field).toBe("percent")
  })

  it("refuses a value for a computed column instead of silently dropping it", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const { status, body } = await call(post({ collection: "kpis", kind: "update", id: "kp_1", companyId: "c_northglass", values: { gap: 99 } }, cookie))
    expect(status).toBe(400)
    expect(body.error).toMatch(/computed/i)
  })
})

describe("what this session may write", () => {
  it("tells an owner they are holdco-wide", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.owner)
    const response = await editGet(new NextRequest("http://localhost/api/ops/edit", { headers: { cookie: `${SESSION_COOKIE}=${cookie}` } }))
    const body = await response.json()
    expect(body.holdcoWide).toBe(true)
    expect(body.companies).toBeNull()
    expect(body.writable.work.length).toBeGreaterThan(0)
  })

  it("tells a member their company and keeps the profile out of their writes", async () => {
    const cookie = await sessionFor(SEED_ACTOR_IDS.northglassLead)
    const response = await editGet(new NextRequest("http://localhost/api/ops/edit", { headers: { cookie: `${SESSION_COOKIE}=${cookie}` } }))
    const body = await response.json()
    expect(body.holdcoWide).toBe(false)
    expect(body.companies).toEqual(["c_northglass"])
    expect(body.writable.work).toBeDefined()
    // The profile is a holdco write, so it is not offered to a member at all.
    expect(body.writable.companies).toBeUndefined()
  })
})
