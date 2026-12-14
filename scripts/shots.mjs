import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/shots"
const ACTOR = process.env.SHOT_ACTOR ?? "hm_alan"
const PAGES = [
  ["/", "command"],
  ["/owner", "owner"],
  ["/demand", "demand"],
  ["/week", "week"],
  ["/capital", "capital"],
  ["/ideas", "ideas"],
  ["/holdings", "holdings"],
  ["/alerts", "alerts"],
  ["/financials", "financials"],
  ["/customers", "customers"],
  ["/vendors", "vendors"],
  ["/treasury", "treasury"],
  ["/audience", "audience"],
  ["/people", "people"],
  ["/assets", "assets"],
  ["/work", "work"],
  ["/wiki", "wiki"],
  ["/corporate", "corporate"],
  ["/scorecard", "scorecard"],
  ["/reports", "reports"],
  ["/styles", "styles"],
  ["/companies/c_northglass", "company-northglass"],
  ["/holdings/h_northgate", "holdco"],
  ["/operations/team", "team"],
  ["/operations/team/ag_ledger", "team-agent"],
  ["/operations/who", "who"],
  ["/operations/tasks", "tasks"],
  ["/operations/activity", "activity"],
  ["/operations/collab", "collab"],
  ["/switch", "switch"],
]

const only = process.argv[2]
const pages = only ? PAGES.filter(([path, name]) => path.includes(only) || name.includes(only)) : PAGES

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chrome" })
const context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, deviceScaleFactor: 1 })
const page = await context.newPage()

const signIn = await context.request.post(`${BASE}/api/ops/session`, { data: { actorId: ACTOR } })
if (!signIn.ok()) console.log(`sign-in as ${ACTOR} failed: ${signIn.status()}`)

for (const [path, name] of pages) {
  const response = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" })
  if (response && response.status() >= 400) {
    console.log(`skip ${name} (${response.status()})`)
    continue
  }
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true })
  console.log(`shot ${name}`)
}
await browser.close()
