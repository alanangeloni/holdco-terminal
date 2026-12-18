import { BUCKET_DEFAULTS, GRADE_CREDIT, type BucketId, type Grade, type HurdleVerdict, type OperatorRow, type OperatorScore, type PoolSummary, type Projection, type ProjectionInput } from "./types"

/**
 * The capital arithmetic.
 *
 * Every figure the capital desk prints is one of these functions. They are pure, they
 * take plain numbers, and they never read a clock or a database, so a test can hold a
 * scenario still and check the answer to the cent.
 *
 * Two conventions run through the file:
 *
 *   - A rate is a fraction, not a percent. `0.25` is a 25% hurdle.
 *   - A null is an honest answer, not a zero. A company with no capital employed has
 *     no ROIC, and the desk prints a dash rather than a fake 0%.
 */

/* ------------------------------------------------------------------ */
/* IRR                                                                */
/* ------------------------------------------------------------------ */

/**
 * Internal rate of return of an even-spaced cash flow series, by bisection.
 *
 * Bisection is deliberate: it cannot diverge, it cannot return a complex root, and
 * the sign convention is the one the desk reads — an outflow at t=0 and inflows
 * after. Returns `null` when no rate in (-0.9999, 10) turns the net present value
 * over, which is the honest answer for a stream that never pays its money back.
 */
export function irr(cashFlows: number[]): number | null {
  if (cashFlows.length < 2) return null
  const npv = (rate: number) => cashFlows.reduce((sum, flow, index) => sum + flow / Math.pow(1 + rate, index), 0)
  let low = -0.9999
  let high = 10
  let atLow = npv(low)
  const atHigh = npv(high)
  if (!Number.isFinite(atLow) || !Number.isFinite(atHigh)) return null
  if (atLow * atHigh > 0) return null
  for (let step = 0; step < 240; step += 1) {
    const mid = (low + high) / 2
    const atMid = npv(mid)
    if (!Number.isFinite(atMid)) return null
    if (Math.abs(atMid) < 1e-7) return mid
    if (atMid * atLow <= 0) {
      high = mid
    } else {
      low = mid
      atLow = atMid
    }
  }
  return (low + high) / 2
}

/** Net present value of a series at a rate. Exported because the test asserts it. */
export function npv(cashFlows: number[], rate: number) {
  return cashFlows.reduce((sum, flow, index) => sum + flow / Math.pow(1 + rate, index), 0)
}

/* ------------------------------------------------------------------ */
/* The deployment simulator                                           */
/* ------------------------------------------------------------------ */

/**
 * Project one deployment.
 *
 * The model is deliberately small enough to argue about in a meeting:
 *
 *   - `amount` leaves the holdco today (t=0).
 *   - Each year the position pays `amount × cashYield` in cash, and the cash it pays
 *     grows with `growth`, because a compounding asset pays more each year.
 *   - At the end of the hold, the position is marked at `amount × multiple`, again
 *     grown by `growth` for each year it was held — a multiple is quoted on today's
 *     earnings, and today's earnings were smaller.
 *
 * IRR comes from the resulting series; ROIC is the annual cash yield plus growth,
 * which is the same thing as saying the return is the cash it throws off plus the
 * rate at which that cash is compounding. Payback is the year the cumulative cash
 * crosses the amount deployed, interpolated so a 3.4-year payback reads as 3.4.
 */
export function project(input: ProjectionInput): Projection {
  const amount = Math.max(0, input.amount)
  const years = Math.max(1, Math.round(input.holdYears))
  const growth = input.growth
  const flows: number[] = [-amount]
  const cumulative: { year: string; value: number }[] = [{ year: "Y0", value: -amount }]
  let running = -amount
  let paybackYears: number | null = null
  for (let year = 1; year <= years; year += 1) {
    const payout = amount * input.cashYield * Math.pow(1 + growth, year - 1)
    running += payout
    flows.push(payout)
    cumulative.push({ year: `Y${year}`, value: running })
    if (paybackYears === null && running >= 0) {
      const prior = running - payout
      const fraction = payout === 0 ? 0 : (0 - prior) / payout
      paybackYears = year - 1 + fraction
    }
  }
  const terminal = amount * input.multiple * Math.pow(1 + growth, years)
  flows[flows.length - 1] += terminal
  cumulative[cumulative.length - 1] = { year: `Y${years}`, value: running + terminal }
  const totalReturn = flows.slice(1).reduce((sum, flow) => sum + flow, 0)
  return {
    amount,
    cashFlows: flows,
    terminal,
    totalReturn,
    netValueCreated: totalReturn - amount,
    irr: irr(flows),
    roic: input.cashYield + growth,
    paybackYears,
    navImpact: totalReturn - amount,
    multipleOnCapital: amount > 0 ? totalReturn / amount : 0,
    cumulative,
  }
}

