import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { seed } from "../lib/seed"
import { NAV, REDIRECTS, allNavItems, navFor } from "./nav"

/**
 * Preservation guard. `lib/preserved-baseline.json` was captured from `origin/main`
 * before any of this work landed. It holds every route and every leaf value in the
 * seeded book. This test fails if a route, table, field, or seed value disappears.
 *
 * `lib/display-baseline.json` was captured the same way and holds every label the
 * desks printed as a named fact: the stat labels, the panel titles, the table
 * column headers and the readout labels. This pass was allowed to consolidate a
 * duplicate *display*, so the rule is not "the same table still exists on the same
 * page" but the stronger, easier-to-check one: every one of those labels is still
 * rendered somewhere in the app.
 *
 * The one allowed change to the book is the demo holdco rename, and the baseline
 * already carries the new name, so the comparison is exact.
 */

const APP = join(process.cwd(), "app")

const baseline = JSON.parse(readFileSync(join(process.cwd(), "lib/preserved-baseline.json"), "utf8")) as {
  sourceCommit: string
  routes: string[]
  book: Record<string, unknown>
}

const display = JSON.parse(readFileSync(join(process.cwd(), "lib/display-baseline.json"), "utf8")) as {
  capturedFrom: string
  allLabels: string[]
  routes: Record<string, string[]>
}

function collectRoutes(dir: string, base = ""): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (!statSync(full).isDirectory()) continue
    if (entry.startsWith("_") || entry === "api") continue
    const segment = entry.startsWith("[") ? `:${entry.replace(/[[\]]/g, "")}` : entry
    const next = `${base}/${segment}`
    if (readdirSync(full).includes("page.tsx")) out.push(next)
    out.push(...collectRoutes(full, next))
  }
  return out
}

function flatten(value: unknown, path = "", out: Record<string, unknown> = {}) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const key = item && typeof item === "object" && "id" in (item as object) ? `[id=${(item as { id: string }).id}]` : `[${index}]`
      flatten(item, `${path}${key}`, out)
    })
    return out
  }
  if (value && typeof value === "object") {
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) flatten(inner, `${path}.${key}`, out)
    return out
  }
  out[path] = value
  return out
}

/** Every tsx/ts file under `components` and `app`, read once. */
function componentText() {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (/\.(tsx|ts)$/.test(entry)) files.push(full)
    }
  }
  walk(join(process.cwd(), "components"))
  walk(APP)
  return files.map((file) => readFileSync(file, "utf8")).join("\n")
}

