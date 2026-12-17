import type { Snapshot, Subject, SubScores, VerifiedEvent } from "./types"
import { rateSubject, readSubject, ovrFor } from "./rating"

/**
 * Score over time.
 *
 * A snapshot is an immutable reading of a seat at the end of a week or a month: the
 * OVR and the six sub-scores, frozen. The desk draws a trajectory from the snapshots
 * rather than recomputing history from today's numbers, which is the only way a
 * "peak" and a "slump" mean anything.
 *
 * The snapshots are derived once from the same deterministic event history the card
 * reads, so the last point of every trajectory equals the OVR on the card. Nothing is
 * stored separately that could drift: the trajectory is the events, read at earlier
 * cut-offs.
 */

/** How many monthly snapshots the history holds. Twelve months is the long view. */
export const HISTORY_MONTHS = 12

/** The close the history ends on, matching the event window. */
const END = new Date("2026-12-12T18:00:00.000Z")

function monthKey(offset: number) {
  const date = new Date(Date.UTC(END.getUTCFullYear(), END.getUTCMonth() - offset, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
}

/** The month keys, oldest first, so a chart reads left to right. */
export function historyPeriods(months = HISTORY_MONTHS) {
  const keys: string[] = []
  for (let offset = months - 1; offset >= 0; offset -= 1) keys.push(monthKey(offset))
  return keys
}

/** The cut-off instant at the end of a month key. */
function cutoffFor(period: string) {
  const [year, month] = period.split("-").map(Number)
  return Date.UTC(year, month, 0, 23, 59, 59)
}

/**
 * Monthly snapshots for one seat.
 *
 * Each snapshot rates the seat over the events that had occurred by that month's end,
 * so the trajectory is a real record of the book at the time and not a curve drawn
 * through today's number. A month before the seat's first event is simply not there.
 */
export function snapshotsFor(subject: Subject, events: VerifiedEvent[], months = HISTORY_MONTHS): Snapshot[] {
  const periods = historyPeriods(months)
  const out: Snapshot[] = []
  for (const period of periods) {
    const cutoff = cutoffFor(period)
    const upto = events.filter((event) => Date.parse(event.occurredAt) <= cutoff)
    if (upto.length === 0) continue
    const rating = rateSubject(subject, upto)
    out.push({
      subjectId: subject.id,
      period,
      grain: "month",
      ovr: rating.ovr,
      subScores: rating.subScores,
    })
  }
  return out
}

/**
 * Weekly snapshots for the trailing quarter, which is the grain the card's 3M view
 * uses. Thirteen buckets, oldest first, ending on the window's last week.
 */
export function weeklySnapshotsFor(subject: Subject, events: VerifiedEvent[], weeks = 13): Snapshot[] {
  const out: Snapshot[] = []
  for (let back = weeks - 1; back >= 0; back -= 1) {
    const cutoff = END.getTime() - back * 7 * 86_400_000
    const upto = events.filter((event) => Date.parse(event.occurredAt) <= cutoff)
    if (upto.length === 0) continue
    const rating = rateSubject(subject, upto)
    const date = new Date(cutoff)
    out.push({
      subjectId: subject.id,
      period: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`,
      grain: "week",
      ovr: rating.ovr,
      subScores: rating.subScores,
    })
  }
  return out
}

export type DeltaTone = "up" | "down" | "flat"

export interface Move {
  delta: number
  tone: DeltaTone
}

/** The change between the last two snapshots, so a card can show a signed delta. */
export function latestMove(snapshots: Snapshot[]): Move | null {
  if (snapshots.length < 2) return null
  const delta = snapshots[snapshots.length - 1].ovr - snapshots[snapshots.length - 2].ovr
  return { delta, tone: delta > 0 ? "up" : delta < 0 ? "down" : "flat" }
}

export interface Extremes {
  peak: Snapshot
  slump: Snapshot
  latest: Snapshot
}

/** The best and worst reading in the window, so a trajectory can label them. */
export function extremes(snapshots: Snapshot[]): Extremes | null {
  if (snapshots.length === 0) return null
  let peak = snapshots[0]
  let slump = snapshots[0]
  for (const snapshot of snapshots) {
    if (snapshot.ovr > peak.ovr) peak = snapshot
    if (snapshot.ovr < slump.ovr) slump = snapshot
  }
  return { peak, slump, latest: snapshots[snapshots.length - 1] }
}

/** A trajectory as rows the chart frame can draw, one key per sub-score plus the OVR. */
export function trajectoryRows(snapshots: Snapshot[], keys: (keyof SubScores | "ovr")[] = ["ovr"]) {
  return snapshots.map((snapshot) => {
    const row: Record<string, string | number> = { period: snapshot.period }
    for (const key of keys) row[key] = key === "ovr" ? snapshot.ovr : snapshot.subScores[key]
    return row
  })
}

/**
 * The sub-score that moved the most between the first and last snapshot, so the card
 * can say what is driving a trajectory rather than only that it moved.
 */
export function biggestMover(snapshots: Snapshot[]): { key: keyof SubScores; delta: number } | null {
  if (snapshots.length < 2) return null
  const first = snapshots[0].subScores
  const last = snapshots[snapshots.length - 1].subScores
  let best: { key: keyof SubScores; delta: number } | null = null
  for (const key of Object.keys(first) as (keyof SubScores)[]) {
    const delta = last[key] - first[key]
    if (!best || Math.abs(delta) > Math.abs(best.delta)) best = { key, delta }
  }
  return best
}

/** The score a seat would read with the owner's scout override applied, alongside. */
export function withScout(telemetry: number, scout: number | null) {
  return { telemetry, scout, shown: scout ?? telemetry }
}

/** A read of one seat's latest sub-scores, for a caller that only has events. */
export function currentReading(subject: Subject, events: VerifiedEvent[]) {
  const reading = readSubject(subject, events)
  return { ...reading, ovr: ovrFor(subject, reading.subScores) }
}
