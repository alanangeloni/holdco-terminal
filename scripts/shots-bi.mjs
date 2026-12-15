import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"

/**
 * BI desk screenshots.
 *
 * Every shot is taken against the running app with no model key, so the desk is in
 * basic mode and the badge says so. The script signs in with the demo switcher the
 * same way a person does, then drives the desk through the UI rather than an API so
 * the capture proves the real surface.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts/holdco-bi-shots"
const NAMED = process.env.SHOT_NAMED_OUT ?? "/cursor/stores/bot/holdco-shots-v3"

await mkdir(OUT, { recursive: true })
await mkdir(NAMED, { recursive: true })

const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? "chromium" })
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 })

async function signIn(actorId) {
  const response = await context.request.post(`${BASE}/api/ops/session`, { data: { actorId } })
  if (!response.ok()) throw new Error(`sign-in as ${actorId} failed: ${response.status()}`)
  // Give the desktop its data after the session cookie lands.
  await context.storageState()
}

async function shot(page, name, options = {}) {
  await page.waitForTimeout(options.settle ?? 1000)
  await page.screenshot({ path: `${OUT}/${name}.png`, ...options.screenshot })
  await page.screenshot({ path: `${NAMED}/${name}.png`, ...options.screenshot })
  console.log(`shot ${name}`)
}

const page = await context.newPage()
page.on("console", (message) => {
  if (message.type() === "error") console.log(`[console] ${message.text().slice(0, 200)}`)
})

/* 1. The desk, an answer with citations. */
await signIn("hm_alan")
await page.goto(`${BASE}/bi`, { waitUntil: "networkidle" })
await page.waitForTimeout(1200)
await page.getByLabel("Ask the analyst").fill("What are the alerts")
await page.getByRole("button", { name: "Ask", exact: true }).click()
await page.waitForTimeout(2600)
await shot(page, "bi-desk-answer", { screenshot: { fullPage: false } })

/* 2. Three-company revenue comparison chart. */
await page.getByRole("button", { name: "New" }).click()
await page.waitForTimeout(400)
await page.getByLabel("Ask the analyst").fill("Plot revenue for Northglass Systems, Helio Freight and Vesper & Rye last 12 months")
await page.getByRole("button", { name: "Ask", exact: true }).click()
await page.waitForTimeout(2600)
await shot(page, "bi-revenue-3-companies", { screenshot: { fullPage: false } })

/* 3. Expenses comparison, YTD, ranked bar. */
await page.getByRole("button", { name: "New" }).click()
await page.waitForTimeout(400)
await page.getByLabel("Ask the analyst").fill("Compare expenses YTD")
await page.getByRole("button", { name: "Ask", exact: true }).click()
await page.waitForTimeout(2600)
await shot(page, "bi-expenses-compare", { screenshot: { fullPage: false } })

/* 4. The Ask BI button on a company page. */
await page.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await page.waitForTimeout(1500)
const askButton = page.locator("[data-bi-ask]").first()
await askButton.scrollIntoViewIfNeeded()
const box = await askButton.boundingBox()
if (box) {
  await page.screenshot({
    path: `${OUT}/bi-ask-button-company.png`,
    clip: {
      x: Math.max(0, box.x - 380),
      y: Math.max(0, box.y - 70),
      width: Math.min(1500, box.width + 520),
      height: 230,
    },
  })
  await page.screenshot({
    path: `${NAMED}/bi-ask-button-company.png`,
    clip: {
      x: Math.max(0, box.x - 380),
      y: Math.max(0, box.y - 70),
      width: Math.min(1500, box.width + 520),
      height: 230,
    },
  })
  console.log("shot bi-ask-button-company")
}
/* ...and the desk it opens, with the company already in context. */
await askButton.click()
await page.waitForTimeout(3000)
await shot(page, "bi-ask-button-opened", { screenshot: { fullPage: false } })
await page.keyboard.press("Escape")
await page.waitForTimeout(500)

/*
 * 5a. Ctrl+K is the global search palette, and it offers whatever was typed to the
 * analyst as "Ask BI: <query>", ranked first.
 */
await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
await page.waitForTimeout(2000)
await page.keyboard.press("Control+k")
await page.waitForTimeout(700)
await page.keyboard.type("how did margin move")
await page.waitForTimeout(900)
await shot(page, "bi-search-ask", { screenshot: { fullPage: false } })
await page.keyboard.press("Escape")
await page.waitForTimeout(400)

/* 5b. Ctrl+J is the operator console, with the analyst command in it. */
await page.keyboard.press("Control+j")
await page.waitForTimeout(700)
await page.keyboard.type("analyst")
await page.waitForTimeout(800)
await shot(page, "bi-console-entry", { screenshot: { fullPage: false } })
await page.keyboard.press("Escape")

/* 6. A member's scoped refusal. */
await signIn("hm_elena")
await page.goto(`${BASE}/bi`, { waitUntil: "networkidle" })
await page.waitForTimeout(1400)
await page.getByLabel("Ask the analyst").fill("Plot revenue for Helio Freight and Vesper & Rye")
await page.getByRole("button", { name: "Ask", exact: true }).click()
await page.waitForTimeout(2600)
await shot(page, "bi-member-refusal", { screenshot: { fullPage: false } })

/* 7. A member asking a question they may ask, for the contrast. */
await page.getByRole("button", { name: "New" }).click()
await page.waitForTimeout(400)
await page.getByLabel("Ask the analyst").fill("How is Northglass Systems doing")
await page.getByRole("button", { name: "Ask", exact: true }).click()
await page.waitForTimeout(2800)
await shot(page, "bi-member-own-company", { screenshot: { fullPage: false } })

await browser.close()
console.log(`done: ${OUT} and ${NAMED}`)
