import { chromium } from "playwright"

/**
 * A quick smoke check on the pages this pass touched: no console errors, the
 * console opens and navigates with the keyboard, the boot sequence is skippable,
 * and reduced motion leaves nothing animating.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chrome" })
const problems = []

async function context(options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
  await ctx.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
    } catch {}
  })
  const response = await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
  if (!response.ok()) throw new Error(`sign-in failed: ${response.status()}`)
  return ctx
}

const ctx = await context()
const page = await ctx.newPage()
page.on("console", (message) => {
  if (message.type() === "error") problems.push(`console: ${message.text()}`)
})
page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`))

for (const path of ["/", "/capital", "/holdings", "/operations/who", "/financials", "/styles", "/companies/c_vesper"]) {
  const started = Date.now()
  const response = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" })
  const ms = Date.now() - started
  if (!response || response.status() !== 200) problems.push(`${path}: status ${response?.status()}`)
  const horizontal = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (horizontal > 2) problems.push(`${path}: ${horizontal}px horizontal overflow`)
  console.log(`${path} ${ms}ms`)
}

// Operator console: open with the keyboard, filter, and land on a company.
await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
await page.keyboard.press("Control+k")
await page.waitForSelector('[aria-label="Operator console"]', { timeout: 4000 })
await page.keyboard.type("helio")
await page.waitForTimeout(250)
await page.keyboard.press("Enter")
await page.waitForTimeout(900)
if (!page.url().includes("/companies/c_helio")) problems.push(`console navigation landed on ${page.url()}`)

// A skip key closes the cold start before it finishes.
const cold = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await cold.addInitScript(() => {
  try {
    sessionStorage.removeItem("holdco-boot-tab")
    localStorage.removeItem("holdco-boot-seen")
  } catch {}
})
await cold.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const boot = await cold.newPage()
await boot.goto(`${BASE}/`, { waitUntil: "domcontentloaded" })
try {
  await boot.waitForSelector('[data-testid="boot-sequence"]', { state: "visible", timeout: 5000 })
} catch {
  problems.push("boot sequence did not play on a cold start")
}
await boot.keyboard.press("x")
await boot.waitForTimeout(700)
if (await boot.locator('[data-testid="boot-sequence"]').count()) problems.push("boot sequence did not dismiss on a key")
await cold.close()

// Reduced motion: the boot sequence should clear almost immediately.
const calm = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
await calm.addInitScript(() => {
  try {
    sessionStorage.removeItem("holdco-boot-tab")
    localStorage.removeItem("holdco-boot-seen")
  } catch {}
})
await calm.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const calmPage = await calm.newPage()
calmPage.on("pageerror", (error) => problems.push(`reduced-motion pageerror: ${error.message}`))
await calmPage.goto(`${BASE}/`, { waitUntil: "domcontentloaded" })
// Reduced motion still gets one static frame stating the clearance, then it is gone.
await calmPage.waitForTimeout(2000)
if (await calmPage.locator('[data-testid="boot-sequence"]').count()) problems.push("boot sequence lingered under reduced motion")
const animations = await calmPage.evaluate(() =>
  document.getAnimations().filter((animation) => animation.playState === "running").length,
)
if (animations > 0) problems.push(`${animations} animations still running under reduced motion`)
await calm.close()

await browser.close()
if (problems.length) {
  console.log("PROBLEMS:")
  for (const problem of problems) console.log(` - ${problem}`)
  process.exitCode = 1
} else {
  console.log("smoke ok")
}
