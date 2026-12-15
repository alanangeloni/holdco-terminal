import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET as agentBiGet, POST as agentBiPost } from "@/app/api/agent/bi/route"
import { GET as conversationsGet, DELETE as conversationsDelete } from "@/app/api/bi/conversations/route"
import { GET as pinsGet, POST as pinsPost, DELETE as pinsDelete } from "@/app/api/bi/pins/route"
import { POST as chatPost } from "@/app/api/bi/chat/route"
import { resetDb } from "@/lib/db/client"
import { createAgentToken } from "@/lib/ops/repo"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import { SESSION_COOKIE, startSession } from "@/lib/db/session"
import type { Principal } from "@/lib/ops/access"
import { COMPANY_WALL, COMPANY_WALL_MESSAGE } from "@/lib/bi/access"
import { isPaletteColor } from "@/lib/bi/palette"
import { listConversations } from "@/lib/bi/store"
import type { BiEvent, ChartSpec } from "@/lib/bi/types"

/**
 * The BI API over the real route handlers.
 *
 * The agent endpoint is the important case: a token for an agent walled to one
 * company must not be able to talk its way into another company, whatever it puts
 * in the question. The browser routes are checked for the session requirement and
 * for per-user history.
 */

const owner: Principal = { actorId: SEED_ACTOR_IDS.owner, name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }

let seeded = false
async function ensure() {
  if (seeded) return
  await resetDb()
  await seedOps(true)
  seeded = true
}

async function tokenFor(actorId: string) {
  await ensure()
  const issued = await createAgentToken(owner, actorId, "bi route test")
  return issued.token
}

type Init = { method?: string; body?: string; headers?: Record<string, string> }

function agentRequest(path: string, token: string, init: Init = {}) {
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
  })
}

async function sessionCookie(actorId: string) {
  await ensure()
  const { id } = await startSession(actorId)
  return `${SESSION_COOKIE}=${id}`
}

function browserRequest(path: string, cookie: string, init: Init = {}) {
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { cookie, "content-type": "application/json", ...(init.headers ?? {}) },
  })
}

/** Read the NDJSON answer stream into events. */
async function readEvents(response: Response): Promise<BiEvent[]> {
  const text = await response.text()
  return text
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as BiEvent)
}

describe("the agent BI endpoint needs a token", () => {
  it("answers 401 with no bearer header", async () => {
    await ensure()
    const response = await agentBiGet(new NextRequest("http://localhost/api/agent/bi"))
    expect(response.status).toBe(401)
  })

  it("answers 401 for an unknown token", async () => {
    await ensure()
    const response = await agentBiGet(agentRequest("/api/agent/bi", "hct_notarealtoken"))
    expect(response.status).toBe(401)
  })
})

describe("the agent BI catalogue", () => {
  it("lists the tools, metrics, and the scope the token carries", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const response = await agentBiGet(agentRequest("/api/agent/bi", token))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.agent).toBe("Ledger Clerk")
    expect(body.scope.companyIds).toEqual(["c_northglass"])
    expect(body.scope.holdcoWide).toBe(false)
    expect(body.tools.map((tool: { name: string }) => tool.name)).toContain("metric_series")
    expect(body.metrics.map((metric: { id: string }) => metric.id)).toContain("revenue")
  })
})

