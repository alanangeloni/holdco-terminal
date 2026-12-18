import { capitalRoute } from "@/lib/capital/route"
import { leagueTable } from "@/lib/capital/model"
import { operatorsFromBook } from "@/lib/capital/operators"
import { seed } from "@/lib/seed"

/**
 * The standardised SaaS operating scorecard.
 *
 * The league table, ranked, with the factor breakdown behind every grade so a reader
 * can see why one operator outranks another. The rows are derived from the demo book
 * on the same close the rest of the terminal reads, so the scorecard and the company
 * pages cannot disagree.
 */
export const GET = capitalRoute(async () => {
  const book = seed()
  const rows = leagueTable(operatorsFromBook(book))
  return {
    asOf: book.asOf,
    operators: rows,
    totals: {
      arr: rows.reduce((sum, row) => sum + row.arr, 0),
      ownerEarnings: rows.reduce((sum, row) => sum + row.ownerEarnings, 0),
      capitalEmployed: rows.reduce((sum, row) => sum + row.capitalEmployed, 0),
      graded: rows.filter((row) => row.grade === "S" || row.grade === "A").length,
    },
  }
})

export const dynamic = "force-dynamic"
