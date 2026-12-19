/**
 * The portfolio domain.
 *
 * Money is an integer number of minor units (cents) everywhere, the same rule the
 * Books layer follows, so a roll-up can be recomputed to the cent and never drifts
 * through a float. A rate is integer basis points, a share count is thousandths,
 * and a multiple is basis points of a multiple (`650` is `6.5×`).
 *
 * Nothing here knows about Postgres or React: the shapes are what the roll-up, the
 * API and the desks all speak, so a figure is computed once in `lib/investments/nav`
 * and read from there by everything else.
 */

/** How a position's current figure was arrived at. Shown as a badge on every row. */
export type MarkBasis = "market" | "formula" | "round" | "manual"

/** The sleeves the portfolio rolls up from. The donut and the balance sheet share them. */
export type SleeveId = "operating" | "public" | "venture" | "funds" | "real_assets" | "cash"

export const SLEEVES: { id: SleeveId; label: string; short: string }[] = [
  { id: "operating", label: "Private Equity · Controlled Companies", short: "Controlled" },
  { id: "public", label: "Public Equities", short: "Public" },
  { id: "venture", label: "Angel & Venture", short: "Venture" },
  { id: "funds", label: "Fund Investments (LP Stakes)", short: "Fund stakes" },
  { id: "real_assets", label: "Real Assets & Fixed Income", short: "Real assets" },
  { id: "cash", label: "HoldCo Cash", short: "Cash" },
]

/** When a position could be turned into cash. `locked` is a private mark. */
export type LiquidityBucket = "t0" | "t1" | "t30" | "t90" | "locked"

export const LIQUIDITY_BUCKETS: { id: LiquidityBucket; label: string }[] = [
  { id: "t0", label: "T+0" },
  { id: "t1", label: "T+1" },
  { id: "t30", label: "T+30" },
  { id: "t90", label: "T+90" },
  { id: "locked", label: "Locked" },
]

/** The three ways an operating company can be marked. */
export type ValuationMethod = "formula" | "round" | "manual"

/** The four formula marks a reader can pick, each from an input the desk already holds. */
export type FormulaKind = "arr_multiple" | "ebitda_multiple" | "revenue_multiple" | "book"

export const FORMULAS: { id: FormulaKind; label: string; input: keyof OperatingPosition }[] = [
  { id: "arr_multiple", label: "ARR × multiple", input: "arrCents" },
  { id: "ebitda_multiple", label: "TTM EBITDA × multiple", input: "ebitdaCents" },
  { id: "revenue_multiple", label: "TTM revenue × multiple", input: "revenueCents" },
  { id: "book", label: "Book / net assets", input: "bookCents" },
]

export type OperatingStage = "operating" | "incubating"

export interface OperatingPosition {
  id: string
  name: string
  /** The book company this position is the holdco's stake in, when it has one. */
  companyId: string | null
  sector: string
  stage: OperatingStage
  /** Fallback ownership, used when no book company resolves. Basis points of 100%. */
  ownershipBps: number
  method: ValuationMethod
  formula: FormulaKind
  /** Basis points of a multiple: `650` is `6.5×`. */
  multipleBps: number
  arrCents: number
  ebitdaCents: number
  revenueCents: number
  bookCents: number
  /** The company's own cash, which the mark already contains. Never counted twice. */
  cashCents: number
  /** The company's own debt, deducted inside a formula mark. */
  debtCents: number
  /** Post-money of the last priced round, on a 100% basis. */
  postMoneyCents: number
  /** What the holdco put in, on the holdco's own share. */
  investedCents: number
  /** An explicit mark on a 100% basis, used when the method is `manual`. */
  manualMarkCents: number
  markedAt: string
  note: string
  liquidity: LiquidityBucket
}

export interface PublicHolding {
  id: string
  ticker: string
  name: string
  /** Shares held, thousandths. `1500` is 1.5 shares. */
  sharesMilli: number
  avgCostCents: number
  markCents: number
  markAt: string
  markSource: string
  dividendPerShareCents: number
  custodian: string
  account: string
  liquidity: LiquidityBucket
}

export type VentureInstrument = "safe" | "priced_equity" | "convertible_note" | "spv" | "secondary"
export type VentureStage = "pre_seed" | "seed" | "series_a" | "series_b_plus" | "growth"
export type VentureStatus = "active" | "exited" | "written_off"

