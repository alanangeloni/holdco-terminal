import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * Screenshots for the second half of this pass: the new desks, the unified table,
 * the one-register change, the phone, and a member behind the wall.
 *
 * Numbered from 10 so they extend the earlier set rather than colliding with it.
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

// ---- Operator, desktop ----------------------------------------------------
const desk = await context()
await signIn(desk, "hm_alan")
const page = await desk.newPage()

const DESKTOPS = [
  ["/brief", "10-daily-brief", false],
  ["/notifications", "11-notifications", false],
  ["/meetings", "12-meetings-and-decisions", false],
  ["/routines", "13-routines", false],
  ["/kpis", "14-kpi-definitions", false],
  ["/documents", "15-data-room", false],
  ["/scenarios", "16-scenarios-labeled-as-scenarios", false],
  ["/goals", "17-goals-and-key-results", false],
  ["/hiring", "18-hiring-tracker", false],
  ["/audit", "19-audit-log", false],
  ["/people", "20-people-economics-linked-to-profiles", false],
  ["/operations/team/hm_elena", "21-profile-with-cost-and-allocation", false],
  ["/financials", "22-unified-table-sortable-with-csv", false],
]

for (const [path, name] of DESKTOPS) {
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" })
  await page.waitForTimeout(1800)
  await shot(page, name)
  console.log(name)
}

// ---- Phone ----------------------------------------------------------------
const phone = await context({ width: 390, height: 844 })
await signIn(phone, "hm_alan")
const phonePage = await phone.newPage()
for (const [path, name] of [
  ["/brief", "23-phone-daily-brief"],
  ["/people", "24-phone-table-scrolls-in-its-own-box"],
]) {
  await phonePage.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" })
  await phonePage.waitForTimeout(1600)
  await shot(phonePage, name)
  console.log(name)
}

// ---- A company member -----------------------------------------------------
const member = await context({ width: 1440, height: 900 })
await signIn(member, "hm_elena")
const memberPage = await member.newPage()
for (const [path, name] of [
  ["/people", "25-member-people-economics-only-their-company"],
  ["/brief", "26-member-daily-brief-scoped"],
]) {
  await memberPage.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" })
  await memberPage.waitForTimeout(1600)
  await shot(memberPage, name)
  console.log(name)
}

// A member typing a holdco-only desk is refused by the server, not the nav.
await memberPage.goto(`${BASE}/scenarios`, { waitUntil: "domcontentloaded" })
await memberPage.waitForTimeout(1400)
await shot(memberPage, "27-member-refused-at-scenarios-wall")
console.log("27-member-refused-at-scenarios-wall")

await browser.close()
