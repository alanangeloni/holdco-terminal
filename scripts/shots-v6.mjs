import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * Screenshots for the front-office and agent-brain pass.
 *
 * Numbered in the order a reader meets them. The last one is the proof: a company
 * member's own view, with the rating desks absent from the rail and the route refused
 * by the server.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/cursor/stores/bot/holdco-shots-v6"

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()

async function context(viewport = { width: 1680, height: 1080 }) {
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

/* ---- 01: the squad board, as the owner ---------------------------------- */
const owner = await context()
await signIn(owner, "hm_alan")
const page = await owner.newPage()
await page.goto(`${BASE}/front-office`, { waitUntil: "networkidle" })
await page.waitForTimeout(2000)
await shot(page, "01-front-office-squad-board", true)
console.log("01 squad board")

/* ---- 02: a player card -------------------------------------------------- */
await page.goto(`${BASE}/front-office/p_imani`, { waitUntil: "networkidle" })
await page.waitForTimeout(2200)
await shot(page, "02-player-card-detail", true)
console.log("02 player card")

/* ---- 03: the form diagnostic on the board ------------------------------- */
await page.goto(`${BASE}/front-office`, { waitUntil: "networkidle" })
await page.waitForTimeout(1500)
const quadrant = page.locator("text=Load vs. efficiency").first()
await quadrant.scrollIntoViewIfNeeded()
await page.waitForTimeout(800)
await shot(page, "03-load-vs-efficiency-quadrant")
console.log("03 quadrant")

/* ---- 04: agent cards ---------------------------------------------------- */
await page.goto(`${BASE}/front-office/agents`, { waitUntil: "networkidle" })
await page.waitForTimeout(2000)
await shot(page, "04-agent-cards", true)
console.log("04 agent cards")

/* ---- 05: the shared agent brain ---------------------------------------- */
await page.goto(`${BASE}/operations/agent-brain`, { waitUntil: "networkidle" })
await page.waitForTimeout(2200)
await shot(page, "05-shared-agent-brain", true)
console.log("05 agent brain")

/* ---- 06: a company member, proving the wall ---------------------------- */
const member = await context({ width: 1680, height: 1080 })
await signIn(member, "hm_elena")
const memberPage = await member.newPage()
await memberPage.goto(`${BASE}/operations/team`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(1800)
await shot(memberPage, "06-member-view-no-ratings")
console.log("06 member view")

/* ---- the wall, checked rather than assumed ----------------------------- */
const railText = await memberPage.evaluate(() => document.querySelector("aside")?.textContent ?? "")
const railHasFrontOffice = /front office|player card/i.test(railText)
const routeStatus = await memberPage.evaluate(async () => {
  const page = await fetch("/front-office", { redirect: "manual" })
  return page.status
})
const apiStatus = await memberPage.evaluate(async () => {
  const squad = await fetch("/api/ratings/squad")
  const body = await squad.json().catch(() => ({}))
  return { status: squad.status, body }
})
const cardStatus = await memberPage.evaluate(async () => {
  const seat = await fetch("/api/ratings/seat?id=p_elena")
  return { status: seat.status, body: await seat.json().catch(() => ({})) }
})
console.log(
  JSON.stringify(
    { railHasFrontOffice, routeStatus, apiStatus, cardStatus },
    null,
    2,
  ),
)

if (railHasFrontOffice) throw new Error("the member's rail still shows a front-office desk")
if (apiStatus.status !== 403) throw new Error(`the ratings API answered ${apiStatus.status} to a member`)
if (cardStatus.status !== 403) throw new Error(`a seat card answered ${cardStatus.status} to a member`)

/* ---- the same page as the owner, for the side-by-side proof ------------ */
await page.goto(`${BASE}/operations/team`, { waitUntil: "networkidle" })
await page.waitForTimeout(1200)
const ownerRail = await page.evaluate(() => document.querySelector("aside")?.textContent ?? "")
console.log("owner rail has front office:", /front office/i.test(ownerRail))

await browser.close()
console.log("done")
