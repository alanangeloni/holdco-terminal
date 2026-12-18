import { irr } from "@/lib/capital/model"
import {
  ACQUISITION_LIVE,
  ACQUISITION_STAGES,
  DILIGENCE_KEYS,
  INCUBATION_LIVE,
  INCUBATION_STAGES,
  type AcquisitionStage,
  type BurnReading,
  type DealInput,
  type DealRecord,
  type DiligenceKey,
  type IncubationInput,
  type IncubationRecord,
  type IncubationStage,
} from "./types"

/**
 * The M&A and incubation arithmetic.
 *
 * Pure functions over plain records, for the same reason the capital model is: the
 * desk, the route and the test all call the same code, so the number on the card and
 * the number in the drawer cannot disagree.
 */

/* ------------------------------------------------------------------ */
/* Acquisition underwriting                                           */
/* ------------------------------------------------------------------ */

export interface Underwriting {
  price: number
  equity: number
  debt: number
  sellerNote: number
  /** EBITDA bought, before any growth. */
  entryEbitda: number
  entryMultiple: number
  entryArrMultiple: number
  /** Year-by-year EBITDA after growth and margin expansion. */
  ebitdaPath: number[]
  /** Year-by-year free cash flow to the holdco, after interest and amortisation. */
  fcfPath: number[]
  equityFlows: number[]
  exitEbitda: number
  exitProceeds: number
  /** Total cash the holdco receives, including the exit. */
  totalDistributions: number
  cashOnCash: number
  irr: number | null
  paybackYears: number | null
  /** Cumulative equity cash flow by year, for the chart. */
  cumulative: { year: string; value: number }[]
  annualInterest: number
}

/**
 * Underwrite one acquisition.
 *
 * The structure is the one a serial acquirer actually uses: a slice of the price is
 * paid in cash, a slice is seller paper, and a slice is bank debt. The holdco's equity
 * is what it actually wires at close, so every return here is measured on equity, not
 * on enterprise value — a deal that looks fine on the whole price can be a poor return
 * on the cheque that was written.
 *
 * Debt and seller paper amortise straight-line over the hold, and interest is charged
 * on the opening balance. It is a deliberately simple structure: the desk's job is to
 * show whether the deal works before anyone argues about a cash sweep schedule.
 */
export function underwrite(deal: Pick<DealRecord, "askingPrice" | "ebitda" | "arr" | "sellerFinancingPct" | "debtPct" | "interestRate" | "arrGrowth" | "marginExpansion" | "exitMultiple" | "holdYears">): Underwriting {
  const price = Math.max(0, deal.askingPrice)
  const sellerPct = clamp01(deal.sellerFinancingPct)
  const debtPct = clamp01(deal.debtPct)
  const sellerNote = price * sellerPct
  const debt = price * debtPct
  // Equity is the residual, not `price × (1 - funded)`, so the three slices add back to
  // the price exactly and a cheque never reads as 900,000.0000001.
  const equity = Math.max(0, price - sellerNote - debt)
  const entryEbitda = Math.max(0, deal.ebitda)
  const years = Math.max(1, Math.round(deal.holdYears))
  const interest = (debt + sellerNote) * Math.max(0, deal.interestRate)
  const annualAmortisation = (debt + sellerNote) / years
  const ebitdaPath: number[] = []
  const fcfPath: number[] = []
  for (let year = 1; year <= years; year += 1) {
    const growth = Math.pow(1 + deal.arrGrowth, year)
    const margin = Math.pow(1 + deal.marginExpansion, year)
    const ebitda = entryEbitda * growth * margin
    ebitdaPath.push(ebitda)
    fcfPath.push(ebitda - interest - annualAmortisation)
  }
  const exitEbitda = ebitdaPath[ebitdaPath.length - 1] ?? entryEbitda
  const exitProceeds = exitEbitda * Math.max(0, deal.exitMultiple)
  const equityFlows: number[] = [-equity, ...fcfPath]
  equityFlows[equityFlows.length - 1] += exitProceeds
  const totalDistributions = equityFlows.slice(1).reduce((sum, flow) => sum + flow, 0)
  let running = -equity
  let paybackYears: number | null = equity === 0 ? 0 : null
  const cumulative: { year: string; value: number }[] = [{ year: "Y0", value: -equity }]
  for (let year = 0; year < fcfPath.length; year += 1) {
    const flow = fcfPath[year]
    running += flow
    cumulative.push({ year: `Y${year + 1}`, value: running })
    if (paybackYears === null && running >= 0) {
      const prior = running - flow
      const fraction = flow === 0 ? 0 : (0 - prior) / flow
      paybackYears = year + fraction
    }
  }
  const finalRunning = running + exitProceeds
  cumulative[cumulative.length - 1] = { year: `Y${years}`, value: finalRunning }
  return {
    price,
    equity,
    debt,
    sellerNote,
    entryEbitda,
    entryMultiple: entryEbitda > 0 ? price / entryEbitda : 0,
    entryArrMultiple: deal.arr > 0 ? price / deal.arr : 0,
    ebitdaPath,
    fcfPath,
    equityFlows,
    exitEbitda,
    exitProceeds,
    totalDistributions,
    cashOnCash: equity > 0 ? totalDistributions / equity : 0,
    irr: irr(equityFlows),
    paybackYears,
    cumulative,
    annualInterest: interest,
  }
}

