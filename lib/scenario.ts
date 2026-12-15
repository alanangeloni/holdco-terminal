import type { Scenario } from "./types"
import { shiftPeriod } from "./metrics"

/**
 * Scenarios.
 *
 * A scenario starts from the closed month's own revenue, cost and cash — the
 * figures the desks already print — and applies the scenario's deltas forward. It
 * writes nothing: no statement row is created and no seeded value moves. Every
 * surface that renders this labels it a scenario, and the panel says so in words.
 */

export interface ScenarioPoint {
  period: string
  baseRevenue: number
  scenarioRevenue: number
  baseNet: number
  scenarioNet: number
  /** Cumulative cash under the scenario, starting from the closed-month cash. */
  cash: number
}

export interface ScenarioResult {
  points: ScenarioPoint[]
  /** Total scenario net income across the horizon. */
  totalNet: number
  endingCash: number
  /** The first period the scenario cash goes negative, or null. */
  breaksAt: string | null
  /** Scenario net income for the final period, for a one-line read. */
  finalNet: number
}

export interface ScenarioBase {
  revenue: number
  totalCosts: number
  netIncome: number
  cash: number
}

/**
 * Run one scenario.
 *
 * The delta compounds gently (1.5% a month) so a six-month horizon does not turn a
 * ten per cent change into a cliff, and cash rolls forward from the closed-month
 * figure rather than from a re-derived one.
 */
export function runScenario(
  scenario: Pick<Scenario, "revenueDelta" | "costDelta" | "horizon">,
  base: ScenarioBase,
  asOf: string,
): ScenarioResult {
  const points: ScenarioPoint[] = []
  let cash = base.cash
  let breaksAt: string | null = null
  let totalNet = 0
  const months = Math.max(1, Math.round(scenario.horizon))

  for (let month = 1; month <= months; month += 1) {
    const period = shiftPeriod(asOf, month)
    const drift = 1 + (month - 1) * 0.015
    const scenarioRevenue = base.revenue * (1 + scenario.revenueDelta * drift)
    const scenarioCosts = base.totalCosts * (1 + scenario.costDelta * drift)
    const scenarioNet = scenarioRevenue - scenarioCosts
    cash += scenarioNet
    totalNet += scenarioNet
    if (cash < 0 && !breaksAt) breaksAt = period
    points.push({ period, baseRevenue: base.revenue, scenarioRevenue, baseNet: base.netIncome, scenarioNet, cash })
  }

  return { points, totalNet, endingCash: cash, breaksAt, finalNet: points.at(-1)?.scenarioNet ?? 0 }
}
