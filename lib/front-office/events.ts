import type { ImpactTier, Subject, VerifiedEvent } from "./types"
import { tierForMagnitude, xlAward } from "./points"
import { profileFor } from "./roles"

/**
 * The verified event history.
 *
 * Every rating on the desk is read off a list of events. The events are generated
 * deterministically from a per-seat plan, so the same checkout always produces the
 * same book: no clock, no random seed from the environment, and nothing that changes
 * between a test run and a screenshot.
 *
 * The plans are set by hand, seat by seat, because a calibration that is *supposed*
 * to land most seats in the 70s and 80s cannot be produced by a uniform generator.
 * Each plan carries the things a manager would actually know about a seat: how much
 * work came across it, how much of it cleared verification, how much came back, how
 * fast it moved, and how much of it an agent shipped.
 *
 * Nothing here is a performance review. It is a demo book, labelled as one on the
 * desk, built to show a rating system that cannot inflate.
 */

/** A seat's plan: the six facts a manager knows, plus the shape of its output. */
interface SeatPlan {
  id: string
  /** Everything the seat touched in the window, verified or not. */
  attempts: number
  /** Share of attempts that cleared verification. */
  verifyRate: number
  /** Share of verified work delivered on time. */
  onTimeRate: number
  /** Share of verified work that came back for rework. */
  reworkRate: number
  /** Actual cycle hours are the benchmark divided by this, so above 1 is faster. */
  cycleFactor: number
  /** Share of verified work shipped with an agent doing the work. */
  agentShare: number
  /** The magnitudes cycled over verified events, which set the impact reading. */
  magnitudes: number[]
  /** 1 spreads work evenly across the window; lower bunches it. */
  evenness: number
}

/**
 * The plans, tuned so the squad lands where a real front office would: one franchise
 * seat, four all-stars, most of the book in the 70s and 80s, and two seats on the
 * watch list. See `lib/front-office/rating.test.ts` for the guard on that spread.
 */
