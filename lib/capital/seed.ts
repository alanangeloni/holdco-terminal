import { getDb } from "@/lib/db/client"
import { capitalLedger, capitalMeta, capitalPool, dealTargets, incubations } from "@/lib/db/capital-schema"
import { migrateCapital } from "@/lib/db/capital-migrate"
import { newId } from "@/lib/ops/types"
import { DEFAULT_POOL } from "./types"
import type { DiligenceKey } from "@/lib/deals/types"

/**
 * The demo book for the capital and deals desks.
 *
 * One pool, a ledger of sweeps and loans, a niche acquisition pipeline, and a studio
 * of theses. It seeds once per database, guarded by a marker row, so a reviewer's
 * edits survive a restart. Every name and figure is fictional and belongs to this
 * book: nothing here is a real target, a real fund, or a real price.
 */

export const CAPITAL_SEED_KEY = "capital_seed_v1"

export const SEED_POOL_ID = "pool"

export interface SeedLedgerRow {
  id: string
  kind: "sweep" | "dividend" | "loan" | "injection"
  direction: "upstream" | "downstream"
  counterparty: string
  companyId: string | null
  principal: number
  rateBps: number
  balance: number
  status: "active" | "settled" | "scheduled"
  effectiveDate: string
  note: string
}

export const SEED_LEDGER: SeedLedgerRow[] = [
  {
    id: "cp_led_ng_q1",
    kind: "sweep",
    direction: "upstream",
    counterparty: "Northglass Systems",
    companyId: "c_northglass",
    principal: 480_000,
    rateBps: 0,
    balance: 0,
    status: "settled",
    effectiveDate: "2026-01-31",
    note: "Quarterly sweep of operating cash above the 90-day reserve.",
  },
  {
    id: "cp_led_ng_q2",
    kind: "sweep",
    direction: "upstream",
    counterparty: "Northglass Systems",
    companyId: "c_northglass",
    principal: 525_000,
    rateBps: 0,
    balance: 0,
    status: "settled",
    effectiveDate: "2026-04-30",
    note: "Second sweep. Reserve held at the same level.",
  },
  {
    id: "cp_led_ng_q3",
    kind: "sweep",
    direction: "upstream",
    counterparty: "Northglass Systems",
    companyId: "c_northglass",
    principal: 610_000,
    rateBps: 0,
    balance: 0,
    status: "settled",
    effectiveDate: "2026-07-31",
    note: "Sweep lifted with the renewal cohort; reserve unchanged.",
  },
  {
    id: "cp_led_lf_div",
    kind: "dividend",
    direction: "upstream",
    counterparty: "Lumen Field Co",
    companyId: "c_lumen",
    principal: 240_000,
    rateBps: 0,
    balance: 0,
    status: "settled",
    effectiveDate: "2026-06-15",
    note: "Distribution on the holdco's 70% interest.",
  },
  {
    id: "cp_led_hf_div",
    kind: "dividend",
    direction: "upstream",
    counterparty: "Helio Freight",
    companyId: "c_helio",
    principal: 160_000,
    rateBps: 0,
    balance: 0,
    status: "settled",
    effectiveDate: "2026-08-20",
    note: "Distribution on the holdco's 80% interest.",
  },
  {
    id: "cp_led_at_div",
    kind: "dividend",
    direction: "upstream",
    counterparty: "Atlas Field Notes",
    companyId: "c_atlas",
    principal: 95_000,
    rateBps: 0,
    balance: 0,
    status: "settled",
    effectiveDate: "2026-09-10",
    note: "Subscription book threw off cash after the contributor payout.",
  },
  {
    id: "cp_led_vr_loan",
    kind: "loan",
    direction: "downstream",
    counterparty: "Vesper & Rye",
    companyId: "c_vesper",
    principal: 350_000,
    rateBps: 650,
    balance: 290_000,
    status: "active",
    effectiveDate: "2026-03-01",
    note: "Wholesale bridge. Monthly amortisation, no prepayment penalty.",
  },
  {
    id: "cp_led_lf_loan",
    kind: "loan",
    direction: "downstream",
    counterparty: "Lumen Field Co",
    companyId: "c_lumen",
    principal: 200_000,
    rateBps: 575,
    balance: 150_000,
    status: "active",
    effectiveDate: "2026-02-15",
    note: "Truck and equipment refresh at the Austin yard.",
  },
  {
    id: "cp_led_kc_inj",
    kind: "injection",
    direction: "downstream",
    counterparty: "Kite & Co",
    companyId: "c_kite",
    principal: 120_000,
    rateBps: 0,
    balance: 120_000,
    status: "active",
    effectiveDate: "2026-05-01",
    note: "Studio bench for the outside-retainer build. No coupon.",
  },
  {
    id: "cp_led_ng_sched",
    kind: "sweep",
    direction: "upstream",
    counterparty: "Northglass Systems",
    companyId: "c_northglass",
    principal: 640_000,
    rateBps: 0,
    balance: 0,
    status: "scheduled",
    effectiveDate: "2026-12-31",
    note: "Fourth sweep, scheduled against the December close.",
  },
]

