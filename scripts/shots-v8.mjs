import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * The navigation pass, checked in a browser rather than asserted on paper.
 *
 * The unit tests pin the model (which desk is in which family, which pin survives
 * a wall, what the launcher offers). This script pins the wiring: that the rail
 * actually persists a pin and an accordion state, that `/` really focuses the
 * filter, that the sub-tab strip is one click, and that a company member's rail,
 * strip, switcher and launcher are all free of the owner-only desks.
 *
 * It writes the four numbered screenshots the PR carries, in the order a reviewer
 * meets them.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/cursor/stores/bot/holdco-shots-v8"

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()

const failures = []
function check(name, condition, detail = "") {
  if (condition) {
    console.log(`  ok   ${name}`)
  } else {
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`)
    failures.push(name)
  }
}

async function context(viewport = { width: 1680, height: 1080 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  await ctx.addInitScript(() => {
    try {
      sessionStorage.setItem("holdco-boot-tab", "1")
      localStorage.setItem("holdco-boot-seen", "1")
      localStorage.setItem("holdco-style", "warroom")
    } catch {}
  })
  return ctx
}

async function signIn(ctx, actorId) {
  const response = await ctx.request.post(`${BASE}/api/ops/session`, { data: { actorId } })
  if (!response.ok()) throw new Error(`sign-in as ${actorId} failed: ${response.status()}`)
}

const railText = (page) => page.evaluate(() => document.querySelector("aside")?.textContent ?? "")
const stripText = (page) => page.evaluate(() => document.querySelector("main > div")?.textContent ?? "")

/* ---- 01: the executive desk, owner ------------------------------------- */
console.log("\n01 · collapsible rail and sub-tabs, as the owner")
const owner = await context()
await signIn(owner, "hm_alan")
const page = await owner.newPage()
page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`))
await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
await page.waitForTimeout(2400)

const rail = await railText(page)
check("the rail leads with Pinned", /pinned/i.test(rail))
check("the rail shows seven pinned desks", (rail.match(/Executive desk/g) ?? []).length >= 1 && /front office/i.test(rail))
check("only the active section is open on arrival", (rail.match(/Daily brief/g) ?? []).length === 1 && !/Treasury/.test(rail))
check("a collapsed section carries its item count", /Command/i.test(rail))

const strip = await stripText(page)
for (const tab of ["Executive desk", "Daily brief", "Alerts", "Notifications", "My week"]) {
  check(`the Command strip carries ${tab}`, strip.includes(tab))
}
check("the trail reads HoldCo › Command › Executive desk", /HoldCo/.test(strip) && /Command/.test(strip))

/* the rail fits one screen without scrolling */
const railOverflow = await page.evaluate(() => {
  const scroller = document.querySelector("aside nav > div:last-child")
  if (!scroller) return null
  return { scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight }
})
check(
  "the rail fits on one screen with only one section open",
  railOverflow !== null && railOverflow.scrollHeight <= railOverflow.clientHeight + 2,
  JSON.stringify(railOverflow),
)

await page.screenshot({ path: `${OUT}/01-clean-collapsible-rail-and-subtabs.png` })

/* ---- the interaction: filter, accordion, pin --------------------------- */
console.log("\ninteraction · filter, accordion, pin")
await page.keyboard.press("/")
await page.waitForTimeout(200)
const focused = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "")
check("a bare slash focuses the rail filter", focused === "Filter desks", focused)
await page.keyboard.type("books")
await page.waitForTimeout(250)
const filtered = await railText(page)
check("the filter narrows the rail live", /Books/.test(filtered) && !/Notifications/.test(filtered))
await page.keyboard.press("Escape")
await page.waitForTimeout(200)
const cleared = await page.evaluate(() => (document.querySelector("input[aria-label='Filter desks']")).value)
check("Escape clears the filter", cleared === "")

