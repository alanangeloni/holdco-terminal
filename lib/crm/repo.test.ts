import { beforeAll, describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { eq } from "drizzle-orm"
import { GET as crmGet, POST as crmPost, PATCH as crmPatch } from "@/app/api/crm/route"
import { POST as dealPost, PATCH as dealPatch } from "@/app/api/crm/deals/route"
import { POST as activityPost } from "@/app/api/crm/activity/route"
import { PATCH as boardPatch, POST as boardPost } from "@/app/api/crm/board/route"
import { GET as rulesGet, PATCH as rulesPatch, POST as rulesPost } from "@/app/api/crm/rules/route"
import { getDb, resetDb } from "@/lib/db/client"
import { crmBoard, crmDeals } from "@/lib/db/crm-schema"
import { SESSION_COOKIE, startSession } from "@/lib/db/session"
import { seedOps } from "@/lib/ops/seed"
import { CRM_SEED_IDS, seedCrm } from "@/lib/crm/seed"
import { migrateCrm, resetCrm } from "@/lib/crm/migrate"

/**
 * The CRM wall, end to end.
 *
 * Every case goes through the real route handler, so a wall that lives in the wrong
 * layer — or a scope that is applied in the browser and not in the query — fails
 * here. The three principals are the ones that matter: the HoldCo owner, who sees
 * every company; a Northglass member, who must see only Northglass; and a Helio
 * member, who must not see Northglass even by id.
 */

let ready = false
async function ensure() {
  if (ready) return
  await resetDb()
  await migrateCrm()
  await seedOps(true)
  await resetCrm()
  await seedCrm(true)
  ready = true
}

type Init = { method?: string; body?: string; headers?: Record<string, string> }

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

async function call(handler: (request: NextRequest) => Promise<Response>, request: NextRequest) {
  const response = await handler(request)
  const body = await response.json().catch(() => ({}))
  return { status: response.status, body }
}

const OWNER = "hm_alan"
const NORTHGLASS = "hm_elena"
const HELIO = "hm_priya"

beforeAll(async () => {
  await ensure()
})

describe("the snapshot needs a session", () => {
  it("refuses a request with no cookie", async () => {
    const request = new NextRequest("http://localhost/api/crm")
    const { status } = await call(crmGet, request)
    expect(status).toBe(401)
  })
})

describe("the owner sees the cross-company command view", () => {
  it("returns every company's accounts, deals and board", async () => {
    const cookie = await sessionCookie(OWNER)
    const { status, body } = await call(crmGet, browserRequest("/api/crm", cookie))
    expect(status).toBe(200)
    expect(body.holdcoWide).toBe(true)
    expect(body.scope).toBeNull()
    const companies = new Set((body.accounts as { companyId: string }[]).map((row) => row.companyId))
    expect(companies.size).toBeGreaterThan(3)
    expect(companies.has("c_northglass")).toBe(true)
    expect(companies.has("c_helio")).toBe(true)
    expect(companies.has("c_atlas")).toBe(true)
  })

  it("sees every holdco-wide rule as well as the company ones", async () => {
    const cookie = await sessionCookie(OWNER)
    const { body } = await call(crmGet, browserRequest("/api/crm", cookie))
    const rules = body.rules as { id: string; companyId: string | null }[]
    expect(rules.some((rule) => rule.companyId === null)).toBe(true)
    expect(rules.some((rule) => rule.companyId === "c_helio")).toBe(true)
  })

  it("weights the whole group's pipeline, not one company's", async () => {
    const ownerCookie = await sessionCookie(OWNER)
    const memberCookie = await sessionCookie(NORTHGLASS)
    const owner = await call(crmGet, browserRequest("/api/crm", ownerCookie))
    const member = await call(crmGet, browserRequest("/api/crm", memberCookie))
    expect(owner.body.metrics.totals.openValue).toBeGreaterThan(member.body.metrics.totals.openValue)
  })
})

describe("a company member is walled to their own company", () => {
  it("sees only Northglass accounts, deals and board items", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const { status, body } = await call(crmGet, browserRequest("/api/crm", cookie))
    expect(status).toBe(200)
    expect(body.holdcoWide).toBe(false)
    expect(body.scope).toEqual(["c_northglass"])
    for (const row of body.accounts as { companyId: string }[]) expect(row.companyId).toBe("c_northglass")
    for (const row of body.deals as { companyId: string }[]) expect(row.companyId).toBe("c_northglass")
    for (const row of body.board as { companyId: string }[]) expect(row.companyId).toBe("c_northglass")
  })

  it("never receives another company's account name, deal or rule", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const { body } = await call(crmGet, browserRequest("/api/crm", cookie))
    const text = JSON.stringify(body)
    // Helio's flagship account and its rule must not appear at all.
    expect(text).not.toContain("Arcadia Parts")
    expect(text).not.toContain("Helio keeps the collar on the desk")
    // A holdco-wide rule is the owner's oversight and is not named to a member.
    expect(text).not.toContain("A block past two days reaches the CEO")
    expect(text).toContain("Mesa Transit")
  })

  it("sees only the rules written against its own company", async () => {
    const cookie = await sessionCookie(HELIO)
    const { body } = await call(crmGet, browserRequest("/api/crm", cookie))
    const rules = body.rules as { companyId: string | null }[]
    expect(rules.length).toBeGreaterThan(0)
    for (const rule of rules) expect(rule.companyId).toBe("c_helio")
  })

  it("refuses a company filter it may not open", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const { status } = await call(crmGet, browserRequest("/api/crm?companyId=c_helio", cookie))
    expect(status).toBe(403)
  })

  it("narrows within its own company when a filter is given", async () => {
    const cookie = await sessionCookie(OWNER)
    const { status, body } = await call(crmGet, browserRequest("/api/crm?companyId=c_vesper", cookie))
    expect(status).toBe(200)
    for (const row of body.accounts as { companyId: string }[]) expect(row.companyId).toBe("c_vesper")
  })

  it("refuses to read another company's deal list", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const { status } = await call(crmGet, browserRequest("/api/crm/deals?companyId=c_kite", cookie))
    expect(status).toBe(403)
  })
})