export interface SeedDeal {
  id: string
  name: string
  niche: string
  stage: "sourced" | "screening" | "diligence" | "loi" | "closing" | "integrated" | "passed"
  arr: number
  ebitda: number
  churnBps: number
  askingPrice: number
  owner: string
  sellerFinancingBps: number
  debtBps: number
  interestBps: number
  arrGrowthBps: number
  marginExpansionBps: number
  exitMultipleBps: number
  holdYears: number
  diligence: Record<DiligenceKey, boolean>
  notes: string
}

const full = { financial: true, tech: true, legal: true, concentration: true, churn: true }
const most = { financial: true, tech: true, legal: true, concentration: false, churn: true }
const half = { financial: true, tech: true, legal: false, concentration: false, churn: false }
const early = { financial: false, tech: true, legal: false, concentration: false, churn: false }
const none = { financial: false, tech: false, legal: false, concentration: false, churn: false }

export const SEED_DEALS: SeedDeal[] = [
  {
    id: "dl_meridian",
    name: "Meridian Queue",
    niche: "Appointment scheduling for dental groups",
    stage: "sourced",
    arr: 1_450_000,
    ebitda: 410_000,
    churnBps: 110,
    askingPrice: 3_900_000,
    owner: "Imani Brooks",
    sellerFinancingBps: 1500,
    debtBps: 4500,
    interestBps: 875,
    arrGrowthBps: 1400,
    marginExpansionBps: 150,
    exitMultipleBps: 75000,
    holdYears: 5,
    diligence: none,
    notes: "Founder-led, three hundred and forty group practices. The scheduling loop is the whole product.",
  },
  {
    id: "dl_vellum",
    name: "Vellum Ledger",
    niche: "Trust accounting for small law firms",
    stage: "screening",
    arr: 980_000,
    ebitda: 268_000,
    churnBps: 145,
    askingPrice: 2_450_000,
    owner: "Imani Brooks",
    sellerFinancingBps: 2000,
    debtBps: 4000,
    interestBps: 900,
    arrGrowthBps: 900,
    marginExpansionBps: 200,
    exitMultipleBps: 70000,
    holdYears: 5,
    diligence: early,
    notes: "Compliance-adjacent, so renewals are sticky, but the trust rules differ by state.",
  },
  {
    id: "dl_tessera",
    name: "Tessera Claims",
    niche: "First-notice intake for regional insurers",
    stage: "screening",
    arr: 2_100_000,
    ebitda: 520_000,
    churnBps: 165,
    askingPrice: 6_800_000,
    owner: "Elena Voss",
    sellerFinancingBps: 1000,
    debtBps: 5000,
    interestBps: 925,
    arrGrowthBps: 700,
    marginExpansionBps: 100,
    exitMultipleBps: 65000,
    holdYears: 5,
    diligence: early,
    notes: "Two carriers are most of the book. The concentration has to be priced, not waved through.",
  },
  {
    id: "dl_fieldline",
    name: "Fieldline Inspect",
    niche: "Inspection workflow for utility contractors",
    stage: "diligence",
    arr: 1_720_000,
    ebitda: 495_000,
    churnBps: 95,
    askingPrice: 4_650_000,
    owner: "Priya Raman",
    sellerFinancingBps: 1750,
    debtBps: 4250,
    interestBps: 850,
    arrGrowthBps: 1550,
    marginExpansionBps: 250,
    exitMultipleBps: 78000,
    holdYears: 5,
    diligence: half,
    notes: "Field crews live in the app. The risk is the integration with the two dispatch systems it sits beside.",
  },
  {
    id: "dl_harbor",
    name: "Harbor Permit",
    niche: "Permit and licence tracking for municipalities",
    stage: "loi",
    arr: 2_640_000,
    ebitda: 690_000,
    churnBps: 65,
    askingPrice: 7_200_000,
    owner: "Samir Iqbal",
    sellerFinancingBps: 2500,
    debtBps: 4500,
    interestBps: 825,
    arrGrowthBps: 1100,
    marginExpansionBps: 300,
    exitMultipleBps: 80000,
    holdYears: 6,
    diligence: most,
    notes: "Municipal budgets are slow but they do not churn. Renewal cycle is annual and legislated.",
  },
  {
    id: "dl_slate",
    name: "Slate Route",
    niche: "Route planning for waste haulers",
    stage: "closing",
    arr: 3_150_000,
    ebitda: 840_000,
    churnBps: 80,
    askingPrice: 9_400_000,
    owner: "Ruth Okonkwo",
    sellerFinancingBps: 2000,
    debtBps: 5000,
    interestBps: 875,
    arrGrowthBps: 1250,
    marginExpansionBps: 200,
    exitMultipleBps: 78000,
    holdYears: 5,
    diligence: full,
    notes: "Dispatch is the moat. Contracts run five years and follow the routes, not the logo.",
  },
  {
    id: "dl_quarry",
    name: "Quarry Signals",
    niche: "Telemetry for aggregate plants",
    stage: "integrated",
    arr: 1_180_000,
    ebitda: 352_000,
    churnBps: 90,
    askingPrice: 2_950_000,
    owner: "Helen Brooks",
    sellerFinancingBps: 1500,
    debtBps: 4500,
    interestBps: 800,
    arrGrowthBps: 1050,
    marginExpansionBps: 150,
    exitMultipleBps: 72000,
    holdYears: 5,
    diligence: full,
    notes: "Closed in the second quarter and folded into the industrial software line.",
  },
  {
    id: "dl_parlor",
    name: "Parlor Register",
    niche: "Point of sale for independent salons",
    stage: "passed",
    arr: 610_000,
    ebitda: 92_000,
    churnBps: 340,
    askingPrice: 1_850_000,
    owner: "Owen Blake",
    sellerFinancingBps: 0,
    debtBps: 0,
    interestBps: 0,
    arrGrowthBps: 200,
    marginExpansionBps: 0,
    exitMultipleBps: 50000,
    holdYears: 5,
    diligence: early,
    notes: "Passed: churn is structural and the price assumes a retention the cohort does not show.",
  },
]

