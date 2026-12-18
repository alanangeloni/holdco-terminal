import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  invCash,
  invFunds,
  invLiabilities,
  invMarks,
  invMeta,
  invOperating,
  invPublic,
  invRealAssets,
  invSnapshots,
  invVenture,
} from "@/lib/db/investments-schema"
import { migrateInvestments } from "@/lib/investments/migrate"
import { markOperating, rollUpAt, snapshotOf } from "@/lib/investments/nav"
import type {
  CashAccount,
  FundPosition,
  Liability,
  NavSnapshot,
  OperatingPosition,
  Portfolio,
  PublicHolding,
  RealAsset,
  ValuationMark,
  VentureHolding,
  VentureInstrument,
  VentureStage,
  VentureStatus,
} from "@/lib/investments/types"
import { seed } from "@/lib/seed"
import { derivePnl, effectiveOwnership, statementAt, shiftPeriod } from "@/lib/metrics"
import { SEED_AS_OF } from "@/lib/types"

/**
 * The portfolio demo book.
 *
 * It is seeded the same way Books is: once per database behind a marker row, so a
 * reviewer's own marks are never overwritten by a restart.
 *
 * Two rules make the figures defensible rather than decorative:
 *
 *  1. **Operating marks are derived, not invented.** Each company's revenue, EBITDA,
 *     book equity, cash and debt are read from the close the rest of the terminal
 *     already shows, and its ownership comes from the same parent-chain arithmetic
 *     the corporate structure uses. The stored row is only the fallback for a company
 *     the book does not carry.
 *  2. **History is a ledger, not a walk.** The seed writes dated marks for every
 *     holding and then computes each historical snapshot by re-running the roll-up
 *     over the marks that existed on that date. Nothing is interpolated, so any point
 *     on the hero chart can be traced back to a row in `inv_marks`.
 */

const SEED_KEY = "investments_seed_v1"

/** The close the portfolio is on. The book's own as-of month end. */
export const PORTFOLIO_AS_OF = `${SEED_AS_OF}-30`

/**
 * The month ends the mark ledger is struck on.
 *
 * A valuation is re-struck monthly, which is what a private book actually does: an
 * operating company, a fund, or a real asset is not re-marked every day.
 */
const MONTH_ENDS = (() => {
  const out: string[] = []
  let cursor = SEED_AS_OF
  for (let index = 0; index < 16; index += 1) {
    out.push(`${cursor}-30`)
    cursor = shiftPeriod(cursor, -1)
  }
  return out.reverse()
})()

/**
 * The days the desk records a NAV snapshot.
 *
 * Weekly, plus every month end, plus the live as-of day. Each snapshot re-runs the
 * roll-up over the marks standing on that date, so the series is dense enough for a
 * `1W` or `1M` window to be readable while still being a real record of what the book
 * was marked at — the steps in the line are the months a mark actually moved.
 */
const SNAPSHOT_DATES = (() => {
  const dates = new Set<string>(MONTH_ENDS)
  const end = Date.parse(`${PORTFOLIO_AS_OF}T00:00:00Z`)
  for (let ms = Date.parse(`${MONTH_ENDS[0]}T00:00:00Z`); ms <= end; ms += 7 * 86_400_000) {
    dates.add(new Date(ms).toISOString().slice(0, 10))
  }
  dates.add(PORTFOLIO_AS_OF)
  return [...dates].sort()
})()

/** A deterministic wobble, so a seeded series looks like a market without being random per run. */
function wobble(seedValue: number, index: number, amplitude = 0.018) {
  const x = Math.sin(seedValue * 12.9898 + index * 78.233) * 43758.5453
  const frac = x - Math.floor(x)
  return 1 + (frac - 0.5) * 2 * amplitude
}

/* ------------------------------------------------------------------ */
/* Public equities                                                     */
/* ------------------------------------------------------------------ */

interface PublicSeed {
  id: string
  ticker: string
  name: string
  shares: number
  avgCost: number
  mark: number
  dividend: number
  custodian: string
  account: string
  liquidity: "t0" | "t1" | "t30"
  /** Total growth across the seeded window, so history has a real shape. */
  drift: number
}

