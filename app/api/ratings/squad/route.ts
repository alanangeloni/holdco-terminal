import { query, ratingRoute } from "@/lib/front-office/route"
import { listRatedSeats } from "@/lib/front-office/repo"
import { squadBoard, valueRows } from "@/lib/front-office/squad"
import { historyPeriods } from "@/lib/front-office/history"
import type { Rating } from "@/lib/front-office/types"

/**
 * The squad board.
 *
 * Every seat with its rating, the squad rollup by department, and the moneyball table
 * — all in one payload, because the board draws all three from the same reading and a
 * second request could only disagree with the first.
 *
 * Owner-only: the wrapper refuses a non-owner before this handler runs.
 */
export const GET = ratingRoute(async ({ principal, request }) => {
  const companyId = query(request, "companyId")
  const seats = await listRatedSeats(principal)
  const scoped = companyId ? seats.filter((seat) => seat.subject.companyIds.includes(companyId)) : seats
  const ratings = new Map<string, Rating>(scoped.map((seat) => [seat.subject.id, seat.rating]))
  const subjects = scoped.map((seat) => seat.subject)
  return {
    seats: scoped.map((seat) => ({
      subject: seat.subject,
      rating: seat.rating,
      scout: seat.scout,
    })),
    squad: squadBoard(subjects, ratings),
    values: valueRows(subjects, ratings),
    periods: historyPeriods(),
  }
})

export const dynamic = "force-dynamic"
