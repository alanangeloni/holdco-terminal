import { chromium } from "playwright"
const BASE = "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: "chrome" })
const c = await browser.newContext({ viewport: { width: 1440, height: 950 } })
await c.addInitScript(() => { try { sessionStorage.setItem("holdco-boot-tab","1"); localStorage.setItem("holdco-boot-seen","1") } catch {} })
await c.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const page = await c.newPage()
await page.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await page.waitForTimeout(1800)

// Create a KPI from the overview
await page.getByRole("button", { name: "Add KPI" }).click()
await page.waitForTimeout(500)
const inputs = page.locator('[data-slot="sheet-content"] input')
await inputs.nth(0).fill("Probe KPI")
await page.locator('[data-slot="sheet-content"] button[type="submit"]').click()
await page.waitForTimeout(1500)

const state = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem("holdco-terminal-v1")).state
  return {
    kpi: raw.kpis.filter((k) => k.name === "Probe KPI").map((k) => k.name),
    audit: raw.auditLog.slice(0, 3).map((a) => `${a.kind}: ${a.summary}`),
    activity: raw.activity.slice(0, 2).map((a) => a.message),
  }
})
console.log(JSON.stringify(state, null, 1))

// Now archive it and check the undo toast
await page.getByRole("button", { name: "Edit profile" }).click()
await page.waitForTimeout(500)
const hasArchive = await page.locator('[data-slot="sheet-content"] button', { hasText: "Archive" }).count()
console.log("profile sheet has archive:", hasArchive)
await page.keyboard.press("Escape")
await browser.close()