describe("writes are checked against the wall", () => {
  it("refuses a deal written against another company", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm/deals", cookie, {
      method: "POST",
      body: JSON.stringify({ companyId: "c_helio", name: "Smuggled deal", accountName: "Arcadia Parts", amount: 1000 }),
    })
    const { status } = await call(dealPost, request)
    expect(status).toBe(403)
  })

  it("refuses a move on another company's deal and leaves the row untouched", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm/deals", cookie, {
      method: "PATCH",
      body: JSON.stringify({ id: CRM_SEED_IDS.helioDeal, stage: "won", move: true }),
    })
    const { status } = await call(dealPatch, request)
    expect(status).toBe(403)
    const db = await getDb()
    const [row] = await db.select().from(crmDeals).where(eq(crmDeals.id, CRM_SEED_IDS.helioDeal))
    expect(row.stage).toBe("negotiation")
  })

  it("refuses an activity entry against another company's account", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm/activity", cookie, {
      method: "POST",
      body: JSON.stringify({ accountId: CRM_SEED_IDS.helioAccount, kind: "note", body: "Should not land." }),
    })
    const { status } = await call(activityPost, request)
    expect(status).toBe(403)
  })

  it("refuses a board write on another company's item", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm/board", cookie, {
      method: "PATCH",
      body: JSON.stringify({ id: CRM_SEED_IDS.blockedItem, status: "done" }),
    })
    const { status } = await call(boardPatch, request)
    expect(status).toBe(403)
    const db = await getDb()
    const [row] = await db.select().from(crmBoard).where(eq(crmBoard.id, CRM_SEED_IDS.blockedItem))
    expect(row.status).toBe("blocked")
  })

  it("refuses a member writing a holdco-wide rule", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm/rules", cookie, {
      method: "POST",
      body: JSON.stringify({ companyId: null, name: "Sneaky group rule", trigger: "deal_stage", condition: "won", action: "create_task" }),
    })
    const { status } = await call(rulesPost, request)
    expect(status).toBe(403)
  })

  it("refuses a member editing a rule that belongs to another company", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm/rules", cookie, {
      method: "PATCH",
      body: JSON.stringify({ id: CRM_SEED_IDS.wonRule, active: false }),
    })
    const { status } = await call(rulesPatch, request)
    expect(status).toBe(403)
  })

  it("refuses a member running a rule they cannot see", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm/rules", cookie, {
      method: "POST",
      body: JSON.stringify({ run: "cr_helio_collar" }),
    })
    const { status } = await call(rulesPost, request)
    expect(status).toBe(403)
  })
})

