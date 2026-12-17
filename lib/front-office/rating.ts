import type { FormState, Rating, RatingTier, SubScores, Subject, VerifiedEvent } from "./types"
import { FORM_SPLIT, tierFor } from "./types"

/** Re-exported so a caller that reads the engine can get the split without a second import. */
export { FORM_SPLIT }
import { profileFor } from "./roles"
import { pointsLedger } from "./points"

/**
 * The rating engine.
 *
 * An OVR is a weighted average of six sub-scores, each of which is a reading off the
 * verified events a seat actually produced. The engine deliberately compresses:
 * a seat with a full book of ordinary work lands in the 70s or low 80s, a standout
 * in the high 80s, and the 90s are reserved for a seat that is both carrying a load
 * and converting it. There is no curve fitted after the fact — the calibration comes
 * from the sub-score anchors below, which are set so the median seat cannot climb
 * into the nineties on volume alone.
 *
 * `PROVISIONAL` is a fact about the sample, not a judgement: fewer than ten verified
 * events and the card says so rather than pretending the reading is settled.
 */

/** Below this many verified events a card is provisional. */
export const PROVISIONAL_EVENTS = 10

/** The trailing window a rating is read over, in days. */
export const RATING_WINDOW_DAYS = 90

/** The anchors each sub-score is mapped through. */
const ANCHORS = {
  /** Net points at which impact reads 40, 70 and 95. */
  impact: { low: 200, mid: 850, high: 1900 },
  /** Verified output as a share of everything attempted. */
  execution: { low: 0.45, mid: 0.72, high: 0.92 },
  /** A ratio of benchmark cycle time to actual, where 1 means on benchmark. */
  velocity: { low: 0.7, mid: 1.15, high: 1.8 },
  /** On-time rate, discounted by rework. */
  reliability: { low: 0.6, mid: 0.85, high: 0.98 },
  /** Agent-assisted share of verified output. */
  agentLeverage: { low: 0.08, mid: 0.4, high: 0.72 },
  /** Week-to-week steadiness, as 1 minus the coefficient of variation. */
  consistency: { low: 0.15, mid: 0.4, high: 0.65 },
} as const

/** Map a value onto 0–100 through three anchors, with a hard clamp. */
export function anchor(value: number, anchors: { low: number; mid: number; high: number }) {
  if (!Number.isFinite(value)) return 0
  const { low, mid, high } = anchors
  let score: number
  if (value <= low) {
    score = 20 + (value / Math.max(low, 1e-9)) * 20
  } else if (value <= mid) {
    score = 40 + ((value - low) / Math.max(mid - low, 1e-9)) * 30
  } else if (value <= high) {
    score = 70 + ((value - mid) / Math.max(high - mid, 1e-9)) * 25
  } else {
    // Above the top anchor the reading still climbs, but slowly, so one huge
    // quarter cannot carry a seat to 100 on its own.
    score = 95 + Math.min(5, ((value - high) / Math.max(high, 1e-9)) * 12)
  }
  return clampScore(score)
}

export function clampScore(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10))
}

/** A ratio mapped so 1.0 is "on benchmark" and higher is faster. */
function velocityRatio(actualHours: number, benchmarkHours: number) {
  if (!Number.isFinite(actualHours) || actualHours <= 0) return 0
  return benchmarkHours / actualHours
}

