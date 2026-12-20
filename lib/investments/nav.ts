import {
  type FormulaKind,
  type FundPosition,
  type Liability,
  type LiquidityBucket,
  type MarkBasis,
  type NavSnapshot,
  type OperatingPosition,
  type Portfolio,
  type PublicHolding,
  type RealAsset,
  type SleeveId,
  type ValuationMethod,
  type VentureHolding,
  LIQUIDITY_BUCKETS,
  SLEEVES,
} from "./types"

/**
 * The NAV model.
 *
 * One pure module computes every portfolio figure the terminal prints. It has no
 * database and no React, so a unit test can assert the roll-up to the cent, and the
 * API, the desks and the snapshot ledger all read the same arithmetic instead of
 * each re-deriving a total.
 *
 * The de-duplication rule, stated once and enforced here:
 *
 *   An operating company's mark is an **equity** value. It already contains that
 *   company's cash and already nets its debt. So the cash sleeve holds only the
 *   holdco's own cash, and the debt line holds only the holdco's own liabilities.
 *   Adding either back would count the same dollar twice, so `rollUp` reports the
 *   amounts it deliberately left out and never adds them.
 */

export const BPS = 10_000
export const MILLI = 1_000

/** `650` -> `6.5`. */
export function multipleOf(multipleBps: number) {
  return multipleBps / BPS
}

/** `7350` -> `0.735`. */
export function rateOf(bps: number) {
  return bps / BPS
}

/** Shares are thousandths, so `1500` is 1.5 shares. */
export function sharesOf(sharesMilli: number) {
  return sharesMilli / MILLI
}

/* ------------------------------------------------------------------ */
/* Private equity: controlled companies                               */
/* ------------------------------------------------------------------ */

export interface OperatingMark {
  id: string
  name: string
  companyId: string | null
  sector: string
  stage: OperatingPosition["stage"]
  /** The ownership the mark was struck on, basis points. */
  ownershipBps: number
  method: ValuationMethod
  formula: FormulaKind
  multipleBps: number
  basis: MarkBasis
  /** Enterprise value on a 100% basis, after netting debt and adding cash. */
  enterpriseValueCents: number
  /** Equity value on a 100% basis. Never floored: an underwater company is underwater. */
  equityValueCents: number
  /** The holdco's pro-rata share. Floored at zero: a shareholder cannot lose more than the stake. */
  ownerCents: number
  investedCents: number
  /** The company's own cash, already inside `equityValueCents`. */
  cashCents: number
  /** The company's own debt, already netted out of `equityValueCents`. */
  debtCents: number
  markedAt: string
  note: string
  liquidity: LiquidityBucket
  /** Basis points of the company the holdco does not own. */
  minorityBps: number
}

/**
 * The enterprise value a formula mark implies, before cash and debt.
 *
 * `book` is the exception: net assets *are* the equity, so the formula reads the
 * book directly and the enterprise value is derived back out of it for display.
 */
function formulaEnterpriseCents(position: OperatingPosition): number {
  const multiple = multipleOf(position.multipleBps)
  switch (position.formula) {
    case "arr_multiple":
      return Math.round(position.arrCents * multiple)
    case "ebitda_multiple":
      return Math.round(position.ebitdaCents * multiple)
    case "revenue_multiple":
      return Math.round(position.revenueCents * multiple)
    case "book":
      return position.bookCents + position.debtCents - position.cashCents
  }
}

/**
 * Mark one operating or incubated company.
 *
 * `ownershipBps` is passed in rather than read off the position because the
 * ownership comes from the corporate structure (the cap table and the parent
 * chain), not from the portfolio row — the row's own figure is only a fallback for
 * a company the book does not carry.
 */
export function markOperating(position: OperatingPosition, ownershipBps = position.ownershipBps): OperatingMark {
  let equityValueCents: number
  let basis: MarkBasis
  if (position.method === "formula") {
    if (position.formula === "book") {
      equityValueCents = position.bookCents
    } else {
      equityValueCents = formulaEnterpriseCents(position) + position.cashCents - position.debtCents
    }
    basis = "formula"
  } else if (position.method === "round") {
    equityValueCents = position.postMoneyCents
    basis = "round"
  } else {
    equityValueCents = position.manualMarkCents
    basis = "manual"
  }
  const enterpriseValueCents =
    position.method === "formula" && position.formula === "book"
      ? equityValueCents + position.debtCents - position.cashCents
      : position.method === "formula"
        ? formulaEnterpriseCents(position)
        : equityValueCents + position.debtCents - position.cashCents
  const ownerCents = Math.max(0, Math.round((equityValueCents * ownershipBps) / BPS))
  return {
    id: position.id,
    name: position.name,
    companyId: position.companyId,
    sector: position.sector,
    stage: position.stage,
    ownershipBps,
    method: position.method,
    formula: position.formula,
    multipleBps: position.multipleBps,
    basis,
    enterpriseValueCents,
    equityValueCents,
    ownerCents,
    investedCents: position.investedCents,
    cashCents: position.cashCents,
    debtCents: position.debtCents,
    markedAt: position.markedAt,
    note: position.note,
    liquidity: position.liquidity,
    minorityBps: BPS - ownershipBps,
  }
}

