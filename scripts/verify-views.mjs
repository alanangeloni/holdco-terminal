import { chromium } from "playwright"
const BASE = "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: "chrome" })
const c = await browser.newContext({ viewport: { width: 1440, height: 950 } })
await c.addInitScript(() => { try { sessionStorage.setItem("holdco-boot-tab","1"); localStorage.setItem("holdco-boot-seen","1") } catch {} })
await c.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const page = await c.newPage()
page.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 200)))
await page.goto(`${BASE}/kpis`, { waitUntil: "networkidle" })
await page.waitForTimeout(2000)

// Filter, search, sort, then save the view.
await page.getByRole("button", { name: /^Alerting/ }).click()
await page.waitForTimeout(400)
await page.locator('input[placeholder="Filter by KPI or company"]').fill("churn")
await page.waitForTimeout(500)
await page.getByRole("button", { name: "Save view" }).click()
await page.waitForTimeout(300)
await page.locator('input[aria-label="Name this view"]').fill("Churn that is alerting")
await page.keyboard.press("Enter")
await page.waitForTimeout(900)

const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("holdco-terminal-v1")).state.savedViews)
console.log("saved views:", JSON.stringify(saved.map((v) => ({ name: v.name, href: v.href, query: v.query }))))

// Clear the state, then apply the view again.
await page.locator('input[placeholder="Filter by KPI or company"]').fill("")
await page.getByRole("button", { name: /^Alerting/ }).click()
await page.waitForTimeout(400)
await page.selectOption('select[aria-label="Saved views"]', { label: "Churn that is alerting" })
await page.waitForTimeout(700)
const applied = await page.evaluate(() => ({
  query: document.querySelector('input[placeholder="Filter by KPI or company"]').value,
  pressed: [...document.querySelectorAll('button[aria-pressed="true"]')].map((b) => b.textContent.trim()),
}))
console.log("applied:", JSON.stringify(applied))

// Rename it.
await page.getByRole("button", { name: "Rename" }).click()
await page.waitForTimeout(300)
await page.locator('input[aria-label="Rename this view"]').fill("Churn alerts")
await page.keyboard.press("Enter")
await page.waitForTimeout(800)
const renamed = await page.evaluate(() => JSON.parse(localStorage.getItem("holdco-terminal-v1")).state.savedViews.map((v) => v.name))
console.log("after rename:", JSON.stringify(renamed))

// Delete it.
await page.getByRole("button", { name: "Unsave" }).click()
await page.waitForTimeout(700)
const left = await page.evaluate(() => JSON.parse(localStorage.getItem("holdco-terminal-v1")).state.savedViews.length)
console.log("after unsave:", left)
await browser.close()
