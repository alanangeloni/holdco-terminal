import { desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { capitalLedger, capitalPool } from "@/lib/db/capital-schema"
import { migrateCapital } from "@/lib/db/capital-migrate"
import { badRequest, forbidden, isHoldcoWide, notFound, type Principal } from "@/lib/ops/access"
import { newId } from "@/lib/ops/types"
import {
  annualInterest,
  dividendsIn,
  downstreamOutstanding as downstreamBalance,
  interestIncome,
  leagueTable,
  netCashFlow,
  poolSummary,
  principalRepaid,
  sweptIn,
} from "./model"
import { operatorsFromBook, poolCompaniesFromBook } from "./operators"
import { seedCapital, SEED_POOL_ID } from "./seed"
import { LEDGER_KINDS, LEDGER_STATUSES, type LedgerInput, type LedgerKind, type LedgerRow, type LedgerStatus, type OperatorRow, type OperatorScore, type PoolSettings, type PoolSummary } from "./types"
import { seed } from "@/lib/seed"

/**
 * The capital repository.
 *
 * Every read and write starts with the holdco wall. The capital pool is a
 * holdco-level figure — it is the free cash flow of the whole holding company — so a
 * company member has no version of it that is theirs: the desk is refused, not
 * narrowed. `assertCapital` is the first statement in every exported function, so a
 * route that forgets to check still fails closed.
 *
 * Server-only.
 */

export function assertCapital(principal: Principal | null | undefined): Principal {
  if (!principal) throw forbidden("The capital desk is limited to holdco owners and admins.")
  if (!isHoldcoWide(principal)) throw forbidden("The capital desk is limited to holdco owners and admins.")
  return principal
}

/** A pool row as the desk reads it. */
export interface PoolRow {
  deployableCash: number
  targetRoic: number
  targetIrr: number
  updatedAt: string
}

function toPool(row: typeof capitalPool.$inferSelect): PoolRow {
  return {
    deployableCash: row.deployableCash,
    targetRoic: row.targetRoicBps / 10_000,
    targetIrr: row.targetIrrBps / 10_000,
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function getPool(principal: Principal): Promise<PoolRow> {
  assertCapital(principal)
  await migrateCapital()
  await seedCapital()
  const db = await getDb()
  const [row] = await db.select().from(capitalPool).where(eq(capitalPool.id, SEED_POOL_ID))
  if (row) return toPool(row)
  // A database with the table but no row still answers: an empty pool, not a 500.
  return { deployableCash: 0, targetRoic: 0.2, targetIrr: 0.25, updatedAt: new Date().toISOString() }
}

export async function savePool(principal: Principal, input: Partial<PoolSettings>): Promise<PoolRow> {
  assertCapital(principal)
  await migrateCapital()
  const db = await getDb()
  const current = await getPool(principal)
  const deployableCash = input.deployableCash === undefined ? current.deployableCash : Math.max(0, Math.round(Number(input.deployableCash) || 0))
  const targetRoic = input.targetRoic === undefined ? current.targetRoic : clampRate(input.targetRoic)
  const targetIrr = input.targetIrr === undefined ? current.targetIrr : clampRate(input.targetIrr)
  const stamp = new Date()
  await db
    .insert(capitalPool)
    .values({
      id: SEED_POOL_ID,
      deployableCash,
      targetRoicBps: Math.round(targetRoic * 10_000),
      targetIrrBps: Math.round(targetIrr * 10_000),
      updatedAt: stamp,
    })
    .onConflictDoUpdate({
      target: capitalPool.id,
      set: { deployableCash, targetRoicBps: Math.round(targetRoic * 10_000), targetIrrBps: Math.round(targetIrr * 10_000), updatedAt: stamp },
    })
  return { deployableCash, targetRoic, targetIrr, updatedAt: stamp.toISOString() }
}

function clampRate(value: unknown) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(3, n))
}

/* ------------------------------------------------------------------ */
/* The ledger                                                         */
/* ------------------------------------------------------------------ */

function toLedger(row: typeof capitalLedger.$inferSelect): LedgerRow {
  return {
    id: row.id,
    kind: row.kind as LedgerKind,
    direction: row.direction as LedgerRow["direction"],
    counterparty: row.counterparty,
    companyId: row.companyId,
    principal: row.principal,
    rate: row.rateBps / 10_000,
    balance: row.balance,
    status: row.status as LedgerStatus,
    effectiveDate: row.effectiveDate,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  }
}

export async function listLedger(principal: Principal): Promise<LedgerRow[]> {
  assertCapital(principal)
  await migrateCapital()
  await seedCapital()
  const db = await getDb()
  const rows = await db.select().from(capitalLedger).orderBy(desc(capitalLedger.effectiveDate), desc(capitalLedger.createdAt))
  return rows.map(toLedger)
}

export async function createLedger(principal: Principal, input: Partial<LedgerInput>): Promise<LedgerRow> {
  assertCapital(principal)
  await migrateCapital()
  const clean = normaliseLedger(input)
  const db = await getDb()
  const stamp = new Date()
  const id = newId("cp_led")
  await db.insert(capitalLedger).values({
    id,
    kind: clean.kind,
    direction: clean.direction,
    counterparty: clean.counterparty,
    companyId: clean.companyId,
    principal: clean.principal,
    rateBps: Math.round(clean.rate * 10_000),
    balance: clean.balance,
    status: clean.status,
    effectiveDate: clean.effectiveDate,
    note: clean.note,
    createdAt: stamp,
    updatedAt: stamp,
  })
  const [row] = await db.select().from(capitalLedger).where(eq(capitalLedger.id, id))
  return toLedger(row)
}

export async function updateLedger(principal: Principal, id: string, input: Partial<LedgerInput>): Promise<LedgerRow> {
  assertCapital(principal)
  await migrateCapital()
  const db = await getDb()
  const [existing] = await db.select().from(capitalLedger).where(eq(capitalLedger.id, id))
  if (!existing) throw notFound("That ledger entry is not on the book.")
  const merged = normaliseLedger({ ...toLedger(existing), ...input })
  await db
    .update(capitalLedger)
    .set({
      kind: merged.kind,
      direction: merged.direction,
      counterparty: merged.counterparty,
      companyId: merged.companyId,
      principal: merged.principal,
      rateBps: Math.round(merged.rate * 10_000),
      balance: merged.balance,
      status: merged.status,
      effectiveDate: merged.effectiveDate,
      note: merged.note,
      updatedAt: new Date(),
    })
    .where(eq(capitalLedger.id, id))
  const [row] = await db.select().from(capitalLedger).where(eq(capitalLedger.id, id))
  return toLedger(row)
}

export async function deleteLedger(principal: Principal, id: string): Promise<{ deleted: boolean }> {
  assertCapital(principal)
  await migrateCapital()
  const db = await getDb()
  const [existing] = await db.select().from(capitalLedger).where(eq(capitalLedger.id, id))
  if (!existing) throw notFound("That ledger entry is not on the book.")
  await db.delete(capitalLedger).where(eq(capitalLedger.id, id))
  return { deleted: true }
}

function normaliseLedger(input: Partial<LedgerInput>): LedgerInput {
  const kind = LEDGER_KINDS.includes(input.kind as LedgerKind) ? (input.kind as LedgerKind) : "sweep"
  const status = LEDGER_STATUSES.includes(input.status as LedgerStatus) ? (input.status as LedgerStatus) : "active"
  const principal = Math.max(0, Math.round(Number(input.principal) || 0))
  const rate = Math.max(0, Math.min(0.5, Number(input.rate) || 0))
  const balanceRaw = Number(input.balance)
  const balance = Number.isFinite(balanceRaw) ? Math.max(0, Math.round(balanceRaw)) : kind === "loan" || kind === "injection" ? principal : 0
  const direction = input.direction === "downstream" ? "downstream" : "upstream"
  if (!input.effectiveDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate)) {
    throw badRequest("An effective date is required, as YYYY-MM-DD.")
  }
  return {
    kind,
    direction,
    counterparty: String(input.counterparty ?? "").trim().slice(0, 120) || "Unnamed company",
    companyId: input.companyId ? String(input.companyId) : null,
    principal,
    rate,
    balance,
    status,
    effectiveDate: input.effectiveDate,
    note: String(input.note ?? "").trim().slice(0, 600),
  }
}

