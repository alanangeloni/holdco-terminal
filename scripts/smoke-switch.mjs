import { chromium } from "playwright"

/**
 * The switcher is the way in, so the boot sequence has to follow it. This drives
 * a real switch and asserts the panel shows the *new* operator's clearance.
 */
const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chrome" })
const problems = []

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
// Mark the browser as having seen the full sequence once (so the switch gets the
// short one), but leave the per-tab flag alone: the switch itself has to be able
// to request the sequence again, and an init script that re-sets the flag on every
// document would look like the sequence was never requested.
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("holdco-boot-seen", "1")
    localStorage.removeItem("holdco-command-view")
  } catch {}
})
const page = await ctx.newPage()
page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`))

await page.goto(`${BASE}/switch`, { waitUntil: "networkidle" })
// Elena is a company member, so the sequence must print a scoped clearance.
const elena = page.locator("section").filter({ hasText: "Elena Voss" }).first()
await elena.getByRole("button", { name: /^view as$/i }).click()

try {
  await page.waitForSelector('[data-testid="boot-sequence"]', { timeout: 8000 })
} catch {
  problems.push("boot sequence did not play after switching operator")
}

const text = (await page.locator('[data-testid="boot-sequence"]').innerText().catch(() => "")) || ""
if (text && !/COMPANY MEMBER/.test(text)) problems.push(`clearance line wrong: ${text.replace(/\s+/g, " ").slice(0, 200)}`)
if (text && !/ELENA VOSS/.test(text)) problems.push("operator line did not name the new session")

await page.waitForTimeout(2200)
if (await page.locator('[data-testid="boot-sequence"]').count()) problems.push("boot sequence never cleared")
if (!page.url().endsWith("/")) problems.push(`switch landed on ${page.url()}`)

// The member's Command page must not offer the holdco cockpit. Wait for the
// header to name the new operator first: the shell re-renders with the refreshed
// scope one frame after the sequence clears, and the check has to look at that
// settled state rather than the outgoing one.
const header = await page
  .waitForFunction(() => document.body.innerText.includes("ELENA VOSS"), { timeout: 8000 })
  .then(() => true)
  .catch(() => false)
if (!header) problems.push("header never showed the switched operator")
await page.waitForTimeout(400)
const hrefs = await page.locator('a[href="/capital"]').count()
if (hrefs > 0) problems.push(`member Command page still links to the holdco capital desk (${hrefs})`)

await browser.close()
if (problems.length) {
  console.log("PROBLEMS:")
  for (const problem of problems) console.log(` - ${problem}`)
  process.exitCode = 1
} else {
  console.log("switch flow ok")
}