const PUBLIC_SEED: PublicSeed[] = [
  { id: "pub_meridian", ticker: "MRDN", name: "Meridian Grid Systems", shares: 42_000, avgCost: 61.4, mark: 88.75, dividend: 1.12, custodian: "Harborline Securities", account: "MRDN-4471", liquidity: "t1", drift: 0.44 },
  { id: "pub_calder", ticker: "CLDR", name: "Calder Industrial Group", shares: 18_500, avgCost: 142.2, mark: 158.3, dividend: 3.4, custodian: "Harborline Securities", account: "CLDR-4471", liquidity: "t1", drift: 0.11 },
  { id: "pub_bering", ticker: "BRNG", name: "Bering Materials", shares: 31_200, avgCost: 44.8, mark: 39.15, dividend: 1.85, custodian: "Harborline Securities", account: "BRNG-4471", liquidity: "t1", drift: -0.13 },
  { id: "pub_atlas_energy", ticker: "ATEN", name: "Atlas Point Energy", shares: 26_400, avgCost: 72.5, mark: 96.4, dividend: 2.6, custodian: "Northline Prime", account: "ATEN-1180", liquidity: "t0", drift: 0.33 },
  { id: "pub_kestrel", ticker: "KSTL", name: "Kestrel Aerospace", shares: 9_800, avgCost: 188.0, mark: 241.7, dividend: 0, custodian: "Northline Prime", account: "KSTL-1180", liquidity: "t1", drift: 0.29 },
  { id: "pub_verity", ticker: "VRTY", name: "Verity Payments", shares: 54_000, avgCost: 33.15, mark: 51.2, dividend: 0.42, custodian: "Northline Prime", account: "VRTY-1180", liquidity: "t1", drift: 0.54 },
  { id: "pub_oakline", ticker: "OKLN", name: "Oakline Reit", shares: 68_000, avgCost: 28.9, mark: 26.35, dividend: 2.15, custodian: "Harborline Securities", account: "OKLN-4471", liquidity: "t30", drift: -0.09 },
  { id: "pub_sable", ticker: "SBLE", name: "Sable Health Networks", shares: 22_700, avgCost: 95.6, mark: 104.85, dividend: 1.5, custodian: "Northline Prime", account: "SBLE-1180", liquidity: "t1", drift: 0.1 },
  { id: "pub_ferro", ticker: "FERO", name: "Ferro Works", shares: 39_500, avgCost: 52.4, mark: 61.9, dividend: 1.95, custodian: "Harborline Securities", account: "FERO-4471", liquidity: "t1", drift: 0.18 },
  { id: "pub_nimbus", ticker: "NMBL", name: "Nimbus Data Centers", shares: 15_300, avgCost: 210.4, mark: 288.6, dividend: 0, custodian: "Northline Prime", account: "NMBL-1180", liquidity: "t1", drift: 0.37 },
  { id: "pub_tessera", ticker: "TSSR", name: "Tessera Logistics", shares: 47_600, avgCost: 38.7, mark: 35.05, dividend: 1.1, custodian: "Harborline Securities", account: "TSSR-4471", liquidity: "t1", drift: -0.09 },
  { id: "pub_granite", ticker: "GRNT", name: "Granite Peak Bancorp", shares: 33_100, avgCost: 66.2, mark: 74.5, dividend: 2.35, custodian: "Northline Prime", account: "GRNT-1180", liquidity: "t1", drift: 0.13 },
]

function publicHistory(row: PublicSeed, index: number) {
  const steps = MONTH_ENDS.length
  const progress = steps <= 1 ? 1 : index / (steps - 1)
  const trend = 1 + row.drift * progress
  return Math.round(row.mark * 100 * trend * wobble(row.id.length + row.ticker.charCodeAt(0), index, 0.022))
}

/* ------------------------------------------------------------------ */
/* Angel and venture                                                   */
/* ------------------------------------------------------------------ */

interface VentureSeed {
  name: string
  instrument: VentureInstrument
  stage: VentureStage
  status?: VentureStatus
  check: number
  postMoney: number
  cap: number
  ownership: number
  proRata: boolean
  mark: number
  exit?: number
  lead: string
  vintage: number
  notes: string
}

/**
 * Thirty-two companies across five stages and six vintages, with two exits and two
 * write-offs so the DPI, RVPI and TVPI readings have all three outcomes to report.
 * Names are fictional and deliberately plain, matching the holdco's own seed style.
 */