/** A one-line description of what a mark is, for the badge's tooltip. */
export function describeMark(mark: Pick<OperatingMark, "method" | "formula" | "multipleBps" | "ownershipBps">) {
  const share = `${(mark.ownershipBps / 100).toFixed(2)}% owned`
  if (mark.method === "round") return `Last priced round × ${share}`
  if (mark.method === "manual") return `Manual mark × ${share}`
  const multiple = multipleOf(mark.multipleBps)
  switch (mark.formula) {
    case "arr_multiple":
      return `ARR × ${multiple.toFixed(2)}× × ${share}`
    case "ebitda_multiple":
      return `TTM EBITDA × ${multiple.toFixed(2)}× × ${share}`
    case "revenue_multiple":
      return `TTM revenue × ${multiple.toFixed(2)}× × ${share}`
    case "book":
      return `Net assets × ${share}`
  }
}

/* ------------------------------------------------------------------ */
/* Public equities                                                     */
/* ------------------------------------------------------------------ */

export interface PublicLine {
  holding: PublicHolding
  marketValueCents: number
  costCents: number
  gainCents: number
  /** `null` when there is no cost to compare against. */
  gainPct: number | null
  annualIncomeCents: number
}

export function publicLine(holding: PublicHolding): PublicLine {
  const shares = sharesOf(holding.sharesMilli)
  const marketValueCents = Math.round(shares * holding.markCents)
  const costCents = Math.round(shares * holding.avgCostCents)
  const gainCents = marketValueCents - costCents
  return {
    holding,
    marketValueCents,
    costCents,
    gainCents,
    gainPct: costCents > 0 ? gainCents / costCents : null,
    annualIncomeCents: Math.round(shares * holding.dividendPerShareCents),
  }
}

/* ------------------------------------------------------------------ */
/* Angel and venture                                                   */
/* ------------------------------------------------------------------ */

/**
 * A venture holding's contribution to NAV.
 *
 * A written-off company contributes nothing and an exited one contributes only the
 * cash it returned, so a stale `currentMarkCents` on either can never inflate NAV.
 */
export function ventureValue(holding: VentureHolding) {
  if (holding.status === "written_off") return 0
  if (holding.status === "exited") return Math.max(0, holding.exitProceedsCents)
  return Math.max(0, holding.currentMarkCents)
}

export interface VentureMetrics {
  deployedCents: number
  markedCents: number
  distributedCents: number
  totalValueCents: number
  /** Market value over invested capital. */
  moic: number | null
  /** Cash actually returned over invested capital. */
  dpi: number | null
  /** Unrealised value over invested capital. */
  rvpi: number | null
  /** Total value over invested capital; always `dpi + rvpi`. */
  tvpi: number | null
  active: number
  exited: number
  writtenOff: number
}

/**
 * Fund metrics on the venture book.
 *
 * `tvpi` is computed as `dpi + rvpi` from the same two numerators rather than as a
 * third division, so the identity a reader expects to hold always holds exactly.
 */
export function ventureMetrics(holdings: VentureHolding[]): VentureMetrics {
  let deployedCents = 0
  let markedCents = 0
  let distributedCents = 0
  let active = 0
  let exited = 0
  let writtenOff = 0
  for (const holding of holdings) {
    deployedCents += Math.max(0, holding.checkSizeCents)
    if (holding.status === "exited") {
      exited += 1
      distributedCents += Math.max(0, holding.exitProceedsCents)
    } else if (holding.status === "written_off") {
      writtenOff += 1
    } else {
      active += 1
      markedCents += Math.max(0, holding.currentMarkCents)
    }
  }
  const dpi = deployedCents > 0 ? distributedCents / deployedCents : null
  const rvpi = deployedCents > 0 ? markedCents / deployedCents : null
  return {
    deployedCents,
    markedCents,
    distributedCents,
    totalValueCents: markedCents + distributedCents,
    moic: deployedCents > 0 ? (markedCents + distributedCents) / deployedCents : null,
    dpi,
    rvpi,
    tvpi: dpi === null || rvpi === null ? null : dpi + rvpi,
    active,
    exited,
    writtenOff,
  }
}

