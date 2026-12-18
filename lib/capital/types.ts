/**
 * Domain types for the capital allocation desk.
 *
 * Everything here is plain data: a pool of deployable free cash flow, the operating
 * companies it is measured against, and the ledger of cash that moves between the
 * holdco and its companies. The arithmetic lives in `model.ts` so a route, a desk and
 * a test all read the same function.
 */

import type { BusinessModel } from "@/lib/types"

/** The six places the next dollar can go. */
export type BucketId = "reinvest" | "acquire" | "incubate" | "public" | "venture" | "debt"

export const BUCKETS: BucketId[] = ["reinvest", "acquire", "incubate", "public", "venture", "debt"]

export const BUCKET_LABEL: Record<BucketId, string> = {
  reinvest: "Reinvest in Operating SaaS",
  acquire: "Acquire Niche SaaS",
  incubate: "Fund New Incubation",
  public: "Public Equities",
  venture: "Venture Check",
  debt: "Debt Paydown",
}

export const BUCKET_NOTE: Record<BucketId, string> = {
  reinvest: "The installed base: more product, more coverage, same customer.",
  acquire: "A whole company with a niche, a renewal base, and a price.",
  incubate: "A thesis that has to earn its next stage before it earns a dollar.",
  public: "Liquid, marked daily, and priced by everyone else.",
  venture: "A small check against a large, unlikely outcome.",
  debt: "The return is the interest that no longer leaves the building.",
}

/** The opening assumptions each bucket carries, so the simulator starts somewhere real. */
export interface BucketAssumption {
  cashYield: number
  growth: number
  multiple: number
  holdYears: number
}

export const BUCKET_DEFAULTS: Record<BucketId, BucketAssumption> = {
  reinvest: { cashYield: 0.14, growth: 0.12, multiple: 2.2, holdYears: 5 },
  acquire: { cashYield: 0.1, growth: 0.1, multiple: 2.6, holdYears: 5 },
  incubate: { cashYield: 0, growth: 0.45, multiple: 3.5, holdYears: 5 },
  public: { cashYield: 0.02, growth: 0.06, multiple: 1.35, holdYears: 5 },
  venture: { cashYield: 0, growth: 0.6, multiple: 4, holdYears: 5 },
  debt: { cashYield: 0.07, growth: 0, multiple: 1, holdYears: 5 },
}

/** S / A / B / C, best to worst. Shared by the operator grade and the pool grade. */
export type Grade = "S" | "A" | "B" | "C"

export const GRADES: Grade[] = ["S", "A", "B", "C"]

/** The credit a grade carries when capital quality is averaged. */
export const GRADE_CREDIT: Record<Grade, number> = { S: 1, A: 0.8, B: 0.55, C: 0.25 }

export interface PoolSettings {
  deployableCash: number
  targetRoic: number
  targetIrr: number
  updatedAt: string
}

export const DEFAULT_POOL: Omit<PoolSettings, "updatedAt"> = {
  deployableCash: 6_400_000,
  targetRoic: 0.2,
  targetIrr: 0.25,
}

/** One operating company on the standardised scorecard. */
export interface OperatorRow {
  id: string
  /** The company on the book, when the operator is one of them. */
  companyId: string | null
  name: string
  code: string
  arr: number
  /** Year over year, as a fraction. */
  yoyGrowth: number
  /** Net revenue retention, as a fraction. */
  nrr: number
  grossMargin: number
  cacPaybackMonths: number
  /** Monthly logo churn, as a fraction. */
  monthlyChurn: number
  headcount: number
  /** Free cash flow as a share of revenue. */
  fcfMargin: number
  /** Free cash flow as a share of EBITDA. */
  fcfConversion: number
  /** Annual owner earnings in dollars. */
  ownerEarnings: number
  /** Equity plus debt: the capital the earnings are earned on. */
  capitalEmployed: number
  /** The business model the readings describe. */
  model: BusinessModel
  /** True when retention and CAC payback are native readings for this model. */
  subscriptionModel: boolean
  /** `book` for a company on the demo book, `incubation` for a graduated studio bet. */
  source: "book" | "incubation"
}

export type LedgerKind = "sweep" | "dividend" | "loan" | "injection"
export type LedgerDirection = "upstream" | "downstream"
export type LedgerStatus = "active" | "settled" | "scheduled"

export const LEDGER_KINDS: LedgerKind[] = ["sweep", "dividend", "loan", "injection"]
export const LEDGER_STATUSES: LedgerStatus[] = ["active", "settled", "scheduled"]

export const LEDGER_KIND_LABEL: Record<LedgerKind, string> = {
  sweep: "Cash sweep",
  dividend: "Dividend",
  loan: "Intercompany loan",
  injection: "Capital injection",
}

export const LEDGER_STATUS_LABEL: Record<LedgerStatus, string> = {
  active: "Active",
  settled: "Settled",
  scheduled: "Scheduled",
}

export interface LedgerRow {
  id: string
  kind: LedgerKind
  direction: LedgerDirection
  /** The company on the other side of the entry. */
  counterparty: string
  companyId: string | null
  /** Dollars moved, or the principal of a loan. */
  principal: number
  /** Annual rate on a loan or an injection. */
  rate: number
  /** Outstanding balance. Equals the principal for a settled sweep. */
  balance: number
  status: LedgerStatus
  effectiveDate: string
  note: string
  createdAt: string
}

export interface LedgerInput {
  kind: LedgerKind
  direction: LedgerDirection
  counterparty: string
  companyId: string | null
  principal: number
  rate: number
  balance: number
  status: LedgerStatus
  effectiveDate: string
  note: string
}

export interface OperatorScore {
  score: number
  grade: Grade
  ruleOf40: number
  revenuePerEmployee: number | null
  factors: { label: string; points: number; max: number }[]
}

export interface PoolSummary {
  deployableCash: number
  targetRoic: number
  targetIrr: number
  /** Owner earnings over capital employed, both summed across the operators. */
  roic: number | null
  hurdleSpread: number | null
  totalOwnerEarnings: number
  totalCapitalEmployed: number
  sweptYtd: number
  dividendsYtd: number
  downstreamOutstanding: number
  compoundingScore: number
  grade: Grade
  factors: { label: string; points: number; max: number }[]
  year: number
}

export interface ProjectionInput {
  bucket: BucketId
  amount: number
  cashYield: number
  growth: number
  multiple: number
  holdYears: number
}

export interface Projection {
  amount: number
  cashFlows: number[]
  terminal: number
  totalReturn: number
  netValueCreated: number
  irr: number | null
  roic: number
  paybackYears: number | null
  navImpact: number
  multipleOnCapital: number
  /** Cumulative value by year, for the chart. */
  cumulative: { year: string; value: number }[]
}

export interface HurdleVerdict {
  beats: boolean
  irrPass: boolean
  roicPass: boolean
  irr: number | null
  roic: number
  targetIrr: number
  targetRoic: number
  spread: number
}