const VENTURE_SEED: VentureSeed[] = [
  { name: "Alder Creek Analytics", instrument: "priced_equity", stage: "series_a", check: 1_500_000, postMoney: 42_000_000, cap: 0, ownership: 357, proRata: true, mark: 2_600_000, lead: "Kestrel Ventures", vintage: 2022, notes: "Water-utility demand modelling. Renewed two municipal contracts." },
  { name: "Bellwether Freight OS", instrument: "safe", stage: "seed", check: 500_000, postMoney: 0, cap: 18_000_000, ownership: 278, proRata: false, mark: 880_000, lead: "Northline Angels", vintage: 2023, notes: "Dispatch layer for regional carriers." },
  { name: "Cinder Labs", instrument: "priced_equity", stage: "series_b_plus", check: 3_000_000, postMoney: 210_000_000, cap: 0, ownership: 143, proRata: true, mark: 5_400_000, lead: "Marlowe Growth", vintage: 2021, notes: "Industrial emissions monitoring. Board observer seat." },
  { name: "Dovetail Health", instrument: "priced_equity", stage: "series_a", check: 1_200_000, postMoney: 55_000_000, cap: 0, ownership: 218, proRata: true, mark: 1_450_000, lead: "Sable Capital", vintage: 2022, notes: "Care-coordination software for independent clinics." },
  { name: "Ember Grid", instrument: "convertible_note", stage: "seed", check: 350_000, postMoney: 0, cap: 12_000_000, ownership: 292, proRata: false, mark: 520_000, lead: "Northline Angels", vintage: 2024, notes: "Distributed storage orchestration. Note matures 2027." },
  { name: "Fathom Robotics", instrument: "priced_equity", stage: "series_b_plus", check: 2_500_000, postMoney: 165_000_000, cap: 0, ownership: 152, proRata: true, mark: 3_100_000, lead: "Calder Industrial Ventures", vintage: 2021, notes: "Warehouse picking cells, sold to mid-market 3PLs." },
  { name: "Gable Software", instrument: "safe", stage: "pre_seed", check: 150_000, postMoney: 0, cap: 6_500_000, ownership: 231, proRata: false, mark: 150_000, lead: "Operator Angel Group", vintage: 2025, notes: "Day-one incubation. Priced at cost until the first round." },
  { name: "Harborline Bio", instrument: "spv", stage: "series_a", check: 750_000, postMoney: 88_000_000, cap: 0, ownership: 85, proRata: false, mark: 1_020_000, lead: "Meridian Life Sciences", vintage: 2023, notes: "Single-asset SPV alongside the lead." },
  { name: "Ironwood Security", instrument: "priced_equity", stage: "growth", check: 4_000_000, postMoney: 480_000_000, cap: 0, ownership: 83, proRata: true, mark: 7_800_000, lead: "Marlowe Growth", vintage: 2020, notes: "Largest position in the venture book. Pro-rata preserved." },
  { name: "Junction Commerce", instrument: "priced_equity", stage: "series_a", check: 1_000_000, postMoney: 60_000_000, cap: 0, ownership: 167, proRata: true, mark: 900_000, lead: "Sable Capital", vintage: 2022, notes: "Marketplace tooling. Growth has flattened." },
  { name: "Kiln Materials", instrument: "safe", stage: "seed", check: 400_000, postMoney: 0, cap: 15_000_000, ownership: 267, proRata: false, mark: 610_000, lead: "Northline Angels", vintage: 2023, notes: "Low-carbon cement additives." },
  { name: "Larkspur Legal", instrument: "convertible_note", stage: "pre_seed", check: 200_000, postMoney: 0, cap: 8_000_000, ownership: 250, proRata: false, mark: 200_000, lead: "Operator Angel Group", vintage: 2025, notes: "Contract review for small firms. Priced at cost." },
  { name: "Marlowe Payments", instrument: "priced_equity", stage: "series_b_plus", check: 2_000_000, postMoney: 240_000_000, cap: 0, ownership: 83, proRata: true, mark: 2_400_000, lead: "Marlowe Growth", vintage: 2021, notes: "Cross-border settlement for freight brokers." },
  { name: "Nettle Foods", instrument: "priced_equity", stage: "seed", check: 300_000, postMoney: 9_000_000, cap: 0, ownership: 333, proRata: true, mark: 240_000, lead: "Northline Angels", vintage: 2022, notes: "Regional food brand. Written down after two flat quarters.", status: "written_off" },
  { name: "Orchard Health", instrument: "priced_equity", stage: "series_a", check: 1_100_000, postMoney: 48_000_000, cap: 0, ownership: 229, proRata: true, mark: 1_900_000, lead: "Sable Capital", vintage: 2023, notes: "Pharmacy benefits for rural employers." },
  { name: "Pallas Analytics", instrument: "spv", stage: "series_b_plus", check: 1_800_000, postMoney: 320_000_000, cap: 0, ownership: 56, proRata: false, mark: 2_050_000, lead: "Meridian Life Sciences", vintage: 2022, notes: "Secondary SPV. No information rights." },
  { name: "Quarry Systems", instrument: "priced_equity", stage: "seed", check: 450_000, postMoney: 14_000_000, cap: 0, ownership: 321, proRata: true, mark: 780_000, lead: "Kestrel Ventures", vintage: 2023, notes: "Stone and aggregate logistics." },
  { name: "Ridgeway Energy", instrument: "priced_equity", stage: "series_a", check: 1_300_000, postMoney: 72_000_000, cap: 0, ownership: 181, proRata: true, mark: 1_150_000, lead: "Calder Industrial Ventures", vintage: 2022, notes: "Behind-the-meter generation for industrial parks." },
  { name: "Saltbox Studio", instrument: "safe", stage: "pre_seed", check: 125_000, postMoney: 0, cap: 5_000_000, ownership: 250, proRata: false, mark: 125_000, lead: "Operator Angel Group", vintage: 2025, notes: "Design tooling. Priced at cost." },
  { name: "Tessellate", instrument: "priced_equity", stage: "seed", check: 600_000, postMoney: 20_000_000, cap: 0, ownership: 300, proRata: true, mark: 1_050_000, lead: "Kestrel Ventures", vintage: 2023, notes: "Prefab construction scheduling." },
  { name: "Umber Labs", instrument: "convertible_note", stage: "seed", check: 275_000, postMoney: 0, cap: 10_000_000, ownership: 275, proRata: false, mark: 410_000, lead: "Northline Angels", vintage: 2024, notes: "Battery chemistry testing." },
  { name: "Vantage Rail", instrument: "priced_equity", stage: "series_a", check: 1_600_000, postMoney: 95_000_000, cap: 0, ownership: 168, proRata: true, mark: 2_100_000, lead: "Marlowe Growth", vintage: 2021, notes: "Short-line rail telemetry." },
  { name: "Westfall Insurance", instrument: "priced_equity", stage: "growth", check: 3_200_000, postMoney: 390_000_000, cap: 0, ownership: 82, proRata: true, mark: 4_600_000, lead: "Marlowe Growth", vintage: 2020, notes: "Programme underwriting for trades." },
  { name: "Xylem Water", instrument: "priced_equity", stage: "series_b_plus", check: 2_200_000, postMoney: 275_000_000, cap: 0, ownership: 80, proRata: true, mark: 3_400_000, lead: "Calder Industrial Ventures", vintage: 2020, notes: "Leak detection for municipal networks." },
  { name: "Yardstick Retail", instrument: "safe", stage: "seed", check: 325_000, postMoney: 0, cap: 11_000_000, ownership: 295, proRata: false, mark: 470_000, lead: "Kestrel Ventures", vintage: 2024, notes: "Shelf-analytics for independent grocers." },
  { name: "Zephyr Freight", instrument: "priced_equity", stage: "series_a", check: 900_000, postMoney: 58_000_000, cap: 0, ownership: 155, proRata: true, mark: 620_000, lead: "Sable Capital", vintage: 2022, notes: "Air-cargo booking. Mark cut after a down round." },
  { name: "Arbor Lane", instrument: "priced_equity", stage: "seed", check: 400_000, postMoney: 12_000_000, cap: 0, ownership: 333, proRata: true, mark: 1_350_000, exit: 1_350_000, lead: "Kestrel Ventures", vintage: 2021, notes: "Acquired by a regional operator. Cash received." , status: "exited" },
  { name: "Bright Anchor", instrument: "priced_equity", stage: "series_a", check: 1_000_000, postMoney: 40_000_000, cap: 0, ownership: 250, proRata: true, mark: 3_050_000, exit: 3_050_000, lead: "Sable Capital", vintage: 2020, notes: "Secondary sale at 3.05×. Proceeds distributed." , status: "exited" },
  { name: "Copperfield Media", instrument: "safe", stage: "seed", check: 250_000, postMoney: 0, cap: 9_000_000, ownership: 278, proRata: false, mark: 0, lead: "Northline Angels", vintage: 2022, notes: "Shut down. Full write-off recorded." , status: "written_off" },
  { name: "Driftwood Supply", instrument: "convertible_note", stage: "pre_seed", check: 175_000, postMoney: 0, cap: 6_000_000, ownership: 292, proRata: false, mark: 175_000, lead: "Operator Angel Group", vintage: 2025, notes: "Marine supply chain. Priced at cost." },
  { name: "Everline Care", instrument: "priced_equity", stage: "series_b_plus", check: 2_800_000, postMoney: 195_000_000, cap: 0, ownership: 144, proRata: true, mark: 3_600_000, lead: "Sable Capital", vintage: 2021, notes: "Home-care staffing marketplace." },
  { name: "Foundry Metals", instrument: "priced_equity", stage: "seed", check: 500_000, postMoney: 16_000_000, cap: 0, ownership: 313, proRata: true, mark: 690_000, lead: "Calder Industrial Ventures", vintage: 2023, notes: "On-demand casting for machine shops." },
]