export interface SeedIncubation {
  id: string
  name: string
  thesis: string
  lead: string
  stage: "concept" | "validation" | "mvp" | "first10k" | "spinout" | "sunset"
  capitalCap: number
  spent: number
  weeklyMrr: number
  weeklyUsers: number
  killCriteria: string
  notes: string
}

export const SEED_INCUBATIONS: SeedIncubation[] = [
  {
    id: "inc_yield",
    name: "Yield Ledger",
    thesis: "Benchmark occupancy and rate data for self-storage operators, sold as a subscription to the operators who report into it.",
    lead: "Imani Brooks",
    stage: "concept",
    capitalCap: 250_000,
    spent: 18_000,
    weeklyMrr: 0,
    weeklyUsers: 0,
    killCriteria: "Fewer than twenty operators willing to share data after thirty interviews.",
    notes: "Two interviews done. The buyer is the operator, not the lender.",
  },
  {
    id: "inc_lane",
    name: "Lane Signal",
    thesis: "Spot-rate intelligence for small freight brokers, priced per lane and refreshed weekly.",
    lead: "Priya Raman",
    stage: "validation",
    capitalCap: 400_000,
    spent: 96_000,
    weeklyMrr: 1_800,
    weeklyUsers: 42,
    killCriteria: "No broker pays for a second month without a manual report attached.",
    notes: "Nine brokers on a paid pilot. Two renewed without a call.",
  },
  {
    id: "inc_permitdesk",
    name: "Permit Desk",
    thesis: "A compliance calendar for contractors: every permit, every renewal, one queue.",
    lead: "Samir Iqbal",
    stage: "mvp",
    capitalCap: 600_000,
    spent: 388_000,
    weeklyMrr: 5_400,
    weeklyUsers: 210,
    killCriteria: "Renewal reminders alone do not stop a lapse in a live pilot.",
    notes: "Build is two engineers and a designer. The calendar is the product.",
  },
  {
    id: "inc_shift",
    name: "Shift Roster",
    thesis: "Scheduling for multi-site clinics where the licence, not the person, is the constraint.",
    lead: "Elena Voss",
    stage: "first10k",
    capitalCap: 750_000,
    spent: 612_000,
    weeklyMrr: 9_600,
    weeklyUsers: 480,
    killCriteria: "Under ten thousand a month by the end of the second quarter.",
    notes: "One site group is live. The second is in onboarding.",
  },
  {
    id: "inc_quiet",
    name: "Quiet Meter",
    thesis: "Usage analytics for property managers who bill utilities back to tenants.",
    lead: "Ruth Okonkwo",
    stage: "spinout",
    capitalCap: 900_000,
    spent: 845_000,
    weeklyMrr: 14_800,
    weeklyUsers: 760,
    killCriteria: "A general manager has not been hired by the spin-out review.",
    notes: "General manager identified. Books are being opened for the spin-out.",
  },
  {
    id: "inc_bench",
    name: "Bench Note",
    thesis: "A paid newsletter for studio operations, on the theory that the audience would become a product.",
    lead: "Owen Blake",
    stage: "sunset",
    capitalCap: 180_000,
    spent: 176_000,
    weeklyMrr: 900,
    weeklyUsers: 130,
    killCriteria: "Under four thousand a month of recurring revenue after two quarters.",
    notes: "Sunset: the audience was real and the willingness to pay was not.",
  },
]

