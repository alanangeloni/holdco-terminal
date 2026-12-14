import { beforeAll, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { getDb, resetDb } from "@/lib/db/client"
import { agentTokens } from "@/lib/db/schema"
import { principalFromToken } from "@/lib/db/session"
import type { Principal } from "@/lib/ops/access"
import {
  commentTask,
  createAgentToken,
  createChannel,
  createPost,
  createTask,
  getActor,
  getChannel,
  getTask,
  listActivity,
  listActors,
  listChannels,
  listPosts,
  listTasks,
  postToTask,
  revokeAgentToken,
  updateActor,
  updateTask,
} from "@/lib/ops/repo"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"

const owner: Principal = { actorId: SEED_ACTOR_IDS.owner, name: "Alan Angeloni", kind: "human", role: "owner", companyIds: [], via: "session" }
const northglass: Principal = { actorId: "hm_elena", name: "Elena Voss", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }
const helio: Principal = { actorId: "hm_priya", name: "Priya Raman", kind: "human", role: "member", companyIds: ["c_helio"], via: "session" }

const OTHER_TASK = "tk_collar" // Helio
const OWN_TASK = "tk_mesa" // Northglass
const HOLDCO_TASK = "tk_calendar"

async function expectForbidden(run: () => Promise<unknown>, message?: string) {
  await expect(run()).rejects.toMatchObject({ status: 403 })
  if (message) await expect(run()).rejects.toThrow(message)
}

beforeAll(async () => {
  await resetDb()
  await seedOps(true)
})

describe("agent tokens", () => {
  it("returns the plaintext once and stores only a hash", async () => {
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "Test token")
    expect(issued.token.startsWith("hct_")).toBe(true)
    const db = await getDb()
    const [row] = await db.select().from(agentTokens).where(eq(agentTokens.id, issued.id))
    expect(row.tokenHash).not.toContain(issued.token)
    expect(row.tokenHash).toHaveLength(64)
    expect(row.prefix.startsWith("hct_")).toBe(true)
  })

  it("resolves an agent principal with that agent's companies", async () => {
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "API")
    const principal = await principalFromToken(`Bearer ${issued.token}`)
    expect(principal.kind).toBe("agent")
    expect(principal.role).toBe("member")
    expect(principal.companyIds).toEqual(["c_northglass"])
    expect(principal.via).toBe("token")
  })

  it("rejects a revoked token and an unknown one", async () => {
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.trafficAgent, "Revocable")
    await revokeAgentToken(owner, issued.id)
    await expect(principalFromToken(`Bearer ${issued.token}`)).rejects.toMatchObject({ status: 401 })
    await expect(principalFromToken("Bearer hct_not_a_real_token")).rejects.toMatchObject({ status: 401 })
    await expect(principalFromToken(null)).rejects.toMatchObject({ status: 401 })
  })

  it("refuses to issue a token for a human", async () => {
    await expect(createAgentToken(owner, "hm_elena", "nope")).rejects.toMatchObject({ status: 400 })
  })
})