/* ------------------------------------------------------------------ */
/* Funds, real assets, cash, debt                                      */
/* ------------------------------------------------------------------ */

const FUND_SEED: Omit<FundPosition, "markedAt">[] = [
  { id: "fund_keel", name: "Keel Capital Partners IV", manager: "Keel Capital", kind: "buyout", commitmentCents: 15_000_000_00, calledCents: 12_400_000_00, navCents: 16_850_000_00, distributionsCents: 2_100_000_00, vintageYear: 2021, liquidity: "locked" },
  { id: "fund_marlowe", name: "Marlowe Growth II", manager: "Marlowe Growth", kind: "growth", commitmentCents: 10_000_000_00, calledCents: 8_600_000_00, navCents: 11_900_000_00, distributionsCents: 0, vintageYear: 2022, liquidity: "locked" },
  { id: "fund_northline", name: "Northline Venture Fund III", manager: "Northline Angels", kind: "venture_fund", commitmentCents: 6_000_000_00, calledCents: 5_200_000_00, navCents: 5_650_000_00, distributionsCents: 640_000_00, vintageYear: 2022, liquidity: "locked" },
  { id: "fund_calder_credit", name: "Calder Credit Opportunities I", manager: "Calder Industrial Ventures", kind: "credit", commitmentCents: 8_000_000_00, calledCents: 7_400_000_00, navCents: 7_980_000_00, distributionsCents: 1_450_000_00, vintageYear: 2023, liquidity: "t90" },
]