/** The bucket's own opening assumption, projected at an amount. */
export function projectBucket(bucket: BucketId, amount: number, overrides: Partial<ProjectionInput> = {}): Projection {
  const base = BUCKET_DEFAULTS[bucket]
  return project({
    bucket,
    amount,
    cashYield: overrides.cashYield ?? base.cashYield,
    growth: overrides.growth ?? base.growth,
    multiple: overrides.multiple ?? base.multiple,
    holdYears: overrides.holdYears ?? base.holdYears,
  })
}

/**
 * Does the deployment clear both hurdles?
 *
 * Both, not either: a deal that returns 30% IRR on a 6% cash yield is a bet on an
 * exit, and the holdco's own standard says the cash has to work too. A deployment
 * with no IRR (it never returns its money) fails regardless of what ROIC says.
 */
export function verdict(projection: Projection, targetIrr: number, targetRoic: number): HurdleVerdict {
  const irrPass = projection.irr !== null && projection.irr >= targetIrr
  const roicPass = projection.roic >= targetRoic
  return {
    beats: irrPass && roicPass,
    irrPass,
    roicPass,
    irr: projection.irr,
    roic: projection.roic,
    targetIrr,
    targetRoic,
    spread: projection.roic - targetRoic,
  }
}

/* ------------------------------------------------------------------ */
/* The SaaS operating scorecard                                       */
/* ------------------------------------------------------------------ */

/** Growth plus free cash flow margin. The Rule of 40, as a fraction. */
export function ruleOf40(yoyGrowth: number, fcfMargin: number) {
  return yoyGrowth + fcfMargin
}

/**
 * Score one operator out of 100.
 *
 * The weights are the ones a serial acquirer actually argues about: retention and
 * margin first, then growth, then capital efficiency, then the payback on acquiring
 * a customer, then churn. Each factor is scored on a band, so a single spectacular
 * number cannot carry an operator with a leaking renewal base.
 */
export function scoreOperator(row: OperatorRow): OperatorScore {
  const band = (value: number, edges: [number, number, number, number], points: number) => {
    if (value >= edges[0]) return points
    if (value >= edges[1]) return points * 0.8
    if (value >= edges[2]) return points * 0.55
    if (value >= edges[3]) return points * 0.25
    return 0
  }
  // CAC payback and churn are better when smaller, so the edges run the other way.
  const bandDown = (value: number, edges: [number, number, number, number], points: number) => {
    if (value <= edges[0]) return points
    if (value <= edges[1]) return points * 0.8
    if (value <= edges[2]) return points * 0.55
    if (value <= edges[3]) return points * 0.25
    return 0
  }
  const revenuePerEmployee = row.headcount > 0 ? row.arr / row.headcount : null
  const factors = [
    { label: "Net revenue retention", points: band(row.nrr, [1.15, 1.08, 1.02, 0.95], 20), max: 20 },
    { label: "Gross margin", points: band(row.grossMargin, [0.8, 0.72, 0.64, 0.55], 15), max: 15 },
    { label: "Rule of 40", points: band(ruleOf40(row.yoyGrowth, row.fcfMargin), [0.4, 0.25, 0.1, 0], 20), max: 20 },
    { label: "Growth", points: band(row.yoyGrowth, [0.2, 0.12, 0.06, 0.02], 15), max: 15 },
    { label: "CAC payback", points: bandDown(row.cacPaybackMonths, [12, 18, 24, 36], 10), max: 10 },
    { label: "Monthly churn", points: bandDown(row.monthlyChurn, [0.008, 0.015, 0.025, 0.04], 10), max: 10 },
    { label: "Revenue per employee", points: band(revenuePerEmployee ?? 0, [200_000, 150_000, 110_000, 75_000], 5), max: 5 },
    { label: "FCF conversion", points: band(row.fcfConversion, [0.7, 0.5, 0.35, 0.2], 5), max: 5 },
  ]
  const raw = factors.reduce((sum, factor) => sum + factor.points, 0)
  const score = Math.round(Math.max(0, Math.min(100, raw)))
  return { score, grade: gradeFor(score), ruleOf40: ruleOf40(row.yoyGrowth, row.fcfMargin), revenuePerEmployee, factors }
}

