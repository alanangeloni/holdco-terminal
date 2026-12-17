import type { Department, Rating, Subject } from "./types"
import { DEPARTMENT_LABEL, DEPARTMENTS } from "./types"

/**
 * The squad board and the moneyball maths.
 *
 * A squad OVR is the same weighted reading the cards use, rolled up by department. It
 * is an average weighted by verified output, not a plain mean: a seat that produced
 * nothing does not drag the squad the way a seat that produced a great deal lifts it,
 * because the squad's rating is about the work that actually shipped.
 *
 * Value efficiency is `OVR per $100k` of total comp plus agent spend, read from the
 * same economics the `/people` desk shows. A high number means the seat is carrying
 * its cost; a low one means it is overpaid against what it is producing. There is no
 * second cost table: the register is the only source.
 */

export interface SquadRow {
  department: Department
  label: string
  ovr: number
  seats: number
  verifiedEvents: number
  points: number
  annualCost: number
  agentSpend: number
}

export interface SquadBoard {
  ovr: number
  departments: SquadRow[]
  seats: number
  verifiedEvents: number
  points: number
  annualCost: number
  agentSpend: number
  /** OVR per $100k of total comp plus agent spend, for the whole squad. */
  valueEfficiency: number
}

/** An output-weighted mean of the OVRs, so volume counts and an idle seat does not. */
export function weightedOvr(rows: { ovr: number; weight: number }[]) {
  const total = rows.reduce((sum, row) => sum + Math.max(row.weight, 0), 0)
  if (total <= 0) return rows.length ? Math.round(rows.reduce((sum, row) => sum + row.ovr, 0) / rows.length) : 0
  const weighted = rows.reduce((sum, row) => sum + row.ovr * Math.max(row.weight, 0), 0)
  return Math.round(weighted / total)
}

export function valueEfficiency(ovr: number, annualCost: number, agentSpend = 0) {
  const spend = annualCost + agentSpend
  if (spend <= 0) return 0
  // OVR per $100k. A $200k seat at an 80 is 40; a $400k seat at an 80 is 20.
  return Math.round((ovr / (spend / 100_000)) * 10) / 10
}

export interface ValueRow {
  subject: Subject
  rating: Rating
  /** Total comp plus agent spend, the denominator of value efficiency. */
  totalCost: number
  valueEfficiency: number
  /** Rank within the squad on value efficiency, 1 is best. */
  rank: number
  /** `overpaid` when the seat costs more than the squad median per OVR point. */
  verdict: "high-value" | "fair" | "overpaid"
}

export function valueRows(subjects: Subject[], ratings: Map<string, Rating>): ValueRow[] {
  const rows = subjects
    .map((subject) => {
      const rating = ratings.get(subject.id)
      if (!rating) return null
      const totalCost = (subject.annualCost ?? 0) + subject.agentSpend
      return {
        subject,
        rating,
        totalCost,
        valueEfficiency: valueEfficiency(rating.ovr, subject.annualCost ?? 0, subject.agentSpend),
        rank: 0,
        verdict: "fair" as ValueRow["verdict"],
      }
    })
    .filter((row): row is ValueRow => row !== null)
    .sort((left, right) => right.valueEfficiency - left.valueEfficiency)
  rows.forEach((row, index) => {
    row.rank = index + 1
  })
  // A seat is overpaid when it sits in the bottom quarter on value efficiency and
  // costs more than the squad median. Both, because a cheap seat in the bottom
  // quarter is a seat to develop, not a contract to renegotiate.
  const costs = rows.map((row) => row.totalCost).sort((a, b) => a - b)
  const median = costs.length ? costs[Math.floor(costs.length / 2)] : 0
  const bottomQuartile = Math.max(1, Math.ceil(rows.length / 4))
  for (const row of rows) {
    if (row.rank <= bottomQuartile && row.totalCost > median) row.verdict = "overpaid"
    else if (row.rank <= bottomQuartile) row.verdict = "fair"
    else if (row.rank <= Math.ceil(rows.length / 2)) row.verdict = "fair"
    else row.verdict = "high-value"
  }
  return rows
}

/** The squad board, rolled up by department and then to the whole book. */
export function squadBoard(subjects: Subject[], ratings: Map<string, Rating>): SquadBoard {
  const departments: SquadRow[] = DEPARTMENTS.map((department) => {
    const seats = subjects.filter((subject) => subject.department === department)
    const rated = seats
      .map((subject) => ({ subject, rating: ratings.get(subject.id) }))
      .filter((entry): entry is { subject: Subject; rating: Rating } => Boolean(entry.rating))
    const annualCost = seats.reduce((sum, subject) => sum + (subject.annualCost ?? 0), 0)
    const agentSpend = seats.reduce((sum, subject) => sum + subject.agentSpend, 0)
    const points = rated.reduce((sum, entry) => sum + entry.rating.points.net, 0)
    const verifiedEvents = rated.reduce((sum, entry) => sum + entry.rating.verifiedEvents, 0)
    return {
      department,
      label: DEPARTMENT_LABEL[department],
      ovr: weightedOvr(rated.map((entry) => ({ ovr: entry.rating.ovr, weight: entry.rating.verifiedEvents }))),
      seats: seats.length,
      verifiedEvents,
      points,
      annualCost,
      agentSpend,
    }
  })
  const rated = subjects
    .map((subject) => ratings.get(subject.id))
    .filter((rating): rating is Rating => Boolean(rating))
  const annualCost = subjects.reduce((sum, subject) => sum + (subject.annualCost ?? 0), 0)
  const agentSpend = subjects.reduce((sum, subject) => sum + subject.agentSpend, 0)
  const ovr = weightedOvr(rated.map((rating) => ({ ovr: rating.ovr, weight: rating.verifiedEvents })))
  return {
    ovr,
    departments,
    seats: subjects.length,
    verifiedEvents: rated.reduce((sum, rating) => sum + rating.verifiedEvents, 0),
    points: rated.reduce((sum, rating) => sum + rating.points.net, 0),
    annualCost,
    agentSpend,
    valueEfficiency: valueEfficiency(ovr, annualCost, agentSpend),
  }
}
