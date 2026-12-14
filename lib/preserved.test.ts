import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { seed } from "../lib/seed"

/**
 * Preservation guard. `lib/preserved-baseline.json` was captured from `origin/main`
 * before any of this work landed. It holds every route and every leaf value in the
 * seeded book. This test fails if a route, table, field, or seed value disappears.
 *
 * The one allowed change is the demo holdco rename, and the baseline already carries
 * the new name, so the comparison is exact.
 */

const APP = join(process.cwd(), "app")

const baseline = JSON.parse(readFileSync(join(process.cwd(), "lib/preserved-baseline.json"), "utf8")) as {
  sourceCommit: string
  routes: string[]
  book: Record<string, unknown>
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