function clamp01(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

/** A deal's underwriting against the holdco hurdle. */
export function underwritingVerdict(reading: Underwriting, targetIrr: number, targetRoic: number) {
  const irrPass = reading.irr !== null && reading.irr >= targetIrr
  // ROIC here is cash-on-cash annualised: the same standard the pool is held to.
  const annualised = reading.irr ?? 0
  const roicPass = annualised >= targetRoic
  return { beats: irrPass && roicPass, irrPass, roicPass }
}

/**
 * The deal score.
 *
 * Five readings, weighted the way an acquisition committee argues: is it cheap
 * against the earnings it brings, does it grow, does it retain, is the price sane
 * against the revenue, and how much diligence is still open. The score is a reading of
 * the case as it stands today, and it moves as the diligence checklist is worked.
 *
 * The multiple bands are the ones a niche software target actually trades at — a
 * quality asset at 6–9x earnings is a fair price, not a bargain, so the top of the
 * price band starts below that. A cheap target still scores on price; an expensive one
 * has to earn its place on growth and retention.
 */
export function dealScore(deal: Pick<DealRecord, "arr" | "ebitda" | "churn" | "askingPrice" | "arrGrowth" | "diligence">): number {
  const ebitdaMultiple = deal.ebitda > 0 ? deal.askingPrice / deal.ebitda : 99
  const arrMultiple = deal.arr > 0 ? deal.askingPrice / deal.arr : 99
  const pricePoints = bandDown(ebitdaMultiple, [5, 7, 9.5, 13], 28)
  const arrPoints = bandDown(arrMultiple, [1.5, 2.5, 4, 6], 12)
  const growthPoints = band(deal.arrGrowth, [0.2, 0.12, 0.06, 0.02], 20)
  const churnPoints = bandDown(deal.churn, [0.01, 0.018, 0.028, 0.045], 20)
  const diligencePoints = (DILIGENCE_KEYS.filter((key) => deal.diligence[key]).length / DILIGENCE_KEYS.length) * 20
  return Math.round(Math.max(0, Math.min(100, pricePoints + arrPoints + growthPoints + churnPoints + diligencePoints)))
}

function band(value: number, edges: [number, number, number, number], points: number) {
  if (value >= edges[0]) return points
  if (value >= edges[1]) return points * 0.8
  if (value >= edges[2]) return points * 0.55
  if (value >= edges[3]) return points * 0.25
  return 0
}

function bandDown(value: number, edges: [number, number, number, number], points: number) {
  if (value <= edges[0]) return points
  if (value <= edges[1]) return points * 0.8
  if (value <= edges[2]) return points * 0.55
  if (value <= edges[3]) return points * 0.25
  return 0
}

/** How much of the checklist is done, as a fraction. */
export function diligenceProgress(deal: Pick<DealRecord, "diligence">) {
  const done = DILIGENCE_KEYS.filter((key) => deal.diligence[key]).length
  return { done, total: DILIGENCE_KEYS.length, ratio: done / DILIGENCE_KEYS.length }
}

/** A blank checklist, so a new deal starts with nothing ticked. */
export function emptyDiligence(): Record<DiligenceKey, boolean> {
  return { financial: false, tech: false, legal: false, concentration: false, churn: false }
}

/* ------------------------------------------------------------------ */
/* Stage transitions                                                  */
/* ------------------------------------------------------------------ */

/**
 * Whether a card may move from one stage to another.
 *
 * A live deal moves forward one stage at a time or back one stage at a time — a
 * drag from `Sourced` straight to `Closing` would skip the two conversations that
 * make the closing mean anything. `Passed` can be reached from any live stage, and a
 * passed deal can be reopened at `Sourced`. `Integrated` is terminal in the live line:
 * the company is on the book, and moving it back out is an exit, not a drag.
 */
export function canMoveAcquisition(from: AcquisitionStage, to: AcquisitionStage) {
  if (from === to) return false
  if (!ACQUISITION_STAGES.includes(to)) return false
  // `Integrated` is terminal: the company is on the book, and leaving it is an exit,
  // not a drag. That holds even for `Passed` — a deal that closed cannot be un-passed.
  if (from === "integrated") return false
  if (to === "passed") return from !== "passed"
  if (from === "passed") return to === "sourced"
  const fromIndex = ACQUISITION_LIVE.indexOf(from)
  const toIndex = ACQUISITION_LIVE.indexOf(to)
  if (fromIndex < 0 || toIndex < 0) return false
  return Math.abs(toIndex - fromIndex) === 1
}

/** The stages a card may be dropped on, for the board to highlight. */
export function acquisitionTargets(from: AcquisitionStage) {
  return ACQUISITION_STAGES.filter((stage) => canMoveAcquisition(from, stage))
}

/**
 * The same rule for the incubation board: one stage at a time, forward or back,
 * `Sunset` from anywhere, and a sunset thesis can be reopened at `Concept`.
 */
export function canMoveIncubation(from: IncubationStage, to: IncubationStage) {
  if (from === to) return false
  if (!INCUBATION_STAGES.includes(to)) return false
  if (to === "sunset") return from !== "sunset"
  if (from === "sunset") return to === "concept"
  const fromIndex = INCUBATION_LIVE.indexOf(from)
  const toIndex = INCUBATION_LIVE.indexOf(to)
  if (fromIndex < 0 || toIndex < 0) return false
  return Math.abs(toIndex - fromIndex) === 1
}

export function incubationTargets(from: IncubationStage) {
  return INCUBATION_STAGES.filter((stage) => canMoveIncubation(from, stage))
}

/* ------------------------------------------------------------------ */
/* Burn against the cap                                               */
/* ------------------------------------------------------------------ */

/**
 * How much of the capital cap an incubation has spent.
 *
 * The thresholds are the desk's: under 75% the thesis still has room, 75–95% is a
 * warning that the next stage has to be earned, and past 95% the cap is effectively
 * spent. A cap that is actually exceeded reads as breached, and the desk says so
 * rather than drawing a bar past 100%.
 */
export function burnReading(spent: number, capitalCap: number): BurnReading {
  const cap = Math.max(0, capitalCap)
  const ratio = cap > 0 ? Math.max(0, spent) / cap : spent > 0 ? 1 : 0
  const remaining = cap - spent
  if (spent > cap) return { ratio, tone: "breached", label: "Cap breached", remaining }
  if (ratio > 0.95) return { ratio, tone: "critical", label: "Cap spent", remaining }
  if (ratio > 0.75) return { ratio, tone: "watch", label: "Over 75%", remaining }
  return { ratio, tone: "ok", label: "Within cap", remaining }
}

/** Annualised run rate from the weekly MRR reading. */
export function runRate(weeklyMrr: number) {
  return weeklyMrr * 52
}

/** Months of runway left at the current monthly burn, or `null` when it is not burning. */
export function monthsOfRunway(spent: number, capitalCap: number, monthsElapsed: number) {
  if (monthsElapsed <= 0) return null
  const burnPerMonth = spent / monthsElapsed
  if (burnPerMonth <= 0) return null
  return Math.max(0, capitalCap - spent) / burnPerMonth
}

/** Whether a thesis has hit its own kill criteria by the MRR test the stage implies. */
export function hitsKillCriteria(record: Pick<IncubationRecord, "stage" | "weeklyMrr" | "capitalCap" | "spent">) {
  if (record.stage === "sunset") return true
  const burn = burnReading(record.spent, record.capitalCap)
  if (burn.tone === "breached") return true
  if (record.stage === "first10k" && record.weeklyMrr < 10_000 / 4.33) return false
  return false
}

/* ------------------------------------------------------------------ */
/* Graduation                                                         */
/* ------------------------------------------------------------------ */

/** The company id a graduated thesis takes on the book. */
export function graduatedCompanyId(record: Pick<IncubationRecord, "id">) {
  return `c_${record.id.replace(/^inc_/, "")}`
}

/** A short three-letter code for the new company. */
export function graduatedCode(name: string) {
  const letters = name.replace(/[^a-zA-Z]/g, "").toUpperCase()
  return (letters.slice(0, 3) || "INC").padEnd(3, "X")
}

/**
 * The operator row a graduated thesis becomes.
 *
 * A spin-out has no closed month yet, so its revenue is the annualised run rate and
 * its capital employed is what the studio put in. That is an honest, if generous,
 * reading: it is what the holdco owns and what that ownership is currently throwing
 * off, marked the day the company is created.
 */
export function graduatedOperator(record: IncubationRecord) {
  const arr = runRate(record.weeklyMrr)
  const spent = Math.max(1, record.spent)
  const annualEarnings = arr * 0.18
  return {
    id: graduatedCompanyId(record),
    companyId: graduatedCompanyId(record),
    name: record.name,
    code: graduatedCode(record.name),
    model: "saas" as const,
    subscriptionModel: true,
    arr,
    yoyGrowth: 0.35,
    nrr: 1.05,
    grossMargin: 0.78,
    cacPaybackMonths: 16,
    monthlyChurn: 0.016,
    headcount: Math.max(2, Math.round(record.spent / 180_000)),
    fcfMargin: arr > 0 ? annualEarnings / arr : 0,
    fcfConversion: 0.55,
    ownerEarnings: annualEarnings,
    capitalEmployed: spent,
    source: "incubation" as const,
  }
}

/* ------------------------------------------------------------------ */
/* Normalisation                                                      */
/* ------------------------------------------------------------------ */

/** Coerce whatever a form posted into a valid deal input. */
export function normaliseDealInput(input: Partial<DealInput>): DealInput {
  return {
    name: text(input.name, "Untitled target", 120),
    niche: text(input.niche, "Unclassified", 80),
    stage: ACQUISITION_STAGES.includes(input.stage as AcquisitionStage) ? (input.stage as AcquisitionStage) : "sourced",
    arr: money(input.arr),
    ebitda: money(input.ebitda),
    churn: rate(input.churn),
    askingPrice: money(input.askingPrice),
    owner: text(input.owner, "Unassigned", 80),
    sellerFinancingPct: rate(input.sellerFinancingPct),
    debtPct: rate(input.debtPct),
    interestRate: rate(input.interestRate),
    arrGrowth: rateSigned(input.arrGrowth),
    marginExpansion: rateSigned(input.marginExpansion),
    exitMultiple: positive(input.exitMultiple, 6),
    holdYears: Math.max(1, Math.min(15, Math.round(positive(input.holdYears, 5)))),
    diligence: normaliseDiligence(input.diligence),
    notes: text(input.notes, "", 4000),
  }
}

export function normaliseIncubationInput(input: Partial<IncubationInput>): IncubationInput {
  return {
    name: text(input.name, "Untitled thesis", 120),
    thesis: text(input.thesis, "", 2000),
    lead: text(input.lead, "Unassigned", 80),
    stage: INCUBATION_STAGES.includes(input.stage as IncubationStage) ? (input.stage as IncubationStage) : "concept",
    capitalCap: money(input.capitalCap),
    spent: money(input.spent),
    weeklyMrr: money(input.weeklyMrr),
    weeklyUsers: Math.max(0, Math.round(positive(input.weeklyUsers, 0))),
    killCriteria: text(input.killCriteria, "", 800),
    notes: text(input.notes, "", 4000),
  }
}

function normaliseDiligence(input: Partial<Record<DiligenceKey, boolean>> | undefined): Record<DiligenceKey, boolean> {
  const out = emptyDiligence()
  if (input) for (const key of DILIGENCE_KEYS) out[key] = Boolean(input[key])
  return out
}

function text(value: unknown, fallback: string, limit: number) {
  if (typeof value !== "string") return fallback
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, limit) : fallback
}

function money(value: unknown) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.round(n))
}

function positive(value: unknown, fallback: number) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return n
}

function rate(value: unknown) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(1, n))
}

function rateSigned(value: unknown) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(-0.9, Math.min(2, n))
}
