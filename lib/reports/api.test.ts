import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { GET as reportGet, POST as reportPost } from "@/app/api/reports/pdf/route"
import { resetDb } from "@/lib/db/client"
import { createAgentToken } from "@/lib/ops/repo"
import { SEED_ACTOR_IDS, seedOps } from "@/lib/ops/seed"
import { SESSION_COOKIE, startSession } from "@/lib/db/session"
import { canOpenPage, pageScopeFor, type Principal } from "@/lib/ops/access"
import { availableScopes, resolveReportScope, REPORT_WALL_MESSAGE } from "@/lib/reports/access"
import { TEMPLATES } from "@/lib/reports/templates"
import { pdfContentText } from "@/lib/reports/writer"
import { allNavItems } from "@/lib/nav"
import { buildSearchIndex } from "@/lib/unified-search"
import { seed } from "@/lib/seed"

/**
 * The reports wall, over the real route.
 *
 * A company member can generate a report about their own company and nothing else.
 * The holdco rollup and a sibling company are refused with the same unnamed `403`
 * an unknown company gets, so the endpoint cannot be used to learn which companies
 * exist. The refusal body is asserted field by field, and the bytes of a successful
 * response are checked to be a real PDF.
 */

let seeded = false
async function ensure() {
  if (seeded) return
  await resetDb()
  await seedOps(true)
  seeded = true
}

const HIDDEN_NAMES = ["Helio Freight", "Vesper & Rye", "Lumen Field Co", "Kite & Co", "Atlas Field Notes"]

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