/** The band a 0–100 score falls into. */
export function gradeFor(score: number): Grade {
  if (score >= 80) return "S"
  if (score >= 65) return "A"
  if (score >= 48) return "B"
  return "C"
}

/** A league table, best operator first. Ties break on ARR, then on name. */
export function leagueTable(rows: OperatorRow[]): (OperatorRow & OperatorScore)[] {
  return rows
    .map((row) => ({ ...row, ...scoreOperator(row) }))
    .sort((left, right) => right.score - left.score || right.arr - left.arr || left.name.localeCompare(right.name))
}

/* ------------------------------------------------------------------ */
/* The pool HUD                                                       */
/* ------------------------------------------------------------------ */

/**
 * The weighted holdco ROIC.
 *
 * Owner earnings summed across the operators over the capital employed summed across
 * them. It is a pool figure, not the average of a column of percentages, so a large
 * company with a modest return carries the weight it should.
 */
export function weightedRoic(rows: Pick<OperatorRow, "ownerEarnings" | "capitalEmployed">[]) {
  const earnings = rows.reduce((sum, row) => sum + row.ownerEarnings, 0)
  const capital = rows.reduce((sum, row) => sum + row.capitalEmployed, 0)
  return { roic: capital > 0 ? earnings / capital : null, earnings, capital }
}

export interface PoolInput {
  /** Every company's earnings and capital, including ones the scorecard cannot rank. */
  capital: Pick<OperatorRow, "ownerEarnings" | "capitalEmployed">[]
  /** The operators the scorecard can grade, for the quality reading. */
  operators: OperatorRow[]
  deployableCash: number
  targetRoic: number
  targetIrr: number
  sweptYtd: number
  dividendsYtd: number
  downstreamOutstanding: number
  year: number
}

/**
 * The compounding score.
 *
 * Four readings, each capped, so one strong year cannot mask a pool that is not
 * compounding:
 *
 *   1. the return over the hurdle — full marks at five points of spread, because a
 *      five-point premium over your own standard is an exceptional year;
 *   2. the cash actually pulled up out of the operating companies, measured against
 *      the earnings it came out of — a pool that leaves everything in the subsidiaries
 *      is not compounding at the holdco;
 *   3. how much of the capital base sits in operators graded A or better — a pool can
 *      post a good return on one strong company and a lot of dead weight;
 *   4. the powder available relative to a year of owner earnings — the capacity to
 *      redeploy, which is what makes the next year possible.
 */
export function compoundingScore(input: PoolInput): { score: number; factors: { label: string; points: number; max: number }[] } {
  const { roic, earnings } = weightedRoic(input.capital)
  const spread = roic === null ? null : roic - input.targetRoic
  const returnPoints = spread === null || spread <= 0 ? 0 : Math.min(30, (spread / 0.05) * 30)
  // Cash that came home, measured against the earnings it came out of: the share of what
  // the operators earned that the holdco actually pulled up.
  const sweepBase = input.sweptYtd + input.dividendsYtd
  const sweepPoints = earnings > 0 ? Math.min(25, (sweepBase / earnings) * 25) : 0
  const strong = input.operators.filter((row) => scoreOperator(row).score >= 65)
  const strongCapital = strong.reduce((sum, row) => sum + row.capitalEmployed, 0)
  const operatorCapital = input.operators.reduce((sum, row) => sum + row.capitalEmployed, 0)
  const qualityPoints = operatorCapital > 0 ? Math.min(25, (strongCapital / operatorCapital) * 25) : 0
  const redeployPoints = earnings > 0 ? Math.min(20, (input.deployableCash / earnings) * 20) : 0
  const factors = [
    { label: "Return over the hurdle", points: round1(returnPoints), max: 30 },
    { label: "Cash swept and distributed", points: round1(sweepPoints), max: 25 },
    { label: "Capital in A-graded operators", points: round1(qualityPoints), max: 25 },
    { label: "Capacity to redeploy", points: round1(redeployPoints), max: 20 },
  ]
  const score = Math.round(Math.max(0, Math.min(100, factors.reduce((sum, factor) => sum + factor.points, 0))))
  return { score, factors }
}