export const VENTURE_INSTRUMENTS: { id: VentureInstrument; label: string }[] = [
  { id: "safe", label: "SAFE" },
  { id: "priced_equity", label: "Priced Equity" },
  { id: "convertible_note", label: "Convertible Note" },
  { id: "spv", label: "SPV" },
  { id: "secondary", label: "Secondary" },
]

export const VENTURE_STAGES: { id: VentureStage; label: string }[] = [
  { id: "pre_seed", label: "Pre-Seed" },
  { id: "seed", label: "Seed" },
  { id: "series_a", label: "Series A" },
  { id: "series_b_plus", label: "Series B+" },
  { id: "growth", label: "Growth" },
]

export const VENTURE_STATUSES: { id: VentureStatus; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "exited", label: "Exited" },
  { id: "written_off", label: "Written Off" },
]

export interface VentureHolding {
  id: string
  name: string
  instrument: VentureInstrument
  stage: VentureStage
  status: VentureStatus
  /** What the holdco wrote in. */
  checkSizeCents: number
  /** Post-money of the priced round, when there is one. */
  postMoneyCents: number
  /** A SAFE or note cap, when there is one. */
  valuationCapCents: number
  /** Ownership on a fully diluted basis, basis points. */
  ownershipBps: number
  proRataRights: boolean
  /** The holdco's own share, marked. Zero once written off or exited. */
  currentMarkCents: number
  /** Cash actually returned, once exited. */
  exitProceedsCents: number
  leadInvestor: string
  vintageYear: number
  notes: string
  markedAt: string
  markBasis: MarkBasis
}

export type FundKind = "buyout" | "growth" | "venture_fund" | "credit"

export const FUND_KINDS: { id: FundKind; label: string }[] = [
  { id: "buyout", label: "Buyout" },
  { id: "growth", label: "Growth" },
  { id: "venture_fund", label: "Venture fund" },
  { id: "credit", label: "Credit" },
]

export interface FundPosition {
  id: string
  name: string
  manager: string
  kind: FundKind
  commitmentCents: number
  calledCents: number
  navCents: number
  distributionsCents: number
  vintageYear: number
  liquidity: LiquidityBucket
  markedAt: string
}

export type RealAssetKind = "real_estate" | "fixed_income" | "commodity" | "other"

export const REAL_ASSET_KINDS: { id: RealAssetKind; label: string }[] = [
  { id: "real_estate", label: "Real estate" },
  { id: "fixed_income", label: "Fixed income" },
  { id: "commodity", label: "Commodity" },
  { id: "other", label: "Other" },
]

export interface RealAsset {
  id: string
  name: string
  kind: RealAssetKind
  valueCents: number
  annualIncomeCents: number
  liquidity: LiquidityBucket
  markedAt: string
}

export interface CashAccount {
  id: string
  name: string
  institution: string
  balanceCents: number
  liquidity: LiquidityBucket
}

export interface Liability {
  id: string
  name: string
  lender: string
  principalCents: number
  outstandingCents: number
  /** Basis points: `725` is `7.25%`. */
  rateBps: number
  maturity: string
  kind: "term_loan" | "revolver" | "mortgage" | "note" | "other"
}

/** One dated mark. Appended, never rewritten, so a valuation has a history. */
export interface ValuationMark {
  id: string
  holdingKind: "operating" | "public" | "venture" | "fund" | "real_asset"
  holdingId: string
  at: string
  basis: MarkBasis
  /** The figure recorded: an owner's stake for operating and venture, a unit price for public. */
  valueCents: number
  note: string
  actorName: string
}

/** One day's roll-up, persisted. History is read from these, never simulated. */
export interface NavSnapshot {
  date: string
  at: string
  navCents: number
  assetsCents: number
  debtCents: number
  cashCents: number
  liquidCents: number
  source: string
  lines: Record<string, number>
}

/** Everything the roll-up reads. One object, so a caller cannot half-populate it. */
export interface Portfolio {
  operating: OperatingPosition[]
  public: PublicHolding[]
  venture: VentureHolding[]
  funds: FundPosition[]
  realAssets: RealAsset[]
  cash: CashAccount[]
  liabilities: Liability[]
  marks: ValuationMark[]
  snapshots: NavSnapshot[]
  asOf: string
}
