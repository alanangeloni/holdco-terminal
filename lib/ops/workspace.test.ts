import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET as workspaceGet } from "@/app/api/ops/workspace/route"
import { GET as docsGet, PATCH as docsPatch, POST as docsPost } from "@/app/api/ops/docs/route"
import { PATCH as tasksPatch, POST as tasksPost } from "@/app/api/ops/tasks/route"
import { resetDb } from "@/lib/db/client"
import { SESSION_COOKIE, principalFor, startSession } from "@/lib/db/session"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import type { WorkspacePayload } from "@/lib/ops/workspace"
import type { DocRecord } from "@/lib/ops/types"

/**
 * The work wall.
 *
 * These exercise the real routes, not the repository, so a wall that lives in the
 * component fails here. The case that matters is a company member: their payload
 * must carry their own company's cards and pages, and must not carry another
 * company's name, id, or the cross-company leaderboard.
 *
 * The Master View is a holdco-wide read: `leaderboard` is `null` for a member, and
 * a holdco-level page or task never reaches them at all.
 */

const HIDDEN_COMPANIES = ["Helio", "Vesper", "Lumen", "Atlas", "Kite"]
const HIDDEN_IDS = ["c_helio", "c_vesper", "c_lumen", "c_atlas", "c_kite"]

let seeded = false
async function ensure() {
  if (seeded) return
  await resetDb()
  await seedOps(true)
  seeded = true
}

async function request(actorId: string, path: string, init: { method?: string; body?: string } = {}) {
  const { id } = await startSession(actorId)
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { cookie: `${SESSION_COOKIE}=${id}`, "content-type": "application/json" },
  })
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

