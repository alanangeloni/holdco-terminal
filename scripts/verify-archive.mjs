import { chromium } from "playwright"
const BASE = "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: "chrome" })
const c = await browser.newContext({ viewport: { width: 1440, height: 950 } })
await c.addInitScript(() => { try { sessionStorage.setItem("holdco-boot-tab","1"); localStorage.setItem("holdco-boot-seen","1") } catch {} })
await c.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const page = await c.newPage()
page.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 200)))
await page.goto(`${BASE}/assets`, { waitUntil: "networkidle" })
await page.waitForTimeout(2000)
const before = await page.evaluate(() => JSON.parse(localStorage.getItem("holdco-terminal-v1")).state.assets.length)
const rowText = await page.locator("section", { hasText: "Register" }).last().innerText()
console.log("assets before:", before, "| list mentions Dispatch patent:", rowText.includes("Dispatch patent"))

// Archive the first asset through the sheet
await page.getByRole("button", { name: "Edit" }).first().click()
await page.waitForTimeout(600)
await page.locator('[data-slot="sheet-content"] button', { hasText: "Archive" }).click()
await page.waitForTimeout(1600)

const after = await page.evaluate(() => {
  const state = JSON.parse(localStorage.getItem("holdco-terminal-v1")).state
  return { count: state.assets.length, archived: state.assets.filter((a) => a.archived).map((a) => a.name) }
})
console.log("assets after:", JSON.stringify(after))

const toast = await page.locator('[role="status"]').innerText().catch(() => "")
console.log("undo toast:", JSON.stringify(toast.slice(0, 100)))

// Put it back
const putBack = page.getByRole("button", { name: "Put it back" })
if (await putBack.count()) {
  await putBack.click()
  await page.waitForTimeout(1200)
  const restored = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("holdco-terminal-v1")).state
    return state.assets.filter((a) => a.archived).length
  })
  console.log("still archived after undo:", restored)
}
await browser.close()