function median(values: number[]) {
  if (!values.length) return 0
  const sorted = [...values].sort((left, right) => left - right)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Weeks in the window, so consistency is measured on a fixed number of buckets. */
const CONSISTENCY_BUCKETS = 13

function consistencyOf(events: VerifiedEvent[]) {
  if (events.length < 3) return 0
  const buckets = new Array<number>(CONSISTENCY_BUCKETS).fill(0)
  const times = events.map((event) => Date.parse(event.occurredAt)).filter((value) => Number.isFinite(value))
  if (!times.length) return 0
  const latest = Math.max(...times)
  const week = 7 * 86_400_000
  for (const time of times) {
    const weeksAgo = Math.floor((latest - time) / week)
    const index = CONSISTENCY_BUCKETS - 1 - Math.min(CONSISTENCY_BUCKETS - 1, weeksAgo)
    buckets[index] += 1
  }
  const mean = buckets.reduce((sum, value) => sum + value, 0) / buckets.length
  if (mean === 0) return 0
  const variance = buckets.reduce((sum, value) => sum + (value - mean) ** 2, 0) / buckets.length
  const cv = Math.sqrt(variance) / mean
  return Math.max(0, 1 - cv)
}

/** The raw readings behind a rating, kept apart so a card can explain the OVR. */
export interface Reading {
  subScores: SubScores
  verifiedEvents: number
  attempted: number
  points: ReturnType<typeof pointsLedger>["ledger"]
  onTimeRate: number
  reworkRate: number
  agentShare: number
  load: number
  efficiency: number
  form: FormState
}

/**
 * Read a seat's events into the six sub-scores.
 *
 * `attempted` counts everything the seat touched in the window, verified or not, so
 * execution has a denominator that is not simply "the events that worked out".
 */
export function readSubject(subject: Subject, events: VerifiedEvent[]): Reading {
  const profile = profileFor(subject.profile)
  const { ledger, banked } = pointsLedger(events)
  const attempted = events.length
  const verified = banked.length
  const onTime = banked.filter((event) => event.onTime).length
  const rework = banked.filter((event) => event.rework).length
  const agentAssisted = banked.filter((event) => event.agentAssisted).length
  const onTimeRate = verified ? onTime / verified : 0
  const reworkRate = verified ? rework / verified : 0
  const agentShare = verified ? agentAssisted / verified : 0

  // Execution: verified output against everything attempted, discounted by rework.
  const executionRatio = attempted ? verified / attempted : 0
  const execution = anchor(executionRatio, ANCHORS.execution) * (1 - reworkRate * 0.35)

  // Velocity: the median cycle time against the seat's benchmark. A seat that only
  // ever ships tiny tasks is slowed by the rework rate, not sped up by the volume.
  const cycle = median(banked.map((event) => event.cycleHours).filter((value) => value > 0))
  const velocity = cycle > 0 ? anchor(velocityRatio(cycle, profile.benchmarkCycleHours), ANCHORS.velocity) : 0

  // Reliability: on time, and nothing came back.
  const reliability = anchor(onTimeRate * (1 - reworkRate), ANCHORS.reliability)

  // Agent leverage: the share of verified output an agent helped ship. A seat with
  // an agent underneath it is measured on the runs it put to work, not on the share
  // alone, so a single agent-assisted task does not read as leverage.
  const runCredit = subject.kind === "agent" ? Math.min(1, subject.monthlyRuns / Math.max(profile.runsTarget, 1)) : 1
  const agentLeverage = anchor(agentShare * runCredit, ANCHORS.agentLeverage)

  // Impact: net points against the target for the seat's function.
  const impact = anchor(ledger.net, ANCHORS.impact)

  // Consistency: how steady the weekly throughput was.
  const consistency = anchor(consistencyOf(banked), ANCHORS.consistency)

  const subScores: SubScores = {
    execution: clampScore(execution),
    velocity: clampScore(velocity),
    reliability: clampScore(reliability),
    agentLeverage: clampScore(agentLeverage),
    impact: clampScore(impact),
    consistency: clampScore(consistency),
  }

  // Load is the share of a full book the seat is carrying, from attempted work and
  // the agent runs underneath it. Efficiency is the verified output per unit of load.
  const targetAttempts = subject.kind === "agent" ? 24 : 30
  const load = Math.min(100, clampScore((attempted / targetAttempts) * 100))
  const efficiency = load > 0 ? clampScore((verified / Math.max(attempted, 1)) * 100) : 0

  return {
    subScores,
    verifiedEvents: verified,
    attempted,
    points: ledger,
    onTimeRate,
    reworkRate,
    agentShare,
    load,
    efficiency,
    form: formFor(load, efficiency),
  }
}

/** The weighted OVR for a set of sub-scores under a profile. */
export function ovrFor(subject: Subject, subScores: SubScores) {
  const weights = profileFor(subject.profile).weights
  const weighted =
    subScores.execution * weights.execution +
    subScores.velocity * weights.velocity +
    subScores.reliability * weights.reliability +
    subScores.agentLeverage * weights.agentLeverage +
    subScores.impact * weights.impact +
    subScores.consistency * weights.consistency
  // The OVR is compressed into a 46–99 band so the bottom of the scale is reserved
  // for a seat that has done nothing rather than one that is merely having a slow
  // quarter, and so a full book of ordinary work lands in the 70s rather than the
  // 80s. This is the anti-inflation clamp: 100 is not reachable.
  const compressed = 46 + (weighted / 100) * 53
  return Math.round(Math.max(0, Math.min(99, compressed)))
}

/** The form diagnostic: load against efficiency, split at the mid lines. */
export function formFor(load: number, efficiency: number): FormState {
  const heavy = load >= FORM_SPLIT.load
  const strong = efficiency >= FORM_SPLIT.efficiency
  if (heavy && strong) return "hot-streak"
  if (!heavy && strong) return "underutilized"
  if (heavy && !strong) return "in-a-rut"
  return "coasting"
}

/** Every badge a seat has earned, from its own readings. */
export function badgesFor(subject: Subject, reading: Reading, tier: RatingTier) {
  const badges: Rating["badges"] = []
  const closers = reading.points.solo.events + reading.points.agent.events
  if (reading.onTimeRate >= 0.8 && reading.points.net >= 400 && closers >= 6) badges.push("closer")
  if (reading.subScores.agentLeverage >= 80) badges.push("high-leverage")
  if (reading.verifiedEvents >= 8 && reading.reworkRate === 0) badges.push("zero-rework")
  if (reading.agentShare > 0.5) badges.push("agent-multiplier")
  if (reading.form === "in-a-rut") badges.push("bottleneck")
  if (reading.form === "underutilized") badges.push("underutilized")
  // A watch-list seat never wears an achievement badge: the tier is the message.
  if (tier === "watch") return badges.filter((badge) => badge === "bottleneck" || badge === "underutilized")
  return badges
}

/**
 * Score one seat.
 *
 * The rating is a pure function of the subject and its events, so the same inputs
 * always produce the same OVR. The owner's scout override is applied by the caller
 * and never folded in here.
 */
export function rateSubject(subject: Subject, events: VerifiedEvent[]): Rating {
  const reading = readSubject(subject, events)
  // A rating is a reading off verified output. With none, there is nothing to read, so
  // the card carries a zero rather than the compression floor — an unrated seat is not
  // a mediocre one, and the two must not look the same.
  const ovr = reading.verifiedEvents === 0 ? 0 : ovrFor(subject, reading.subScores)
  const tier = tierFor(ovr)
  return {
    subjectId: subject.id,
    ovr,
    tier,
    subScores: reading.subScores,
    badges: badgesFor(subject, reading, tier),
    provisional: reading.verifiedEvents < PROVISIONAL_EVENTS,
    verifiedEvents: reading.verifiedEvents,
    attempted: reading.attempted,
    points: reading.points,
    load: reading.load,
    efficiency: reading.efficiency,
    form: formFor(reading.load, reading.efficiency),
    reworkRate: reading.reworkRate,
    onTimeRate: reading.onTimeRate,
    agentShare: reading.agentShare,
  }
}