/** Group a venture book by a field and total the marked value in each group. */
export function groupVenture<K extends "stage" | "instrument" | "vintageYear">(
  holdings: VentureHolding[],
  key: K,
): { key: VentureHolding[K]; valueCents: number; count: number; deployedCents: number }[] {
  const groups = new Map<VentureHolding[K], { valueCents: number; count: number; deployedCents: number }>()
  for (const holding of holdings) {
    const id = holding[key]
    const current = groups.get(id) ?? { valueCents: 0, count: 0, deployedCents: 0 }
    current.valueCents += ventureValue(holding)
    current.deployedCents += Math.max(0, holding.checkSizeCents)
    current.count += 1
    groups.set(id, current)
  }
  return [...groups.entries()].map(([id, value]) => ({ key: id, ...value }))
}

/* ------------------------------------------------------------------ */
/* Funds and real assets                                               */
/* ------------------------------------------------------------------ */

/** A fund's NAV is its reported net asset value; unfunded commitment is not an asset. */
export function fundValue(fund: FundPosition) {
  return Math.max(0, fund.navCents)
}

export function realAssetValue(asset: RealAsset) {
  return Math.max(0, asset.valueCents)
}

export function liabilityOutstanding(liability: Liability) {
  return Math.max(0, liability.outstandingCents)
}

/* ------------------------------------------------------------------ */
/* The roll-up                                                         */
/* ------------------------------------------------------------------ */

export interface RollUpPosition {
  id: string
  sleeve: SleeveId
  name: string
  valueCents: number
  /** What it cost, where a cost exists. `null` for cash and real assets. */
  costCents: number | null
  basis: MarkBasis
  markedAt: string
  liquidity: LiquidityBucket
  detail: string
}

export interface SleeveLine {
  id: SleeveId
  label: string
  short: string
  valueCents: number
  /** Share of total assets, basis points. */
  weightBps: number
}

export interface LiquidityLine {
  id: LiquidityBucket
  label: string
  valueCents: number
  weightBps: number
}

export interface RollUp {
  asOf: string
  lines: SleeveLine[]
  positions: RollUpPosition[]
  operatingCents: number
  publicCents: number
  ventureCents: number
  fundsCents: number
  realAssetsCents: number
  cashCents: number
  assetsCents: number
  debtCents: number
  navCents: number
  /** T+0 plus T+1. What the holdco could raise by tomorrow. */
  liquidCents: number
  /** Liquid assets less every liability: what the holdco could raise by tomorrow, net of HoldCo debt. */
  liquidAssetsNetOfDebtCents: number
  /** `liquid / debt`, basis points. `null` when there is no debt to cover. */
  liquidCoverBps: number | null
  /** Debt over assets, basis points. */
  leverageBps: number
  /** Cost of the positions that carry a cost, for the unrealised figure. */
  costCents: number
  unrealizedCents: number
  /** Unrealised plus realised over cost, basis points of a multiple. */
  moicBps: number | null
  /** Annual contracted income: dividends, real-asset income. */
  incomeCents: number
  /** Sum of squared position weights, on the 0–10,000 scale. */
  hhi: number
  /** Operating company cash inside the marks, deliberately not added to the cash sleeve. */
  operatingCashExcludedCents: number
  /** Operating company debt inside the marks, deliberately not added to the debt line. */
  operatingDebtExcludedCents: number
  liquidity: LiquidityLine[]
  marks: OperatingMark[]
  venture: VentureMetrics
}

/** Sum squared weights over a set of values, on the classic 0–10,000 scale. */
export function hhiOf(values: number[]) {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0)
  if (total <= 0) return 0
  return Math.round(
    values.reduce((sum, value) => {
      const weight = Math.max(0, value) / total
      return sum + weight * weight
    }, 0) * BPS,
  )
}

/**
 * Roll the whole portfolio up.
 *
 * `ownershipFor` is how the operating sleeve learns the holdco's real stake: the
 * caller passes the corporate structure's own answer, so the portfolio never holds
 * a second copy of the cap table. With no resolver the row's fallback ownership is
 * used, which is what a company the book does not carry needs.
 */
