import { investmentsRoute, readJson } from "@/lib/investments/route"
import { loadPortfolio, recordMark, portfolioRollUp } from "@/lib/investments/repo"

/**
 * A valuation mark, appended to the ledger.
 *
 * This is the one write a reader uses for every sleeve: a new price, a new round, a
 * manual mark, a fund's reported NAV. The mark is appended rather than overwritten,
 * so the history the hero chart reads is a record of what was believed on each date
 * rather than a single mutable field.
 */
export const POST = investmentsRoute(async ({ principal, request }) => {
  const body = await readJson<{
    holdingKind?: "operating" | "public" | "venture" | "fund" | "real_asset"
    holdingId?: string
    at?: string
    basis?: "market" | "formula" | "round" | "manual"
    valueCents?: number
    note?: string
  }>(request)
  if (!body.holdingKind || !body.holdingId) throw new Error("Which holding is being marked?")
  const mark = await recordMark(principal, {
    holdingKind: body.holdingKind,
    holdingId: body.holdingId,
    at: body.at,
    basis: body.basis ?? "manual",
    valueCents: Number(body.valueCents ?? 0),
    note: body.note,
  })
  const rollUp = await portfolioRollUp(principal)
  return { mark, rollUp }
})

export const GET = investmentsRoute(async ({ principal, request }) => {
  const url = new URL(request.url)
  const kind = url.searchParams.get("kind")
  const id = url.searchParams.get("id")
  const portfolio = await loadPortfolio(principal)
  const marks = kind && id ? portfolio.marks.filter((mark) => mark.holdingKind === kind && mark.holdingId === id) : portfolio.marks
  const rollUp = await portfolioRollUp(principal)
  return { marks, rollUp }
})

export const dynamic = "force-dynamic"
