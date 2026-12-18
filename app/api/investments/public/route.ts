import { investmentsRoute, readJson } from "@/lib/investments/route"
import { loadPortfolio, markPublic, portfolioRollUp, upsertPublic } from "@/lib/investments/repo"
import { publicLine } from "@/lib/investments/nav"

/**
 * The public-equities sleeve.
 *
 * `GET` returns each holding with its market value, cost, unrealised gain and weight,
 * all computed from the stored mark rather than from a live tick: a portfolio desk
 * that invents a price is worse than one that says how old its last mark is.
 *
 * `PATCH` records a new mark. `PUT` adds or edits a holding.
 */
export const GET = investmentsRoute(async ({ principal }) => {
  const portfolio = await loadPortfolio(principal)
  const rollUp = await portfolioRollUp(principal)
  const total = rollUp.publicCents
  const rows = portfolio.public.map((holding) => {
    const line = publicLine(holding)
    return {
      ...holding,
      marketValueCents: line.marketValueCents,
      costCents: line.costCents,
      gainCents: line.gainCents,
      gainPct: line.gainPct,
      annualIncomeCents: line.annualIncomeCents,
      weightBps: total > 0 ? Math.round((line.marketValueCents / total) * 10_000) : 0,
    }
  })
  return { rows, totalCents: total, rollUp }
})

export const PATCH = investmentsRoute(async ({ principal, request }) => {
  const body = await readJson<{ id?: string; markCents?: number; markAt?: string; source?: string; note?: string }>(request)
  if (!body.id) throw new Error("Which holding?")
  const mark = await markPublic(principal, body.id, {
    markCents: Number(body.markCents ?? 0),
    markAt: body.markAt,
    source: body.source,
    note: body.note,
  })
  return { mark }
})

export const PUT = investmentsRoute(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const row = await upsertPublic(principal, body)
  return { row }
})

export const dynamic = "force-dynamic"