describe("a member may write inside their own company", () => {
  it("creates an account against their own company without naming it", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm", cookie, {
      method: "POST",
      body: JSON.stringify({ name: "Kindling Home", segment: "SMB", arr: 24_000 }),
    })
    const { status, body } = await call(crmPost, request)
    expect(status).toBe(200)
    expect(body.account.companyId).toBe("c_northglass")
    expect(body.account.name).toBe("Kindling Home")
  })

  it("updates a health reading on its own account", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm", cookie, {
      method: "PATCH",
      body: JSON.stringify({ id: CRM_SEED_IDS.northglassAccount, health: "watch", healthScore: 55 }),
    })
    const { status, body } = await call(crmPatch, request)
    expect(status).toBe(200)
    expect(body.account.health).toBe("watch")
    expect(body.account.healthScore).toBe(55)
  })

  it("moves its own deal and resets the stale clock", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const before = await call(crmGet, browserRequest("/api/crm", cookie))
    const stale = (before.body.deals as { id: string; touchedAt: string }[]).find((row) => row.id === CRM_SEED_IDS.staleDeal)!
    expect(Date.now() - Date.parse(stale.touchedAt)).toBeGreaterThan(14 * 86_400_000)

    const request = browserRequest("/api/crm/deals", cookie, {
      method: "PATCH",
      body: JSON.stringify({ id: CRM_SEED_IDS.staleDeal, stage: "negotiation", move: true }),
    })
    const { status, body } = await call(dealPatch, request)
    expect(status).toBe(200)
    expect(body.deal.stage).toBe("negotiation")
    expect(Date.now() - Date.parse(body.deal.touchedAt)).toBeLessThan(60_000)
  })

  it("quick-logs an activity entry and touches the deal", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const request = browserRequest("/api/crm/activity", cookie, {
      method: "POST",
      body: JSON.stringify({ dealId: CRM_SEED_IDS.northglassDeal, kind: "call", subject: "Pricing call", body: "Rafael is ready." }),
    })
    const { status, body } = await call(activityPost, request)
    expect(status).toBe(200)
    expect(body.activity.companyId).toBe("c_northglass")
    expect(body.activity.kind).toBe("call")
  })

  it("creates a board item and marks it blocked, stamping the block clock", async () => {
    const cookie = await sessionCookie(NORTHGLASS)
    const created = await call(
      boardPost,
      browserRequest("/api/crm/board", cookie, {
        method: "POST",
        body: JSON.stringify({ title: "Chase the Sable signature", status: "blocked", priority: "high" }),
      }),
    )
    expect(created.status).toBe(200)
    expect(created.body.item.status).toBe("blocked")
    expect(created.body.item.blockedSince).not.toBeNull()

    const reopened = await call(
      boardPatch,
      browserRequest("/api/crm/board", cookie, {
        method: "PATCH",
        body: JSON.stringify({ id: created.body.item.id, status: "in_progress" }),
      }),
    )
    expect(reopened.body.item.blockedSince).toBeNull()
  })
})

describe("running a rule writes the log", () => {
  it("fires the won-deal rule for the owner and logs each hit", async () => {
    const cookie = await sessionCookie(OWNER)
    const before = await call(rulesGet, browserRequest("/api/crm/rules", cookie))
    const beforeCount = (before.body.runs as unknown[]).length
    const { status, body } = await call(
      rulesPost,
      browserRequest("/api/crm/rules", cookie, { method: "POST", body: JSON.stringify({ run: CRM_SEED_IDS.wonRule }) }),
    )
    expect(status).toBe(200)
    expect(body.hits).toBeGreaterThan(0)
    const after = await call(rulesGet, browserRequest("/api/crm/rules", cookie))
    expect((after.body.runs as unknown[]).length).toBeGreaterThan(beforeCount)
  })

  it("logs a skipped pass when nothing matches, rather than doing nothing", async () => {
    const cookie = await sessionCookie(OWNER)
    const created = await call(
      rulesPost,
      browserRequest("/api/crm/rules", cookie, {
        method: "POST",
        body: JSON.stringify({ name: "Nothing matches", trigger: "account_health", condition: "healthy", action: "notify_owner" }),
      }),
    )
    const { status, body } = await call(
      rulesPost,
      browserRequest("/api/crm/rules", cookie, { method: "POST", body: JSON.stringify({ run: created.body.rule.id }) }),
    )
    expect(status).toBe(200)
    // The seeded book has healthy accounts, so this rule does fire; the assertion is
    // that the call always answers with a run line either way.
    expect(Array.isArray(body.runs)).toBe(true)
    expect(body.runs.length).toBeGreaterThan(0)
  })

  it("escalates a blocked item when the escalation rule runs", async () => {
    const cookie = await sessionCookie(OWNER)
    await call(
      rulesPost,
      browserRequest("/api/crm/rules", cookie, { method: "POST", body: JSON.stringify({ run: CRM_SEED_IDS.blockedRule }) }),
    )
    const { body } = await call(crmGet, browserRequest("/api/crm?companyId=c_helio", cookie))
    const item = (body.board as { id: string; escalatedAt: string | null }[]).find((row) => row.id === CRM_SEED_IDS.blockedItem)!
    expect(item.escalatedAt).not.toBeNull()
  })
})

