import { NextResponse } from "next/server"
import { query, ratingRoute, readJson } from "@/lib/front-office/route"
import { clearScoutOverride, getRatedSeat, listRatingAudit, setScoutOverride } from "@/lib/front-office/repo"
import { snapshotsFor, weeklySnapshotsFor, latestMove, extremes, biggestMover, historyPeriods } from "@/lib/front-office/history"
import { eventsFor } from "@/lib/front-office/events"
import { subScoreBreakdown } from "@/lib/front-office/explain"
import { OpsError } from "@/lib/ops/access"

/**
 * One seat's card.
 *
 * The telemetry reading, the owner's scout reading (kept apart), the score over time,
 * the points ledger split solo against agent, and the audit trail for this seat. A
 * card is a read; the only write here is the scout override, which is logged.
 *
 * Owner-only: the wrapper refuses a non-owner before this handler runs.
 */

function seatPayload(principal: Parameters<typeof getRatedSeat>[0], seat: NonNullable<Awaited<ReturnType<typeof getRatedSeat>>>) {
  const events = eventsFor(seat.subject)
  const monthly = snapshotsFor(seat.subject, events)
  const weekly = weeklySnapshotsFor(seat.subject, events)
  return {
    subject: seat.subject,
    rating: seat.rating,
    scout: seat.scout,
    explain: subScoreBreakdown(seat.subject, seat.rating),
    history: {
      periods: historyPeriods(),
      monthly,
      weekly,
      move: latestMove(monthly),
      extremes: extremes(monthly),
      mover: biggestMover(monthly),
    },
    events: events.length,
    principal: principal.actorId,
  }
}

export const GET = ratingRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (id === "audit") {
    return { audit: await listRatingAudit(principal) }
  }
  if (!id) throw new OpsError(400, "Which seat?", "bad_request")
  const seat = await getRatedSeat(principal, id)
  if (!seat) throw new OpsError(404, "That seat is not on the register.", "not_found")
  return seatPayload(principal, seat)
})

export const POST = ratingRoute(async ({ principal, request }) => {
  const body = await readJson<{ subjectId?: string; scoutOvr?: number; note?: string }>(request)
  const subjectId = typeof body.subjectId === "string" ? body.subjectId : ""
  if (!subjectId) throw new OpsError(400, "Which seat?", "bad_request")
  const scout = await setScoutOverride(principal, subjectId, { scoutOvr: Number(body.scoutOvr), note: body.note })
  const seat = await getRatedSeat(principal, subjectId)
  return NextResponse.json({ scout, seat: seat ? seatPayload(principal, seat) : null })
})

export const DELETE = ratingRoute(async ({ principal, request }) => {
  const subjectId = query(request, "id") ?? ""
  if (!subjectId) throw new OpsError(400, "Which seat?", "bad_request")
  const result = await clearScoutOverride(principal, subjectId)
  const seat = await getRatedSeat(principal, subjectId)
  return { cleared: result.cleared, seat: seat ? seatPayload(principal, seat) : null }
})

export const dynamic = "force-dynamic"