function round1(value: number) {
  return Math.round(value * 10) / 10
}

/** The whole HUD, in one call. */
export function poolSummary(input: PoolInput): PoolSummary {
  const { roic, earnings, capital } = weightedRoic(input.capital)
  const { score, factors } = compoundingScore(input)
  return {
    deployableCash: input.deployableCash,
    targetRoic: input.targetRoic,
    targetIrr: input.targetIrr,
    roic,
    hurdleSpread: roic === null ? null : roic - input.targetRoic,
    totalOwnerEarnings: earnings,
    totalCapitalEmployed: capital,
    sweptYtd: input.sweptYtd,
    dividendsYtd: input.dividendsYtd,
    downstreamOutstanding: input.downstreamOutstanding,
    compoundingScore: score,
    grade: gradeFor(score),
    factors,
    year: input.year,
  }
}

/** The credit a pool of operators earns, for the grade legend. */
export function averageGradeCredit(rows: OperatorRow[]) {
  if (!rows.length) return 0
  return rows.reduce((sum, row) => sum + GRADE_CREDIT[scoreOperator(row).grade], 0) / rows.length
}

/* ------------------------------------------------------------------ */
/* The cash ledger                                                    */
/* ------------------------------------------------------------------ */

export interface LedgerLike {
  kind: "sweep" | "dividend" | "loan" | "injection"
  direction: "upstream" | "downstream"
  principal: number
  rate: number
  balance: number
  status: "active" | "settled" | "scheduled"
  effectiveDate: string
}

/** Whether an entry counts as money that already moved in a given year. */
export function isSettledIn(entry: LedgerLike, year: number) {
  if (entry.status === "scheduled") return false
  return Number(entry.effectiveDate.slice(0, 4)) === year
}

/** Cash swept up from the operating companies in a year. */
export function sweptIn(entries: LedgerLike[], year: number) {
  return entries
    .filter((entry) => entry.kind === "sweep" && entry.direction === "upstream" && isSettledIn(entry, year))
    .reduce((sum, entry) => sum + entry.principal, 0)
}

/** Dividends distributed up to the holdco in a year. */
export function dividendsIn(entries: LedgerLike[], year: number) {
  return entries
    .filter((entry) => entry.kind === "dividend" && entry.direction === "upstream" && isSettledIn(entry, year))
    .reduce((sum, entry) => sum + entry.principal, 0)
}

/** Downstream money still out: the outstanding balance of loans and injections. */
export function downstreamOutstanding(entries: LedgerLike[]) {
  return entries
    .filter((entry) => entry.direction === "downstream" && entry.status === "active")
    .reduce((sum, entry) => sum + entry.balance, 0)
}

/** Annual interest a downstream loan or injection is accruing. */
export function annualInterest(entry: LedgerLike) {
  if (entry.direction !== "downstream" || entry.status !== "active") return 0
  return entry.balance * entry.rate
}

/** Total interest the holdco is owed in a year, across the downstream book. */
export function interestIncome(entries: LedgerLike[], year: number) {
  return entries
    .filter((entry) => entry.direction === "downstream" && isSettledIn(entry, year))
    .reduce((sum, entry) => sum + annualInterest(entry), 0)
}

/**
 * Net cash flow to the holdco from the ledger in a year: what came up, less what went
 * down. A scheduled entry has not moved yet and is left out.
 */
export function netCashFlow(entries: LedgerLike[], year: number) {
  return entries.filter((entry) => isSettledIn(entry, year)).reduce((sum, entry) => {
    const sign = entry.direction === "upstream" ? 1 : -1
    return sum + sign * entry.principal
  }, 0)
}

/**
 * The principal a loan has paid down. A settled entry is fully repaid; an active one
 * reports what the caller has written to `balance`.
 */
export function principalRepaid(entry: LedgerLike) {
  return Math.max(0, entry.principal - entry.balance)
}

/** A loan's balance after one year of straight-line amortisation over a term. */
export function amortise(balance: number, rate: number, yearsRemaining: number) {
  if (yearsRemaining <= 0) return 0
  void rate
  return Math.max(0, balance / yearsRemaining)
}