export function rollUp(
  portfolio: Portfolio,
  options: { ownershipFor?: (position: OperatingPosition) => number | null } = {},
): RollUp {
  const marks = portfolio.operating.map((position) => {
    const resolved = options.ownershipFor?.(position)
    const ownership = resolved === null || resolved === undefined ? position.ownershipBps : resolved
    return markOperating(position, ownership)
  })

  const publicLines = portfolio.public.map(publicLine)
  const venture = ventureMetrics(portfolio.venture)

  const positions: RollUpPosition[] = []
  for (const mark of marks) {
    positions.push({
      id: mark.id,
      sleeve: "operating",
      name: mark.name,
      valueCents: mark.ownerCents,
      costCents: mark.investedCents,
      basis: mark.basis,
      markedAt: mark.markedAt,
      liquidity: mark.liquidity,
      detail: describeMark(mark),
    })
  }
  for (const line of publicLines) {
    positions.push({
      id: line.holding.id,
      sleeve: "public",
      name: `${line.holding.ticker} · ${line.holding.name}`,
      valueCents: line.marketValueCents,
      costCents: line.costCents,
      basis: "market",
      markedAt: line.holding.markAt,
      liquidity: line.holding.liquidity,
      detail: `${sharesOf(line.holding.sharesMilli).toLocaleString("en-US")} shares at ${line.holding.markSource}`,
    })
  }
  for (const holding of portfolio.venture) {
    positions.push({
      id: holding.id,
      sleeve: "venture",
      name: holding.name,
      valueCents: ventureValue(holding),
      costCents: Math.max(0, holding.checkSizeCents),
      basis: holding.markBasis,
      markedAt: holding.markedAt,
      liquidity: holding.status === "active" ? "locked" : "t90",
      detail: `${holding.instrument.replace(/_/g, " ")} · ${holding.stage.replace(/_/g, " ")}`,
    })
  }
  for (const fund of portfolio.funds) {
    positions.push({
      id: fund.id,
      sleeve: "funds",
      name: fund.name,
      valueCents: fundValue(fund),
      costCents: Math.max(0, fund.calledCents),
      basis: "manual",
      markedAt: fund.markedAt,
      liquidity: fund.liquidity,
      detail: `${fund.manager} · ${fund.kind.replace(/_/g, " ")}`,
    })
  }
  for (const asset of portfolio.realAssets) {
    positions.push({
      id: asset.id,
      sleeve: "real_assets",
      name: asset.name,
      valueCents: realAssetValue(asset),
      costCents: null,
      basis: "manual",
      markedAt: asset.markedAt,
      liquidity: asset.liquidity,
      detail: asset.kind.replace(/_/g, " "),
    })
  }
  for (const account of portfolio.cash) {
    positions.push({
      id: account.id,
      sleeve: "cash",
      name: account.name,
      valueCents: Math.max(0, account.balanceCents),
      costCents: null,
      basis: "market",
      markedAt: portfolio.asOf,
      liquidity: account.liquidity,
      detail: account.institution,
    })
  }

  const totalOf = (sleeve: SleeveId) => positions.filter((row) => row.sleeve === sleeve).reduce((sum, row) => sum + row.valueCents, 0)
  const operatingCents = totalOf("operating")
  const publicCents = totalOf("public")
  const ventureCents = totalOf("venture")
  const fundsCents = totalOf("funds")
  const realAssetsCents = totalOf("real_assets")
  const cashCents = totalOf("cash")
  const assetsCents = operatingCents + publicCents + ventureCents + fundsCents + realAssetsCents + cashCents
  const debtCents = portfolio.liabilities.reduce((sum, liability) => sum + liabilityOutstanding(liability), 0)
  const navCents = assetsCents - debtCents

  const lines: SleeveLine[] = SLEEVES.map((sleeve) => {
    const valueCents = totalOf(sleeve.id)
    return {
      id: sleeve.id,
      label: sleeve.label,
      short: sleeve.short,
      valueCents,
      weightBps: assetsCents > 0 ? Math.round((valueCents / assetsCents) * BPS) : 0,
    }
  })

  const liquidity: LiquidityLine[] = LIQUIDITY_BUCKETS.map((bucket) => {
    const valueCents = positions.filter((row) => row.liquidity === bucket.id).reduce((sum, row) => sum + row.valueCents, 0)
    return {
      id: bucket.id,
      label: bucket.label,
      valueCents,
      weightBps: assetsCents > 0 ? Math.round((valueCents / assetsCents) * BPS) : 0,
    }
  })
  const liquidCents = liquidity.filter((row) => row.id === "t0" || row.id === "t1").reduce((sum, row) => sum + row.valueCents, 0)

  const costCents = positions.reduce((sum, row) => sum + (row.costCents ?? 0), 0)
  const costedValueCents = positions.filter((row) => row.costCents !== null).reduce((sum, row) => sum + row.valueCents, 0)
  const unrealizedCents = costedValueCents - costCents

  const incomeCents =
    publicLines.reduce((sum, line) => sum + line.annualIncomeCents, 0) +
    portfolio.realAssets.reduce((sum, asset) => sum + Math.max(0, asset.annualIncomeCents), 0)

  return {
    asOf: portfolio.asOf,
    lines,
    positions,
    operatingCents,
    publicCents,
    ventureCents,
    fundsCents,
    realAssetsCents,
    cashCents,
    assetsCents,
    debtCents,
    navCents,
    liquidCents,
    liquidAssetsNetOfDebtCents: liquidCents - debtCents,
    liquidCoverBps: debtCents > 0 ? Math.round((liquidCents / debtCents) * BPS) : null,
    leverageBps: assetsCents > 0 ? Math.round((debtCents / assetsCents) * BPS) : 0,
    costCents,
    unrealizedCents,
    moicBps: costCents > 0 ? Math.round((costedValueCents / costCents) * BPS) : null,
    incomeCents,
    hhi: hhiOf(positions.map((row) => row.valueCents)),
    operatingCashExcludedCents: marks.reduce((sum, mark) => sum + Math.round((mark.cashCents * mark.ownershipBps) / BPS), 0),
    operatingDebtExcludedCents: marks.reduce((sum, mark) => sum + Math.round((mark.debtCents * mark.ownershipBps) / BPS), 0),
    liquidity,
    marks,
    venture,
  }
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

/**
 * The value of each position as of a date, from the marks actually recorded.
 *
 * A mark is valid from the moment it is struck until the next one replaces it, so
 * the figure for any date is the latest mark at or before it. A position with no
 * mark yet falls back to its stored figure, which is what a brand-new holding has.
 */
function latestMark<T extends { at: string }>(marks: T[], date: string): T | null {
  let found: T | null = null
  for (const mark of marks) {
    if (mark.at > date) continue
    if (!found || mark.at >= found.at) found = mark
  }
  return found
}

/**
 * Recompute the roll-up for a past date.
 *
 * This is the whole of the historical NAV engine: it re-runs the same arithmetic
 * over the marks that existed at that date. Nothing is interpolated and nothing is
 * simulated, so a historical point can always be explained by the mark ledger.
 */
export function rollUpAt(portfolio: Portfolio, date: string, options: { ownershipFor?: (position: OperatingPosition) => number | null } = {}): RollUp {
  const marksFor = (kind: string, id: string) => portfolio.marks.filter((mark) => mark.holdingKind === kind && mark.holdingId === id)

  const operating: OperatingPosition[] = portfolio.operating.map((position) => {
    const mark = latestMark(marksFor("operating", position.id), date)
    // An operating mark records the holdco's own share, so it is expressed back as a
    // 100% equity value before the normal mark runs. That keeps one code path: the
    // historical figure and today's figure are struck by the same function.
    if (!mark) return position
    const ownership = (options.ownershipFor?.(position) ?? position.ownershipBps) / BPS
    const equity = ownership > 0 ? Math.round(mark.valueCents / ownership) : position.manualMarkCents
    return { ...position, method: "manual" as const, manualMarkCents: equity, markedAt: mark.at }
  })

  const publicHoldings: PublicHolding[] = portfolio.public.map((holding) => {
    const mark = latestMark(marksFor("public", holding.id), date)
    return mark ? { ...holding, markCents: mark.valueCents, markAt: mark.at } : holding
  })

  const ventureHoldings: VentureHolding[] = portfolio.venture.map((holding) => {
    const mark = latestMark(marksFor("venture", holding.id), date)
    return mark ? { ...holding, currentMarkCents: mark.valueCents, markedAt: mark.at } : holding
  })

  const funds: FundPosition[] = portfolio.funds.map((fund) => {
    const mark = latestMark(marksFor("fund", fund.id), date)
    return mark ? { ...fund, navCents: mark.valueCents, markedAt: mark.at } : fund
  })

  const realAssets: RealAsset[] = portfolio.realAssets.map((asset) => {
    const mark = latestMark(marksFor("real_asset", asset.id), date)
    return mark ? { ...asset, valueCents: mark.valueCents, markedAt: mark.at } : asset
  })

  return rollUp(
    {
      ...portfolio,
      operating,
      public: publicHoldings,
      venture: ventureHoldings,
      funds,
      realAssets,
      asOf: date,
    },
    options,
  )
}

/** Every date the mark ledger knows about, oldest first, with the as-of date included. */
export function markDates(portfolio: Portfolio) {
  const dates = new Set(portfolio.marks.map((mark) => mark.at.slice(0, 10)))
  for (const snapshot of portfolio.snapshots) dates.add(snapshot.date)
  dates.add(portfolio.asOf)
  return [...dates].filter(Boolean).sort()
}

/* ------------------------------------------------------------------ */
/* Timeframes                                                          */
/* ------------------------------------------------------------------ */

export type Timeframe = "1D" | "1W" | "1M" | "3M" | "6M" | "YTD" | "1Y" | "3Y" | "5Y" | "ALL"

export const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "ALL"]

