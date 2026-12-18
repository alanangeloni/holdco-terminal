import { chromium } from "playwright"
import { mkdir } from "node:fs/promises"
import { execFileSync } from "node:child_process"

/**
 * Screenshots for the institutional report studio.
 *
 * Numbered in the order a reader meets them. The financials shot needs two pages of
 * one preview (the P&L tables on page two and the valuation matrix on page four) in a
 * single frame, and the studio's preview column scrolls, so the two page captures are
 * stitched side by side into one image.
 */

const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const OUT = process.env.SHOT_OUT ?? "/cursor/stores/bot/holdco-shots-v10"
const TMP = "/tmp/report-shots"

await mkdir(OUT, { recursive: true })
await mkdir(TMP, { recursive: true })
const browser = await chromium.launch()

async function context(viewport) {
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

const shot = (page, path, fullPage = false) => page.screenshot({ path, fullPage })

/** Scroll the preview column so one report page sits at the top of the viewport. */
async function showPage(page, index) {
  await page.evaluate((target) => {
    const article = document.querySelectorAll("article")[target]
    const scroller = article?.closest(".overflow-auto")
    if (!article || !scroller) return
    scroller.scrollTop = article.offsetTop - scroller.offsetTop - 6
  }, index)
  await page.waitForTimeout(700)
}

/* ---- 01: the studio, equity research selected -------------------------- */
const owner = await context({ width: 1720, height: 1080 })
await signIn(owner, "hm_alan")
const page = await owner.newPage()
await page.goto(`${BASE}/reports`, { waitUntil: "networkidle" })
await page.waitForTimeout(2200)
await shot(page, `${OUT}/01-reports-studio-equity-research.png`, true)
console.log("01 studio")

/* ---- 02: the P&L tables and the valuation sensitivity matrix ----------- */
await showPage(page, 1)
await shot(page, `${TMP}/financials.png`)
await showPage(page, 3)
await shot(page, `${TMP}/valuation.png`)
execFileSync("python3", [
  "-c",
  `
import sys
from PIL import Image
left = Image.open("${TMP}/financials.png")
right = Image.open("${TMP}/valuation.png")
height = max(left.height, right.height)
canvas = Image.new("RGB", (left.width + right.width + 8, height), (11, 15, 20))
canvas.paste(left, (0, 0))
canvas.paste(right, (left.width + 8, 0))
canvas.save("${OUT}/02-reports-valuation-and-financials-preview.png")
print("stitched", canvas.size)
`,
])
console.log("02 financials and valuation")

/* ---- 03: switching templates to the board packet and lender package ---- */
await page.locator("article").first().scrollIntoViewIfNeeded()
await page.evaluate(() => {
  const scroller = document.querySelector("article")?.closest(".overflow-auto")
  if (scroller) scroller.scrollTop = 0
})
await page.getByRole("button", { name: /Board & Investor Quarterly Packet/ }).click()
await page.waitForTimeout(1800)
await shot(page, `${OUT}/03-reports-lender-and-board-templates.png`, true)
console.log("03 board packet")

await page.getByRole("button", { name: /Lender & Bank Credit Package/ }).click()
await page.waitForTimeout(1800)
await shot(page, `${OUT}/03b-reports-lender-package.png`, true)
console.log("03b lender package")

await page.getByRole("button", { name: /Monthly Financial Close Binder/ }).click()
await page.waitForTimeout(1500)
await shot(page, `${OUT}/03c-reports-close-binder.png`, true)
console.log("03c close binder")

/* ---- 04: the company member's studio, locked to their own company ------ */
const member = await context({ width: 1720, height: 1080 })
await signIn(member, "hm_elena")
const memberPage = await member.newPage()
await memberPage.goto(`${BASE}/reports`, { waitUntil: "networkidle" })
await memberPage.waitForTimeout(2200)
await shot(memberPage, `${OUT}/04-reports-member-scoped-wall.png`, true)
console.log("04 member scope")

await browser.close()