const PLANS: SeatPlan[] = [
  {
    id: "p_imani",
    attempts: 28,
    verifyRate: 0.93,
    onTimeRate: 0.96,
    reworkRate: 0,
    cycleFactor: 1.62,
    agentShare: 0.62,
    magnitudes: [250, 100, 250, 100, 250, 100, 250, 100, 250, 250, 100, 250],
    evenness: 0.94,
  },
  {
    id: "a_ledger",
    attempts: 22,
    verifyRate: 0.95,
    onTimeRate: 0.95,
    reworkRate: 0,
    cycleFactor: 1.7,
    agentShare: 0,
    magnitudes: [30, 100, 30, 100, 30, 30, 100, 30, 250, 30],
    evenness: 0.95,
  },
  {
    id: "p_elena",
    attempts: 24,
    verifyRate: 0.88,
    onTimeRate: 0.92,
    reworkRate: 0.04,
    cycleFactor: 1.2,
    agentShare: 0.34,
    magnitudes: [100, 30, 100, 250, 30, 100, 30, 100, 30, 100],
    evenness: 0.88,
  },
  {
    id: "p_marcus",
    attempts: 24,
    verifyRate: 0.83,
    onTimeRate: 0.88,
    reworkRate: 0.05,
    cycleFactor: 1.15,
    agentShare: 0.3,
    magnitudes: [250, 100, 30, 100, 100, 30, 100, 30, 250, 30],
    evenness: 0.85,
  },
  {
    id: "p_amira",
    attempts: 23,
    verifyRate: 0.83,
    onTimeRate: 0.91,
    reworkRate: 0.04,
    cycleFactor: 1.1,
    agentShare: 0.42,
    magnitudes: [100, 30, 30, 100, 30, 100, 30, 30, 100, 30],
    evenness: 0.9,
  },
  {
    id: "a_traffic",
    attempts: 20,
    verifyRate: 0.85,
    onTimeRate: 0.88,
    reworkRate: 0.05,
    cycleFactor: 1.3,
    agentShare: 0,
    magnitudes: [30, 100, 30, 30, 100, 30, 30, 100, 30, 30],
    evenness: 0.86,
  },
  {
    id: "p_ruth",
    attempts: 20,
    verifyRate: 0.8,
    onTimeRate: 0.85,
    reworkRate: 0.06,
    cycleFactor: 1.05,
    agentShare: 0.25,
    magnitudes: [100, 30, 30, 100, 30, 30, 100, 30, 30, 100],
    evenness: 0.84,
  },
  {
    id: "p_helen",
    attempts: 21,
    verifyRate: 0.81,
    onTimeRate: 0.82,
    reworkRate: 0.09,
    cycleFactor: 0.95,
    agentShare: 0.45,
    magnitudes: [30, 100, 30, 30, 100, 30, 30, 30, 100, 30],
    evenness: 0.8,
  },
  {
    id: "p_jonah",
    attempts: 19,
    verifyRate: 0.79,
    onTimeRate: 0.84,
    reworkRate: 0.05,
    cycleFactor: 0.9,
    agentShare: 0.3,
    magnitudes: [30, 100, 30, 30, 100, 30, 30, 100, 30, 30],
    evenness: 0.82,
  },
  {
    id: "p_dana",
    attempts: 19,
    verifyRate: 0.74,
    onTimeRate: 0.8,
    reworkRate: 0.08,
    cycleFactor: 1.0,
    agentShare: 0.22,
    magnitudes: [30, 100, 30, 30, 100, 30, 30, 100, 30, 30],
    evenness: 0.78,
  },
  {
    id: "p_nora",
    attempts: 16,
    verifyRate: 0.94,
    onTimeRate: 0.9,
    reworkRate: 0.03,
    cycleFactor: 1.35,
    agentShare: 0.35,
    magnitudes: [100, 30, 100, 30, 100, 30, 100, 30, 100, 30],
    evenness: 0.9,
  },
  {
    id: "p_leo",
    attempts: 18,
    verifyRate: 0.72,
    onTimeRate: 0.78,
    reworkRate: 0.1,
    cycleFactor: 1.0,
    agentShare: 0.18,
    magnitudes: [30, 100, 30, 30, 100, 30, 30, 100, 30, 30],
    evenness: 0.74,
  },
  {
    id: "p_priya",
    attempts: 20,
    verifyRate: 0.7,
    onTimeRate: 0.76,
    reworkRate: 0.11,
    cycleFactor: 0.85,
    agentShare: 0.24,
    magnitudes: [30, 100, 30, 30, 30, 100, 30, 30, 100, 30],
    evenness: 0.7,
  },
  {
    id: "a_collect",
    attempts: 15,
    verifyRate: 0.73,
    onTimeRate: 0.74,
    reworkRate: 0.12,
    cycleFactor: 0.9,
    agentShare: 0,
    magnitudes: [30, 30, 100, 30, 30, 30, 100, 30, 30, 30],
    evenness: 0.7,
  },
  {
    id: "p_chris",
    attempts: 18,
    verifyRate: 0.67,
    onTimeRate: 0.73,
    reworkRate: 0.12,
    cycleFactor: 0.88,
    agentShare: 0.15,
    magnitudes: [30, 100, 30, 30, 30, 100, 30, 30, 100, 30],
    evenness: 0.68,
  },
  {
    id: "p_owen",
    attempts: 14,
    verifyRate: 0.71,
    onTimeRate: 0.7,
    reworkRate: 0.14,
    cycleFactor: 0.8,
    agentShare: 0.12,
    magnitudes: [30, 30, 100, 30, 30, 30, 100, 30, 30, 30],
    evenness: 0.6,
  },
  {
    id: "p_samir",
    attempts: 26,
    verifyRate: 0.31,
    onTimeRate: 0.45,
    reworkRate: 0.3,
    cycleFactor: 0.48,
    agentShare: 0.08,
    magnitudes: [30, 30, 30, 100, 30, 30, 30, 30, 100, 30],
    evenness: 0.42,
  },
  {
    id: "a_close",
    attempts: 10,
    verifyRate: 0.5,
    onTimeRate: 0.6,
    reworkRate: 0.2,
    cycleFactor: 0.65,
    agentShare: 0,
    magnitudes: [30, 30, 30, 30, 100, 30, 30, 30, 30, 30],
    evenness: 0.5,
  },
]

const PLAN_INDEX = new Map(PLANS.map((plan) => [plan.id, plan]))