describe("nothing is removed", () => {
  it("keeps every route that existed at the branch point", () => {
    const current = new Set(["/", ...collectRoutes(APP)])
    const missing = baseline.routes.filter((route) => !current.has(route))
    expect(missing).toEqual([])
  })

  it("keeps every seed field and every seed value", () => {
    const current = flatten(seed())
    const missing: string[] = []
    const changed: string[] = []
    for (const [path, value] of Object.entries(baseline.book)) {
      if (!(path in current)) {
        missing.push(path)
        continue
      }
      if (JSON.stringify(current[path]) !== JSON.stringify(value)) {
        changed.push(`${path}: ${JSON.stringify(value)} -> ${JSON.stringify(current[path])}`)
      }
    }
    expect(missing).toEqual([])
    expect(changed).toEqual([])
  })

  it("keeps the localStorage key and every persisted collection", () => {
    const store = readFileSync(join(process.cwd(), "lib/store.ts"), "utf8")
    expect(store).toContain('name: "holdco-terminal-v1"')
    const block = store.slice(store.indexOf("const DATA_KEYS"), store.indexOf("function normalizeAsk"))
    const persisted = new Set((block.match(/"([a-zA-Z]+)"/g) ?? []).map((entry) => entry.replace(/"/g, "")))
    const seeded = Object.keys(seed())
    expect(seeded.filter((key) => !persisted.has(key))).toEqual([])
    expect(persisted.size).toBe(seeded.length)
  })

  it("names the demo holdco Northgate Holdings everywhere it is named", () => {
    const book = seed()
    expect(book.holdcos.length).toBeGreaterThan(0)
    for (const holdco of book.holdcos) {
      expect(holdco.name).toMatch(/^Northgate Holdings/)
      expect(holdco.legalName).toMatch(/^Northgate Holdings/)
    }
    for (const company of book.companies) {
      if (company.holdcoId) expect(book.holdcos.some((holdco) => holdco.id === company.holdcoId)).toBe(true)
    }
    const held = new Set(book.capTable.map((row) => row.holder))
    for (const holder of held) {
      if (holder.includes("Holdings")) expect(holder).toMatch(/^Northgate Holdings/)
    }
  })
})

describe("every old route still resolves", () => {
  it("serves a page for every baseline route that was not redirected", () => {
    const pages = new Set(["/", ...collectRoutes(APP)])
    const redirected = new Set(REDIRECTS.map((row) => row.from))
    const unresolved = baseline.routes.filter((route) => !pages.has(route) && !redirected.has(route))
    expect(unresolved).toEqual([])
  })

  it("points every redirect at a route that exists", () => {
    const pages = new Set(["/", ...collectRoutes(APP)])
    for (const row of REDIRECTS) {
      expect(pages.has(row.to), `${row.from} -> ${row.to}`).toBe(true)
      expect(row.why.length).toBeGreaterThan(10)
    }
  })

  it("lists every nav target as a real page", () => {
    const pages = new Set(["/", ...collectRoutes(APP)])
    const broken = NAV.flatMap((group) => group.items).filter((item) => !pages.has(item.href))
    expect(broken.map((item) => item.href)).toEqual([])
  })

  it("keeps the Books entry under Money, now a real desk rather than a promise", () => {
    // This file guarded /books as a reserved slot while the accounting pass was in
    // flight. That pass delivered it, so the guard is restated: the entry must still
    // be there, under Money, with the same code and a page behind it — and it must no
    // longer be marked as in progress.
    const pages = new Set(["/", ...collectRoutes(APP)])
    const money = NAV.find((group) => group.id === "money")
    const books = money?.items.filter((item) => item.href === "/books") ?? []
    // One entry, not two: a duplicate would put Books in the rail twice.
    expect(books.length).toBe(1)
    expect(books[0].code).toBe("BKS")
    expect(books[0].label).toBe("Books")
    expect(pages.has("/books")).toBe(true)
    expect((books[0] as { reserved?: string }).reserved).toBeUndefined()
  })

  it("keeps the analyst slot in the nav, now a real desk rather than a promise", () => {
    // The BI pass delivered the slot this file used to guard as reserved. The guard
    // stays, restated: the entry must still be there, under the same group, with a
    // page behind it, and it must no longer be marked as in progress.
    const pages = new Set(["/", ...collectRoutes(APP)])
    const corporate = NAV.find((group) => group.id === "corporate")
    const entry = corporate?.items.find((item) => item.href === "/bi")
    expect(entry).toBeDefined()
    expect(entry?.code).toBe("BI")
    expect(entry?.reserved).toBeUndefined()
    expect(pages.has("/bi")).toBe(true)
  })

  it("has no desk left marked as in progress", () => {
    // Both reserved slots — /books and /bi — have been delivered. The `reserved` flag
    // stays on the type for the next parallel pass, so this guard is what stops a
    // finished desk from carrying a stale "in progress" mark into the rail.
    const stillReserved = NAV.flatMap((group) => group.items).filter((item) => item.reserved)
    expect(stillReserved.map((item) => item.href)).toEqual([])
  })
})

describe("every displayed metric is still displayed somewhere", () => {
  const text = componentText()

  it("still prints every label the desks printed at the branch point", () => {
    const missing = display.allLabels.filter((label) => !text.includes(label))
    expect(missing).toEqual([])
  })

  it("still prints the labels that were unique to a consolidated panel", () => {
    // These are the labels a duplicate display could plausibly have taken with it
    // when its table was folded into a compact reference. They are checked by name
    // so a future dedupe cannot quietly drop one.
    for (const label of ["Inputs the team controls", "Outputs that follow", "Customer concentration", "Largest customer", "Largest vendor"]) {
      expect(text.includes(label), label).toBe(true)
    }
  })

  it("keeps every collection a desk can render", () => {
    const book = seed() as unknown as Record<string, unknown>
    for (const key of [
      "statements",
      "customers",
      "invoices",
      "vendors",
      "bills",
      "deals",
      "bankAccounts",
      "debt",
      "loans",
      "assets",
      "people",
      "allocations",
      "roles",
      "work",
      "pages",
      "kpis",
      "objectives",
      "events",
      "risks",
      "capTable",
      "posts",
      "costLines",
      "memos",
      "checks",
    ]) {
      expect(Array.isArray(book[key]), key).toBe(true)
      expect((book[key] as unknown[]).length, key).toBeGreaterThan(0)
    }
  })
})

describe("the navigation config is the only place a desk is listed", () => {
  it("has no duplicate href across groups", () => {
    const hrefs = NAV.flatMap((group) => group.items.map((item) => item.href))
    expect(hrefs.length).toBe(new Set(hrefs).size)
  })

  it("gives every desk a code, a label and a hint", () => {
    for (const item of allNavItems(true)) {
      expect(item.code.length, item.href).toBeGreaterThanOrEqual(2)
      expect(item.label.length, item.href).toBeGreaterThan(2)
      expect(item.hint?.length ?? 0, item.href).toBeGreaterThan(8)
    }
  })

  it("still hides the holdco-only desks from a company member", () => {
    const wide = allNavItems(true).map((item) => item.href)
    const narrow = new Set(allNavItems(false).map((item) => item.href))
    for (const href of ["/owner", "/treasury", "/capital", "/board-pack", "/holdings", "/scenarios"]) {
      expect(wide, href).toContain(href)
      expect(narrow.has(href), href).toBe(false)
    }
    // ...and leaves the company desks in place.
    for (const href of ["/", "/financials", "/customers", "/operations/who", "/work"]) {
      expect(narrow.has(href), href).toBe(true)
    }
    // Books is a company desk now: a member opens their own companies read-only. The
    // consolidated rollup inside it is refused on the server, not by a hidden nav slot.
    expect(narrow.has("/books")).toBe(true)
    // The report studio is a company desk too: a member opens it for their own company
    // and the server refuses the holdco scope inside it. The printable pack, which
    // rolls every company up, is the holdco-only entry.
    expect(narrow.has("/reports")).toBe(true)
    expect(wide).toContain("/reports")
  })

  it("keeps navFor stable for both scopes", () => {
    expect(navFor(true)).toBe(NAV)
    expect(navFor(false).every((group) => group.items.length > 0)).toBe(true)
  })
})

