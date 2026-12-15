import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"
const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/holdco-shots-v4"
await mkdir(OUT, { recursive: true })
const browser = await chromium.launch({ channel: "chrome" })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
await ctx.addInitScript(() => { try { sessionStorage.setItem("holdco-boot-tab","1"); localStorage.setItem("holdco-boot-seen","1"); localStorage.setItem("holdco-style","warroom") } catch {} })
await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const page = await ctx.newPage()
await page.goto(`${BASE}/assets`, { waitUntil: "networkidle" })
await page.waitForTimeout(2200)
const panel = page.locator("section", { hasText: "Register" }).last()
await panel.scrollIntoViewIfNeeded()
await page.waitForTimeout(500)
await page.screenshot({ path: `${OUT}/10-mobile-table-column-collapse.png` })
await browser.close()
console.log("ok")
