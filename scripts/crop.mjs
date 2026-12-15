import { chromium } from "playwright"
const BASE = "http://127.0.0.1:3847"
const OUT = "/opt/cursor/artifacts/holdco-shots-v4"
const browser = await chromium.launch({ channel: "chrome" })
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 })
await ctx.addInitScript(() => { try { sessionStorage.setItem("holdco-boot-tab","1"); localStorage.setItem("holdco-boot-seen","1") } catch {} })
await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const page = await ctx.newPage()
await page.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await page.waitForTimeout(2500)
const waterfall = page.locator("section", { hasText: "P&L bridge" }).last()
await waterfall.screenshot({ path: `${OUT}/zoom-waterfall.png` })
const kpi = page.locator("section", { hasText: "KPIs against target" }).last()
await kpi.screenshot({ path: `${OUT}/zoom-bullets.png` })
const rev = page.locator("figure", { hasText: "Revenue" }).first()
await rev.screenshot({ path: `${OUT}/zoom-line.png` })
await browser.close()
console.log("ok")
