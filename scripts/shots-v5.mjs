import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * The v5b shot set: the executive desk, the table view, Lock-In, the session-init
 * sequence, a company's detail panel, the keyboard sheet, a member's scoped desk,
 * and one other style checked clean. Filenames keep the `01-` numbering the
 * original set used so the two sets compare side by side.
 *
 * It signs in through the real session route, so every frame is the frame a real
 * session sees. The boot sequence is captured by clearing the seen flags and
 * reloading, because that is the only way to see it.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/holdco-shots-v5"

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chrome" })

async function session(actorId) {
  const context = await browser.newContext({ viewport: { width: 1728, height: 1080 }, deviceScaleFactor: 1 })
  const response = await context.request.post(`${BASE}/api/ops/session`, { data: { actorId } })
  if (!response.ok()) throw new Error(`sign-in as ${actorId} failed: ${response.status()}`)
  await context.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
      localStorage.setItem("holdco-style", "warroom")
      localStorage.removeItem("holdco-mode")
    } catch {}
  })
  return context
}

const only = process.argv[2]

// 01 — the War Room, over the shoulder.
if (!only || only === "01") {
  const context = await session("hm_alan")
  const page = await context.newPage()
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
  await page.waitForSelector("[aria-label='Portfolio overview chart']", { timeout: 20000 })
  await page.waitForTimeout(1400)
  await page.screenshot({ path: `${OUT}/01-executive-desk-over-the-shoulder.png` })
  console.log("shot 01")

  // 05 — a node selected, intel drawer reading.
  const chip = page
    .locator("section:has([aria-label='Portfolio overview chart'])")
    .locator("button[title*='·']")
    .nth(2)
  if (await chip.count()) {
    await chip.click()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${OUT}/05-company-detail-panel.png` })
    console.log("shot 05")
  }

  // 02 — the command matrix.
  await page.getByRole("button", { name: "Table view" }).click()
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${OUT}/02-executive-desk-table-view.png` })
  console.log("shot 02")

  // 06 — the keyboard sheet.
  await page.keyboard.press("?")
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${OUT}/06-keyboard-shortcuts-hud.png` })
  console.log("shot 06")
  await page.keyboard.press("Escape")

  // 03 — Lock-In.
  await page.waitForTimeout(200)
  await page.keyboard.press("Shift+L")
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/03-lock-in-mode.png` })
  console.log("shot 03")

  await context.close()
}

// 04 — the clearance sequence. A fresh context with the seen flags cleared.
if (!only || only === "04") {
  const context = await browser.newContext({ viewport: { width: 1728, height: 1080 }, deviceScaleFactor: 1 })
  await context.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
  await context.addInitScript(() => {
    try {
      sessionStorage.removeItem("holdco-boot-tab")
      localStorage.removeItem("holdco-boot-seen")
      localStorage.setItem("holdco-style", "warroom")
    } catch {}
  })
  const page = await context.newPage()
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" })
  // Catch it mid-sequence: the readiness line is the last to land.
  await page.waitForSelector("[data-testid='boot-sequence']", { timeout: 10000 })
  await page.waitForTimeout(680)
  await page.screenshot({ path: `${OUT}/04-session-init-sequence.png` })
  console.log("shot 04")
  await context.close()
}

// 07 — a company member's scoped HUD.
if (!only || only === "07") {
  const context = await session("hm_elena")
  const page = await context.newPage()
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
  await page.waitForSelector("[aria-label='Portfolio overview chart']", { timeout: 20000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/07-member-scoped-desk.png` })
  console.log("shot 07")
  await context.close()
}

// 08 — another style, checked clean.
if (!only || only === "08") {
  const context = await browser.newContext({ viewport: { width: 1728, height: 1080 }, deviceScaleFactor: 1 })
  await context.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
  await context.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
      localStorage.setItem("holdco-style", "phosphor")
    } catch {}
  })
  const page = await context.newPage()
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
  await page.waitForTimeout(1400)
  await page.screenshot({ path: `${OUT}/08-other-styles-check.png` })
  console.log("shot 08")
  await context.close()
}

await browser.close()
