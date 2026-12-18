import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET, POST } from "@/app/api/corporate/structure/route"
import { resetDb } from "@/lib/db/client"
import { SESSION_COOKIE, startSession } from "@/lib/db/session"
import { canOpenPage, pageScopeFor, type Principal } from "@/lib/ops/access"
import { ensureStructureSeed, loadStructure, readStructure } from "@/lib/corporate/repo"
import { apexId, narrowStructure, rollUp, seedStructure, subtreeIds } from "@/lib/hierarchy"
import { seed } from "@/lib/seed"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"

/**
 * The company wall over the ownership record.
 *
 * The structure is the one collection whose whole shape is confidential: a
 * subsidiary's manager must not learn that a sibling exists, what it is called,
 * what it earned, or which sub-holdco owns them both. So these cases are written
 * the way the ratings wall is written: check the payload field by field, not only
 * the status code.
 *
 * Three things are checked independently, because any one of them alone would be
 * a hole:
 *
 *  - the narrowing function returns one node and no edges for a member;
 *  - the route serialises nothing about any other entity, in any field;
 *  - a write is a `403` for a member and for an admin, with no detail.
 */

let seeded = false
async function ensure() {
  if (seeded) return
  await resetDb()
  await seedOps(true)
  await ensureStructureSeed()
  seeded = true
}

/**
 * Put the ownership record back to the seed.
 *
 * The write cases add an entity, and a later case that counts entities must not
 * see it. Resetting the structure's own tables is cheaper than a whole database
 * reset and keeps the roster session cookies valid.
 */
async function resetStructure() {
  const { getDb } = await import("@/lib/db/client")
  const { sql } = await import("drizzle-orm")
  const db = await getDb()
  for (const table of ["cs_edges", "cs_entities", "cs_audit"]) await db.execute(sql.raw(`delete from ${table}`))
  await ensureStructureSeed()
}

const owner: Principal = { actorId: SEED_ACTOR_IDS.owner, name: "Alan", kind: "human", role: "owner", companyIds: [], via: "session" }
const admin: Principal = { actorId: SEED_ACTOR_IDS.admin, name: "Imani", kind: "human", role: "admin", companyIds: [], via: "session" }
const member: Principal = { actorId: SEED_ACTOR_IDS.northglassLead, name: "Elena", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }

async function cookieFor(actorId: string) {
  await ensure()
  const { id } = await startSession(actorId)
  return `${SESSION_COOKIE}=${id}`
}

function request(path: string, cookie: string, init: { method?: string; body?: string } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { cookie, "content-type": "application/json" },
  })
}

/** Every name and ticker the member must never receive. */
const OTHER_NAMES = [
  "Northgate Industrial & Commerce Holdings",
  "Northgate Digital & Services Holdings",
  "Helio Freight",
  "Lumen Field Co",
  "Vesper & Rye",
  "Kite & Co",
  "Atlas Field Notes",
  "Northgate Media Ventures",
]
const OTHER_CODES = ["IND", "DIG", "HEL", "LUM", "VES", "KIT", "ATL", "NMV"]

function expectNoLeak(text: string) {
  for (const name of OTHER_NAMES) expect(text, name).not.toContain(name)
  for (const code of OTHER_CODES) expect(text, code).not.toContain(code)
  // A company id is as good as a name.
  expect(text).not.toMatch(/c_helio|c_vesper|c_lumen|c_atlas|c_kite/)
}