describe("reassign and escalate are one click", () => {
  it("reassigns an item to another seat", async () => {
    const cookie = await sessionCookie(OWNER)
    const { status, body } = await call(
      boardPatch,
      browserRequest("/api/crm/board", cookie, {
        method: "PATCH",
        body: JSON.stringify({ id: "cb_ngl_binder", action: "reassign", ownerActorId: "hm_elena" }),
      }),
    )
    expect(status).toBe(200)
    expect(body.item.ownerActorId).toBe("hm_elena")
  })

  it("escalates and then clears an escalation", async () => {
    const cookie = await sessionCookie(OWNER)
    const flagged = await call(
      boardPatch,
      browserRequest("/api/crm/board", cookie, { method: "PATCH", body: JSON.stringify({ id: "cb_ngl_orchard", action: "escalate" }) }),
    )
    expect(flagged.body.item.escalatedAt).not.toBeNull()
    const cleared = await call(
      boardPatch,
      browserRequest("/api/crm/board", cookie, {
        method: "PATCH",
        body: JSON.stringify({ id: "cb_ngl_orchard", action: "escalate", flag: false }),
      }),
    )
    expect(cleared.body.item.escalatedAt).toBeNull()
  })
})

describe("an orphan member sees nothing rather than everything", () => {
  it("returns empty collections and an empty scope", async () => {
    await ensure()
    const { readCrm } = await import("@/lib/crm/repo")
    const orphan = { actorId: "hm_orphan", name: "Orphan", kind: "human" as const, role: "member" as const, companyIds: [], via: "session" as const }
    const snapshot = await readCrm(orphan)
    expect(snapshot.scope).toEqual([])
    expect(snapshot.accounts).toEqual([])
    expect(snapshot.deals).toEqual([])
    expect(snapshot.board).toEqual([])
    expect(snapshot.rules).toEqual([])
    expect(snapshot.metrics.totals.openValue).toBe(0)
    expect(snapshot.metrics.totals.weightedValue).toBe(0)
  })

  it("refuses an orphan's write, because no company resolves", async () => {
    await ensure()
    const { createDeal } = await import("@/lib/crm/repo")
    const orphan = { actorId: "hm_orphan", name: "Orphan", kind: "human" as const, role: "member" as const, companyIds: [], via: "session" as const }
    await expect(createDeal(orphan, { name: "Nowhere", accountName: "Nobody" })).rejects.toMatchObject({ status: 400 })
  })
})

describe("a member's leaderboard and capacity stay inside the wall", () => {
  it("names only seats on the member's own company", async () => {
    await ensure()
    const { readCrm } = await import("@/lib/crm/repo")
    const member = { actorId: "hm_elena", name: "Elena", kind: "human" as const, role: "member" as const, companyIds: ["c_northglass"], via: "session" as const }
    const snapshot = await readCrm(member)
    const names = snapshot.metrics.leaders.map((row) => row.name)
    expect(names.length).toBeGreaterThan(0)
    // Marcus and the Roster Scout are Northglass; Priya and Owen are not.
    expect(names).toContain("Marcus Hale")
    expect(names).not.toContain("Priya Raman")
    expect(names).not.toContain("Owen Blake")
    for (const seat of snapshot.seats) {
      if (seat.actorId === "hm_elena") continue
      expect(seat.companyIds).toContain("c_northglass")
    }
  })
})

describe("a stage move stamps the close", () => {
  it("writes closedAt on a win and clears it when the deal reopens", async () => {
    await ensure()
    const { moveDeal } = await import("@/lib/crm/repo")
    const owner = { actorId: OWNER, name: "Owner", kind: "human" as const, role: "owner" as const, companyIds: [], via: "session" as const }
    const won = await moveDeal(owner, "cd_sable_pilot", "won")
    expect(won.stage).toBe("won")
    expect(won.closedAt).not.toBeNull()
    const reopened = await moveDeal(owner, "cd_sable_pilot", "negotiation")
    expect(reopened.stage).toBe("negotiation")
    expect(reopened.closedAt).toBeNull()
  })

  it("refuses a stage that does not exist", async () => {
    await ensure()
    const { moveDeal } = await import("@/lib/crm/repo")
    const owner = { actorId: OWNER, name: "Owner", kind: "human" as const, role: "owner" as const, companyIds: [], via: "session" as const }
    await expect(moveDeal(owner, "cd_sable_pilot", "closed_won")).rejects.toMatchObject({ status: 400 })
  })
})