describe("tasks respect the wall", () => {
  it("shows a member only their own company's tasks", async () => {
    const rows = await listTasks(northglass, { includeDone: true })
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((task) => task.companyId === "c_northglass")).toBe(true)
    expect(rows.some((task) => task.companyId === null)).toBe(false)
  })

  it("shows the owner every company and the holdco tasks", async () => {
    const rows = await listTasks(owner, { includeDone: true })
    expect(new Set(rows.map((task) => task.companyId)).size).toBeGreaterThan(2)
    expect(rows.some((task) => task.companyId === null)).toBe(true)
  })

  it("refuses to read another company's task", async () => {
    await expectForbidden(() => getTask(northglass, OTHER_TASK))
    await expectForbidden(() => getTask(northglass, HOLDCO_TASK))
    const mine = await getTask(helio, OTHER_TASK)
    expect(mine.companyId).toBe("c_helio")
  })

  it("refuses to create or move work into another company", async () => {
    await expectForbidden(() => createTask(northglass, { title: "Sneak", companyId: "c_helio" }))
    await expectForbidden(() => createTask(northglass, { title: "Holdco-wide" }))
    await expectForbidden(() => updateTask(northglass, OTHER_TASK, { status: "done" }))
    await expectForbidden(() => updateTask(northglass, OTHER_TASK, { companyId: "c_northglass" }))
    await expectForbidden(() => commentTask(northglass, OTHER_TASK, "hello"))
  })

  it("lets an owner move any task", async () => {
    const moved = await updateTask(owner, OWN_TASK, { status: "blocked", blockedReason: "test" })
    expect(moved.status).toBe("blocked")
    const restored = await updateTask(owner, OWN_TASK, { status: "doing" })
    expect(restored.status).toBe("doing")
  })

  it("records completion through the same path the agent API uses", async () => {
    const created = await createTask(owner, { title: "Agent claimable", companyId: "c_northglass" })
    const claimed = await updateTask({ ...northglass, via: "token" }, created.id, { assigneeActorId: "ag_ledger", status: "doing" })
    expect(claimed.status).toBe("doing")
    const done = await updateTask({ ...northglass, via: "token" }, created.id, { status: "done" })
    expect(done.status).toBe("done")
    expect(done.completedAt).not.toBeNull()
  })
})

describe("channels and posts respect the wall", () => {
  it("hides holdco and other-company channels from a member", async () => {
    const channels = await listChannels(northglass)
    expect(channels.some((channel) => channel.companyId === null)).toBe(false)
    expect(channels.some((channel) => channel.companyId === "c_helio")).toBe(false)
    expect(channels.every((channel) => channel.companyId === "c_northglass")).toBe(true)
  })

  it("refuses to read or post into a channel outside the wall", async () => {
    await expectForbidden(() => getChannel(northglass, "holdco-floor"))
    await expectForbidden(() => getChannel(northglass, "helio"))
    await expectForbidden(() => createPost(northglass, { channelSlug: "holdco-floor", body: "leak" }))
    await expectForbidden(() => createPost(northglass, { channelSlug: "helio", body: "leak" }))
    await expectForbidden(() => createChannel(northglass, { name: "sneaky", companyId: "c_helio" }))
  })

  it("never returns another company's posts in a feed", async () => {
    const posts = await listPosts(northglass)
    const channels = new Set((await listChannels(northglass)).map((channel) => channel.id))
    expect(posts.every((post) => channels.has(post.channelId))).toBe(true)
  })

  it("lets a member post in their own channel and turn it into a task", async () => {
    const post = await createPost(northglass, { channelSlug: "northglass", body: "Handing the binder to @imani-brooks", kind: "handoff" })
    expect(post.channelId).toBe("ch_northglass")
    expect(post.mentions).toContain(SEED_ACTOR_IDS.admin)
    const task = await postToTask(northglass, post.id, { title: "Follow up on the binder" })
    expect(task.companyId).toBe("c_northglass")
    expect(task.sourcePostId).toBe(post.id)
  })
})

describe("roster and activity respect the wall", () => {
  it("hides people who are only on other companies", async () => {
    const seen = await listActors(northglass)
    expect(seen.every((actor) => actor.id === "hm_elena" || actor.companyIds.includes("c_northglass"))).toBe(true)
    expect(seen.some((actor) => actor.name === "Priya Raman")).toBe(false)
  })

  it("refuses to read or edit someone on another company", async () => {
    await expectForbidden(() => getActor(northglass, "hm_priya"))
    await expectForbidden(() => updateActor(northglass, "hm_priya", { jobTitle: "Hijacked" }))
    await expectForbidden(() => updateActor(northglass, "hm_marcus", { jobTitle: "Hijacked" }))
  })

  it("keeps holdco-level activity away from a member", async () => {
    const events = await listActivity(northglass, { limit: 200 })
    expect(events.every((event) => event.companyId === "c_northglass")).toBe(true)
    await expectForbidden(() => listActivity(northglass, { companyId: "c_helio" }))
  })
})