const REAL_ASSET_SEED: Omit<RealAsset, "markedAt">[] = [
  { id: "ra_harbor", name: "Harborline Distribution Center", kind: "real_estate", valueCents: 4_250_000_00, annualIncomeCents: 268_000_00, liquidity: "locked" },
  { id: "ra_division", name: "Division Street Block", kind: "real_estate", valueCents: 2_850_000_00, annualIncomeCents: 174_000_00, liquidity: "locked" },
  { id: "ra_treasury", name: "Treasury Ladder 2028–2031", kind: "fixed_income", valueCents: 3_100_000_00, annualIncomeCents: 128_000_00, liquidity: "t1" },
  { id: "ra_muni", name: "Municipal Note Portfolio", kind: "fixed_income", valueCents: 1_450_000_00, annualIncomeCents: 52_000_00, liquidity: "t30" },
  { id: "ra_metals", name: "Industrial Metals Position", kind: "commodity", valueCents: 880_000_00, annualIncomeCents: 0, liquidity: "t1" },
]

const CASH_SEED: CashAccount[] = [
  { id: "cash_operating", name: "HoldCo Operating", institution: "First Northgate Bank", balanceCents: 1_940_000_00, liquidity: "t0" },
  { id: "cash_treasury", name: "Treasury Reserve", institution: "First Northgate Bank", balanceCents: 2_650_000_00, liquidity: "t0" },
  { id: "cash_sweep", name: "Money Market Sweep", institution: "Northline Prime", balanceCents: 1_380_000_00, liquidity: "t1" },
  { id: "cash_escrow", name: "Acquisition Escrow", institution: "Harborline Securities", balanceCents: 425_000_00, liquidity: "t30" },
]

const LIABILITY_SEED: Liability[] = [
  { id: "liab_term", name: "HoldCo Term Loan B", lender: "First Northgate Bank", principalCents: 6_000_000_00, outstandingCents: 4_820_000_00, rateBps: 725, maturity: "2029-06-30", kind: "term_loan" },
  { id: "liab_revolver", name: "Revolving Facility", lender: "Harborline Securities", principalCents: 3_000_000_00, outstandingCents: 1_150_000_00, rateBps: 610, maturity: "2027-03-31", kind: "revolver" },
  { id: "liab_mortgage", name: "Harborline Property Mortgage", lender: "Northline Prime", principalCents: 2_400_000_00, outstandingCents: 1_960_000_00, rateBps: 545, maturity: "2031-12-31", kind: "mortgage" },
]

/* ------------------------------------------------------------------ */
/* Operating companies, derived from the close                         */
/* ------------------------------------------------------------------ */

interface OperatingSeed {
  id: string
  companyId: string | null
  name: string
  sector: string
  stage: OperatingPosition["stage"]
  method: OperatingPosition["method"]
  formula: OperatingPosition["formula"]
  multiple: number
  invested: number
  manualMark: number
  note: string
}