function agentRequest(path: string, token: string, init: Init = {}) {
  return new NextRequest(`http://localhost${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
  })
}

function expectRefusal(status: number, body: unknown) {
  expect(status).toBe(403)
  expect(body).toEqual({ error: REPORT_WALL_MESSAGE, code: "forbidden" })
  expect(Object.keys(body as object).sort()).toEqual(["code", "error"])
}

/** Nothing in a refusal may name a company or carry a figure. */
function expectNoLeak(text: string) {
  for (const name of HIDDEN_NAMES) expect(text, name).not.toContain(name)
  expect(text).not.toMatch(/c_[a-z]+/)
  expect(text).not.toMatch(/\$\d/)
}

describe("the reports studio is reachable by every session, the board pack is not", () => {
  const owner: Principal = { actorId: SEED_ACTOR_IDS.owner, name: "Owner", kind: "human", role: "owner", companyIds: [], via: "session" }
  const member: Principal = { actorId: SEED_ACTOR_IDS.northglassLead, name: "Member", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }

  it("classifies the studio as a company page and the printable pack as holdco-only", () => {
    expect(pageScopeFor("/reports")).toBe("company")
    expect(pageScopeFor("/board-pack")).toBe("holdco")
    expect(canOpenPage(owner, "/reports")).toBe(true)
    expect(canOpenPage(member, "/reports")).toBe(true)
    expect(canOpenPage(member, "/board-pack")).toBe(false)
  })

  it("lists the studio in the nav for a member and the board pack only for a wide session", () => {
    const memberHrefs = allNavItems({ holdcoWide: false, owner: false }).map((item) => item.href)
    expect(memberHrefs).toContain("/reports")
    expect(memberHrefs).not.toContain("/board-pack")
    const wideHrefs = allNavItems({ holdcoWide: true, owner: false }).map((item) => item.href)
    expect(wideHrefs).toContain("/reports")
    expect(wideHrefs).toContain("/board-pack")
  })

  it("surfaces the studio in search for a member and never the printable pack", () => {
    const index = buildSearchIndex(seed(), false, false)
    const desks = index.filter((hit) => hit.kind === "desk").map((hit) => hit.href)
    expect(desks).toContain("/reports")
    expect(desks).not.toContain("/board-pack")
  })
})

describe("a company member is walled to their own company on the PDF route", () => {
  it("generates a report about their own company", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const response = await reportPost(
      browserRequest("/api/reports/pdf", cookie, {
        method: "POST",
        body: JSON.stringify({ template: "equity-research", scope: "c_northglass" }),
      }),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("application/pdf")
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(bytes.byteLength).toBeGreaterThan(12_000)
    // It is a real PDF a reader can open.
    expect(Buffer.from(bytes.slice(0, 5)).toString("latin1")).toBe("%PDF-")
    const text = pdfContentText(bytes).join("\n")
    expect(text).toContain("Northglass Systems")
    for (const name of HIDDEN_NAMES) expect(text).not.toContain(name)
  })

  it("refuses the holdco rollup to a member, with no company name or figure in the body", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    for (const scope of ["holdco", "", undefined]) {
      const response = await reportPost(
        browserRequest("/api/reports/pdf", cookie, {
          method: "POST",
          body: JSON.stringify({ template: "equity-research", scope }),
        }),
      )
      const body = await response.json()
      expectRefusal(response.status, body)
      expectNoLeak(JSON.stringify(body))
    }
  })

  it("refuses a sibling company, and refuses it identically to a company that does not exist", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const sibling = await reportPost(
      browserRequest("/api/reports/pdf", cookie, {
        method: "POST",
        body: JSON.stringify({ template: "board-packet", scope: "c_helio" }),
      }),
    )
    const siblingBody = await sibling.json()
    const absent = await reportPost(
      browserRequest("/api/reports/pdf", cookie, {
        method: "POST",
        body: JSON.stringify({ template: "board-packet", scope: "c_nobody" }),
      }),
    )
    const absentBody = await absent.json()
    expect(sibling.status).toBe(absent.status)
    expect(siblingBody).toEqual(absentBody)
    expectRefusal(sibling.status, siblingBody)
  })

  it("refuses a sibling company on every template", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    for (const template of TEMPLATES) {
      const response = await reportPost(
        browserRequest("/api/reports/pdf", cookie, {
          method: "POST",
          body: JSON.stringify({ template: template.id, scope: "c_vesper" }),
        }),
      )
      expectRefusal(response.status, await response.json())
    }
  })

  it("refuses the preview route with the same wall", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.northglassLead)
    const holdco = await reportGet(browserRequest("/api/reports/pdf?template=equity-research&scope=holdco", cookie))
    expectRefusal(holdco.status, await holdco.json())
    const sibling = await reportGet(browserRequest("/api/reports/pdf?template=equity-research&scope=c_lumen", cookie))
    expectRefusal(sibling.status, await sibling.json())
  })

  it("offers a member only their own company in the studio scope list", async () => {
    await ensure()
    const { principalFor } = await import("@/lib/db/session")
    const member = await principalFor(SEED_ACTOR_IDS.northglassLead, "session")
    const scopes = availableScopes(member)
    expect(scopes.holdcoWide).toBe(false)
    expect(scopes.holdco).toBeNull()
    expect(scopes.companies.map((company) => company.id)).toEqual(["c_northglass"])
  })
})

describe("a holdco owner can generate every template at both scopes", () => {
  it("returns a valid multi-page PDF for each template", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    for (const template of TEMPLATES) {
      for (const scope of ["holdco", "c_helio"]) {
        const response = await reportPost(
          browserRequest("/api/reports/pdf", cookie, {
            method: "POST",
            body: JSON.stringify({ template: template.id, scope }),
          }),
        )
        expect(response.status, `${template.id}/${scope}`).toBe(200)
        expect(response.headers.get("content-type")).toBe("application/pdf")
        expect(response.headers.get("content-disposition")).toContain(".pdf")
        const bytes = new Uint8Array(await response.arrayBuffer())
        expect(bytes.byteLength, `${template.id}/${scope}`).toBeGreaterThan(12_000)
        const raw = Buffer.from(bytes.slice(0, 8)).toString("latin1")
        expect(raw.startsWith("%PDF-1.4"), `${template.id}/${scope}`).toBe(true)
        // The page objects in the file prove it is multi-page.
        const text = Buffer.from(bytes).toString("latin1")
        expect((text.match(/\/Type \/Page\b(?!s)/g) ?? []).length, `${template.id}/${scope}`).toBeGreaterThan(1)
      }
    }
  })

  it("names the file from the scope, template, and close", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await reportPost(
      browserRequest("/api/reports/pdf", cookie, {
        method: "POST",
        body: JSON.stringify({ template: "equity-research", scope: "holdco", period: "2026-09" }),
      }),
    )
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="Northgate-Holdings-Equity-Research-and-MandA-Dossier-2026-09.pdf"',
    )
  })

  it("returns the same document model the studio previews on GET", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await reportGet(browserRequest("/api/reports/pdf?template=board-packet&scope=holdco&multiples=4-8", cookie))
    expect(response.status).toBe(200)
    const body = (await response.json()) as { meta: { templateName: string }; pages: unknown[]; pageCount: number }
    expect(body.meta.templateName).toBe("Board & Investor Quarterly Packet")
    expect(body.pageCount).toBe(body.pages.length)
    expect(body.pageCount).toBeGreaterThan(1)
  })

  it("carries a custom recipient and cover note onto the cover", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await reportPost(
      browserRequest("/api/reports/pdf", cookie, {
        method: "POST",
        body: JSON.stringify({
          template: "equity-research",
          scope: "holdco",
          recipient: "Prepared for Meridian Capital Partners",
          note: "Project Lighthouse · strictly private",
        }),
      }),
    )
    expect(response.status).toBe(200)
    const text = pdfContentText(new Uint8Array(await response.arrayBuffer())).join("\n")
    expect(text).toContain("Prepared for Meridian Capital Partners")
  })

  it("rejects an unknown template", async () => {
    const cookie = await sessionCookie(SEED_ACTOR_IDS.owner)
    const response = await reportPost(
      browserRequest("/api/reports/pdf", cookie, { method: "POST", body: JSON.stringify({ template: "not-a-report", scope: "holdco" }) }),
    )
    expect(response.status).toBe(400)
  })
})

describe("an agent token is walled to its company too", () => {
  it("generates its own company's report and is refused the rollup", async () => {
    await ensure()
    const { principalFor } = await import("@/lib/db/session")
    const owner = await principalFor(SEED_ACTOR_IDS.owner, "session")
    const issued = await createAgentToken(owner, SEED_ACTOR_IDS.ledgerAgent, "reports wall test")
    const own = await reportPost(
      agentRequest("/api/reports/pdf", issued.token, { method: "POST", body: JSON.stringify({ template: "lender-package", scope: "c_northglass" }) }),
    )
    expect(own.status).toBe(200)
    const holdco = await reportPost(
      agentRequest("/api/reports/pdf", issued.token, { method: "POST", body: JSON.stringify({ template: "lender-package", scope: "holdco" }) }),
    )
    expectRefusal(holdco.status, await holdco.json())
  })

  it("refuses a request with no session at all", async () => {
    await ensure()
    const response = await reportPost(
      new NextRequest("http://localhost/api/reports/pdf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ template: "equity-research", scope: "holdco" }),
      }),
    )
    expect(response.status).toBe(401)
  })
})

describe("the scope resolver narrows the book itself, not only the request", () => {
  it("hands back a book with only the member's company in it", async () => {
    await ensure()
    const { principalFor } = await import("@/lib/db/session")
    const member = await principalFor(SEED_ACTOR_IDS.northglassLead, "session")
    const scope = resolveReportScope(member, "c_northglass")
    expect(scope.companyIds).toEqual(["c_northglass"])
    expect(scope.book.companies.map((company) => company.id)).toEqual(["c_northglass"])
    // Every statement in the narrowed book belongs to that company.
    for (const statement of scope.book.statements) expect(statement.companyId).toBe("c_northglass")
  })

  it("refuses a member's holdco request before touching a row", async () => {
    await ensure()
    const { principalFor } = await import("@/lib/db/session")
    const member = await principalFor(SEED_ACTOR_IDS.northglassLead, "session")
    expect(() => resolveReportScope(member, "holdco")).toThrowError(REPORT_WALL_MESSAGE)
    expect(() => resolveReportScope(member, "c_kite")).toThrowError(REPORT_WALL_MESSAGE)
  })
})
