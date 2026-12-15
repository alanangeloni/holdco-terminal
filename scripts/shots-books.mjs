import { chromium } from "playwright"
import { mkdir, copyFile } from "node:fs/promises"

/**
 * Screenshots for the Books suite.
 *
 * Each one is a real page against the running app, signed in as a real demo account,
 * so what is captured is what a reviewer would see. The member shots use a company
 * session, which is the point: the wall is visible in the navigation and in the
 * figures, not only in a test.
 */
const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/opt/cursor/artifacts"
const BOT = "/cursor/stores/bot/holdco-shots-v3"
const CHANNEL = process.env.SHOT_CHANNEL ?? "chrome"

await mkdir(OUT, { recursive: true })
await mkdir(BOT, { recursive: true })

const browser = await chromium.launch({ channel: CHANNEL })
const written = []

async function shot(page, name, fullPage = true) {
  const file = `${OUT}/books-${name}.png`
  await page.screenshot({ path: file, fullPage })
  await copyFile(file, `${BOT}/books-${name}.png`)
  written.push(`books-${name}.png`)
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

const desktop = await browser.newContext({ viewport: { width: 1680, height: 1050 }, deviceScaleFactor: 1 })
await quietBoot(desktop)
await signIn(desktop, "hm_alan")
const page = await desktop.newPage()

async function visit(path, waitMs = 900) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" })
  await page.waitForTimeout(waitMs)
}

// 1 — Books home, the consolidated picture for the owner.
await visit("/books", 1400)
await shot(page, "01-home-consolidated")

// 2 — a single company's overview.
await visit("/books/c/c_northglass", 1200)
await shot(page, "02-company-overview")

// 3 — sales, with the invoice list and the forms.
await visit("/books/c/c_northglass/sales", 1200)
await shot(page, "03-sales-invoices")

// 4 — one invoice, the printable document.
const invoiceHref = await page.locator('a[href*="/sales/"]').first().getAttribute("href")
if (invoiceHref) {
  await visit(invoiceHref.replace(BASE, ""), 1100)
  await shot(page, "04-invoice-print")
}

// 5 — the bank review queue.
await visit("/books/c/c_northglass/banking", 1400)
await shot(page, "05-bank-review-queue")

// 6 — the reconciliation.
const recon = page.locator('text=Book balance').first()
if (await recon.count()) await recon.scrollIntoViewIfNeeded()
await page.waitForTimeout(500)
await shot(page, "06-reconciliation")

// 7 — the P&L.
await visit("/books/c/c_northglass/reports?report=pnl", 1200)
await shot(page, "07-profit-and-loss")

// 8 — the balance sheet.
await visit("/books/c/c_northglass/reports?report=balance", 1200)
await shot(page, "08-balance-sheet")

// 9 — A/R aging.
await visit("/books/c/c_northglass/reports?report=ar", 1200)
await shot(page, "09-ar-aging")

// 10 — a consolidated report: the three columns, with the eliminations in the middle.
await visit("/books/c/consolidated/reports?report=pnl", 1400)
await shot(page, "10-consolidated-report")

// 10b — the consolidated balance sheet, same three columns.
await visit("/books/c/consolidated/reports?report=balance", 1400)
await shot(page, "10b-consolidated-balance-eliminations")

// 10c — the by-company rollup, where the total differs from the sum of the rows.
await visit("/books/c/consolidated/reports?report=consolidated", 1400)
await shot(page, "10c-consolidated-by-company")

// 11 — the ledger, with the trial balance and the journal list.
await visit("/books/c/c_northglass/ledger", 1300)
await shot(page, "11-ledger-trial-balance")

// 12 — setup, including the five stubs.
await visit("/books/c/c_northglass/admin", 1300)
await shot(page, "12-setup-and-stubs")

await desktop.close()

// 13 — a member's own books, and the wall on someone else's.
const member = await browser.newContext({ viewport: { width: 1680, height: 1050 } })
await quietBoot(member)
await signIn(member, "hm_elena")
const scoped = await member.newPage()
await scoped.goto(`${BASE}/books`, { waitUntil: "networkidle" })
await scoped.waitForTimeout(1400)
const memberFile = `${OUT}/books-13-member-scoped-view.png`
await scoped.screenshot({ path: memberFile, fullPage: true })
await copyFile(memberFile, `${BOT}/books-13-member-scoped-view.png`)
written.push("books-13-member-scoped-view.png")

// 13b — a read-only member on a desk: no write forms, and a notice saying why.
await scoped.goto(`${BASE}/books/c/c_northglass/expenses`, { waitUntil: "networkidle" })
await scoped.waitForTimeout(1000)
const roFile = `${OUT}/books-13b-member-read-only-desk.png`
await scoped.screenshot({ path: roFile, fullPage: true })
await copyFile(roFile, `${BOT}/books-13b-member-read-only-desk.png`)
written.push("books-13b-member-read-only-desk.png")

await scoped.goto(`${BASE}/books/c/c_helio`, { waitUntil: "networkidle" })
await scoped.waitForTimeout(900)
const wallFile = `${OUT}/books-14-member-wall.png`
await scoped.screenshot({ path: wallFile, fullPage: true })
await copyFile(wallFile, `${BOT}/books-14-member-wall.png`)
written.push("books-14-member-wall.png")
await member.close()

await browser.close()
console.log(`wrote ${written.length} shots`)
for (const name of written) console.log(`  ${OUT}/${name}`)
