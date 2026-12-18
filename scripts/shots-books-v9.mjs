import { chromium } from "playwright"
import { mkdir, copyFile } from "node:fs/promises"

/**
 * Screenshots for the accounting parity pass.
 *
 * Each one is a real page against the running app, signed in as a real demo account,
 * so what is captured is what a reviewer would see. The set is named for the five
 * features the pass added, and each shot is chosen so the feature is visible on the
 * screen rather than described in a caption.
 */
const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts"
const BOT = "/cursor/stores/bot/holdco-shots-v9"
const CHANNEL = process.env.SHOT_CHANNEL ?? "chrome"

await mkdir(OUT, { recursive: true })
await mkdir(BOT, { recursive: true })

const browser = await chromium.launch({ channel: CHANNEL })
const written = []

async function shot(page, name, fullPage = true) {
  const file = `${OUT}/${name}.png`
  await page.screenshot({ path: file, fullPage })
  await copyFile(file, `${BOT}/${name}.png`)
  written.push(`${name}.png`)
  return file
}

async function signIn(context, actorId) {
  const response = await context.request.post(`${BASE}/api/ops/session`, { data: { actorId } })
  if (!response.ok()) throw new Error(`sign-in as ${actorId} failed: ${response.status()}`)
}

/** The boot overlay covers the page on a first visit; mark it seen before navigating. */
function quietBoot(context) {
  return context.addInitScript(() => {
    try {
      localStorage.setItem("holdco-boot-seen", "1")
      sessionStorage.setItem("holdco-boot-tab", "1")
    } catch {
      // A context with no storage still screenshots; the overlay just plays.
    }
  })
}

const desktop = await browser.newContext({ viewport: { width: 1680, height: 1180 }, deviceScaleFactor: 1 })
await quietBoot(desktop)
await signIn(desktop, "hm_alan")
const page = await desktop.newPage()

async function visit(path, waitMs = 1100) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" })
  await page.waitForTimeout(waitMs)
}

// 01 — bank rules, the apply-rules button, the split form, and the review queue.
await visit("/books/c/c_helio/banking", 1600)
await shot(page, "01-books-bank-rules-and-splits")

// 02 — recurring templates with a run-due button, estimates, purchase orders, the catalog.
await visit("/books/c/c_helio/planning", 1600)
await shot(page, "02-books-recurring-estimates-pos")

// 03 — budget versus actual with its variance chart, and the P&L by class.
await visit("/books/c/c_helio/reports?report=budget", 1800)
await shot(page, "03-books-budgets-vs-actuals-and-class-pnl")

// 03b — the P&L by class, so the class side of the same feature is captured too.
await visit("/books/c/c_helio/reports?report=class", 1800)
await shot(page, "03b-books-pnl-by-class")

// 04 — the 1099-NEC summary, sales tax by jurisdiction, and the payroll register.
await visit("/books/c/c_helio/reports?report=1099", 1500)
await shot(page, "04-books-1099-sales-tax-and-payroll")

// 04b — the sales tax report on its own.
await visit("/books/c/c_helio/reports?report=salestax", 1500)
await shot(page, "04b-books-sales-tax-liability")

// 04c — the payroll register report.
await visit("/books/c/c_helio/reports?report=payroll", 1500)
await shot(page, "04c-books-payroll-register")

// 05 — the closing date, the receipt inbox, and the audit trail with before/after.
await visit("/books/c/c_kite/controls", 1600)
await shot(page, "05-books-period-lock-and-audit-trail")

// 05b — the receipt inbox and audit trail on a company that has receipts.
await visit("/books/c/c_helio/controls", 1600)
await shot(page, "05b-books-receipt-inbox-and-trail")

await desktop.close()

// 06 — a member's read-only view of the new surfaces, and the wall on someone else's.
const member = await browser.newContext({ viewport: { width: 1680, height: 1180 } })
await quietBoot(member)
await signIn(member, "hm_elena")
const scoped = await member.newPage()
await scoped.goto(`${BASE}/books/c/c_northglass/planning`, { waitUntil: "networkidle" })
await scoped.waitForTimeout(1400)
const roFile = `${OUT}/06-books-member-read-only-planning.png`
await scoped.screenshot({ path: roFile, fullPage: true })
await copyFile(roFile, `${BOT}/06-books-member-read-only-planning.png`)
written.push("06-books-member-read-only-planning.png")

await scoped.goto(`${BASE}/books/c/c_helio/controls`, { waitUntil: "networkidle" })
await scoped.waitForTimeout(1000)
const wallFile = `${OUT}/07-books-member-wall-controls.png`
await scoped.screenshot({ path: wallFile, fullPage: true })
await copyFile(wallFile, `${BOT}/07-books-member-wall-controls.png`)
written.push("07-books-member-wall-controls.png")
await member.close()

await browser.close()
console.log(`wrote ${written.length} shots`)
for (const name of written) console.log(`  ${BOT}/${name}`)