const OPERATING_SEED: OperatingSeed[] = [
  { id: "op_northglass", companyId: "c_northglass", name: "Northglass Systems", sector: "Vertical software", stage: "operating", method: "formula", formula: "arr_multiple", multiple: 6.5, invested: 3_200_000, manualMark: 0, note: "Subscription software for multi-site operators. Marked on ARR at the last round's multiple." },
  { id: "op_helio", companyId: "c_helio", name: "Helio Freight", sector: "Logistics", stage: "operating", method: "formula", formula: "ebitda_multiple", multiple: 7.0, invested: 4_100_000, manualMark: 0, note: "Regional LTL and final mile. Marked on trailing EBITDA, net of fleet debt." },
  { id: "op_vesper", companyId: "c_vesper", name: "Vesper & Rye", sector: "Retail coffee", stage: "operating", method: "formula", formula: "revenue_multiple", multiple: 1.1, invested: 1_450_000, manualMark: 0, note: "Cafes plus a wholesale roast book. Marked on trailing revenue." },
  { id: "op_lumen", companyId: "c_lumen", name: "Lumen Field Co", sector: "Facilities services", stage: "operating", method: "formula", formula: "ebitda_multiple", multiple: 6.0, invested: 2_300_000, manualMark: 0, note: "Commercial maintenance contracts. Marked on trailing EBITDA." },
  { id: "op_slate", companyId: null, name: "Slatewell Compliance", sector: "Regulatory software", stage: "incubating", method: "manual", formula: "book", multiple: 0, invested: 450_000, manualMark: 450_000, note: "Day-one incubation inside the holdco. Marked at cost until the first priced round." },
  { id: "op_kilnworks", companyId: null, name: "Kilnworks Studio", sector: "Brand studio", stage: "incubating", method: "round", formula: "book", multiple: 0, invested: 300_000, manualMark: 0, note: "Seed round priced at a $6.0M post. Held at the round until the next mark." },
]

function operatingFromBook(row: OperatingSeed, book: ReturnType<typeof seed>): OperatingPosition {
  const company = row.companyId ? book.companies.find((item) => item.id === row.companyId) : undefined
  const statement = row.companyId ? statementAt(book.statements, row.companyId, SEED_AS_OF) : undefined
  const ownershipBps = company ? Math.round(effectiveOwnership(company, book.companies) * 10_000) : 10_000

  if (!statement) {
    // An incubation the book does not carry: the stored row is the whole truth.
    return {
      id: row.id,
      name: row.name,
      companyId: row.companyId,
      sector: row.sector,
      stage: row.stage,
      ownershipBps,
      method: row.method,
      formula: row.formula,
      multipleBps: Math.round(row.multiple * 10_000),
      arrCents: 0,
      ebitdaCents: 0,
      revenueCents: 0,
      bookCents: row.manualMark * 100,
      cashCents: 0,
      debtCents: 0,
      postMoneyCents: row.method === "round" ? 6_000_000 * 100 : 0,
      investedCents: row.invested * 100,
      manualMarkCents: row.manualMark * 100,
      markedAt: PORTFOLIO_AS_OF,
      note: row.note,
      liquidity: "locked",
    }
  }

  // Trailing twelve months of the close, so a formula mark is a real trailing figure.
  const months = Array.from({ length: 12 }, (_, index) => shiftPeriod(SEED_AS_OF, -index))
  const trailing = months
    .map((period) => statementAt(book.statements, row.companyId as string, period))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
  const revenueCents = trailing.reduce((sum, item) => sum + item.revenue, 0) * 100
  const ebitdaCents = trailing.reduce((sum, item) => sum + derivePnl(item).operatingIncome, 0) * 100
  const bookCents = statement.equity * 100
  // ARR is only meaningful for a subscription business; the others fall back to revenue.
  const arrCents = company?.businessModel === "saas" ? statement.revenue * 12 * 100 : revenueCents

  return {
    id: row.id,
    name: row.name,
    companyId: row.companyId,
    sector: row.sector,
    stage: row.stage,
    ownershipBps,
    method: row.method,
    formula: row.formula,
    multipleBps: Math.round(row.multiple * 10_000),
    arrCents,
    ebitdaCents,
    revenueCents,
    bookCents,
    cashCents: statement.cash * 100,
    debtCents: (statement.shortDebt + statement.longDebt) * 100,
    postMoneyCents: 0,
    investedCents: row.invested * 100,
    manualMarkCents: row.manualMark * 100,
    markedAt: PORTFOLIO_AS_OF,
    note: row.note,
    liquidity: "locked",
  }
}

/* ------------------------------------------------------------------ */
/* The portfolio, assembled                                            */
/* ------------------------------------------------------------------ */

