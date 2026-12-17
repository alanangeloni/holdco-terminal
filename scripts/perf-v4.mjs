import { chromium } from "playwright"

/**
 * Bundle and paint measurement for the chart pass.
 *
 * It measures the JavaScript a cold navigation actually transfers, on a chart-free
 * route and on chart-heavy ones, against the branch point on the same machine.
 *
 * Both sides load the charting library on every route already: the analyst desk
 * mounts a host in the shell and its chart module imports the library eagerly, so
 * the library is in the first payload whether or not a page draws anything. That
 * is pre-existing and belongs to the analyst pass, which this one does not touch.
 * What this measures is therefore the delta this pass adds on top, not whether the
 * library is lazy — it is not, on either side.
 */

const ROUTES = ["/wiki", "/styles", "/financials", "/treasury", "/companies/c_northglass", "/"]
const BEFORE = process.env.PERF_BEFORE ?? "http://127.0.0.1:3858"
const AFTER = process.env.PERF_AFTER ?? "http://127.0.0.1:3857"

const browser = await chromium.launch({ channel: "chrome" })

async function measure(base) {
  const rows = []
  for (const path of ROUTES) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.addInitScript(() => {
      try {
        sessionStorage.setItem("holdco-boot-tab", "1")
        localStorage.setItem("holdco-boot-seen", "1")
        localStorage.setItem("holdco-style", "warroom")
      } catch {}
    })
    await ctx.request.post(`${base}/api/ops/session`, { data: { actorId: "hm_alan" } })
    const page = await ctx.newPage()
    let js = 0
    const seen = new Set()
    page.on("response", async (response) => {
      const url = response.url()
      if (!url.includes("/_next/static/") || seen.has(url)) return
      seen.add(url)
      if (!/\.js(\?|$)/.test(url)) return
      try {
        const body = await response.body()
        js += body.length
      } catch {}
    })
    const start = Date.now()
    await page.goto(`${base}${path}`, { waitUntil: "networkidle" })
    const ready = Date.now() - start
    await page.waitForTimeout(1200)
    const nodes = await page.evaluate(() => document.querySelectorAll("*").length)
    rows.push({ path, jsKb: Math.round(js / 1024), ready, nodes })
    await ctx.close()
  }
  return rows
}

const before = await measure(BEFORE)
const after = await measure(AFTER)
console.log("route                        js before   js after   nodes before  nodes after")
for (let index = 0; index < ROUTES.length; index += 1) {
  const b = before[index]
  const a = after[index]
  console.log(
    `${b.path.padEnd(28)} ${String(b.jsKb).padStart(6)}kB  ${String(a.jsKb).padStart(7)}kB   ${String(b.nodes).padStart(8)}   ${String(a.nodes).padStart(8)}`,
  )
}
await browser.close()
