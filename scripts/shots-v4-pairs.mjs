import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * Before / after pairs.
 *
 * `before` is the branch point (main as it stands, with the analyst desk merged);
 * `after` is this branch. Both are signed in as the holdco owner, same viewport,
 * same seeded book, so the two frames differ only by this pass.
 */

const BEFORE = process.env.BEFORE_BASE ?? "http://127.0.0.1:3848"
const AFTER = process.env.AFTER_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/holdco-shots-v4"
const CHANNEL = process.env.SHOT_CHANNEL ?? "chrome"

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch({ channel: CHANNEL })

async function context(base) {
  const ctx = await browser.newContext({ viewport: { width: 1680, height: 1050 }, deviceScaleFactor: 1 })
  await ctx.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
      localStorage.setItem("holdco-style", "warroom")
    } catch {}
  })
  const response = await ctx.request.post(`${base}/api/ops/session`, { data: { actorId: "hm_alan" } })
  if (!response.ok()) throw new Error(`sign-in failed on ${base}: ${response.status()}`)
  return ctx
}

const PAIRS = [
  ["/companies/c_northglass", "company-overview"],
  ["/financials", "statements"],
  ["/treasury", "treasury"],
  ["/owner", "owners-math"],
  ["/capital", "capital"],
  ["/scorecard", "scorecard"],
  ["/scenarios", "scenarios"],
  ["/kpis", "kpi-definitions"],
  ["/work", "work"],
  ["/assets", "assets"],
]

for (const [path, name] of PAIRS) {
  for (const [base, side] of [[BEFORE, "before"], [AFTER, "after"]]) {
    const ctx = await context(base)
    const page = await ctx.newPage()
    await page.goto(`${base}${path}`, { waitUntil: "networkidle" })
    await page.waitForTimeout(2400)
    await page.screenshot({ path: `${OUT}/pair-${name}-${side}.png` })
    await ctx.close()
  }
  console.log(`pair-${name}`)
}

await browser.close()
console.log("done")
