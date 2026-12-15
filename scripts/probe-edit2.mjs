import { chromium } from "playwright"
const BASE = "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: "chrome" })
const c = await browser.newContext({ viewport: { width: 1440, height: 950 } })
await c.addInitScript(() => { try { sessionStorage.setItem("holdco-boot-tab","1"); localStorage.setItem("holdco-boot-seen","1") } catch {} })
await c.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const page = await c.newPage()
page.on("console", (m) => console.log("CONSOLE", m.type(), m.text().slice(0, 300)))
await page.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await page.waitForTimeout(2000)
const before = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem("holdco-terminal-v1"))
  return raw.state.work.length
})
console.log("work before:", before)
await page.getByRole("button", { name: "Add task" }).click()
await page.waitForTimeout(600)
await page.locator('[data-slot="sheet-content"] input').first().fill("Probe two")
await page.locator('[data-slot="sheet-content"] button[type="submit"]').click()
await page.waitForTimeout(2500)
const after = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem("holdco-terminal-v1"))
  const rows = raw.state.work
  return { count: rows.length, tail: rows.slice(-2).map((r) => ({ t: r.title, c: r.companyId })) }
})
console.log("work after:", JSON.stringify(after))
await browser.close()