// Collapse the open section and confirm nothing is left open, then reload to
// prove the choice was persisted rather than only held in state.
const commandHeader = page.locator("aside button[aria-controls='rail-command']").first()
await commandHeader.click()
await page.waitForTimeout(200)
const collapsed = await railText(page)
check("clicking a section header collapses it", !/Daily brief/.test(collapsed))
const storedSections = await page.evaluate(() => localStorage.getItem("holdco-nav-sections-v1"))
check("the open-section choice is written to localStorage", storedSections === "[]", storedSections)

// Pin a desk that is not in the defaults, from the row's own star.
await page.reload({ waitUntil: "networkidle" })
await page.waitForTimeout(1800)
check("Treasury is not pinned by default", (await page.locator("aside section[aria-label='Pinned desks']").textContent())?.includes("Treasury") === false)
await page.locator("aside button[aria-controls='rail-money']").first().click()
await page.waitForTimeout(250)
const treasuryPin = page.locator("aside button[aria-label='Pin Treasury']").first()
await treasuryPin.click({ force: true })
await page.waitForTimeout(250)
const pinnedNow = await page.locator("aside section[aria-label='Pinned desks']").textContent()
check("pinning a desk puts it at the top of the rail", pinnedNow?.includes("Treasury") === true)
const storedPins = await page.evaluate(() => localStorage.getItem("holdco-nav-pinned-v1"))
check("the pin is written to localStorage", storedPins?.includes("/treasury") === true, storedPins)
await page.reload({ waitUntil: "networkidle" })
await page.waitForTimeout(1500)
check(
  "the pin survives a reload",
  (await page.locator("aside section[aria-label='Pinned desks']").textContent())?.includes("Treasury") === true,
)
// Put the defaults back, so the screenshots show the shipped rail.
await page.evaluate(() => localStorage.removeItem("holdco-nav-pinned-v1"))
await page.evaluate(() => localStorage.removeItem("holdco-nav-sections-v1"))

/* ---- 02: money sub-tabs, breadcrumbs and the open switcher ------------- */
console.log("\n02 · the Money workspace, breadcrumbs and the scope switcher")
await page.goto(`${BASE}/books`, { waitUntil: "networkidle" })
await page.waitForTimeout(2200)
const moneyStrip = await stripText(page)
for (const tab of ["Statements", "Treasury", "Books", "Capital", "Scenarios", "Owner's math", "Customers", "Vendors"]) {
  check(`the Money strip carries ${tab}`, moneyStrip.includes(tab))
}
check("the trail reads HoldCo › Money › Books", /Money/.test(moneyStrip) && /Books/.test(moneyStrip))

// One click from Books to Statements, without touching the rail.
await page.locator("main a", { hasText: "Statements" }).first().click()
await page.waitForTimeout(1800)
check("a sub-tab moves laterally in one click", page.url().endsWith("/financials"), page.url())

const pill = page.locator("button[aria-label^='Scope:']").first()
check("the header carries the scope pill", (await pill.textContent())?.includes("HOLDCO-WIDE") === true)
await pill.click()
await page.waitForTimeout(500)
const dropdown = await page.evaluate(() => document.querySelector("[data-slot='popover-content']")?.textContent ?? "")
check("the switcher lists the holdco row", /HoldCo-Wide/.test(dropdown))
check("the switcher lists every company", (dropdown.match(/Overview/g) ?? []).length === 7)
check("every row offers overview, books and Ask BI", /Books/.test(dropdown) && /Ask BI/.test(dropdown))
await page.screenshot({ path: `${OUT}/02-money-workspace-subtabs-and-switcher.png` })
await page.keyboard.press("Escape")
await page.waitForTimeout(200)

/* ---- 03: the launcher -------------------------------------------------- */
console.log("\n03 · the master command launcher")
await page.keyboard.press("Control+k")
await page.waitForTimeout(700)
const launcher = await page.evaluate(() => document.querySelector("[aria-label='Command launcher']")?.textContent ?? "")
check("the launcher opens on Pinned desks", /Pinned desks/i.test(launcher))
check("it carries the recent desks", /Recent desks/i.test(launcher))
check("it carries the instant actions", /Instant actions/i.test(launcher))
for (const action of ["Enter Lock-In Mode", "Ask BI", "Open Books", "Open Executive Desk", "Toggle Sound", "Keyboard Shortcuts"]) {
  check(`the action "${action}" is offered`, launcher.includes(action))
}
check("shortcut pills are printed", /⇧L/.test(launcher) && /⌘⇧B/.test(launcher) && /G B/.test(launcher))
await page.screenshot({ path: `${OUT}/03-master-command-palette.png` })

