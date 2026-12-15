import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * Screenshots for this pass: the regrouped rail, the reserved slots, and the one
 * desk whose duplicate display was consolidated. Numbered in the order a person
 * would meet them.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/holdco-shots-v3"
const CHANNEL = process.env.SHOT_CHANNEL ?? "chrome"

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch({ channel: CHANNEL })

async function context(viewport = { width: 1680, height: 1050 }) {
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

// ---- Holdco owner, desktop -------------------------------------------------
const desk = await context()
await signIn(desk, "hm_alan")
const page = await desk.newPage()

for (const [path, name] of [
  ["/", "01-command-war-room-grouped-navigation"],
  ["/demand", "02-customers-math-kpi-table-now-a-compact-reference"],
  ["/scorecard", "03-scorecard-canonical-home-of-the-kpi-table"],
  ["/books", "04-books-reserved-slot-in-progress"],
  ["/bi", "05-ask-the-book-reserved-slot-in-progress"],
  ["/financials", "06-statements-charts-load-after-first-paint"],
]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" })
  await page.waitForTimeout(900)
  await shot(page, name)
  console.log(name)
}

// ---- War Room is still the default look, and the rail still narrows --------
await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
await page.waitForTimeout(700)
const style = await page.evaluate(() => document.documentElement.dataset.style)
console.log("default style:", style)

// ---- A company member sees the narrowed rail ------------------------------
const member = await context({ width: 1440, height: 900 })
await signIn(member, "hm_elena")
const memberPage = await member.newPage()
await memberPage.goto(`${BASE}/`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(900)
await shot(memberPage, "07-member-scoped-rail-holdco-desks-hidden")
console.log("07-member-scoped-rail-holdco-desks-hidden")

// A member typing the Books URL is refused by the server, not the nav.
await memberPage.goto(`${BASE}/books`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(600)
const walled = await memberPage.locator("text=Access wall").count()
console.log("member /books walled:", walled > 0)
await shot(memberPage, "08-member-refused-at-the-books-wall")

// ---- Phone --------------------------------------------------------------
const phone = await context({ width: 390, height: 844 })
await signIn(phone, "hm_alan")
const phonePage = await phone.newPage()
await phonePage.goto(`${BASE}/demand`, { waitUntil: "networkidle" })
await phonePage.waitForTimeout(900)
await shot(phonePage, "09-phone-customers-math")
console.log("09-phone-customers-math")

await browser.close()