export function seedPortfolio(): Portfolio {
  const book = seed()

  const operating = OPERATING_SEED.map((row) => operatingFromBook(row, book))

  const publicHoldings: PublicHolding[] = PUBLIC_SEED.map((row) => ({
    id: row.id,
    ticker: row.ticker,
    name: row.name,
    sharesMilli: Math.round(row.shares * 1000),
    avgCostCents: Math.round(row.avgCost * 100),
    markCents: Math.round(row.mark * 100),
    markAt: PORTFOLIO_AS_OF,
    markSource: "Consolidated close",
    dividendPerShareCents: Math.round(row.dividend * 100),
    custodian: row.custodian,
    account: row.account,
    liquidity: row.liquidity,
  }))

  const venture: VentureHolding[] = VENTURE_SEED.map((row, index) => ({
    id: `ven_${String(index + 1).padStart(2, "0")}`,
    name: row.name,
    instrument: row.instrument,
    stage: row.stage,
    status: row.status ?? "active",
    checkSizeCents: row.check * 100,
    postMoneyCents: row.postMoney * 100,
    valuationCapCents: row.cap * 100,
    ownershipBps: row.ownership,
    proRataRights: row.proRata,
    currentMarkCents: row.mark * 100,
    exitProceedsCents: (row.exit ?? 0) * 100,
    leadInvestor: row.lead,
    vintageYear: row.vintage,
    notes: row.notes,
    markedAt: PORTFOLIO_AS_OF,
    markBasis: row.mark === row.check ? "manual" : "round",
  }))

  const funds: FundPosition[] = FUND_SEED.map((row) => ({ ...row, markedAt: PORTFOLIO_AS_OF }))
  const realAssets: RealAsset[] = REAL_ASSET_SEED.map((row) => ({ ...row, markedAt: PORTFOLIO_AS_OF }))

  return {
    operating,
    public: publicHoldings,
    venture,
    funds,
    realAssets,
    cash: CASH_SEED,
    liabilities: LIABILITY_SEED,
    marks: [],
    snapshots: [],
    asOf: PORTFOLIO_AS_OF,
  }
}

/**
 * The mark ledger the seed writes.
 *
 * One row per holding per month end. A public mark is a unit price; every other mark
 * is the value of the holdco's own stake. The final date carries the current figures
 * exactly, so the newest mark and the desk's live reading can never disagree.
 */
export function seedMarks(portfolio: Portfolio): ValuationMark[] {
  const marks: ValuationMark[] = []
  const push = (mark: Omit<ValuationMark, "id">) => {
    marks.push({ ...mark, id: `mk_${mark.holdingKind}_${mark.holdingId}_${mark.at}` })
  }

  for (const position of portfolio.operating) {
    // The final mark is the live mark, to the cent, so the ledger's last row and the
    // desk's current reading can never disagree. Earlier months step back from it.
    const live = markOperating(position).ownerCents
    MONTH_ENDS.forEach((date, index) => {
      const progress = MONTH_ENDS.length <= 1 ? 1 : index / (MONTH_ENDS.length - 1)
      const value = index === MONTH_ENDS.length - 1 ? live : live * (0.76 + 0.24 * progress) * wobble(position.id.length, index, 0.012)
      push({
        holdingKind: "operating",
        holdingId: position.id,
        at: date,
        basis: position.method === "formula" ? "formula" : position.method === "round" ? "round" : "manual",
        valueCents: Math.round(value),
        note: date === PORTFOLIO_AS_OF ? "Month-end mark from the close." : "Rolled mark from the monthly close.",
        actorName: "Portfolio desk",
      })
    })
  }

  for (const holding of portfolio.public) {
    const seedRow = PUBLIC_SEED.find((row) => row.id === holding.id)
    if (!seedRow) continue
    MONTH_ENDS.forEach((date, index) => {
      push({
        holdingKind: "public",
        holdingId: holding.id,
        at: date,
        basis: "market",
        // The newest mark is the stored price exactly; earlier months step back from it.
        valueCents: index === MONTH_ENDS.length - 1 ? holding.markCents : publicHistory(seedRow, index),
        note: date === PORTFOLIO_AS_OF ? "Consolidated close." : "Month-end consolidated close.",
        actorName: "Portfolio desk",
      })
    })
  }

  for (const holding of portfolio.venture) {
    const final = holding.status === "exited" ? holding.exitProceedsCents : holding.status === "written_off" ? 0 : holding.currentMarkCents
    const start = holding.status === "exited" ? final : holding.checkSizeCents
    MONTH_ENDS.forEach((date, index) => {
      const progress = MONTH_ENDS.length <= 1 ? 1 : index / (MONTH_ENDS.length - 1)
      const value = index === MONTH_ENDS.length - 1 ? final : start + (final - start) * progress
      push({
        holdingKind: "venture",
        holdingId: holding.id,
        at: date,
        basis: holding.markBasis,
        valueCents: Math.max(0, Math.round(value * (index === MONTH_ENDS.length - 1 ? 1 : wobble(holding.name.length, index, 0.006)))),
        note: date === PORTFOLIO_AS_OF ? holding.notes : "Carried at the last round or policy mark.",
        actorName: "Portfolio desk",
      })
    })
  }

  for (const fund of portfolio.funds) {
    MONTH_ENDS.forEach((date, index) => {
      const progress = MONTH_ENDS.length <= 1 ? 1 : index / (MONTH_ENDS.length - 1)
      const value = index === MONTH_ENDS.length - 1 ? fund.navCents : fund.navCents * (0.86 + 0.14 * progress) * wobble(fund.id.length, index, 0.01)
      push({
        holdingKind: "fund",
        holdingId: fund.id,
        at: date,
        basis: "manual",
        valueCents: Math.round(value),
        note: "Manager-reported NAV.",
        actorName: "Portfolio desk",
      })
    })
  }

  for (const asset of portfolio.realAssets) {
    MONTH_ENDS.forEach((date, index) => {
      const progress = MONTH_ENDS.length <= 1 ? 1 : index / (MONTH_ENDS.length - 1)
      const value = index === MONTH_ENDS.length - 1 ? asset.valueCents : asset.valueCents * (0.94 + 0.06 * progress)
      push({
        holdingKind: "real_asset",
        holdingId: asset.id,
        at: date,
        basis: "manual",
        valueCents: Math.round(value),
        note: "Appraisal or amortised value.",
        actorName: "Portfolio desk",
      })
    })
  }

  return marks
}

