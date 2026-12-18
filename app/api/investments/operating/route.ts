import { investmentsRoute, query, readJson } from "@/lib/investments/route"
import { loadPortfolio, portfolioRollUp, updateOperating } from "@/lib/investments/repo"
import { describeMark, markOperating } from "@/lib/investments/nav"
import { effectiveOwnership } from "@/lib/metrics"
import { seed } from "@/lib/seed"

/**
 * The operating and incubated sleeve.
 *
 * Every row carries its mark inputs, the enterprise value those inputs imply, the
 * holdco's ownership from the corporate structure, and the owner's share of NAV.
 * The ownership is read from the book's own cap table and parent chain on each
 * request, so a change to a parent's stake moves this desk with it.
 */
export const GET = investmentsRoute(async ({ principal, request }) => {
  const book = seed()
  const portfolio = await loadPortfolio(principal)
  const rollUp = await portfolioRollUp(principal)
  const marks = new Map(rollUp.marks.map((mark) => [mark.id, mark]))
  const ownershipFor = (companyId: string | null, fallback: number) => {
    if (!companyId) return fallback
    const company = book.companies.find((row) => row.id === companyId)
    return company ? Math.round(effectiveOwnership(company, book.companies) * 10_000) : fallback
  }
  const rows = portfolio.operating.map((position) => {
    const mark = marks.get(position.id) ?? markOperating(position)
    return {
      ...position,
      ownershipBps: ownershipFor(position.companyId, position.ownershipBps),
      mark,
      description: describeMark(mark),
      history: portfolio.marks
        .filter((entry) => entry.holdingKind === "operating" && entry.holdingId === position.id)
        .sort((a, b) => b.at.localeCompare(a.at)),
    }
  })
  const selected = query(request, "id")
  return {
    rows: selected ? rows.filter((row) => row.id === selected) : rows,
    rollUp,
  }
})

export const dynamic = "force-dynamic"

/** A method or input change on one operating company. The mark is re-struck and logged. */
export const PATCH = investmentsRoute(async ({ principal, request }) => {
  const body = await readJson<{ id?: string } & Record<string, unknown>>(request)
  if (!body.id) throw new Error("Which company?")
  const row = await updateOperating(principal, body.id, body)
  return { row }
})
