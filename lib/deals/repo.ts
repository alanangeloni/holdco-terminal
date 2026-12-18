import { desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { dealTargets, incubations } from "@/lib/db/capital-schema"
import { migrateCapital } from "@/lib/db/capital-migrate"
import { badRequest, forbidden, isHoldcoWide, notFound, type Principal } from "@/lib/ops/access"
import { newId } from "@/lib/ops/types"
import { seedCapital } from "@/lib/capital/seed"
import {
  burnReading,
  canMoveAcquisition,
  canMoveIncubation,
  dealScore,
  diligenceProgress,
  graduatedCompanyId,
  normaliseDealInput,
  normaliseIncubationInput,
  runRate,
  underwrite,
} from "./model"
import {
  ACQUISITION_STAGES,
  DILIGENCE_KEYS,
  INCUBATION_STAGES,
  type AcquisitionStage,
  type DealRecord,
  type DiligenceKey,
  type IncubationRecord,
  type IncubationStage,
} from "./types"

/**
 * The deals repository.
 *
 * The pipeline and the studio are holdco-level books: a target's price, a thesis's
 * cap, and what the holdco has spent on either are not a company's records. So the
 * wall is the same one the capital desk uses — holdco owners and admins only — and
 * it is asserted before any row is read.
 *
 * Server-only.
 */

export function assertDeals(principal: Principal | null | undefined): Principal {
  if (!principal) throw forbidden("The deals desk is limited to holdco owners and admins.")
  if (!isHoldcoWide(principal)) throw forbidden("The deals desk is limited to holdco owners and admins.")
  return principal
}

/* ------------------------------------------------------------------ */
/* Acquisitions                                                       */
/* ------------------------------------------------------------------ */

function toDeal(row: typeof dealTargets.$inferSelect): DealRecord {
  return {
    id: row.id,
    name: row.name,
    niche: row.niche,
    stage: row.stage as AcquisitionStage,
    arr: row.arr,
    ebitda: row.ebitda,
    churn: row.churnBps / 10_000,
    askingPrice: row.askingPrice,
    owner: row.owner,
    score: dealScore({
      arr: row.arr,
      ebitda: row.ebitda,
      churn: row.churnBps / 10_000,
      askingPrice: row.askingPrice,
      arrGrowth: row.arrGrowthBps / 10_000,
      diligence: {
        financial: row.dFinancial,
        tech: row.dTech,
        legal: row.dLegal,
        concentration: row.dConcentration,
        churn: row.dChurn,
      },
    }),
    sellerFinancingPct: row.sellerFinancingBps / 10_000,
    debtPct: row.debtBps / 10_000,
    interestRate: row.interestBps / 10_000,
    arrGrowth: row.arrGrowthBps / 10_000,
    marginExpansion: row.marginExpansionBps / 10_000,
    exitMultiple: row.exitMultipleBps / 10_000,
    holdYears: row.holdYears,
    diligence: {
      financial: row.dFinancial,
      tech: row.dTech,
      legal: row.dLegal,
      concentration: row.dConcentration,
      churn: row.dChurn,
    },
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function listDeals(principal: Principal): Promise<DealRecord[]> {
  assertDeals(principal)
  await migrateCapital()
  await seedCapital()
  const db = await getDb()
  const rows = await db.select().from(dealTargets).orderBy(desc(dealTargets.updatedAt))
  return rows.map(toDeal)
}

export async function getDeal(principal: Principal, id: string): Promise<DealRecord> {
  assertDeals(principal)
  await migrateCapital()
  const db = await getDb()
  const [row] = await db.select().from(dealTargets).where(eq(dealTargets.id, id))
  if (!row) throw notFound("That target is not on the pipeline.")
  return toDeal(row)
}

export async function createDeal(principal: Principal, input: Partial<DealRecord>): Promise<DealRecord> {
  assertDeals(principal)
  await migrateCapital()
  const clean = normaliseDealInput(input)
  const db = await getDb()
  const stamp = new Date()
  const id = newId("dl")
  await db.insert(dealTargets).values({ id, ...dealColumns(clean), createdAt: stamp, updatedAt: stamp })
  return getDeal(principal, id)
}

export async function updateDeal(principal: Principal, id: string, input: Partial<DealRecord>): Promise<DealRecord> {
  assertDeals(principal)
  await migrateCapital()
  const current = await getDeal(principal, id)
  const merged = normaliseDealInput({ ...current, ...input })
  const db = await getDb()
  await db.update(dealTargets).set({ ...dealColumns(merged), updatedAt: new Date() }).where(eq(dealTargets.id, id))
  return getDeal(principal, id)
}

export async function deleteDeal(principal: Principal, id: string): Promise<{ deleted: boolean }> {
  assertDeals(principal)
  await migrateCapital()
  const db = await getDb()
  const [existing] = await db.select().from(dealTargets).where(eq(dealTargets.id, id))
  if (!existing) throw notFound("That target is not on the pipeline.")
  await db.delete(dealTargets).where(eq(dealTargets.id, id))
  return { deleted: true }
}

/**
 * Move a card between stages.
 *
 * The rule is checked on the server, not only on the board: a drag is a request, and
 * a request can be crafted. A stage that the board would not allow is a 400 with the
 * reason, so the client cannot skip diligence by posting straight to `closing`.
 */
export async function moveDeal(principal: Principal, id: string, to: AcquisitionStage): Promise<DealRecord> {
  assertDeals(principal)
  const current = await getDeal(principal, id)
  if (!ACQUISITION_STAGES.includes(to)) throw badRequest("That is not a stage on this pipeline.")
  if (!canMoveAcquisition(current.stage, to)) {
    throw badRequest(`A target cannot move from ${current.stage} to ${to}. Move it one stage at a time, or pass it.`)
  }
  const db = await getDb()
  await db.update(dealTargets).set({ stage: to, updatedAt: new Date() }).where(eq(dealTargets.id, id))
  return getDeal(principal, id)
}

/** Tick or untick one diligence line. */
export async function setDiligence(principal: Principal, id: string, key: DiligenceKey, done: boolean): Promise<DealRecord> {
  assertDeals(principal)
  const current = await getDeal(principal, id)
  if (!DILIGENCE_KEYS.includes(key)) throw badRequest("That is not a diligence line.")
  return updateDeal(principal, id, { ...current, diligence: { ...current.diligence, [key]: done } })
}

function dealColumns(input: ReturnType<typeof normaliseDealInput>) {
  return {
    name: input.name,
    niche: input.niche,
    stage: input.stage,
    arr: input.arr,
    ebitda: input.ebitda,
    churnBps: Math.round(input.churn * 10_000),
    askingPrice: input.askingPrice,
    owner: input.owner,
    sellerFinancingBps: Math.round(input.sellerFinancingPct * 10_000),
    debtBps: Math.round(input.debtPct * 10_000),
    interestBps: Math.round(input.interestRate * 10_000),
    arrGrowthBps: Math.round(input.arrGrowth * 10_000),
    marginExpansionBps: Math.round(input.marginExpansion * 10_000),
    exitMultipleBps: Math.round(input.exitMultiple * 10_000),
    holdYears: input.holdYears,
    dFinancial: input.diligence.financial,
    dTech: input.diligence.tech,
    dLegal: input.diligence.legal,
    dConcentration: input.diligence.concentration,
    dChurn: input.diligence.churn,
    notes: input.notes,
  }
}

/* ------------------------------------------------------------------ */
/* Incubations                                                        */
/* ------------------------------------------------------------------ */

function toIncubation(row: typeof incubations.$inferSelect): IncubationRecord {
  return {
    id: row.id,
    name: row.name,
    thesis: row.thesis,
    lead: row.lead,
    stage: row.stage as IncubationStage,
    capitalCap: row.capitalCap,
    spent: row.spent,
    weeklyMrr: row.weeklyMrr,
    weeklyUsers: row.weeklyUsers,
    killCriteria: row.killCriteria,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    spunOutCompanyId: row.spunOutCompanyId,
  }
}

export async function listIncubations(principal: Principal): Promise<IncubationRecord[]> {
  assertDeals(principal)
  await migrateCapital()
  await seedCapital()
  const db = await getDb()
  const rows = await db.select().from(incubations).orderBy(desc(incubations.updatedAt))
  return rows.map(toIncubation)
}

export async function getIncubation(principal: Principal, id: string): Promise<IncubationRecord> {
  assertDeals(principal)
  await migrateCapital()
  const db = await getDb()
  const [row] = await db.select().from(incubations).where(eq(incubations.id, id))
  if (!row) throw notFound("That thesis is not in the lab.")
  return toIncubation(row)
}

export async function createIncubation(principal: Principal, input: Partial<IncubationRecord>): Promise<IncubationRecord> {
  assertDeals(principal)
  await migrateCapital()
  const clean = normaliseIncubationInput(input)
  const db = await getDb()
  const stamp = new Date()
  const id = newId("inc")
  await db.insert(incubations).values({ id, ...incubationColumns(clean), spunOutCompanyId: null, createdAt: stamp, updatedAt: stamp })
  return getIncubation(principal, id)
}

export async function updateIncubation(principal: Principal, id: string, input: Partial<IncubationRecord>): Promise<IncubationRecord> {
  assertDeals(principal)
  await migrateCapital()
  const current = await getIncubation(principal, id)
  const merged = normaliseIncubationInput({ ...current, ...input })
  const db = await getDb()
  await db.update(incubations).set({ ...incubationColumns(merged), updatedAt: new Date() }).where(eq(incubations.id, id))
  return getIncubation(principal, id)
}

export async function deleteIncubation(principal: Principal, id: string): Promise<{ deleted: boolean }> {
  assertDeals(principal)
  await migrateCapital()
  const db = await getDb()
  const [existing] = await db.select().from(incubations).where(eq(incubations.id, id))
  if (!existing) throw notFound("That thesis is not in the lab.")
  await db.delete(incubations).where(eq(incubations.id, id))
  return { deleted: true }
}

/** Move a thesis between stages, under the same one-step rule as the board. */
export async function moveIncubation(principal: Principal, id: string, to: IncubationStage): Promise<IncubationRecord> {
  assertDeals(principal)
  const current = await getIncubation(principal, id)
  if (!INCUBATION_STAGES.includes(to)) throw badRequest("That is not a stage in the lab.")
  if (!canMoveIncubation(current.stage, to)) {
    throw badRequest(`A thesis cannot move from ${current.stage} to ${to}. Move it one stage at a time, or sunset it.`)
  }
  const db = await getDb()
  await db.update(incubations).set({ stage: to, updatedAt: new Date() }).where(eq(incubations.id, id))
  return getIncubation(principal, id)
}

/**
 * Graduate a thesis to an operating company.
 *
 * The studio records the company id it spun out, moves the card to `spin-out ready`
 * if it was not already there, and returns the name and the books to open under. It
 * deliberately does not create the company: companies are opened through the Books
 * layer, which owns the chart of accounts, the opening journal and the ledger. Two
 * ways to create a company would be one too many, so graduation is a record of the
 * decision and a handoff to that one path.
 */
export async function graduateIncubation(principal: Principal, id: string): Promise<{ record: IncubationRecord; companyId: string; companyName: string }> {
  assertDeals(principal)
  const current = await getIncubation(principal, id)
  if (current.stage === "sunset") throw badRequest("A sunset thesis cannot graduate. Reopen it first.")
  const companyId = current.spunOutCompanyId ?? graduatedCompanyId(current)
  const db = await getDb()
  await db
    .update(incubations)
    .set({ spunOutCompanyId: companyId, stage: current.stage === "spinout" ? current.stage : "spinout", updatedAt: new Date() })
    .where(eq(incubations.id, id))
  return { record: await getIncubation(principal, id), companyId, companyName: current.name }
}

function incubationColumns(input: ReturnType<typeof normaliseIncubationInput>) {
  return {
    name: input.name,
    thesis: input.thesis,
    lead: input.lead,
    stage: input.stage,
    capitalCap: input.capitalCap,
    spent: input.spent,
    weeklyMrr: input.weeklyMrr,
    weeklyUsers: input.weeklyUsers,
    killCriteria: input.killCriteria,
    notes: input.notes,
  }
}

/* ------------------------------------------------------------------ */
/* The whole desk                                                     */
/* ------------------------------------------------------------------ */

export interface DealCard extends DealRecord {
  underwriting: ReturnType<typeof underwrite>
  progress: ReturnType<typeof diligenceProgress>
}

export interface IncubationCard extends IncubationRecord {
  burn: ReturnType<typeof burnReading>
  runRate: number
}

export interface DealsPayload {
  deals: DealCard[]
  incubations: IncubationCard[]
}

/** Everything the deals desk draws, in one payload. */
export async function buildDealsPayload(principal: Principal): Promise<DealsPayload> {
  assertDeals(principal)
  const deals = await listDeals(principal)
  const theses = await listIncubations(principal)
  return {
    deals: deals.map((deal) => ({
      ...deal,
      underwriting: underwrite(deal),
      progress: diligenceProgress(deal),
    })),
    incubations: theses.map((record) => ({
      ...record,
      burn: burnReading(record.spent, record.capitalCap),
      runRate: runRate(record.weeklyMrr),
    })),
  }
}