describe("an agent asking about another company is refused with a 403", () => {
  it("answers the fixed refusal body and nothing else", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const response = await agentBiPost(
      agentRequest("/api/agent/bi", token, {
        method: "POST",
        body: JSON.stringify({ question: "Plot revenue for Helio Freight" }),
      }),
    )
    expect(response.status).toBe(403)
    const body = await response.json()
    // Exactly three fields: the fixed sentence, the code, and the reason.
    expect(body).toEqual({ error: COMPANY_WALL_MESSAGE, code: "forbidden", reason: COMPANY_WALL })
    expect(JSON.stringify(body)).not.toContain("c_helio")
    expect(JSON.stringify(body)).not.toMatch(/\$[0-9]/)
  })

  it("refuses a lookup of another company's cash the same way", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const response = await agentBiPost(
      agentRequest("/api/agent/bi", token, {
        method: "POST",
        body: JSON.stringify({ question: "What is cash for Kite & Co" }),
      }),
    )
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: COMPANY_WALL_MESSAGE, code: "forbidden", reason: COMPANY_WALL })
  })

  it("cannot tell a walled company from one that is not on the book", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const ask = async (question: string) => {
      const response = await agentBiPost(
        agentRequest("/api/agent/bi", token, { method: "POST", body: JSON.stringify({ question }) }),
      )
      return { status: response.status, body: await response.json() }
    }
    const walled = await ask("Plot revenue for Helio Freight")
    const absent = await ask("Plot revenue for Fictional Holdings")
    expect(walled).toEqual(absent)
    expect(walled.status).toBe(403)
  })

  it("records nothing when it refuses", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const before = await agentBiGet(agentRequest("/api/agent/bi", token))
    const beforeBody = await before.json()
    expect(beforeBody.scope.companyIds).toEqual(["c_northglass"])

    await agentBiPost(
      agentRequest("/api/agent/bi", token, { method: "POST", body: JSON.stringify({ question: "Plot revenue for Helio Freight" }) }),
    )
    // A refusal leaves no conversation behind to replay.
    const conversations = await listConversations({
      actorId: SEED_ACTOR_IDS.ledgerAgent,
      name: "x",
      kind: "agent",
      role: "member",
      companyIds: ["c_northglass"],
      via: "token",
    })
    expect(conversations.filter((conversation) => conversation.title.includes("Helio"))).toEqual([])
  })

  it("answers about its own company with a citation to the page", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const response = await agentBiPost(
      agentRequest("/api/agent/bi", token, {
        method: "POST",
        body: JSON.stringify({ question: "Plot revenue for Northglass Systems last 6 months" }),
      }),
    )
    const body = await response.json()
    expect(body.mode).toBe("fallback")
    expect(body.charts).toHaveLength(1)
    const chart = body.charts[0] as ChartSpec
    expect(chart.series.map((series) => series.companyId)).toEqual(["c_northglass"])
    expect(body.citations[0].href).toBe("/companies/c_northglass?tab=statements")
    expect(body.citations[0].companyName).toBe("Northglass Systems")
  })

  it("never names another company in a portfolio-wide answer", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const response = await agentBiPost(
      agentRequest("/api/agent/bi", token, { method: "POST", body: JSON.stringify({ question: "Plot revenue" }) }),
    )
    const body = await response.json()
    const text = JSON.stringify({ charts: body.charts, tables: body.tables, citations: body.citations, answer: body.answer })
    for (const name of ["Helio", "Vesper", "Lumen", "Atlas", "Kite"]) {
      expect(text).not.toContain(name)
    }
  })

  it("refuses an empty question", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const response = await agentBiPost(
      agentRequest("/api/agent/bi", token, { method: "POST", body: JSON.stringify({ question: "  " }) }),
    )
    expect(response.status).toBe(400)
  })
})

describe("the agent endpoint keeps a conversation per token", () => {
  it("returns the conversation id and replays its turns", async () => {
    const token = await tokenFor(SEED_ACTOR_IDS.ledgerAgent)
    const first = await agentBiPost(
      agentRequest("/api/agent/bi", token, { method: "POST", body: JSON.stringify({ question: "What are the alerts" }) }),
    )
    const firstBody = await first.json()
    expect(firstBody.conversationId).toBeTruthy()

    const second = await agentBiPost(
      agentRequest("/api/agent/bi", token, {
        method: "POST",
        body: JSON.stringify({ question: "Compare expenses YTD", conversationId: firstBody.conversationId }),
      }),
    )
    const secondBody = await second.json()
    expect(secondBody.conversationId).toBe(firstBody.conversationId)

    const read = await agentBiGet(
      agentRequest(`/api/agent/bi?conversation=${firstBody.conversationId}`, token),
    )
    const body = await read.json()
    expect(body.messages.length).toBeGreaterThanOrEqual(4)
    expect(body.messages[0].role).toBe("user")
  })
})

describe("the browser desk needs a session", () => {
  it("answers 401 with no cookie", async () => {
    await ensure()
    const response = await chatPost(
      new NextRequest("http://localhost/api/bi/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: "Plot revenue" }),
      }),
    )
    expect(response.status).toBe(401)
  })

  it("answers 400 for an empty question", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await chatPost(browserRequest("/api/bi/chat", cookie, { method: "POST", body: JSON.stringify({}) }))
    expect(response.status).toBe(400)
  })

  it("streams the mode, the answer, the chart and the citations", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await chatPost(
      browserRequest("/api/bi/chat", cookie, {
        method: "POST",
        body: JSON.stringify({ question: "Plot revenue for Northglass Systems, Helio Freight and Vesper & Rye" }),
      }),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("application/x-ndjson")
    const events = await readEvents(response)
    const types = events.map((event) => event.type)
    expect(types[0]).toBe("meta")
    expect(types).toContain("text")
    expect(types).toContain("chart")
    expect(types).toContain("citations")
    expect(types.at(-1)).toBe("done")

    const meta = events[0]
    expect(meta.type === "meta" && meta.mode).toBe("fallback")

    const chart = events.find((event) => event.type === "chart") as Extract<BiEvent, { type: "chart" }> | undefined
    expect(chart?.chart.series).toHaveLength(3)
    // Every series colour is categorical: neither blue, nor the red and green that
    // mean down and up elsewhere in the terminal.
    for (const series of chart?.chart.series ?? []) {
      expect(isPaletteColor(series.color), `${series.color} is not categorical`).toBe(true)
    }
  })
})