/** Seed once, guarded by a marker row. `force` is for the test suite only. */
export async function seedCapital(force = false): Promise<{ seeded: boolean }> {
  await migrateCapital()
  const db = await getDb()
  const marker = await db.select().from(capitalMeta)
  if (marker.length && !force) return { seeded: false }
  if (force) {
    await db.delete(capitalLedger)
    await db.delete(dealTargets)
    await db.delete(incubations)
    await db.delete(capitalPool)
    await db.delete(capitalMeta)
  }

  const stamp = new Date()
  await db.insert(capitalPool).values({
    id: SEED_POOL_ID,
    deployableCash: DEFAULT_POOL.deployableCash,
    targetRoicBps: Math.round(DEFAULT_POOL.targetRoic * 10_000),
    targetIrrBps: Math.round(DEFAULT_POOL.targetIrr * 10_000),
    updatedAt: stamp,
  })

  for (const row of SEED_LEDGER) {
    await db.insert(capitalLedger).values({
      id: row.id,
      kind: row.kind,
      direction: row.direction,
      counterparty: row.counterparty,
      companyId: row.companyId,
      principal: row.principal,
      rateBps: row.rateBps,
      balance: row.balance,
      status: row.status,
      effectiveDate: row.effectiveDate,
      note: row.note,
      createdAt: stamp,
      updatedAt: stamp,
    })
  }

  for (const row of SEED_DEALS) {
    await db.insert(dealTargets).values({
      id: row.id,
      name: row.name,
      niche: row.niche,
      stage: row.stage,
      arr: row.arr,
      ebitda: row.ebitda,
      churnBps: row.churnBps,
      askingPrice: row.askingPrice,
      owner: row.owner,
      sellerFinancingBps: row.sellerFinancingBps,
      debtBps: row.debtBps,
      interestBps: row.interestBps,
      arrGrowthBps: row.arrGrowthBps,
      marginExpansionBps: row.marginExpansionBps,
      exitMultipleBps: row.exitMultipleBps,
      holdYears: row.holdYears,
      dFinancial: row.diligence.financial,
      dTech: row.diligence.tech,
      dLegal: row.diligence.legal,
      dConcentration: row.diligence.concentration,
      dChurn: row.diligence.churn,
      notes: row.notes,
      createdAt: stamp,
      updatedAt: stamp,
    })
  }

  for (const row of SEED_INCUBATIONS) {
    await db.insert(incubations).values({
      id: row.id,
      name: row.name,
      thesis: row.thesis,
      lead: row.lead,
      stage: row.stage,
      capitalCap: row.capitalCap,
      spent: row.spent,
      weeklyMrr: row.weeklyMrr,
      weeklyUsers: row.weeklyUsers,
      killCriteria: row.killCriteria,
      notes: row.notes,
      spunOutCompanyId: null,
      createdAt: stamp,
      updatedAt: stamp,
    })
  }

  await db.insert(capitalMeta).values({ key: CAPITAL_SEED_KEY, value: new Date().toISOString() })
  return { seeded: true }
}

/** A fresh id for a row a reviewer creates, namespaced to its collection. */
export function capitalRowId(prefix: string) {
  return newId(prefix)
}