const DAYS: Record<Exclude<Timeframe, "YTD" | "ALL">, number> = {
  "1D": 1,
  "1W": 7,
  "1M": 30,
  "3M": 91,
  "6M": 182,
  "1Y": 365,
  "3Y": 1095,
  "5Y": 1825,
}

function addDays(date: string, delta: number) {
  const ms = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(ms)) return date
  return new Date(ms + delta * 86_400_000).toISOString().slice(0, 10)
}

/**
 * The points inside a timeframe, ending at the as-of date.
 *
 * The window is inclusive of both ends and always contains the final point, so the
 * hero chart never goes blank for a range that has only one snapshot in it.
 *
 * `1D` is special: a snapshot series is often monthly, so a literal one-day window
 * would hold nothing. A reader asking for the day change means the change since the
 * prior mark, so `1D` takes the last two points whatever their spacing. That is the
 * honest reading — the desk prints the dates, so a two-month gap is visible.
 */
export function sliceTimeframe<T extends { date: string }>(points: T[], timeframe: Timeframe, asOf: string): T[] {
  const sorted = [...points].filter((point) => point.date <= asOf).sort((a, b) => a.date.localeCompare(b.date))
  if (!sorted.length) return []
  if (timeframe === "ALL") return sorted
  if (timeframe === "1D") return sorted.slice(-2)
  const from = timeframe === "YTD" ? `${asOf.slice(0, 4)}-01-01` : addDays(asOf, -DAYS[timeframe])
  const window = sorted.filter((point) => point.date >= from)
  return window.length ? window : [sorted[sorted.length - 1]]
}

