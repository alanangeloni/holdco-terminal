import { chromium } from "playwright"
import { mkdir, writeFile } from "node:fs/promises"

/**
 * Per-route performance probe.
 *
 * For each route it opens a fresh browser context (empty cache), signs in, and
 * measures a cold load: wall-clock navigation, DOMContentLoaded, FCP, LCP, total
 * JS transferred, long-task time and DOM node count - then a client-side
 * navigation, to measure what moving between desks actually costs.
 *
 * Numbers land in a JSON file so the before/after comparison in docs/AUDIT.md is
 * reproducible rather than remembered.
 *
 *   node scripts/perf.mjs before
 *   node scripts/perf.mjs after
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const LABEL = process.argv[2] ?? "run"
const OUT_DIR = process.env.PERF_OUT ?? "/opt/cursor/artifacts/perf"
const ROUTES = process.env.PERF_ROUTES?.split(",").filter(Boolean).length
  ? process.env.PERF_ROUTES.split(",").filter(Boolean)
  : ["/", "/financials", "/capital", "/holdings", "/operations/who", "/companies/c_vesper", "/work", "/wiki"]

await mkdir(OUT_DIR, { recursive: true })
const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chrome" })

async function measure(route) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await ctx.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
      localStorage.setItem("holdco-style", "warroom")
    } catch {}
  })
  const response = await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
  if (!response.ok()) throw new Error(`sign-in failed: ${response.status()}`)

  const page = await ctx.newPage()
  const cdp = await ctx.newCDPSession(page)
  await cdp.send("Network.enable")
  const types = new Map()
  let script = 0
  let total = 0
  let requests = 0
  cdp.on("Network.responseReceived", ({ requestId, type }) => types.set(requestId, type))
  cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
    total += encodedDataLength
    requests += 1
    if (String(types.get(requestId)).toLowerCase() === "script") script += encodedDataLength
  })

  const started = Date.now()
  await page.goto(`${BASE}${route}`, { waitUntil: "load" })
  const coldNavigateMs = Date.now() - started
  await page.waitForSelector("main", { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(700)

  const metrics = await page.evaluate(async () => {
    const nav = performance.getEntriesByType("navigation")[0]
    const paints = performance.getEntriesByType("paint")
    const fcp = paints.find((entry) => entry.name === "first-contentful-paint")?.startTime ?? null
    const lcp = await new Promise((resolve) => {
      if (!("PerformanceObserver" in window)) return resolve(null)
      let last = null
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) last = entry.startTime
        })
        observer.observe({ type: "largest-contentful-paint", buffered: true })
        setTimeout(() => {
          observer.disconnect()
          resolve(last)
        }, 250)
      } catch {
        resolve(null)
      }
    })
    const longTasks = performance.getEntriesByType("longtask") ?? []

    // The number a code split is meant to move: script bytes that had to arrive
    // before the first paint could happen. Anything fetched after FCP is off the
    // critical path and is counted separately.
    const scripts = performance.getEntriesByType("resource").filter((entry) => entry.initiatorType === "script" || entry.name.endsWith(".js"))
    let beforePaint = 0
    let afterPaint = 0
    for (const entry of scripts) {
      const bytes = entry.encodedBodySize || entry.transferSize || 0
      if (fcp === null || entry.startTime + entry.duration <= fcp) beforePaint += bytes
      else afterPaint += bytes
    }

    return {
      domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd - nav.startTime) : null,
      loadEvent: nav ? Math.round(nav.loadEventEnd - nav.startTime) : null,
      fcp: fcp === null ? null : Math.round(fcp),
      lcp: lcp === null ? null : Math.round(lcp),
      longTaskMs: Math.round(longTasks.reduce((sum, entry) => sum + entry.duration, 0)),
      nodes: document.getElementsByTagName("*").length,
      jsBeforePaint: beforePaint,
      jsAfterPaint: afterPaint,
    }
  })

  const navStart = Date.now()
  const dest = route === "/" ? "/financials" : "/"
  await page.evaluate((target) => {
    const anchor = document.querySelector(`a[href="${target}"]`)
    if (anchor instanceof HTMLElement) anchor.click()
    else window.location.assign(target)
  }, dest)
  await page.waitForLoadState("networkidle").catch(() => {})
  await page.waitForTimeout(250)
  const clientNavMs = Date.now() - navStart

  await ctx.close()
  return { route, coldNavigateMs, clientNavMs, ...metrics, jsBytes: script, totalBytes: total, requests }
}

const results = []
for (const route of ROUTES) {
  const row = await measure(route)
  results.push(row)
  console.log(
    `${route.padEnd(22)} nav ${String(row.coldNavigateMs).padStart(5)}ms  dcl ${String(row.domContentLoaded).padStart(4)}ms  fcp ${String(row.fcp).padStart(4)}ms  lcp ${String(row.lcp).padStart(4)}ms  js ${(row.jsBytes / 1024).toFixed(0).padStart(4)}kB  long ${String(row.longTaskMs).padStart(4)}ms  nodes ${row.nodes}  clientNav ${row.clientNavMs}ms`,
  )
}

const avg = (pick) => Math.round(results.reduce((sum, row) => sum + (pick(row) ?? 0), 0) / results.length)
const summary = {
  label: LABEL,
  at: new Date().toISOString(),
  node: process.version,
  routes: results,
  avgJsBytes: avg((row) => row.jsBytes),
  avgLcp: avg((row) => row.lcp ?? row.domContentLoaded),
  avgFcp: avg((row) => row.fcp),
  avgNodes: avg((row) => row.nodes),
  avgClientNavMs: avg((row) => row.clientNavMs),
}
await writeFile(`${OUT_DIR}/${LABEL}.json`, JSON.stringify(summary, null, 2))
console.log(
  `\nwrote ${OUT_DIR}/${LABEL}.json · avg js ${(summary.avgJsBytes / 1024).toFixed(0)}kB · avg fcp ${summary.avgFcp}ms · avg lcp ${summary.avgLcp}ms · avg nodes ${summary.avgNodes} · avg nav ${summary.avgClientNavMs}ms`,
)
await browser.close()