export function planFor(subjectId: string) {
  return PLAN_INDEX.get(subjectId) ?? null
}

/** The days the event window covers, counting back from a fixed close. */
export const WINDOW_END = "2026-12-12T18:00:00.000Z"
export const WINDOW_DAYS = 90

/** A deterministic 32-bit hash of a string, so a seat's history never moves. */
function hash(value: string) {
  let h = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    h ^= value.charCodeAt(index)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** mulberry32, seeded per seat: deterministic, and independent of the clock. */
function rng(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const EVENT_KINDS = ["close", "delivery", "renewal", "build", "analysis", "hire", "release", "review"]

/** Which week of the window an event falls in, from the plan's evenness. */
function weekFor(index: number, attempts: number, evenness: number, roll: number) {
  const even = (index * 13) / Math.max(attempts, 1)
  const jitter = (1 - evenness) * 3 * (roll - 0.5)
  return Math.max(0, Math.min(12, Math.round(even + jitter)))
}

function isoForWeek(week: number, roll: number) {
  const end = Date.parse(WINDOW_END)
  const daysAgo = (12 - week) * 7 + Math.floor(roll * 5)
  return new Date(end - daysAgo * 86_400_000).toISOString()
}

/**
 * Generate one seat's events.
 *
 * The plan sets the counts and the rates; the generator only decides which specific
 * events land where. Verification, timing and rework are assigned by walking the
 * attempts in order with a cumulative rate, so the plan's share is hit exactly rather
 * than approximately: a plan that says 80% verified produces exactly 80%.
 */
export function eventsFor(subject: Subject): VerifiedEvent[] {
  const plan = planFor(subject.id)
  if (!plan) return []
  const benchmarkHours = profileFor(subject.profile).benchmarkCycleHours
  const random = rng(hash(subject.id))
  const verifiedTarget = Math.round(plan.attempts * plan.verifyRate)
  const events: VerifiedEvent[] = []
  let magnitudeIndex = 0
  for (let index = 0; index < plan.attempts; index += 1) {
    const roll = random()
    const week = weekFor(index, plan.attempts, plan.evenness, roll)
    const occurredAt = isoForWeek(week, random())
    const verified = index < verifiedTarget
    const magnitude = plan.magnitudes[magnitudeIndex % plan.magnitudes.length]
    if (verified) magnitudeIndex += 1
    const tier: ImpactTier = tierForMagnitude(magnitude)
    const basePoints = tier === "XL" ? xlAward(magnitude) : magnitude
    // The rates are applied by position within the verified set, so the plan's share
    // is exact: the first `onTimeTarget` verified pieces were on time, and so on.
    const verifiedIndex = verified ? magnitudeIndex - 1 : -1
    const onTimeTarget = Math.round(verifiedTarget * plan.onTimeRate)
    const reworkTarget = Math.round(verifiedTarget * plan.reworkRate)
    const agentTarget = Math.round(verifiedTarget * plan.agentShare)
    events.push({
      id: `fo_${subject.id}_${index + 1}`,
      subjectId: subject.id,
      companyId: subject.homeCompanyId,
      kind: EVENT_KINDS[Math.floor(random() * EVENT_KINDS.length)],
      tier,
      basePoints,
      awarded: basePoints,
      clawback: 0,
      verified,
      onTime: verifiedIndex >= 0 && verifiedIndex < onTimeTarget,
      // Rework is applied from the back of the verified set, so the pieces that came
      // back are the later ones and the on-time share stays exactly as planned.
      rework: verifiedIndex >= 0 && verifiedIndex >= verifiedTarget - reworkTarget,
      agentAssisted: verifiedIndex >= 0 && verifiedIndex < agentTarget,
      // Cycle time is the seat's benchmark divided by its speed factor, with a little
      // spread either side, so the median lands on the plan and not on a flat line.
      cycleHours: Math.round(((benchmarkHours / Math.max(plan.cycleFactor, 0.1)) * (0.8 + random() * 0.4)) * 10) / 10,
      occurredAt,
    })
  }
  return events
}

/** Every seat's events, keyed by subject id. */
export function eventsForSubjects(subjects: Subject[]) {
  const map = new Map<string, VerifiedEvent[]>()
  for (const subject of subjects) map.set(subject.id, eventsFor(subject))
  return map
}
