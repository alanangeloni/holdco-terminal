import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * Screenshots for the corporate structure pass.
 *
 * Numbered in the order a reader meets them: the tree, the same tree on the
 * owner's share with a sub-holdco selected, the table, and the editor. The last
 * one is the proof: a company member's own view, narrowed by the server.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/cursor/stores/bot/holdco-shots-v7"

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()

async function context(viewport = { width: 1680, height: 1120 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  await ctx.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
      localStorage.setItem("holdco-style", "warroom")
    } catch {}
  })
  return ctx
}

async function signIn(ctx, actorId) {
  const response = await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId } })
  if (!response.ok()) throw new Error(`sign-in as ${actorId} failed: ${response.status()}`)
}

const shot = (page, name, fullPage = false) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage })

const owner = await context()
await signIn(owner, "hm_alan")
const page = await owner.newPage()

/* ---- 01: the tree, consolidated, apex selected ------------------------- */
await page.goto(`${BASE}/corporate/structure`, { waitUntil: "networkidle" })
await page.waitForTimeout(2200)
await shot(page, "01-corporate-hierarchy-tree", true)
console.log("01 tree")

/* ---- 02: owner's share, with a sub-holdco selected --------------------- */
const dig = page.locator("svg text", { hasText: "Northgate Digital" }).first()
if (await dig.count()) {
  await dig.click()
  await page.waitForTimeout(400)
}
const ownerToggle = page.getByRole("button", { name: /Owner's Share/i }).first()
if (await ownerToggle.count()) {
  await ownerToggle.click()
  await page.waitForTimeout(700)
}
await shot(page, "02-corporate-hierarchy-prorata", true)
console.log("02 pro-rata")

/* ---- 03: the roll-up table -------------------------------------------- */
const tableToggle = page.getByRole("button", { name: /Roll-up table/i }).first()
if (await tableToggle.count()) {
  await tableToggle.click()
  await page.waitForTimeout(700)
}
await shot(page, "03-corporate-hierarchy-table", true)
console.log("03 table")

/* ---- 04: the editor sheet --------------------------------------------- */
const addButton = page.getByRole("button", { name: /Add entity/i }).first()
if (await addButton.count()) {
  await addButton.click()
  await page.waitForTimeout(900)
}
await shot(page, "04-corporate-hierarchy-edit-sheet", false)
console.log("04 editor")

/* ---- the wall, checked rather than assumed ---------------------------- */
const member = await context({ width: 1680, height: 1120 })
await signIn(member, "hm_elena")
const memberPage = await member.newPage()
await memberPage.goto(`${BASE}/corporate/structure`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(1800)
const memberText = await memberPage.evaluate(() => document.body.textContent ?? "")
const leaked = ["Helio Freight", "Lumen Field Co", "Vesper & Rye", "Kite & Co", "Atlas Field Notes", "Northgate Industrial", "Northgate Digital"].filter((name) =>
  memberText.includes(name),
)
const memberApi = await memberPage.evaluate(async () => {
  const response = await fetch("/api/corporate/structure")
  return { status: response.status, body: await response.json() }
})
const memberWrite = await memberPage.evaluate(async () => {
  const response = await fetch("/api/corporate/structure", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "add", name: "X", code: "XX", entityType: "SPV", jurisdiction: "DE", parentId: "ent_apex", ownershipPct: 100, votingPct: 100 }),
  })
  return { status: response.status, body: await response.json() }
})
console.log(JSON.stringify({ leaked, memberEntities: memberApi.body.entities?.length, memberEdges: memberApi.body.edges?.length, memberWrite }, null, 2))
if (leaked.length) throw new Error(`the member's page named ${leaked.join(", ")}`)
if (memberApi.body.entities?.length !== 1) throw new Error(`the member's API sent ${memberApi.body.entities?.length} entities`)
if (memberWrite.status !== 403) throw new Error(`a member's write answered ${memberWrite.status}`)
await shot(memberPage, "05-corporate-hierarchy-member-wall", true)
console.log("05 member wall")

await browser.close()
console.log("done")
