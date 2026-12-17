import type { ImpactTier, PointsLedger, VerifiedEvent } from "./types"

/**
 * The points engine.
 *
 * Points are only ever awarded on verified output. Three rules keep the number
 * honest, and each one is visible in the ledger rather than folded into a total:
 *
 *   - **Tier base.** `S` 10, `M` 30, `L` 100, `XL` 250–500 by magnitude.
 *   - **Small-task cap.** A seat can bank at most two `S` awards in a day. Anything
 *     beyond that is recorded as capped, not as earned, so a stream of tiny tasks
 *     cannot be farmed into a rating.
 *   - **Rework clawback.** A piece that comes back for rework gives back half of
 *     what it earned. The penalty is a clawback line, never a quiet subtraction.
 *
 * Nothing here reads a clock or a random number: the ledger is a pure function of
 * the events, so the same events always produce the same points.
 */

export const TIER_BASE: Record<ImpactTier, number> = { S: 10, M: 30, L: 100, XL: 250 }

/** The most `S` awards a seat can bank in one day before the cap bites. */
export const SMALL_TASK_DAILY_CAP = 2

/** Share of an award given back when the work came back for rework. */
export const REWORK_CLAWBACK = 0.5

/** The XL band, so an extra-large piece lands somewhere inside 250–500. */
export const XL_RANGE = { min: 250, max: 500 } as const

export function dayKey(iso: string) {
  return iso.slice(0, 10)
}

/**
 * Award points for one event.
 *
 * The `awarded` figure on the event is trusted when the seed set it, because the
 * seed is the record. For a hand-built fixture the function computes it from the
 * tier and the magnitude so a test never has to spell a cap out.
 */
export function awardedFor(event: Pick<VerifiedEvent, "tier" | "basePoints" | "awarded" | "verified">) {
  if (!event.verified) return 0
  if (Number.isFinite(event.awarded) && event.awarded >= 0) return event.awarded
  const base = event.basePoints || TIER_BASE[event.tier]
  return Math.min(base, event.tier === "XL" ? XL_RANGE.max : base)
}

export function clawbackFor(event: Pick<VerifiedEvent, "tier" | "basePoints" | "awarded" | "rework" | "verified">) {
  if (!event.verified || !event.rework) return 0
  return Math.round(awardedFor(event) * REWORK_CLAWBACK)
}

/** The events that survive the small-task cap, in the order they were banked. */
function applySmallTaskCap(events: VerifiedEvent[]) {
  const perDay = new Map<string, number>()
  const banked: VerifiedEvent[] = []
  const capped: VerifiedEvent[] = []
  const ordered = [...events].sort((left, right) => left.occurredAt.localeCompare(right.occurredAt))
  for (const event of ordered) {
    if (!event.verified || event.tier !== "S") {
      banked.push(event)
      continue
    }
    const key = dayKey(event.occurredAt)
    const count = perDay.get(key) ?? 0
    if (count >= SMALL_TASK_DAILY_CAP) {
      capped.push(event)
      continue
    }
    perDay.set(key, count + 1)
    banked.push(event)
  }
  return { banked, capped }
}

export interface PointsResult {
  ledger: PointsLedger
  /** The verified events after the cap, so a caller can score them. */
  banked: VerifiedEvent[]
}

/**
 * Roll a seat's events into a ledger.
 *
 * `solo` and `agent` split the same total by who shipped the work, which is the
 * breakdown a human's card carries: up to all of it can have been shipped by an
 * agent, and the credit still lands on the human's seat.
 */
export function pointsLedger(events: VerifiedEvent[]): PointsResult {
  const verified = events.filter((event) => event.verified)
  const { banked, capped } = applySmallTaskCap(verified)
  let gross = 0
  let clawback = 0
  const solo = { points: 0, events: 0 }
  const agent = { points: 0, events: 0 }
  for (const event of banked) {
    const awarded = awardedFor(event)
    const penalty = clawbackFor(event)
    gross += awarded
    clawback += penalty
    const net = awarded - penalty
    if (event.agentAssisted) {
      agent.points += net
      agent.events += 1
    } else {
      solo.points += net
      solo.events += 1
    }
  }
  const cappedPoints = capped.reduce((sum, event) => sum + awardedFor(event), 0)
  return {
    ledger: { gross, clawback, net: gross - clawback, capped: cappedPoints, solo, agent },
    banked,
  }
}

/** The tier a magnitude lands in, for a hand-built event. */
export function tierForMagnitude(magnitude: number): ImpactTier {
  if (magnitude >= 250) return "XL"
  if (magnitude >= 100) return "L"
  if (magnitude >= 30) return "M"
  return "S"
}

/** An XL award scaled inside its band, so two extra-large pieces are not identical. */
export function xlAward(magnitude: number) {
  const span = XL_RANGE.max - XL_RANGE.min
  const over = Math.max(0, magnitude - 250)
  return Math.round(XL_RANGE.min + Math.min(span, over * 1.6))
}
