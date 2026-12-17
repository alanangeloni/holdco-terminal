import { chromium } from "playwright"
import { mkdir, writeFile } from "node:fs/promises"

/**
 * A walk of every route, as the owner and as a company member.
 *
 * It records, per route per role: the HTTP status, any console error, whether the
 * page rendered a heading, and whether the shell survived. The output is the
 * evidence behind `docs/UX_PASS.md`, and it is cheap enough to run on each change.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.PASS_OUT ?? "/opt/cursor/artifacts/holdco-shots-v4/ux-pass.json"
const ROUTES = [
  "/",
  "/brief",
  "/alerts",
  "/notifications",
  "/week",
  "/holdings",
  "/holdings/h_northgate",
  "/ideas",
  "/demand",
  "/financials",
  "/treasury",
  "/owner",
  "/capital",
  "/scenarios",
  "/customers",
  "/vendors",
  "/books",
  "/books/c/c_northglass",
  "/work",
  "/routines",
  "/assets",
  "/audience",
  "/audit",
  "/operations/who",
  "/operations/tasks",
  "/operations/collab",
  "/operations/team",
  "/operations/activity",
  "/people",
  "/goals",
  "/hiring",
  "/scorecard",
  "/kpis",
  "/corporate",
  "/meetings",
  "/documents",
  "/wiki",
  "/reports",
  "/bi",
  "/styles",
  "/switch",
  "/companies/c_northglass",
  "/companies/c_northglass?tab=statements",
  "/companies/c_northglass?tab=work",
  "/companies/c_northglass?tab=scorecard",
]
const ROLES = [
  { id: "hm_alan", label: "owner" },
  { id: "hm_elena", label: "member" },
]

await mkdir("/tmp", { recursive: true })
const browser = await chromium.launch({ channel: "chrome" })
const rows = []

for (const role of ROLES) {
  const ctx = await browser.newContext({ viewport: { width: 1680, height: 1050 } })
  await ctx.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
      localStorage.setItem("holdco-style", "warroom")
    } catch {}
  })
  const response = await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId: role.id } })
  if (!response.ok()) throw new Error(`sign-in ${role.id}: ${response.status()}`)

  for (const path of ROUTES) {
    const page = await ctx.newPage()
    const errors = []
    const requestFailures = []
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text().slice(0, 200))
    })
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message.slice(0, 200)}`))
    page.on("requestfailed", (request) => requestFailures.push(`${request.url()} ${request.failure()?.errorText}`))
    let status = 0
    try {
      const navigation = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle", timeout: 45_000 })
      status = navigation?.status() ?? 0
      await page.waitForTimeout(1100)
    } catch (problem) {
      errors.push(`navigation: ${problem.message.slice(0, 160)}`)
    }
    const probe = await page.evaluate(() => {
      const text = document.body.innerText
      return {
        heading: document.querySelector("h1, h2")?.textContent?.slice(0, 60) ?? "",
        wall: text.includes("Access wall"),
        signIn: text.includes("Sign in to the terminal"),
        loading: /LOADING [A-Z]/.test(text),
        nodes: document.querySelectorAll("*").length,
        chartFrames: document.querySelectorAll("figure").length,
        editButtons: [...document.querySelectorAll("button")].filter((b) => /^(Edit|Add|Define|New|Log|Open)/.test(b.textContent.trim())).length,
      }
    })
    rows.push({ role: role.label, path, status, ...probe, errors, requestFailures })
    console.log(`${role.label.padEnd(6)} ${String(status).padEnd(3)} ${path} — h="${probe.heading}" frames=${probe.chartFrames} edit=${probe.editButtons}${errors.length ? ` ERR ${errors[0]}` : ""}`)
    await page.close()
  }
  await ctx.close()
}

await writeFile(OUT, JSON.stringify(rows, null, 2))
await browser.close()
console.log(`\nwrote ${OUT}`)