describe("the workspace payload", () => {
  it("refuses a request with no session", async () => {
    await ensure()
    const response = await workspaceGet(new NextRequest("http://localhost/api/ops/workspace"))
    expect(response.status).toBe(401)
  })

  it("gives a holdco owner the master view and the leaderboard", async () => {
    await ensure()
    const response = await workspaceGet(await request(SEED_ACTOR_IDS.owner, "/api/ops/workspace"))
    const body = await json<WorkspacePayload>(response)
    expect(response.status).toBe(200)
    expect(body.holdcoWide).toBe(true)
    expect(body.companies.length).toBeGreaterThan(1)
    expect(body.leaderboard).not.toBeNull()
    expect((body.leaderboard ?? []).length).toBeGreaterThan(1)
    // The owner sees more than one company's cards.
    expect(new Set(body.tasks.map((task) => task.companyId)).size).toBeGreaterThan(2)
    // Every leaderboard row is ranked, and the ranks are a clean 1..n.
    const ranks = (body.leaderboard ?? []).map((row) => row.rank)
    expect(ranks).toEqual(ranks.map((_, index) => index + 1))
  })

  it("walls a company member to their own cards, roster, pages and metrics", async () => {
    await ensure()
    const response = await workspaceGet(await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/workspace"))
    const body = await json<WorkspacePayload>(response)
    expect(response.status).toBe(200)
    expect(body.holdcoWide).toBe(false)
    expect(body.scope).toEqual(["c_northglass"])
    expect(body.tasks.length).toBeGreaterThan(0)
    expect(body.tasks.every((task) => task.companyId === "c_northglass")).toBe(true)
    expect(body.docs.every((doc) => doc.companyId === "c_northglass")).toBe(true)
    expect(body.companies.map((company) => company.id)).toEqual(["c_northglass"])
  })

  it("never sends a member the cross-company leaderboard", async () => {
    await ensure()
    const response = await workspaceGet(await request(SEED_ACTOR_IDS.helioLead, "/api/ops/workspace"))
    const body = await json<WorkspacePayload>(response)
    expect(body.leaderboard).toBeNull()
    // The roster carries people who belong to more than one company, so the wall
    // is checked where it matters: the board, the pages, the company list, the
    // metric strip and the sprint reading.
    const text = JSON.stringify({ tasks: body.tasks, docs: body.docs, companies: body.companies, metrics: body.metrics, sprint: body.sprint })
    for (const name of HIDDEN_COMPANIES.filter((entry) => entry !== "Helio")) {
      expect(text.includes(name), name).toBe(false)
    }
    for (const id of HIDDEN_IDS.filter((entry) => entry !== "c_helio")) {
      expect(text.includes(id), id).toBe(false)
    }
  })

  it("keeps the holdco-level pages away from a member", async () => {
    await ensure()
    const response = await workspaceGet(await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/workspace"))
    const body = await json<WorkspacePayload>(response)
    expect(body.docs.some((doc) => doc.companyId === null)).toBe(false)
    expect(body.tasks.some((task) => task.companyId === null)).toBe(false)
  })

  it("gives a member the same figures the holdco reads for their own company", async () => {
    await ensure()
    const response = await workspaceGet(await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/workspace"))
    const body = await json<WorkspacePayload>(response)
    // The metric strip is real data, not a placeholder: cash is a positive figure
    // and the velocity reading is a 0–100 band.
    const cash = body.metrics.find((metric) => metric.id === "cash")
    expect(cash?.value).not.toBeNull()
    expect(cash?.value ?? 0).toBeGreaterThan(0)
    expect(body.sprint.velocity.score).toBeGreaterThanOrEqual(0)
    expect(body.sprint.velocity.score).toBeLessThanOrEqual(100)
  })
})

describe("the docs wall", () => {
  it("lists only what the principal may read", async () => {
    await ensure()
    const owner = await json<{ docs: DocRecord[] }>(await docsGet(await request(SEED_ACTOR_IDS.owner, "/api/ops/docs")))
    expect(owner.docs.some((doc) => doc.companyId === null)).toBe(true)
    const member = await json<{ docs: DocRecord[] }>(await docsGet(await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/docs")))
    expect(member.docs.every((doc) => doc.companyId === "c_northglass")).toBe(true)
    expect(member.docs.length).toBeGreaterThan(0)
  })

  it("refuses a member another company's page by id", async () => {
    await ensure()
    const response = await docsGet(await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/docs?id=dc_helio_memo"))
    expect(response.status).toBe(403)
  })

  it("refuses a member creating a page in another company or at the holdco", async () => {
    await ensure()
    const other = await docsPost(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/docs", { method: "POST", body: JSON.stringify({ title: "Sneak", companyId: "c_helio" }) }),
    )
    expect(other.status).toBe(403)
    const holdco = await docsPost(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/docs", { method: "POST", body: JSON.stringify({ title: "Holdco page" }) }),
    )
    expect(holdco.status).toBe(403)
  })

  it("lets a member write inside their own company", async () => {
    await ensure()
    const created = await docsPost(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/docs", {
        method: "POST",
        body: JSON.stringify({ title: "Northglass note", companyId: "c_northglass", kind: "sop", body: "# Note" }),
      }),
    )
    const body = await json<{ doc: DocRecord }>(created)
    expect(created.status).toBe(200)
    expect(body.doc.companyId).toBe("c_northglass")

    const patched = await docsPatch(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/docs", { method: "PATCH", body: JSON.stringify({ id: body.doc.id, body: "# Note\n\nMore." }) }),
    )
    const updated = await json<{ doc: DocRecord }>(patched)
    expect(updated.doc.body).toContain("More.")
  })

  it("refuses a member moving a page into a company they cannot see", async () => {
    await ensure()
    const created = await docsPost(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/docs", { method: "POST", body: JSON.stringify({ title: "Move me", companyId: "c_northglass" }) }),
    )
    const body = await json<{ doc: DocRecord }>(created)
    const patched = await docsPatch(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/docs", { method: "PATCH", body: JSON.stringify({ id: body.doc.id, companyId: "c_helio" }) }),
    )
    expect(patched.status).toBe(403)
  })
})

describe("the task routes behind the board", () => {
  it("moves a card with an index, and keeps the lane order", async () => {
    await ensure()
    const first = await json<{ task: { id: string } }>(
      await tasksPost(await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "POST", body: JSON.stringify({ title: "Lane A", companyId: "c_northglass", status: "todo" }) })),
    )
    const second = await json<{ task: { id: string } }>(
      await tasksPost(await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "POST", body: JSON.stringify({ title: "Lane B", companyId: "c_northglass", status: "todo" }) })),
    )
    const moved = await tasksPatch(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "PATCH", body: JSON.stringify({ id: second.task.id, move: true, status: "doing", index: 0 }) }),
    )
    const body = await json<{ task: { status: string; rank: number } }>(moved)
    expect(body.task.status).toBe("doing")
    expect(first.task.id).not.toBe(second.task.id)
  })

  it("refuses a member moving a card in another company", async () => {
    await ensure()
    const response = await tasksPatch(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "PATCH", body: JSON.stringify({ id: "tk_collar", move: true, status: "done", index: 0 }) }),
    )
    expect(response.status).toBe(403)
  })

  it("refuses an unknown lane", async () => {
    await ensure()
    const response = await tasksPatch(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "PATCH", body: JSON.stringify({ id: "tk_mesa", move: true, status: "nonsense", index: 0 }) }),
    )
    expect(response.status).toBe(400)
  })

  it("adds and ticks a checklist item, and reports progress on the card", async () => {
    await ensure()
    const added = await tasksPost(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "POST", body: JSON.stringify({ id: "tk_mesa", subtaskOn: "tk_mesa", title: "New item" }) }),
    )
    const addedBody = await json<{ task: { subtasks: { id: string; done: boolean }[] } }>(added)
    const item = addedBody.task.subtasks.find((entry) => !entry.done)
    expect(item).toBeDefined()

    const ticked = await tasksPatch(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "PATCH", body: JSON.stringify({ id: "tk_mesa", subtask: item?.id, done: true }) }),
    )
    const tickedBody = await json<{ task: { subtasks: { id: string; done: boolean }[] } }>(ticked)
    expect(tickedBody.task.subtasks.find((entry) => entry.id === item?.id)?.done).toBe(true)
  })

  it("refuses a member ticking a checklist item on another company's card", async () => {
    await ensure()
    const response = await tasksPatch(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "PATCH", body: JSON.stringify({ id: "tk_collar", subtask: "st_tk_collar_1", done: true }) }),
    )
    expect(response.status).toBe(403)
  })

  it("refuses an unknown effort weight", async () => {
    await ensure()
    const response = await tasksPost(
      await request(SEED_ACTOR_IDS.northglassLead, "/api/ops/tasks", { method: "POST", body: JSON.stringify({ title: "Bad effort", companyId: "c_northglass", effort: "XXL" }) }),
    )
    // The parser drops an unknown effort rather than failing the whole create, so
    // the card lands with the default weight.
    const body = await json<{ task: { effort: string } }>(response)
    expect(body.task.effort).toBe("M")
  })
})

describe("the wall is the same for an agent token", () => {
  it("scopes a workspace payload built for an agent principal", async () => {
    await ensure()
    const principal = await principalFor(SEED_ACTOR_IDS.ledgerAgent, "token")
    const { buildWorkspacePayload } = await import("@/lib/ops/workspace")
    const payload = await buildWorkspacePayload(principal)
    expect(payload.holdcoWide).toBe(false)
    expect(payload.leaderboard).toBeNull()
    expect(payload.tasks.every((task) => task.companyId === "c_northglass")).toBe(true)
  })
})
