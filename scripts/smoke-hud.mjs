import { chromium } from "playwright"

/**
 * A smoke pass over the command HUD: the readiness factors open, a mission clears
 * and pays, the feed steps on j/k, Lock-In engages and its timer runs, the
 * shortcut sheet opens, and a desk jump lands. Run against a dev server.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chrome" })
const context = await browser.newContext({ viewport: { width: 1728, height: 1080 } })
await context.request.post(`${BASE}/api/ops/session`, { data: { actorId: "hm_alan" } })
await context.addInitScript(() => {
  try {
    sessionStorage.setItem("holdco-boot-tab", "1")
    localStorage.setItem("holdco-boot-seen", "1")
    localStorage.setItem("holdco-style", "warroom")
    localStorage.removeItem("holdco-operator-v1")
  } catch {}
})
const page = await context.newPage()
const errors = []
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text())
})
page.on("pageerror", (error) => errors.push(`PAGEERROR: ${error.message}`))

const checks = []
const check = (name, ok, detail = "") => {
  checks.push({ name, ok, detail })
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`)
}

await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
await page.waitForSelector("[aria-label='Portfolio overview chart']", { timeout: 20000 })
await page.waitForTimeout(800)

// Portfolio health factors open.
await page.getByRole("button", { name: /Health/ }).first().click()
await page.waitForTimeout(300)
const factors = await page.locator("#health-detail li").count()
check("portfolio health opens its factors", factors === 7, `${factors} factors`)
await page.getByRole("button", { name: /Health/ }).first().click()

// A mission clears and pays XP.
const before = await page.locator("header ~ div").first().innerText()
const ack = page.locator("section:has-text('Priority queue') button:has-text('ack')").first()
if (await ack.count()) {
  await ack.click()
  await page.waitForTimeout(900)
  const after = await page.locator("header ~ div").first().innerText()
  check("clearing a priority item moves the score", before !== after, "telemetry changed")
} else {
  check("an item is on the queue to clear", false, "no ack button")
}

// The feed steps on j and k. Focus the section header rather than a row, so the
// click does not act on a feed line and navigate away.
await page.locator("section:has-text('Operations feed') h2").first().click()
const selectedBefore = await page.locator("[role='option'][aria-selected='true']").first().innerText()
await page.keyboard.press("j")
await page.waitForTimeout(200)
const selectedAfter = await page.locator("[role='option'][aria-selected='true']").first().innerText()
check("j steps the feed", selectedBefore !== selectedAfter, "selection moved")
await page.keyboard.press("k")

// Lock-In engages, the timer starts, Escape leaves.
await page.keyboard.press("Shift+L")
await page.waitForSelector("[aria-label='Lock-In focus mode']", { timeout: 5000 })
check("shift+L engages Lock-In", true)
await page.getByRole("button", { name: "start", exact: true }).click()
await page.waitForTimeout(1300)
const clock = await page.locator("[aria-label='Lock-In focus mode'] .tabular-nums").first().textContent()
check("the focus timer runs", clock !== "25:00", clock)
await page.keyboard.press("Escape")
await page.waitForTimeout(400)
check("escape leaves Lock-In", (await page.locator("[aria-label='Lock-In focus mode']").count()) === 0)

// The shortcut sheet opens on ?.
await page.keyboard.press("?")
await page.waitForSelector("[aria-label='Keyboard shortcuts']", { timeout: 5000 })
check("? opens the shortcut sheet", true)
await page.keyboard.press("Escape")
await page.waitForTimeout(300)

// A desk jump lands. Focus the document first, so the two keys land on the
// shell's listener rather than on whichever control was last used.
await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
await page.keyboard.press("g")
await page.waitForTimeout(120)
await page.keyboard.press("b")
await page.waitForTimeout(1400)
check("G then B lands on Books", page.url().includes("/books"), page.url())

check("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "))

await browser.close()
const failed = checks.filter((row) => !row.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
if (failed.length) process.exit(1)
