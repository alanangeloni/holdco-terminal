import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * Screenshots for the War Room pass. Each file is numbered in the order a person
 * would experience it: the way in, the situation room, the cockpit, the console,
 * the unit board, a table-heavy book, the phone, and a walled member.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/shots-v2"
const CHANNEL = process.env.SHOT_CHANNEL ?? "chrome"

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch({ channel: CHANNEL })
const shot = (page, name, fullPage = false) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage })

async function signIn(context, actorId) {
  const response = await context.request.post(`${BASE}/api/ops/session`, { data: { actorId } })
  if (!response.ok()) throw new Error(`sign-in as ${actorId} failed: ${response.status()}`)
}

function seenAlready() {
  try {
    localStorage.setItem("holdco-boot-seen", "1")
  } catch {
    // A context with no storage still screenshots; the overlay just plays.
  }
}

// ---- Operator (holdco owner), desktop -------------------------------------
const desktop = await browser.newContext({ viewport: { width: 1680, height: 1050 }, deviceScaleFactor: 1 })
await signIn(desktop, "hm_alan")
const page = await desktop.newPage()

// 1-3 — the way in, three frames of the same cold start.
await page.goto(`${BASE}/switch`, { waitUntil: "domcontentloaded" })
await page.evaluate(() => {
  localStorage.removeItem("holdco-boot-seen")
  sessionStorage.removeItem("holdco-boot-tab")
})
await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" })
await page.waitForSelector('[data-testid="boot-sequence"]', { state: "visible", timeout: 8000 })
// The sequence takes ~2.4s in full mode; sample three beats inside it, allowing
// for screenshot latency rather than assuming it is free. The first beat is far
// enough in that the first few checks are already printed.
await page.waitForTimeout(420)
const bootStart = Date.now()
await shot(page, "01-boot-system-checks-cold-start")
for (const [at, name] of [
  [1150, "02-boot-clearance-resolved"],
  [2050, "03-boot-operator-authenticated"],
]) {
  const wait = at - (Date.now() - bootStart)
  if (wait > 0) await page.waitForTimeout(wait)
  await shot(page, name)
}
await page.waitForSelector('[data-testid="boot-sequence"]', { state: "detached", timeout: 8000 }).catch(() => {})
await page.waitForTimeout(800)

// 4-5 — the war room at first paint, then in full.
await shot(page, "04-command-war-room-first-paint")
await page.waitForTimeout(1100)
await shot(page, "05-command-war-room", true)

// 6 — the war room at the allocation cockpit and agent ops.
await page.locator("text=Allocation cockpit").first().scrollIntoViewIfNeeded()
await page.waitForTimeout(800)
await shot(page, "06-war-room-allocation-cockpit-and-agent-ops")

// 7 — the capital cockpit on the capital desk.
await page.goto(`${BASE}/capital`, { waitUntil: "networkidle" })
await page.waitForTimeout(1200)
await shot(page, "07-capital-allocation-cockpit", true)

// 8-9 — the operator console, empty and filtered.
await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
await page.waitForTimeout(900)
await page.keyboard.press("Control+k")
await page.waitForSelector('[aria-label="Operator console"]', { timeout: 5000 })
await page.waitForTimeout(400)
await shot(page, "08-operator-console")
await page.keyboard.type("vesp")
await page.waitForTimeout(350)
await shot(page, "09-operator-console-filtered-company")
await page.keyboard.press("Escape")

// 10 — the agent unit-status board.
await page.goto(`${BASE}/operations/who`, { waitUntil: "networkidle" })
await page.waitForTimeout(1400)
await shot(page, "10-agent-unit-status-board", true)

// 11 — a table-heavy finance page.
await page.goto(`${BASE}/financials`, { waitUntil: "networkidle" })
await page.waitForTimeout(1200)
await shot(page, "11-finance-statements-table", true)

// 12 — every style still available, plus the ops settings strip.
await page.goto(`${BASE}/styles`, { waitUntil: "networkidle" })
await page.waitForTimeout(700)
await shot(page, "12-styles-war-room-plus-every-look")
await desktop.close()

// 13 — a previous look still rendering the same war room.
const legacy = await browser.newContext({ viewport: { width: 1680, height: 1050 } })
await legacy.addInitScript(seenAlready)
await legacy.addInitScript(() => {
  try {
    sessionStorage.setItem("holdco-boot-tab", "1")
    localStorage.setItem("holdco-style", "terminal")
  } catch {}
})
await signIn(legacy, "hm_alan")
const old = await legacy.newPage()
await old.goto(`${BASE}/`, { waitUntil: "networkidle" })
await old.waitForTimeout(1500)
await shot(old, "13-previous-terminal-look-still-works")
await legacy.close()

// 14-15 — the same war room on a phone.
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await phone.addInitScript(seenAlready)
await phone.addInitScript(() => {
  try {
    sessionStorage.setItem("holdco-boot-tab", "1")
  } catch {}
})
await signIn(phone, "hm_alan")
const small = await phone.newPage()
await small.goto(`${BASE}/`, { waitUntil: "networkidle" })
await small.waitForTimeout(1600)
await shot(small, "14-mobile-war-room")
await shot(small, "15-mobile-war-room-full-page", true)
await phone.close()

// 16-17 — a company-scoped member: the walls still hold on the new surfaces.
const member = await browser.newContext({ viewport: { width: 1680, height: 1050 } })
await member.addInitScript(seenAlready)
await member.addInitScript(() => {
  try {
    sessionStorage.setItem("holdco-boot-tab", "1")
  } catch {}
})
await signIn(member, "hm_elena")
const scoped = await member.newPage()
await scoped.goto(`${BASE}/`, { waitUntil: "networkidle" })
await scoped.waitForTimeout(1600)
await shot(scoped, "16-member-command-walls-hold", true)
await scoped.goto(`${BASE}/capital`, { waitUntil: "networkidle" })
await scoped.waitForTimeout(800)
await shot(scoped, "17-member-wall-on-holdco-desk")
await member.close()

await browser.close()
console.log(`shots written to ${OUT}`)