/* ------------------------------------------------------------------ */
/* The whole desk                                                     */
/* ------------------------------------------------------------------ */

export interface CapitalPayload {
  pool: PoolRow
  summary: PoolSummary
  operators: (OperatorRow & OperatorScore)[]
  ledger: LedgerRow[]
  /** Derived ledger readings, so the desk and the route print the same numbers. */
  ledgerTotals: {
    sweptYtd: number
    dividendsYtd: number
    downstreamOutstanding: number
    interestIncome: number
    netCashFlow: number
    activeLoans: number
    scheduled: number
  }
  asOf: string
}

/**
 * Everything the capital desk draws, in one payload.
 *
 * The pool, the operator rows derived from the same demo book the rest of the app
 * reads, and the ledger readings derived from the ledger rows. One request, so the
 * HUD, the scorecard and the ledger cannot disagree.
 */
export async function buildCapitalPayload(principal: Principal): Promise<CapitalPayload> {
  assertCapital(principal)
  await migrateCapital()
  await seedCapital()
  const pool = await getPool(principal)
  const ledger = await listLedger(principal)
  const book = seed()
  // The scorecard ranks operators, so the payload carries the score, the grade and the
  // factor breakdown with each row rather than making the browser re-derive them.
  const operators = leagueTable(operatorsFromBook(book))
  // The pool's return uses every company on the book, not only the ranked ones: the
  // capital is employed in all of them.
  const capitalRows = poolCompaniesFromBook(book).map((row) => ({ ownerEarnings: row.ownerEarnings, capitalEmployed: row.capitalEmployed }))
  const year = Number(book.asOf.slice(0, 4))
  const summary = poolSummary({
    capital: capitalRows,
    operators,
    deployableCash: pool.deployableCash,
    targetRoic: pool.targetRoic,
    targetIrr: pool.targetIrr,
    sweptYtd: sweptIn(ledger, year),
    dividendsYtd: dividendsIn(ledger, year),
    downstreamOutstanding: downstreamBalance(ledger),
    year,
  })
  return {
    pool,
    summary,
    operators,
    ledger,
    ledgerTotals: {
      sweptYtd: sweptIn(ledger, year),
      dividendsYtd: dividendsIn(ledger, year),
      downstreamOutstanding: downstreamBalance(ledger),
      interestIncome: interestIncome(ledger, year),
      netCashFlow: netCashFlow(ledger, year),
      activeLoans: ledger.filter((row) => row.direction === "downstream" && row.status === "active").length,
      scheduled: ledger.filter((row) => row.status === "scheduled").length,
    },
    asOf: book.asOf,
  }
}

/** Per-entry interest, for the ledger table. */
export function entryInterest(row: LedgerRow) {
  return annualInterest(row)
}

/** How much of a loan's principal has come back. */
export function entryRepaid(row: LedgerRow) {
  return principalRepaid(row)
}