describe("narrowing the structure to a company member", () => {
  const book = seed()

  it("gives an owner the whole tree", () => {
    const narrowed = narrowStructure(seedStructure(), { holdcoWide: true, companyIds: [] })
    expect(narrowed.scope).toBe("holdco")
    expect(narrowed.entities).toHaveLength(seedStructure().entities.length)
    expect(narrowed.edges).toHaveLength(seedStructure().edges.length)
    expect(narrowed.narrowed).toBe(false)
  })

  it("gives a member exactly their own company and no edges", () => {
    const narrowed = narrowStructure(seedStructure(), { holdcoWide: false, companyIds: ["c_northglass"] })
    expect(narrowed.scope).toBe("company")
    expect(narrowed.entities.map((entity) => entity.companyId)).toEqual(["c_northglass"])
    // No edge at all: an edge names a parent, and the parent is outside the wall.
    expect(narrowed.edges).toEqual([])
    expect(narrowed.narrowed).toBe(true)
  })

  it("gives a member with no company nothing at all", () => {
    const narrowed = narrowStructure(seedStructure(), { holdcoWide: false, companyIds: [] })
    expect(narrowed.entities).toEqual([])
    expect(narrowed.edges).toEqual([])
    expect(narrowed.apexId).toBeNull()
  })

  it("computes a member's roll-up over one node, so no sibling figure exists", () => {
    const narrowed = narrowStructure(seedStructure(), { holdcoWide: false, companyIds: ["c_northglass"] })
    const rollup = rollUp({ entities: narrowed.entities, edges: narrowed.edges }, book, book.asOf, { effectiveKnown: false })
    expect(rollup.nodes).toHaveLength(1)
    // The one node has no descendants, so its consolidated figure is its own.
    expect(rollup.nodes[0].descendants).toBe(0)
    expect(rollup.nodes[0].consolidated.revenue).toBe(rollup.nodes[0].own.revenue)
    // A narrowed structure has no apex path, so effective ownership is reported as
    // unknown rather than as the 100% a root would otherwise carry.
    expect(rollup.nodes[0].effectiveKnown).toBe(false)
    expect(rollup.nodes[0].effectivePct).toBe(0)
  })
})

