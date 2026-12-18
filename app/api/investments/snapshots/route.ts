import { investmentsRoute } from "@/lib/investments/route"
import { listSnapshots, portfolioRollUp, recordSnapshot } from "@/lib/investments/repo"
import { sliceTimeframe, trailingReturns, TIMEFRAMES, type Timeframe } from "@/lib/investments/nav"

/**
 * The NAV series and the snapshot ledger.
 *
 * `GET` returns every persisted snapshot, plus each timeframe sliced from it. A
 * timeframe is sliced on the server so the hero chart and its table view are drawn
 * from the same points, and the window can never disagree with the trailing returns
 * printed beside it.
 *
 * `POST` records today's mark-to-market snapshot from the live roll-up. Re-running it
 * on the same day replaces that day's row rather than appending a second one: a day
 * has one closing NAV.
 */
export const GET = investmentsRoute(async ({ principal, request }) => {
  const url = new URL(request.url)
  const requested = (url.searchParams.get("timeframe") ?? "1Y") as Timeframe
  const timeframe = TIMEFRAMES.includes(requested) ? requested : "1Y"
  const snapshots = await listSnapshots(principal)
  const series = snapshots.map((row) => ({ date: row.date, navCents: row.navCents }))
  const asOf = series[series.length - 1]?.date ?? ""
  return {
    snapshots,
    series,
    timeframe,
    window: sliceTimeframe(series, timeframe, asOf),
    returns: trailingReturns(series, asOf),
  }
})

export const POST = investmentsRoute(async ({ principal, request }) => {
  const body = (await request.json().catch(() => ({}))) as { date?: string; source?: string }
  const snapshot = await recordSnapshot(principal, { date: body.date, source: body.source ?? "manual" })
  const rollUp = await portfolioRollUp(principal)
  return { snapshot, rollUp }
})

export const dynamic = "force-dynamic"
