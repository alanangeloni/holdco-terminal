import type { RoleProfileId, SubScoreKey } from "./types"
import { SUB_SCORE_KEYS } from "./types"

/**
 * Role weight profiles.
 *
 * The six sub-scores are read the same way for everyone, but they do not carry the
 * same weight in every seat: a closer's impact matters more than a controller's
 * velocity, and a controller's reliability matters more than a closer's. Each profile
 * is a full set of weights that sums to exactly one, so an OVR is always a weighted
 * average of the same six readings and never a different scale for a different seat.
 *
 * `benchmarkCycleHours` is the cycle time a seat is judged against, `targetPoints` the
 * verified points a quarter of the seat's work is expected to carry, and
 * `runsTarget` the monthly runs an agent is expected to put to work.
 */
export interface RoleProfile {
  id: RoleProfileId
  label: string
  weights: Record<SubScoreKey, number>
  /** Cycle hours a piece of this seat's work is expected to take. */
  benchmarkCycleHours: number
  /** Verified points expected in a 90-day window. */
  targetPoints: number
  /** Monthly runs expected of an agent in this function. */
  runsTarget: number
  /** How the profile reads, in one line, for the card. */
  note: string
}

export const ROLE_PROFILES: Record<RoleProfileId, RoleProfile> = {
  engineering: {
    id: "engineering",
    label: "Engineering",
    weights: { execution: 0.22, velocity: 0.18, reliability: 0.2, agentLeverage: 0.14, impact: 0.16, consistency: 0.1 },
    benchmarkCycleHours: 52,
    targetPoints: 460,
    runsTarget: 180,
    note: "Shipping weight: output, cycle time and reliability carry the seat; impact is judged on what the release moved.",
  },
  sales: {
    id: "sales",
    label: "Sales",
    weights: { execution: 0.18, velocity: 0.16, reliability: 0.12, agentLeverage: 0.12, impact: 0.3, consistency: 0.12 },
    benchmarkCycleHours: 96,
    targetPoints: 640,
    runsTarget: 140,
    note: "Close weight: impact carries a third of the score, because a signed contract is the point of the seat.",
  },
  operations: {
    id: "operations",
    label: "Operations",
    weights: { execution: 0.2, velocity: 0.16, reliability: 0.22, agentLeverage: 0.12, impact: 0.18, consistency: 0.12 },
    benchmarkCycleHours: 40,
    targetPoints: 520,
    runsTarget: 200,
    note: "Run weight: reliability leads, because an operation that has to be redone costs more than one that is slow.",
  },
  finance: {
    id: "finance",
    label: "Finance",
    weights: { execution: 0.2, velocity: 0.12, reliability: 0.26, agentLeverage: 0.14, impact: 0.16, consistency: 0.12 },
    benchmarkCycleHours: 36,
    targetPoints: 480,
    runsTarget: 220,
    note: "Close weight: reliability carries the largest share; a number that has to be corrected is worse than a late one.",
  },
  leadership: {
    id: "leadership",
    label: "Leadership",
    weights: { execution: 0.16, velocity: 0.1, reliability: 0.18, agentLeverage: 0.1, impact: 0.3, consistency: 0.16 },
    benchmarkCycleHours: 120,
    targetPoints: 720,
    runsTarget: 120,
    note: "Seat weight: impact and consistency lead, because a seat that sets direction is judged on what lands, repeatedly.",
  },
}

/** A profile's label, so a card can name the seat's profile without importing types. */
export const ROLE_PROFILE_LABEL: Record<RoleProfileId, string> = {
  engineering: "Engineering",
  sales: "Sales",
  operations: "Operations",
  finance: "Finance",
  leadership: "Leadership",
}

export function profileFor(id: RoleProfileId): RoleProfile {
  return ROLE_PROFILES[id]
}

/** Weights for a profile, as a list the card can render beside each sub-score. */
export function weightRows(id: RoleProfileId) {
  const profile = ROLE_PROFILES[id]
  return SUB_SCORE_KEYS.map((key) => ({ key, weight: profile.weights[key] }))
}

/** Every profile must be a full set of weights, or an OVR is not comparable. */
export function weightsSumTo(id: RoleProfileId) {
  const weights = ROLE_PROFILES[id].weights
  return SUB_SCORE_KEYS.reduce((sum, key) => sum + weights[key], 0)
}