describe("the route answers a company member with one node", () => {
  it("serialises no sibling, parent, sub-holdco or other company's figure", async () => {
    const cookie = await cookieFor(SEED_ACTOR_IDS.northglassLead)
    const response = await GET(request("/api/corporate/structure", cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    const text = JSON.stringify(body)
    expectNoLeak(text)
    expect(body.scope).toBe("company")
    expect(body.entities.map((entity: { companyId: string }) => entity.companyId)).toEqual(["c_northglass"])
    expect(body.edges).toEqual([])
    expect(body.rollup.nodes).toHaveLength(1)
    // A member may not edit, and the payload says so rather than only the write refusing.
    expect(body.canEdit).toBe(false)
  })

  it("carries the same fixed wall for an admin, who may read but not write", async () => {
    const cookie = await cookieFor(SEED_ACTOR_IDS.admin)
    const response = await GET(request("/api/corporate/structure", cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.scope).toBe("holdco")
    expect(body.canEdit).toBe(false)
    // The admin reads the whole tree, because an admin is holdco-wide everywhere else.
    expect(body.entities.length).toBeGreaterThan(1)
  })

  it("gives the owner every entity, edge and node roll-up", async () => {
    const cookie = await cookieFor(SEED_ACTOR_IDS.owner)
    await resetStructure()
    const response = await GET(request("/api/corporate/structure", cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.scope).toBe("holdco")
    expect(body.canEdit).toBe(true)
    expect(body.entities).toHaveLength(10)
    expect(body.edges).toHaveLength(9)
    expect(body.rollup.nodes).toHaveLength(10)
    expect(body.rollup.totals.subHoldcos).toBe(2)
    expect(body.rollup.totals.operatingCompanies).toBe(6)
    expect(body.rollup.totals.nci).not.toBe(0)
  })

  it("refuses an anonymous request rather than answering with the tree", async () => {
    const response = await GET(new NextRequest("http://localhost/api/corporate/structure"))
    expect(response.status).toBe(401)
    expectNoLeak(JSON.stringify(await response.json()))
  })
})

describe("writes are owner-only", () => {
  const addBody = JSON.stringify({
    action: "add",
    name: "Northgate Consumer Holdings",
    code: "CON",
    entityType: "SUB_HOLDCO",
    jurisdiction: "Delaware LLC",
    parentId: "ent_apex",
    ownershipPct: 60,
    votingPct: 60,
  })

  it("refuses a company member with a plain 403 and no detail", async () => {
    const cookie = await cookieFor(SEED_ACTOR_IDS.northglassLead)
    const response = await POST(request("/api/corporate/structure", cookie, { method: "POST", body: addBody }))
    expect(response.status).toBe(403)
    const body = await response.json()
    expectNoLeak(JSON.stringify(body))
    expect(body.error).toBe("The ownership record is a holdco owner's write.")
  })

  it("refuses a holdco admin, because the ownership record is the owner's", async () => {
    const cookie = await cookieFor(SEED_ACTOR_IDS.admin)
    const response = await POST(request("/api/corporate/structure", cookie, { method: "POST", body: addBody }))
    expect(response.status).toBe(403)
  })

  it("refuses an edit and an archive for a member too", async () => {
    const cookie = await cookieFor(SEED_ACTOR_IDS.northglassLead)
    for (const body of [
      { action: "edit", id: "ent_northglass", ownershipPct: 100, votingPct: 100 },
      { action: "archive", id: "ent_northglass" },
      { action: "flows", id: "edg_dig_ngl", managementFeeAnnual: 1 },
    ]) {
      const response = await POST(request("/api/corporate/structure", cookie, { method: "POST", body: JSON.stringify(body) }))
      expect(response.status, JSON.stringify(body)).toBe(403)
    }
  })

  it("lets the owner add an entity, and refuses a cycle on a re-parent", async () => {
    const cookie = await cookieFor(SEED_ACTOR_IDS.owner)
    await resetStructure()
    const added = await POST(request("/api/corporate/structure", cookie, { method: "POST", body: addBody }))
    expect(added.status).toBe(200)
    const created = (await added.json()).entity
    expect(created.code).toBe("CON")

    // Move the Industrial sub under one of its own subsidiaries: a cycle.
    const cycle = await POST(
      request("/api/corporate/structure", cookie, {
        method: "POST",
        body: JSON.stringify({ action: "edit", id: "ent_ind", ownershipPct: 100, votingPct: 100, parentId: "ent_helio" }),
      }),
    )
    expect(cycle.status).toBe(400)
    expect((await cycle.json()).error).toMatch(/cycle/i)
  })

  it("refuses to archive a seeded entity, and archives a custom one", async () => {
    const cookie = await cookieFor(SEED_ACTOR_IDS.owner)
    await resetStructure()
    const seeded = await POST(
      request("/api/corporate/structure", cookie, { method: "POST", body: JSON.stringify({ action: "archive", id: "ent_helio" }) }),
    )
    expect(seeded.status).toBe(400)
    expect((await seeded.json()).error).toMatch(/seeded/i)

    // A custom entity can be archived, and its subtree goes with it.
    const created = await POST(
      request("/api/corporate/structure", cookie, {
        method: "POST",
        body: JSON.stringify({
          action: "add",
          name: "Northgate Consumer Holdings",
          code: "CON",
          entityType: "SUB_HOLDCO",
          jurisdiction: "Delaware LLC",
          parentId: "ent_apex",
          ownershipPct: 60,
          votingPct: 60,
        }),
      }),
    )
    const custom = (await created.json()).entity
    const archived = await POST(
      request("/api/corporate/structure", cookie, { method: "POST", body: JSON.stringify({ action: "archive", id: custom.id }) }),
    )
    expect(archived.status).toBe(200)
    expect((await archived.json()).archived).toBe(true)
    await resetStructure()
  })
})

describe("the page gate", () => {
  it("lets a member open /corporate/structure, and narrows the answer instead of refusing it", () => {
    // The gate admits a member because the desk is a company desk in the gate's
    // sense: the page and the API both send one node and no edges. The wall is the
    // narrowing, not a refusal, which is the same shape as the company page.
    expect(pageScopeFor("/corporate/structure")).toBe("company")
    expect(canOpenPage(owner, "/corporate/structure")).toBe(true)
    expect(canOpenPage(admin, "/corporate/structure")).toBe(true)
    expect(canOpenPage(member, "/corporate/structure")).toBe(true)
  })
})

describe("the repository fails closed", () => {
  it("gives a member one entity when it reads the structure", async () => {
    await ensure()
    const snapshot = await readStructure(member, seed())
    expect(snapshot.scope).toBe("company")
    expect(snapshot.entities).toHaveLength(1)
    expect(snapshot.canEdit).toBe(false)
    expect(snapshot.entityCount).toBeNull()
  })

  it("gives the owner the whole record and the audit trail", async () => {
    await ensure()
    const snapshot = await readStructure(owner, seed())
    expect(snapshot.scope).toBe("holdco")
    expect(snapshot.canEdit).toBe(true)
    expect(snapshot.entityCount).toBe(10)
    expect(snapshot.issues).toEqual([])
  })

  it("stores the seeded structure once", async () => {
    await ensure()
    await resetStructure()
    const first = await loadStructure()
    await ensureStructureSeed()
    const second = await loadStructure()
    expect(second.entities.map((entity) => entity.id)).toEqual(first.entities.map((entity) => entity.id))
    expect(apexId(second)).toBe("ent_apex")
    expect(subtreeIds(second, "ent_apex")).toHaveLength(10)
  })

  it("keeps the seeded structure identical to the one the book ships with", async () => {
    await ensure()
    await resetStructure()
    const stored = await loadStructure()
    const seededStructure = seedStructure()
    expect(stored.entities.map((entity) => entity.code).sort()).toEqual(seededStructure.entities.map((entity) => entity.code).sort())
    expect(stored.edges.map((row) => `${row.parentId}>${row.childId}@${row.ownershipPct}`).sort()).toEqual(
      seededStructure.edges.map((row) => `${row.parentId}>${row.childId}@${row.ownershipPct}`).sort(),
    )
  })

  it("persists an edit and recomputes the roll-up from it", async () => {
    await ensure()
    await resetStructure()
    const cookie = await cookieFor(SEED_ACTOR_IDS.owner)
    // Take Helio from a controlling stake to significant influence. The method must
    // follow the percentage, and its revenue must leave the consolidated line.
    const before = await (await GET(request("/api/corporate/structure", cookie))).json()
    const helioBefore = before.rollup.nodes.find((node: { code: string }) => node.code === "HEL")
    expect(helioBefore.method).toBe("FULL")

    const write = await POST(
      request("/api/corporate/structure", cookie, {
        method: "POST",
        body: JSON.stringify({ action: "edit", id: "ent_helio", ownershipPct: 40, votingPct: 40 }),
      }),
    )
    expect(write.status).toBe(200)

    const after = await (await GET(request("/api/corporate/structure", cookie))).json()
    const helioAfter = after.rollup.nodes.find((node: { code: string }) => node.code === "HEL")
    expect(helioAfter.directPct).toBe(40)
    expect(helioAfter.method).toBe("EQUITY_METHOD")
    // An equity-method investee contributes no revenue to its parent's consolidated
    // line, so the Industrial sub's revenue falls by exactly Helio's own revenue.
    const indBefore = before.rollup.nodes.find((node: { code: string }) => node.code === "IND")
    const indAfter = after.rollup.nodes.find((node: { code: string }) => node.code === "IND")
    expect(indAfter.consolidated.revenue).toBe(indBefore.consolidated.revenue - helioAfter.own.revenue)

    // Put it back so a later case sees the seeded structure.
    await POST(
      request("/api/corporate/structure", cookie, {
        method: "POST",
        body: JSON.stringify({ action: "edit", id: "ent_helio", ownershipPct: 80, votingPct: 80 }),
      }),
    )
    await resetStructure()
  })

  it("refuses a re-parent that would orphan a subtree or close a loop", async () => {
    await ensure()
    await resetStructure()
    const cookie = await cookieFor(SEED_ACTOR_IDS.owner)
    const loop = await POST(
      request("/api/corporate/structure", cookie, {
        method: "POST",
        body: JSON.stringify({ action: "edit", id: "ent_nmv", ownershipPct: 100, votingPct: 100, parentId: "ent_atlas" }),
      }),
    )
    expect(loop.status).toBe(400)
    expect((await loop.json()).error).toMatch(/cycle/i)
    // Nothing was written: the structure is still the seeded one.
    const stored = await loadStructure()
    expect(stored.edges.find((row) => row.childId === "ent_nmv")?.parentId).toBe("ent_dig")
  })
})
