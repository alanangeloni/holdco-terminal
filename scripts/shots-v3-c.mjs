import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * The last three: global search open with results, the undo toast after a delete,
 * and a member's scoped search proving the wall holds.
 */
const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/holdco-shots-v3"
await mkdir(OUT, { recursive: true })

const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chrome" })

async function ctxFor(actorId, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  await ctx.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
      localStorage.setItem("holdco-style", "warroom")
    } catch {}
  })
  await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId } })
  return ctx
}

// ---- owner: search + undo ------------------------------------------------
const owner = await ctxFor("hm_alan")
const page = await owner.newPage()
await page.goto(`${BASE}/work`, { waitUntil: "domcontentloaded" })
await page.waitForTimeout(1600)

await page.keyboard.press("Control+k")
await page.locator('[role="dialog"][aria-label="Search everything"]').waitFor({ state: "visible", timeout: 5000 })
await page.keyboard.type("vesper")
await page.waitForTimeout(700)
await page.screenshot({ path: `${OUT}/28-global-search-across-every-desk.png` })
console.log("28-global-search-across-every-desk")
await page.keyboard.press("Escape")
await page.waitForTimeout(400)

const del = page.locator("button", { hasText: /^Del$/ }).first()
if ((await del.count()) > 0) {
  await del.click({ force: true })
  await page.waitForTimeout(900)
}
await page.screenshot({ path: `${OUT}/29-undo-toast-after-a-delete.png` })
console.log("29-undo-toast-after-a-delete")

// ---- member: search respects the wall ------------------------------------
const member = await ctxFor("hm_elena")
const mp = await member.newPage()
await mp.goto(`${BASE}/`, { waitUntil: "domcontentloaded" })
await mp.waitForTimeout(1600)
await mp.keyboard.press("Control+k")
await mp.locator('[role="dialog"][aria-label="Search everything"]').waitFor({ state: "visible", timeout: 5000 })
// A company this member may not see, asked for by its exact name.
await mp.keyboard.type("Helio Freight")
await mp.waitForTimeout(700)
const hits = await mp.locator('[role="dialog"] button').count()
console.log("member hits for a hidden company:", hits)
await mp.screenshot({ path: `${OUT}/30-member-search-cannot-find-a-walls-company.png` })
console.log("30-member-search-cannot-find-a-walls-company")

await browser.close()
