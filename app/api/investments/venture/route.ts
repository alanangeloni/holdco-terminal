import { investmentsRoute, readJson } from "@/lib/investments/route"
import { loadPortfolio, markVenture, portfolioRollUp, upsertVenture } from "@/lib/investments/repo"
import { groupVenture, ventureMetrics, ventureValue } from "@/lib/investments/nav"

/**
 * The angel and venture sleeve.
 *
 * Every row carries the real venture fields — instrument, stage, check, cap,
 * ownership, pro-rata, status, mark, exit proceeds, lead, vintage — plus the holdco's
 * own contribution to NAV. The metrics are computed over the whole book, so the
 * stage and vintage tables and the DPI/RVPI/TVPI readings all come from the same
 * arithmetic the KPI strip uses.
 */
export const GET = investmentsRoute(async ({ principal }) => {
  const portfolio = await loadPortfolio(principal)
  const rollUp = await portfolioRollUp(principal)
  const rows = portfolio.venture.map((holding) => ({
    ...holding,
    valueCents: ventureValue(holding),
    // A single holding's own multiple, from what it cost to what it is worth.
    moic: holding.checkSizeCents > 0 ? ventureValue(holding) / holding.checkSizeCents : null,
    history: portfolio.marks
      .filter((entry) => entry.holdingKind === "venture" && entry.holdingId === holding.id)
      .sort((a, b) => b.at.localeCompare(a.at)),
  }))
  return {
    rows,
    metrics: ventureMetrics(portfolio.venture),
    byStage: groupVenture(portfolio.venture, "stage"),
    byInstrument: groupVenture(portfolio.venture, "instrument"),
    byVintage: groupVenture(portfolio.venture, "vintageYear"),
    rollUp,
  }
})

export const PATCH = investmentsRoute(async ({ principal, request }) => {
  const body = await readJson<{ id?: string; currentMarkCents?: number; at?: string; basis?: "market" | "formula" | "round" | "manual"; note?: string }>(request)
  if (!body.id) throw new Error("Which holding?")
  const mark = await markVenture(principal, body.id, {
    currentMarkCents: Number(body.currentMarkCents ?? 0),
    at: body.at,
    basis: body.basis,
    note: body.note,
  })
  return { mark }
})

export const PUT = investmentsRoute(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const row = await upsertVenture(principal, body)
  return { row }
})

export const dynamic = "force-dynamic"