/** A return over a window: `null` when there is no start to measure from. */
export function periodReturn(points: { date: string; navCents: number }[]) {
  if (points.length < 2) return null
  const first = points[0].navCents
  const last = points[points.length - 1].navCents
  if (first === 0) return null
  return (last - first) / Math.abs(first)
}

export interface TrailingReturn {
  timeframe: Timeframe
  value: number | null
  from: string | null
  to: string | null
}

/** Every trailing return the desk prints, from one snapshot series. */
export function trailingReturns(points: { date: string; navCents: number }[], asOf: string): TrailingReturn[] {
  return TIMEFRAMES.map((timeframe) => {
    const window = sliceTimeframe(points, timeframe, asOf)
    return {
      timeframe,
      value: periodReturn(window),
      from: window[0]?.date ?? null,
      to: window[window.length - 1]?.date ?? null,
    }
  })
}

/** The change against the prior point, for the hero's inline chip. */
export function lastDelta(points: { date: string; navCents: number }[]) {
  if (points.length < 2) return { changeCents: 0, pct: null as number | null }
  const last = points[points.length - 1].navCents
  const prior = points[points.length - 2].navCents
  return { changeCents: last - prior, pct: prior === 0 ? null : (last - prior) / Math.abs(prior) }
}

/** A snapshot row from a roll-up, so a recorded day is exactly what the desk shows. */
export function snapshotOf(rollUp: RollUp, date: string, at: string, source: string): NavSnapshot {
  return {
    date,
    at,
    navCents: rollUp.navCents,
    assetsCents: rollUp.assetsCents,
    debtCents: rollUp.debtCents,
    cashCents: rollUp.cashCents,
    liquidCents: rollUp.liquidCents,
    source,
    lines: Object.fromEntries(rollUp.lines.map((line) => [line.id, line.valueCents])),
  }
}
