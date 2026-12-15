import { chromium } from "playwright"
const BASE = "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: "chrome" })
const ctx = await browser.newContext({ viewport: { width: 1680, height: 1050 } })
await ctx.addInitScript(() => { try { sessionStorage.setItem("holdco-boot-tab","1"); localStorage.setItem("holdco-boot-seen","1") } catch {} })
await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
const page = await ctx.newPage()
await page.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await page.waitForTimeout(2500)
const out = await page.evaluate(() => {
  const figs = [...document.querySelectorAll("figure")]
  const target = figs[figs.length - 1]
  return {
    lastCap: target.querySelector("figcaption")?.textContent?.slice(0,60),
    bars: target.querySelectorAll(".recharts-bar-rectangle").length,
    texts: [...target.querySelectorAll("svg text")].map(t=>t.textContent).slice(0,14),
  }
})
console.log(JSON.stringify(out, null, 1))
await browser.close()