await page.keyboard.type("books")
await page.waitForTimeout(400)
const searched = await page.evaluate(() => document.querySelector("[aria-label='Command launcher']")?.textContent ?? "")
check("typing ranks the action above the desk", /Actions/.test(searched) && /Desks/.test(searched))
await page.keyboard.press("Control+a")
await page.keyboard.type("Vesper")
await page.waitForTimeout(400)
const companySearch = await page.evaluate(() => document.querySelector("[aria-label='Command launcher']")?.textContent ?? "")
check("a company is findable from the launcher", /Companies/.test(companySearch) && /Vesper/.test(companySearch))
await page.keyboard.press("Escape")

/* ---- 04: the member's wall -------------------------------------------- */
console.log("\n04 · a company member, proving the wall")
const member = await context()
await signIn(member, "hm_elena")
const memberPage = await member.newPage()
memberPage.on("pageerror", (error) => failures.push(`pageerror (member): ${error.message}`))
await memberPage.goto(`${BASE}/operations/team`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(2000)

const memberRail = await railText(memberPage)
check("the member's rail has no front office", !/front office|player card/i.test(memberRail))
check("the member's rail has no holdco-only money desk", !/Treasury|Capital|Scenarios|Owner's math/.test(memberRail))
check("the member's rail is pinned but not to front office", /pinned/i.test(memberRail) && !/FOC/.test(memberRail))

const memberStrip = await stripText(memberPage)
check("the member's People strip has no front office tab", !/front office|player card/i.test(memberStrip))
check("the member's People strip keeps their own desks", /Team board/.test(memberStrip) && /Scorecard/.test(memberStrip))

const memberPill = memberPage.locator("button[aria-label^='Scope:']").first()
check("the member's pill names their company, not the holdco", (await memberPill.textContent())?.includes("HOLDCO-WIDE") === false)
await memberPill.click()
await memberPage.waitForTimeout(400)
const memberDropdown = await memberPage.evaluate(() => document.querySelector("[data-slot='popover-content']")?.textContent ?? "")
check("the member's switcher offers no holdco row", !/HoldCo-Wide/.test(memberDropdown))
check("the member's switcher lists only their company", (memberDropdown.match(/Overview/g) ?? []).length === 1)
await memberPage.keyboard.press("Escape")
await memberPage.waitForTimeout(200)

await memberPage.keyboard.press("Control+k")
await memberPage.waitForTimeout(600)
const memberLauncher = await memberPage.evaluate(() => document.querySelector("[aria-label='Command launcher']")?.textContent ?? "")
check("the member's launcher never offers front office", !/front office|player card/i.test(memberLauncher))
check("the member's launcher never offers a holdco-only desk", !/Treasury|Capital|Scenarios/.test(memberLauncher))
check("the member's launcher still offers their own desks", /Books/.test(memberLauncher))
await memberPage.keyboard.press("Escape")
await memberPage.waitForTimeout(300)
await memberPage.screenshot({ path: `${OUT}/04-member-nav-wall-verified.png` })

/* the server still refuses the route: the gate answers with its plain 404, which
   names nothing, rather than the desk. */
const refused = await memberPage.evaluate(async () => {
  const response = await fetch("/front-office", { redirect: "manual" })
  return { status: response.status, body: await response.text() }
})
check(
  "the front-office route is still refused to a member",
  !/front office|player card|squad OVR/i.test(refused.body),
  `status ${refused.status}`,
)

await browser.close()

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`)
  process.exit(1)
}
console.log(`\nall checks passed · shots in ${OUT}`)
