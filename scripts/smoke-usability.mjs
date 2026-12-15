import { chromium } from "playwright"

/**
 * Smoke check for the two usability additions that cannot be proven by a unit
 * test: that the global search opens and filters, and that a delete leaves an undo
 * toast which actually puts the row back.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chrome" })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addInitScript(() => {
  try {
    sessionStorage.setItem("holdco-boot-tab", "1")
    localStorage.setItem("holdco-boot-seen", "1")
  } catch {}
})
const signed = await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
if (!signed.ok()) throw new Error(`sign-in failed: ${signed.status()}`)

const page = await ctx.newPage()
const problems = []
page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`))
page.on("console", (message) => {
  if (message.type() === "error") problems.push(`console: ${message.text()}`)
})

await page.goto(`${BASE}/work`, { waitUntil: "domcontentloaded" })
await page.waitForTimeout(1500)

// ---- global search -------------------------------------------------------
await page.keyboard.press("Control+k")
// Wait for the dialog itself rather than a fixed delay: the palette focuses its
// input a tick after mounting, and a fixed delay made this check flaky.
const dialogBox = page.locator('[role="dialog"][aria-label="Search everything"]')
await dialogBox.waitFor({ state: "visible", timeout: 4000 }).catch(() => {})
const dialog = await dialogBox.count()
console.log("search opened:", dialog === 1)
await page.keyboard.type("vesper")
await page.waitForTimeout(500)
const hits = await page.locator('[role="dialog"] button').count()
console.log("search hits for 'vesper':", hits)
const firstLabel = await page.locator('[role="dialog"] button').nth(1).innerText().catch(() => "")
console.log("top hit:", firstLabel.split("\n")[0])
await page.keyboard.press("Escape")
await page.waitForTimeout(400)
console.log("search closed:", (await page.locator('[role="dialog"][aria-label="Search everything"]').count()) === 0)

// ---- undo toast on delete ------------------------------------------------
const before = await page.evaluate(() => {
  const raw = localStorage.getItem("holdco-terminal-v1")
  const parsed = raw ? JSON.parse(raw) : {}
  return (parsed.state?.work ?? []).length
})

// Press the first Del in a work card, then accept the confirm if one appears.
const del = page.locator("button", { hasText: /^Del$/ }).first()
const hadDel = (await del.count()) > 0
if (hadDel) {
  await del.click({ force: true })
  await page.waitForTimeout(700)
}
const afterDelete = await page.evaluate(() => {
  const raw = localStorage.getItem("holdco-terminal-v1")
  const parsed = raw ? JSON.parse(raw) : {}
  return (parsed.state?.work ?? []).length
})

const toast = await page.locator('[role="status"]').filter({ hasText: "Put it back" }).count()
console.log("work rows before:", before, "after delete:", afterDelete)
console.log("undo toast shown:", toast > 0)

let afterUndo = afterDelete
if (toast > 0) {
  await page.locator('[role="status"] button', { hasText: "Put it back" }).click()
  await page.waitForTimeout(700)
  afterUndo = await page.evaluate(() => {
    const raw = localStorage.getItem("holdco-terminal-v1")
    const parsed = raw ? JSON.parse(raw) : {}
    return (parsed.state?.work ?? []).length
  })
  console.log("after undo:", afterUndo, "restored:", afterUndo === before)
}

console.log("problems:", problems.length ? problems : "none")
await browser.close()
if (!dialog || problems.length) process.exitCode = 1
