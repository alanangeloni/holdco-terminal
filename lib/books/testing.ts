import { accountsByCode, createBooksCompany } from "@/lib/books/repo"
import type { Principal } from "@/lib/ops/access"

/**
 * Fixtures for the Books suite. Every test opens a real company through the real
 * creation path, including the balanced opening journal, so a test never asserts
 * against a hand-built ledger that production code would never produce.
 */

export const OWNER: Principal = { actorId: "hm_alan", name: "Alan Angeloni", kind: "human", role: "owner", companyIds: [], via: "session" }

export function principal(overrides: Partial<Principal> & { actorId: string; companyIds: string[] }): Principal {
  return { name: "Member", kind: "human", role: "member", via: "session", ...overrides }
}

let counter = 0

export interface Fixture {
  companyId: string
  companyName: string
  byCode: Map<string, string>
  accountId: (code: string) => string
}

export async function openBooks(options: { opening?: number; template?: string; name?: string; openingDate?: string } = {}): Promise<Fixture> {
  counter += 1
  const name = options.name ?? `Fixture Company ${counter}`
  const company = await createBooksCompany(OWNER, {
    name,
    chartTemplate: options.template ?? "services",
    openingContribution: options.opening ?? 100_000_00,
    openingDate: options.openingDate ?? "2026-01-01",
  })
  const accounts = await accountsByCode(company.id)
  const byCode = new Map(accounts.map((row) => [row.code, row.id]))
  return {
    companyId: company.id,
    companyName: company.name,
    byCode,
    accountId: (code: string) => {
      const id = byCode.get(code)
      if (!id) throw new Error(`fixture has no account ${code}`)
      return id
    },
  }
}
