import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetBooks } from "@/lib/books/migrate"
import { seedBooks } from "@/lib/books/seed"
import { forgetBooksSeed } from "@/lib/books/ensure"
import { SESSION_COOKIE } from "@/lib/db/session"
import { startSession } from "@/lib/db/session"
import { SEED_ACTOR_IDS } from "@/lib/ops/seed"
import { seedOps } from "@/lib/ops/seed"
import { resetDb } from "@/lib/db/client"

/**
 * The page loader is the server-side gate for every Books screen. These tests drive
 * it with a real session cookie, so a page that quietly substituted a visible
 * company for a walled one — or that served a consolidated rollup to a member —
 * fails here rather than in a screenshot.
 */

let currentCookie: string | null = null

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === SESSION_COOKIE && currentCookie ? { name, value: currentCookie } : undefined),
  }),
}))

async function signIn(actorId: string) {
  const session = await startSession(actorId)
  currentCookie = session.id
}

describe("Books page context and the wall", () => {
  beforeEach(async () => {
    await resetDb()
    await seedOps(true)
    await resetBooks()
    forgetBooksSeed()
    await seedBooks({ force: true })
    currentCookie = null
  })

  it("refuses everything when signed out", async () => {
    const { loadBooksContext } = await import("@/lib/books/page-data")
    const context = await loadBooksContext()
    expect(context.allowed).toBe(false)
    expect(context.reason).toBe("signed-out")
    expect(context.overview).toBeNull()
  })

  it("gives a holdco owner the rollup and every company", async () => {
    await signIn(SEED_ACTOR_IDS.owner)
    const { loadBooksContext } = await import("@/lib/books/page-data")
    const context = await loadBooksContext()
    expect(context.allowed).toBe(true)
    expect(context.holdcoWide).toBe(true)
    expect(context.consolidated).toBe(true)
    expect(context.companies.length).toBeGreaterThan(1)
    expect(context.overview).not.toBeNull()
  })

  it("lands a member on their own company rather than a rollup", async () => {
    await signIn(SEED_ACTOR_IDS.northglassLead)
    const { loadBooksContext } = await import("@/lib/books/page-data")
    const context = await loadBooksContext()
    expect(context.allowed).toBe(true)
    expect(context.holdcoWide).toBe(false)
    expect(context.companyId).toBe("c_northglass")
    expect(context.consolidated).toBe(false)
    expect(context.companies.map((row) => row.id)).toEqual(["c_northglass"])
  })

  it("refuses a company outside the member's wall instead of substituting one", async () => {
    await signIn(SEED_ACTOR_IDS.northglassLead)
    const { loadBooksContext } = await import("@/lib/books/page-data")
    const context = await loadBooksContext({ companyId: "c_helio" })
    expect(context.allowed).toBe(false)
    expect(context.reason).toBe("walled")
    // Nothing from the refused company is in the context — not even its name, so the
    // refusal cannot be rendered with an internal id in the copy.
    expect(context.company).toBeNull()
    expect(context.overview).toBeNull()
    expect(context.companyId).toBeNull()
    expect(JSON.stringify(context)).not.toContain("c_helio")
  })

  it("refuses a member the consolidated rollup", async () => {
    await signIn(SEED_ACTOR_IDS.northglassLead)
    const { loadBooksContext } = await import("@/lib/books/page-data")
    const context = await loadBooksContext({ consolidated: true })
    expect(context.allowed).toBe(false)
    expect(context.reason).toBe("walled")
    expect(context.overview).toBeNull()
  })

  it("keeps the member's own company open, with a role on it", async () => {
    await signIn(SEED_ACTOR_IDS.northglassLead)
    const { loadBooksContext } = await import("@/lib/books/page-data")
    const context = await loadBooksContext({ companyId: "c_northglass" })
    expect(context.allowed).toBe(true)
    expect(context.companyId).toBe("c_northglass")
    // Read-only until someone grants a role: the accounting default.
    expect(context.role).toBe("viewer")
    expect(context.overview?.balanced).toBe(true)
  })

  it("shows a member one company's revenue, not the portfolio's", async () => {
    await signIn(SEED_ACTOR_IDS.northglassLead)
    const { loadBooksContext, scopeFor } = await import("@/lib/books/page-data")
    const { profitAndLoss } = await import("@/lib/books/query")
    const context = await loadBooksContext({ companyId: "c_northglass" })
    const scoped = await profitAndLoss(context.principal, { ...scopeFor(context), from: `${context.period}-01`, to: context.asOf, compare: "none" })
    const owner = await loadBooksContext()
    void owner
    const portfolio = await (async () => {
      await signIn(SEED_ACTOR_IDS.owner)
      const ownerContext = await loadBooksContext()
      return profitAndLoss(ownerContext.principal, { consolidated: true, from: `${ownerContext.period}-01`, to: ownerContext.asOf, compare: "none" })
    })()
    expect(scoped.revenue).toBeGreaterThan(0)
    expect(scoped.revenue).toBeLessThan(portfolio.revenue)
  })

  it("gives an admin the rollup as well", async () => {
    await signIn(SEED_ACTOR_IDS.admin)
    const { loadBooksContext } = await import("@/lib/books/page-data")
    const context = await loadBooksContext({ consolidated: true })
    expect(context.allowed).toBe(true)
    expect(context.holdcoWide).toBe(true)
    expect(context.company).toBeNull()
  })
})
