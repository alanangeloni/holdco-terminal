import { chromium } from "playwright"
const BASE = process.env.SHOT_BASE ?? "http://127.0.0.1:3847"
const browser = await chromium.launch({ channel: "chrome" })

async function ctx(actor) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 950 } })
  await c.addInitScript(() => { try { sessionStorage.setItem("holdco-boot-tab","1"); localStorage.setItem("holdco-boot-seen","1"); localStorage.setItem("holdco-style","warroom") } catch {} })
  await c.request.post(`${BASE}/api/ops/session`, { data: { actorId: actor } })
  return c
}

/* 1. Add a task from the overview, and see it on the page after saving. */
const owner = await ctx("hm_alan")
const page = await owner.newPage()
page.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 200)))
await page.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await page.waitForTimeout(2000)
await page.getByRole("button", { name: "Add task" }).click()
await page.waitForTimeout(700)
const sheetVisible = await page.locator('[role="dialog"], [data-slot="sheet-content"]').count()
console.log("sheet opened:", sheetVisible > 0)

// Submit empty -> validation
await page.getByRole("button", { name: /^Add task$/ }).last().click()
await page.waitForTimeout(600)
const alerts = await page.locator('[role="alert"]').allTextContents()
console.log("validation messages:", JSON.stringify(alerts))

// Fill and save
const title = page.locator('[data-slot="sheet-content"] input').first()
await title.fill("Verify the edit sheet end to end")
await page.getByRole("button", { name: /^Add task$/ }).last().click()
await page.waitForTimeout(1600)
const body = await page.locator("body").innerText()
console.log("saved and visible:", body.includes("Verify the edit sheet end to end"))
const auditHit = await page.evaluate(async () => {
  const res = await fetch("/api/ops/edit")
  return res.ok
})
console.log("edit route reachable:", auditHit)

/* 2. A member cannot write another company, server-side. */
const member = await ctx("hm_elena")
const mp = await member.newPage()
await mp.goto(`${BASE}/companies/c_northglass`, { waitUntil: "networkidle" })
await mp.waitForTimeout(1600)
const refused = await mp.evaluate(async () => {
  const res = await fetch("/api/ops/edit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ collection: "work", kind: "create", companyId: "c_helio", values: { title: "Cross the wall" } }),
  })
  return { status: res.status, body: await res.json() }
})
console.log("member cross-company write:", JSON.stringify(refused))

const allowed = await mp.evaluate(async () => {
  const res = await fetch("/api/ops/edit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ collection: "work", kind: "create", companyId: "c_northglass", values: { title: "Member own write" } }),
  })
  return res.status
})
console.log("member own-company write status:", allowed)

const profile = await mp.evaluate(async () => {
  const res = await fetch("/api/ops/edit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ collection: "companies", kind: "update", id: "c_northglass", companyId: "c_northglass", values: { name: "Hijacked" } }),
  })
  return res.status
})
console.log("member company-profile write status:", profile)

/* 3. The member sees no edit control for the profile but does for a task. */
const editProfileVisible = await mp.getByRole("button", { name: "Edit profile" }).count()
console.log("member sees Edit profile button:", editProfileVisible)

await browser.close()