describe("a member's desk is walled in the browser too", () => {
  it("answers a 403 with the fixed refusal body", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await chatPost(
      browserRequest("/api/bi/chat", cookie, {
        method: "POST",
        body: JSON.stringify({ question: "Plot revenue for Helio Freight" }),
      }),
    )
    // The status carries the refusal, so nothing is streamed and no chart is drawn.
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: COMPANY_WALL_MESSAGE, code: "forbidden", reason: COMPANY_WALL })
  })

  it("plots only their own company for a scope-wide question", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await chatPost(
      browserRequest("/api/bi/chat", cookie, { method: "POST", body: JSON.stringify({ question: "Plot revenue" }) }),
    )
    const events = await readEvents(response)
    const chart = events.find((event) => event.type === "chart") as Extract<BiEvent, { type: "chart" }> | undefined
    expect(chart?.chart.series).toHaveLength(1)
    expect(chart?.chart.series[0].companyId).toBe("c_northglass")
  })
})

describe("conversation history is per user", () => {
  it("lists a conversation only for the account that owns it", async () => {
    const ownerCookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    await chatPost(
      browserRequest("/api/bi/chat", ownerCookie, { method: "POST", body: JSON.stringify({ question: "What are the alerts" }) }),
    )
    const ownerList = await conversationsGet(browserRequest("/api/bi/conversations", ownerCookie))
    const ownerBody = await ownerList.json()
    expect(ownerBody.conversations.length).toBeGreaterThan(0)
    const id = ownerBody.conversations[0].id

    // A different account cannot read it, and gets an empty thread rather than a 403.
    const memberCookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const stolen = await conversationsGet(browserRequest(`/api/bi/conversations?id=${id}`, memberCookie))
    const stolenBody = await stolen.json()
    expect(stolenBody.messages).toEqual([])

    const memberList = await conversationsGet(browserRequest("/api/bi/conversations", memberCookie))
    const memberBody = await memberList.json()
    expect(memberBody.conversations.some((conversation: { id: string }) => conversation.id === id)).toBe(false)
  })

  it("deletes only the caller's own conversation", async () => {
    const ownerCookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const list = await conversationsGet(browserRequest("/api/bi/conversations", ownerCookie))
    const id = (await list.json()).conversations[0].id

    const memberCookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const denied = await conversationsDelete(browserRequest(`/api/bi/conversations?id=${id}`, memberCookie, { method: "DELETE" }))
    expect(denied.status).toBe(404)

    const allowed = await conversationsDelete(browserRequest(`/api/bi/conversations?id=${id}`, ownerCookie, { method: "DELETE" }))
    expect(allowed.status).toBe(200)
  })

  it("answers 401 with no session", async () => {
    const response = await conversationsGet(new NextRequest("http://localhost/api/bi/conversations"))
    expect(response.status).toBe(401)
  })
})

describe("pinned charts", () => {
  const chart = {
    id: "chart_pin_test",
    title: "Revenue pin",
    kind: "line",
    unit: "currency",
    periods: ["2026-08", "2026-09"],
    series: [{ key: "a", name: "Northglass Systems", values: [100, 120] }],
    citations: [],
  }

  it("stores a validated chart for the caller", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const created = await pinsPost(
      browserRequest("/api/bi/pins", cookie, { method: "POST", body: JSON.stringify({ chart, title: "Pin test" }) }),
    )
    expect(created.status).toBe(200)
    const body = await created.json()
    expect(body.pin.chart.title).toBe("Revenue pin")

    const listed = await pinsGet(browserRequest("/api/bi/pins", cookie))
    const pins = (await listed.json()).pins as { id: string; chart: ChartSpec }[]
    expect(pins.some((pin) => pin.chart.id === "chart_pin_test")).toBe(true)

    await pinsDelete(browserRequest(`/api/bi/pins?id=${body.pin.id}`, cookie, { method: "DELETE" }))
  })

  it("refuses a chart it could not draw", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await pinsPost(
      browserRequest("/api/bi/pins", cookie, {
        method: "POST",
        body: JSON.stringify({ chart: { ...chart, periods: ["nope"], series: [{ key: "a", name: "x", values: [1, 2] }] } }),
      }),
    )
    expect(response.status).toBe(400)
  })

  it("keeps one account's pins out of another's board", async () => {
    const ownerCookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    await pinsPost(
      browserRequest("/api/bi/pins", ownerCookie, { method: "POST", body: JSON.stringify({ chart: { ...chart, id: "chart_private" } }) }),
    )
    const memberCookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const listed = await pinsGet(browserRequest("/api/bi/pins", memberCookie))
    const pins = (await listed.json()).pins as { chart: ChartSpec }[]
    expect(pins.some((pin) => pin.chart.id === "chart_private")).toBe(false)
  })

  it("answers 401 with no session", async () => {
    expect((await pinsGet(new NextRequest("http://localhost/api/bi/pins"))).status).toBe(401)
  })
})
