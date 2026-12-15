import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * Screenshots for the UX and chart pass.
 *
 * Numbered in the order a person meets them, prefixed `chart-` where the subject
 * is a chart. The same files go to the bot store and to /opt/cursor/artifacts.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/holdco-shots-v4"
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

/* ---- owner, the overview ------------------------------------------------ */
const owner = await context()
await signIn(owner, "hm_alan")
const page = await owner.newPage()
await page.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await page.waitForTimeout(2200)
await shot(page, "01-company-overview-owner")
await shot(page, "chart-01-company-overview-charts", true)
console.log("01 company overview (owner)")

/* ---- the waterfall ------------------------------------------------------ */
const bridge = page.locator("text=P&L bridge").first()
await bridge.scrollIntoViewIfNeeded()
await page.waitForTimeout(600)
await shot(page, "chart-02-pl-waterfall")
console.log("chart-02 waterfall")

/* ---- KPI bullets -------------------------------------------------------- */
const bullets = page.locator("text=KPIs against target").first()
await bullets.scrollIntoViewIfNeeded()
await page.waitForTimeout(500)
await shot(page, "chart-03-kpi-bullets")
console.log("chart-03 bullets")

/* ---- a tooltip on hover ------------------------------------------------- */
const plot = page.locator("figure svg").first()
const box = await plot.boundingBox()
if (box) {
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.5)
  await page.waitForTimeout(700)
  await shot(page, "chart-04-tooltip-on-hover")
  console.log("chart-04 tooltip")
}

/* ---- expanded view ------------------------------------------------------ */
await page.mouse.move(10, 10)
const expand = page.locator('button[title="Expand"]').first()
await expand.click()
await page.waitForTimeout(900)
await shot(page, "chart-05-expanded-view")
await page.keyboard.press("Escape")
await page.waitForTimeout(400)
console.log("chart-05 expanded")

/* ---- small multiples on the statements desk ---------------------------- */
await page.goto(`${BASE}/holdings/h_northgate`, { waitUntil: "networkidle" })
await page.waitForTimeout(1500)
await shot(page, "chart-06-small-multiples")
console.log("chart-06 small multiples")

/* ---- an add form + an edit sheet with validation ----------------------- */
await page.goto(`${BASE}/scenarios`, { waitUntil: "networkidle" })
await page.waitForTimeout(900)
await page.locator("text=New scenario").first().click()
await page.waitForTimeout(600)
await page.locator('input[name="name"], form input').first().fill("")
await shot(page, "chart-07-scenario-create-form")
console.log("chart-07 scenario create form")

await page.locator('button[type="submit"]').first().click()
await page.waitForTimeout(700)
await shot(page, "08-edit-sheet-with-validation")
console.log("08 validation")

await page.keyboard.press("Escape")
await page.waitForTimeout(400)

/* ---- saved views in use ------------------------------------------------ */
await page.goto(`${BASE}/kpis`, { waitUntil: "networkidle" })
await page.waitForTimeout(900)
await page.locator("text=Save view").first().click()
await page.waitForTimeout(300)
await page.locator('input[aria-label="Name this view"]').fill("Undefined only")
await page.keyboard.press("Enter")
await page.waitForTimeout(600)
await shot(page, "09-saved-views-in-use")
console.log("09 saved views")

/* ---- mobile: the table folds its columns ------------------------------- */
const phone = await context({ width: 390, height: 844 })
await signIn(phone, "hm_alan")
const phonePage = await phone.newPage()
await phonePage.goto(`${BASE}/work`, { waitUntil: "networkidle" })
await phonePage.waitForTimeout(1500)
await shot(phonePage, "10-mobile-table-column-collapse")
console.log("10 mobile table")
await phonePage.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await phonePage.waitForTimeout(1800)
await shot(phonePage, "chart-08-mobile-overview")
console.log("chart-08 mobile overview")

/* ---- a member sees their own company as home --------------------------- */
const member = await context({ width: 1440, height: 900 })
await signIn(member, "hm_elena")
const memberPage = await member.newPage()
await memberPage.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(1800)
await shot(memberPage, "11-company-overview-member")
console.log("11 overview (member)")

/* ---- a member blocked from another company ---------------------------- */
await memberPage.goto(`${BASE}/companies/c_helio`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(800)
await shot(memberPage, "12-member-blocked-from-another-company")
console.log("12 member blocked")

/* ---- and the same refusal at the write, not only at the page ---------- */
const refusal = await memberPage.evaluate(async () => {
  const response = await fetch("/api/ops/edit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ collection: "work", kind: "create", companyId: "c_helio", values: { title: "Cross the wall" } }),
  })
  return { status: response.status, body: await response.json() }
})
console.log("write refused:", JSON.stringify(refusal))

/* ---- the same member's own company: every action, profile locked ----- */
await memberPage.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(1600)
const gated = await memberPage.evaluate(() => {
  const buttons = [...document.querySelectorAll("button")]
  const profile = buttons.find((b) => b.textContent.trim() === "Edit profile")
  const task = buttons.find((b) => b.textContent.trim() === "Add task")
  return {
    profileDisabled: profile ? profile.disabled : null,
    profileTitle: profile?.getAttribute("title") ?? null,
    taskDisabled: task ? task.disabled : null,
  }
})
console.log("member controls:", JSON.stringify(gated))
await memberPage.screenshot({
  path: `${OUT}/13-member-actions-gated-on-their-own-company.png`,
  clip: { x: 200, y: 60, width: 1200, height: 340 },
})
console.log("13 member gated controls")

await browser.close()
console.log("done")
