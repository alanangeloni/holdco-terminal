import { investmentsRoute, query } from "@/lib/investments/route"
import { listSnapshots, loadPortfolio, portfolioRollUp } from "@/lib/investments/repo"
import { markDates, rollUpAt, trailingReturns } from "@/lib/investments/nav"

/**
 * The portfolio payload.
 *
 * One request answers the whole desk: the live roll-up, every sleeve's rows, the
 * mark ledger, the persisted NAV series and every trailing return. The desk draws
 * all of it from this one reading, so the KPI strip and the hero chart can never
 * disagree about what today's NAV is.
 *
 * `?date=` re-computes the roll-up for a past day from the marks that existed then,
 * which is what a reader clicking a point on the hero chart is asking for.
 */
export const GET = investmentsRoute(async ({ principal, request }) => {
  const date = query(request, "date")
  const portfolio = await loadPortfolio(principal)
  const live = await portfolioRollUp(principal)
  const snapshots = await listSnapshots(principal)
  const series = snapshots.map((row) => ({ date: row.date, navCents: row.navCents }))
  // The series is the record, so its newest point is the as-of the returns are measured
  // from. Measuring from today would leave every window empty on a book whose last
  // snapshot is older than today.
  const seriesAsOf = series[series.length - 1]?.date ?? portfolio.asOf
  const historic = date ? rollUpAt(portfolio, date) : null

  /**
   * The capital-flow figures.
   *
   * Every leg is a real stored number rather than a share of a pool invented to make
   * a diagram balance: the cash the operating book holds, the contracted income, the
   * interest the liability register implies, what is already deployed in each sleeve,
   * and the holdco's own reserve.
   */
  const debtServiceCents = portfolio.liabilities.reduce(
    (sum, liability) => sum + Math.round((liability.outstandingCents * liability.rateBps) / 10_000),
    0,
  )
  const flows = {
    operatingCashCents: live.operatingCashExcludedCents,
    incomeCents: live.incomeCents,
    inflowCents: live.operatingCashExcludedCents + live.incomeCents,
    publicDeployedCents: live.positions.filter((row) => row.sleeve === "public").reduce((sum, row) => sum + (row.costCents ?? 0), 0),
    ventureDeployedCents: live.venture.deployedCents,
    incubatingCents: portfolio.operating
      .filter((row) => row.stage === "incubating")
      .reduce((sum, row) => sum + row.investedCents, 0),
    debtServiceCents,
    reserveCents: live.cashCents,
  }

  return {
    asOf: portfolio.asOf,
    rollUp: live,
    historic: historic ? { date, rollUp: historic } : null,
    series,
    /** The stored snapshot rows, with every figure the ledger recorded. */
    snapshots,
    returns: trailingReturns(series, seriesAsOf),
    dates: markDates(portfolio),
    /** The append-only valuation ledger, newest first. The marks view reads this. */
    ledger: [...portfolio.marks].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id)),
    flows,
    counts: {
      operating: portfolio.operating.length,
      public: portfolio.public.length,
      venture: portfolio.venture.length,
      funds: portfolio.funds.length,
      realAssets: portfolio.realAssets.length,
      cash: portfolio.cash.length,
      liabilities: portfolio.liabilities.length,
      marks: portfolio.marks.length,
      snapshots: portfolio.snapshots.length,
    },
  }
})

export const dynamic = "force-dynamic"