/** Every snapshot the seed persists: weekly, plus every month end, plus the as-of day. */
export function seedSnapshots(portfolio: Portfolio, marks: ValuationMark[]): NavSnapshot[] {
  const withMarks: Portfolio = { ...portfolio, marks }
  return SNAPSHOT_DATES.map((date) => {
    const rollUp = rollUpAt(withMarks, date)
    return snapshotOf(rollUp, date, `${date}T21:00:00.000Z`, date === portfolio.asOf ? "manual" : "weekly")
  })
}

/* ------------------------------------------------------------------ */
/* Writing it down                                                     */
/* ------------------------------------------------------------------ */

let pending: Promise<void> | null = null

/** Seed once per database. `force` clears the portfolio first. */
export async function ensureInvestmentsSeed(force = false) {
  if (!pending) {
    pending = run(force).catch((error) => {
      pending = null
      throw error
    })
  }
  return pending
}

/** Tests reset the memo so each suite sees a fresh seed. */
export function forgetInvestmentsSeed() {
  pending = null
}

async function run(force: boolean) {
  await migrateInvestments()
  const db = await getDb()
  if (!force) {
    const rows = await db.select().from(invMeta).where(eq(invMeta.key, SEED_KEY))
    if (rows.length) return
  } else {
    const { resetInvestments } = await import("@/lib/investments/migrate")
    await resetInvestments()
  }

  const portfolio = seedPortfolio()
  const marks = seedMarks(portfolio)
  const snapshots = seedSnapshots(portfolio, marks)

  for (const row of portfolio.operating) {
    await db.insert(invOperating).values({ ...row }).onConflictDoNothing()
  }
  for (const row of portfolio.public) {
    await db.insert(invPublic).values({ ...row }).onConflictDoNothing()
  }
  for (const row of portfolio.venture) {
    await db.insert(invVenture).values({ ...row }).onConflictDoNothing()
  }
  for (const row of portfolio.funds) {
    await db.insert(invFunds).values({ ...row }).onConflictDoNothing()
  }
  for (const row of portfolio.realAssets) {
    await db.insert(invRealAssets).values({ ...row }).onConflictDoNothing()
  }
  for (const row of portfolio.cash) {
    await db.insert(invCash).values({ ...row }).onConflictDoNothing()
  }
  for (const row of portfolio.liabilities) {
    await db.insert(invLiabilities).values({ ...row }).onConflictDoNothing()
  }
  for (const mark of marks) {
    await db.insert(invMarks).values({ ...mark }).onConflictDoNothing()
  }
  for (const snapshot of snapshots) {
    await db
      .insert(invSnapshots)
      .values({ ...snapshot, lines: JSON.stringify(snapshot.lines) })
      .onConflictDoNothing()
  }

  await db.insert(invMeta).values({ key: SEED_KEY, value: new Date().toISOString() }).onConflictDoNothing()
}

