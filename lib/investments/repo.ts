import { and, desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  invCash,
  invFunds,
  invLiabilities,
  invMarks,
  invOperating,
  invPublic,
  invRealAssets,
  invSnapshots,
  invVenture,
} from "@/lib/db/investments-schema"
import { badRequest, forbidden, isHoldcoWide, notFound, type Principal } from "@/lib/ops/access"
import { migrateInvestments } from "@/lib/investments/migrate"
import { rollUp, snapshotOf, type RollUp } from "@/lib/investments/nav"
import { seedPortfolio } from "@/lib/investments/seed"
import type {
  CashAccount,
  FundPosition,
  Liability,
  MarkBasis,
  NavSnapshot,
  OperatingPosition,
  Portfolio,
  PublicHolding,
  RealAsset,
  ValuationMark,
  VentureHolding,
} from "@/lib/investments/types"
import { effectiveOwnership } from "@/lib/metrics"
import { seed } from "@/lib/seed"
import { todayISO } from "@/lib/format"

/**
 * The portfolio repository.
 *
 * Every read and write in the portfolio goes through here, and every entry point
 * starts with `assertPortfolioAccess`. The wall is the same one `/corporate/structure`
 * and `/reports` use — the holdco-wide check from `lib/ops/access.ts` — so a company
 * member is refused before a row is read rather than filtered out afterwards. There is
 * no company parameter to widen: the portfolio is the holdco's own book, and a member
 * has no part of it.
 *
 * Operating ownership is resolved from the book's own corporate structure on every
 * read, so the portfolio never holds a second copy of the cap table and a change to a
 * parent's ownership moves the NAV with it.
 */

/** The portfolio is holdco-only, and narrower than the company wall: members never read it. */
export function assertPortfolioAccess(principal: Principal | null | undefined) {
  if (!principal) throw forbidden("The portfolio is limited to holdco owners and admins.")
  if (!isHoldcoWide(principal)) {
    throw forbidden("The portfolio is limited to holdco owners and admins.")
  }
  return principal
}

/** The owner resolver the roll-up uses, read from the seeded book's own structure. */
function ownershipResolver() {
  const book = seed()
  return (position: OperatingPosition) => {
    if (!position.companyId) return null
    const company = book.companies.find((row) => row.id === position.companyId)
    if (!company) return null
    return Math.round(effectiveOwnership(company, book.companies) * 10_000)
  }
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

function toOperating(row: typeof invOperating.$inferSelect): OperatingPosition {
  return {
    id: row.id,
    name: row.name,
    companyId: row.companyId,
    sector: row.sector,
    stage: row.stage === "incubating" ? "incubating" : "operating",
    ownershipBps: Number(row.ownershipBps),
    method: row.method === "round" ? "round" : row.method === "manual" ? "manual" : "formula",
    formula:
      row.formula === "ebitda_multiple" || row.formula === "revenue_multiple" || row.formula === "book"
        ? row.formula
        : "arr_multiple",
    multipleBps: Number(row.multipleBps),
    arrCents: Number(row.arrCents),
    ebitdaCents: Number(row.ebitdaCents),
    revenueCents: Number(row.revenueCents),
    bookCents: Number(row.bookCents),
    cashCents: Number(row.cashCents),
    debtCents: Number(row.debtCents),
    postMoneyCents: Number(row.postMoneyCents),
    investedCents: Number(row.investedCents),
    manualMarkCents: Number(row.manualMarkCents),
    markedAt: row.markedAt,
    note: row.note,
    liquidity: (row.liquidity as OperatingPosition["liquidity"]) ?? "locked",
  }
}

function toPublic(row: typeof invPublic.$inferSelect): PublicHolding {
  return {
    id: row.id,
    ticker: row.ticker,
    name: row.name,
    sharesMilli: Number(row.sharesMilli),
    avgCostCents: Number(row.avgCostCents),
    markCents: Number(row.markCents),
    markAt: row.markAt,
    markSource: row.markSource,
    dividendPerShareCents: Number(row.dividendPerShareCents),
    custodian: row.custodian,
    account: row.account,
    liquidity: (row.liquidity as PublicHolding["liquidity"]) ?? "t1",
  }
}

function toVenture(row: typeof invVenture.$inferSelect): VentureHolding {
  return {
    id: row.id,
    name: row.name,
    instrument: row.instrument as VentureHolding["instrument"],
    stage: row.stage as VentureHolding["stage"],
    status: row.status as VentureHolding["status"],
    checkSizeCents: Number(row.checkSizeCents),
    postMoneyCents: Number(row.postMoneyCents),
    valuationCapCents: Number(row.valuationCapCents),
    ownershipBps: Number(row.ownershipBps),
    proRataRights: Boolean(row.proRataRights),
    currentMarkCents: Number(row.currentMarkCents),
    exitProceedsCents: Number(row.exitProceedsCents),
    leadInvestor: row.leadInvestor,
    vintageYear: Number(row.vintageYear),
    notes: row.notes,
    markedAt: row.markedAt,
    markBasis: row.markBasis as MarkBasis,
  }
}

function toFund(row: typeof invFunds.$inferSelect): FundPosition {
  return {
    id: row.id,
    name: row.name,
    manager: row.manager,
    kind: row.kind as FundPosition["kind"],
    commitmentCents: Number(row.commitmentCents),
    calledCents: Number(row.calledCents),
    navCents: Number(row.navCents),
    distributionsCents: Number(row.distributionsCents),
    vintageYear: Number(row.vintageYear),
    liquidity: (row.liquidity as FundPosition["liquidity"]) ?? "locked",
    markedAt: row.markedAt,
  }
}

function toRealAsset(row: typeof invRealAssets.$inferSelect): RealAsset {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as RealAsset["kind"],
    valueCents: Number(row.valueCents),
    annualIncomeCents: Number(row.annualIncomeCents),
    liquidity: (row.liquidity as RealAsset["liquidity"]) ?? "t90",
    markedAt: row.markedAt,
  }
}

function toLiability(row: typeof invLiabilities.$inferSelect): Liability {
  return {
    id: row.id,
    name: row.name,
    lender: row.lender,
    principalCents: Number(row.principalCents),
    outstandingCents: Number(row.outstandingCents),
    rateBps: Number(row.rateBps),
    maturity: row.maturity,
    kind: row.kind as Liability["kind"],
  }
}

function toSnapshot(row: typeof invSnapshots.$inferSelect): NavSnapshot {
  let lines: Record<string, number> = {}
  try {
    lines = JSON.parse(row.lines) as Record<string, number>
  } catch {
    lines = {}
  }
  return {
    date: row.date,
    at: row.at,
    navCents: Number(row.navCents),
    assetsCents: Number(row.assetsCents),
    debtCents: Number(row.debtCents),
    cashCents: Number(row.cashCents),
    liquidCents: Number(row.liquidCents),
    source: row.source,
    lines,
  }
}

function toMark(row: typeof invMarks.$inferSelect): ValuationMark {
  return {
    id: row.id,
    holdingKind: row.holdingKind as ValuationMark["holdingKind"],
    holdingId: row.holdingId,
    at: row.at,
    basis: row.basis as MarkBasis,
    valueCents: Number(row.valueCents),
    note: row.note,
    actorName: row.actorName,
  }
}

/** The whole portfolio, read once. Every desk and every route starts here. */
export async function loadPortfolio(principal: Principal): Promise<Portfolio> {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const [operating, publicRows, venture, funds, realAssets, cash, liabilities, marks, snapshots] = await Promise.all([
    db.select().from(invOperating),
    db.select().from(invPublic),
    db.select().from(invVenture),
    db.select().from(invFunds),
    db.select().from(invRealAssets),
    db.select().from(invCash),
    db.select().from(invLiabilities),
    db.select().from(invMarks).orderBy(desc(invMarks.at)),
    db.select().from(invSnapshots).orderBy(invSnapshots.date),
  ])
  return {
    operating: operating.map(toOperating),
    public: publicRows.map(toPublic),
    venture: venture.map(toVenture),
    funds: funds.map(toFund),
    realAssets: realAssets.map(toRealAsset),
    cash: cash.map(
      (row): CashAccount => ({
        id: row.id,
        name: row.name,
        institution: row.institution,
        balanceCents: Number(row.balanceCents),
        liquidity: (row.liquidity as CashAccount["liquidity"]) ?? "t0",
      }),
    ),
    liabilities: liabilities.map(toLiability),
    marks: marks.map(toMark),
    snapshots: snapshots.map(toSnapshot),
    asOf: todayISO(),
  }
}

/** The live roll-up: the figure every desk prints at the top. */
export async function portfolioRollUp(principal: Principal): Promise<RollUp> {
  const portfolio = await loadPortfolio(principal)
  return rollUp(portfolio, { ownershipFor: ownershipResolver() })
}

/** The mark history for one holding, newest first. */
export async function markHistory(principal: Principal, kind: ValuationMark["holdingKind"], id: string) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const rows = await db
    .select()
    .from(invMarks)
    .where(and(eq(invMarks.holdingKind, kind), eq(invMarks.holdingId, id)))
    .orderBy(desc(invMarks.at))
  return rows.map(toMark)
}

/* ------------------------------------------------------------------ */
/* Writing                                                             */
/* ------------------------------------------------------------------ */

function requireDate(value: unknown, field = "date") {
  const text = typeof value === "string" ? value.trim() : ""
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw badRequest(`${field} must be a date like 2026-09-30.`)
  return text
}

function cents(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").replace(/[^0-9.\-]/g, ""))
  if (!Number.isFinite(parsed)) return 0
  return Math.round(parsed * 100)
}

function bps(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").replace(/[^0-9.\-]/g, ""))
  if (!Number.isFinite(parsed)) return 0
  return Math.round(parsed)
}

function text(value: unknown, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const candidate = typeof value === "string" ? value : ""
  return (allowed as readonly string[]).includes(candidate) ? (candidate as T) : fallback
}

const LIQUIDITY = ["t0", "t1", "t30", "t90", "locked"] as const

/** Append a mark. Never updates one: a valuation is a record, not a field. */
export async function recordMark(
  principal: Principal,
  input: { holdingKind: ValuationMark["holdingKind"]; holdingId: string; at?: string; basis?: MarkBasis; valueCents: number; note?: string },
) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const at = input.at ? requireDate(input.at, "at") : todayISO()
  const mark: ValuationMark = {
    id: `mk_${input.holdingKind}_${input.holdingId}_${at}_${Date.now().toString(36)}`,
    holdingKind: input.holdingKind,
    holdingId: input.holdingId,
    at,
    basis: input.basis ?? "manual",
    valueCents: Math.round(input.valueCents),
    note: text(input.note),
    actorName: principal.name,
  }
  await db.insert(invMarks).values({ ...mark })
  return mark
}

/** Update an operating company's valuation method and inputs. */
export async function updateOperating(principal: Principal, id: string, patch: Record<string, unknown>) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const [existing] = await db.select().from(invOperating).where(eq(invOperating.id, id))
  if (!existing) throw notFound("That company is not in the portfolio.")
  const next = {
    method: oneOf(patch.method, ["formula", "round", "manual"] as const, existing.method as "formula"),
    formula: oneOf(patch.formula, ["arr_multiple", "ebitda_multiple", "revenue_multiple", "book"] as const, existing.formula as "formula"),
    multipleBps: patch.multipleBps === undefined ? Number(existing.multipleBps) : bps(patch.multipleBps),
    arrCents: patch.arrCents === undefined ? Number(existing.arrCents) : cents(patch.arrCents),
    ebitdaCents: patch.ebitdaCents === undefined ? Number(existing.ebitdaCents) : cents(patch.ebitdaCents),
    revenueCents: patch.revenueCents === undefined ? Number(existing.revenueCents) : cents(patch.revenueCents),
    bookCents: patch.bookCents === undefined ? Number(existing.bookCents) : cents(patch.bookCents),
    cashCents: patch.cashCents === undefined ? Number(existing.cashCents) : cents(patch.cashCents),
    debtCents: patch.debtCents === undefined ? Number(existing.debtCents) : cents(patch.debtCents),
    postMoneyCents: patch.postMoneyCents === undefined ? Number(existing.postMoneyCents) : cents(patch.postMoneyCents),
    manualMarkCents: patch.manualMarkCents === undefined ? Number(existing.manualMarkCents) : cents(patch.manualMarkCents),
    note: patch.note === undefined ? existing.note : text(patch.note),
    markedAt: todayISO(),
  }
  await db.update(invOperating).set(next).where(eq(invOperating.id, id))
  // A method change is a mark, so it goes into the ledger as well as onto the row.
  const value = next.method === "manual" ? next.manualMarkCents : next.method === "round" ? next.postMoneyCents : next.bookCents
  await recordMark(principal, { holdingKind: "operating", holdingId: id, basis: next.method === "formula" ? "formula" : next.method, valueCents: value, note: `Method set to ${next.method}` })
  return { id, ...next }
}

/** Add or edit a public holding. */
export async function upsertPublic(principal: Principal, input: Record<string, unknown>) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const id = text(input.id) || `pub_${Date.now().toString(36)}`
  const [existing] = await db.select().from(invPublic).where(eq(invPublic.id, id))
  const row = {
    id,
    ticker: text(input.ticker, existing?.ticker ?? "—").toUpperCase(),
    name: text(input.name, existing?.name ?? text(input.ticker, "Untitled")),
    sharesMilli: input.sharesMilli === undefined ? Number(existing?.sharesMilli ?? 0) : Math.round(Number(input.sharesMilli)),
    avgCostCents: input.avgCostCents === undefined ? Number(existing?.avgCostCents ?? 0) : cents(input.avgCostCents),
    markCents: input.markCents === undefined ? Number(existing?.markCents ?? 0) : cents(input.markCents),
    markAt: input.markAt === undefined ? existing?.markAt ?? todayISO() : requireDate(input.markAt, "markAt"),
    markSource: text(input.markSource, existing?.markSource ?? "Manual mark"),
    dividendPerShareCents: input.dividendPerShareCents === undefined ? Number(existing?.dividendPerShareCents ?? 0) : cents(input.dividendPerShareCents),
    custodian: text(input.custodian, existing?.custodian ?? ""),
    account: text(input.account, existing?.account ?? ""),
    liquidity: oneOf(input.liquidity, LIQUIDITY, (existing?.liquidity as "t1") ?? "t1"),
  }
  if (!row.ticker || row.ticker === "—") throw badRequest("A public holding needs a ticker.")
  if (existing) await db.update(invPublic).set(row).where(eq(invPublic.id, id))
  else await db.insert(invPublic).values(row)
  return row
}

/** A new mark on a public holding, which also moves the stored price. */
export async function markPublic(principal: Principal, id: string, input: { markCents: number; markAt?: string; source?: string; note?: string }) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const [existing] = await db.select().from(invPublic).where(eq(invPublic.id, id))
  if (!existing) throw notFound("That holding is not in the portfolio.")
  const markAt = input.markAt ? requireDate(input.markAt, "markAt") : todayISO()
  await db.update(invPublic).set({ markCents: Math.round(input.markCents), markAt, markSource: text(input.source, "Manual mark") }).where(eq(invPublic.id, id))
  return recordMark(principal, { holdingKind: "public", holdingId: id, at: markAt, basis: "market", valueCents: Math.round(input.markCents), note: input.note ?? "Manual price mark" })
}

/** Add or edit an angel or venture holding. */
export async function upsertVenture(principal: Principal, input: Record<string, unknown>) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const id = text(input.id) || `ven_${Date.now().toString(36)}`
  const [existing] = await db.select().from(invVenture).where(eq(invVenture.id, id))
  const row = {
    id,
    name: text(input.name, existing?.name ?? "Untitled"),
    instrument: oneOf(input.instrument, ["safe", "priced_equity", "convertible_note", "spv", "secondary"] as const, (existing?.instrument as "safe") ?? "safe"),
    stage: oneOf(input.stage, ["pre_seed", "seed", "series_a", "series_b_plus", "growth"] as const, (existing?.stage as "seed") ?? "seed"),
    status: oneOf(input.status, ["active", "exited", "written_off"] as const, (existing?.status as "active") ?? "active"),
    checkSizeCents: input.checkSizeCents === undefined ? Number(existing?.checkSizeCents ?? 0) : cents(input.checkSizeCents),
    postMoneyCents: input.postMoneyCents === undefined ? Number(existing?.postMoneyCents ?? 0) : cents(input.postMoneyCents),
    valuationCapCents: input.valuationCapCents === undefined ? Number(existing?.valuationCapCents ?? 0) : cents(input.valuationCapCents),
    ownershipBps: input.ownershipBps === undefined ? Number(existing?.ownershipBps ?? 0) : Math.round(Number(input.ownershipBps)),
    proRataRights: input.proRataRights === undefined ? Boolean(existing?.proRataRights ?? false) : Boolean(input.proRataRights),
    currentMarkCents: input.currentMarkCents === undefined ? Number(existing?.currentMarkCents ?? 0) : cents(input.currentMarkCents),
    exitProceedsCents: input.exitProceedsCents === undefined ? Number(existing?.exitProceedsCents ?? 0) : cents(input.exitProceedsCents),
    leadInvestor: text(input.leadInvestor, existing?.leadInvestor ?? ""),
    vintageYear: input.vintageYear === undefined ? Number(existing?.vintageYear ?? new Date().getUTCFullYear()) : Math.round(Number(input.vintageYear)),
    notes: text(input.notes, existing?.notes ?? ""),
    markedAt: todayISO(),
    markBasis: oneOf(input.markBasis, ["market", "formula", "round", "manual"] as const, (existing?.markBasis as "manual") ?? "manual"),
  }
  if (!row.name || row.name === "Untitled") throw badRequest("A venture holding needs a company name.")
  if (existing) await db.update(invVenture).set(row).where(eq(invVenture.id, id))
  else await db.insert(invVenture).values(row)
  return row
}

/** A new mark on a venture holding. Written into the ledger as well as the row. */
export async function markVenture(principal: Principal, id: string, input: { currentMarkCents: number; at?: string; basis?: MarkBasis; note?: string }) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const [existing] = await db.select().from(invVenture).where(eq(invVenture.id, id))
  if (!existing) throw notFound("That holding is not in the portfolio.")
  const at = input.at ? requireDate(input.at, "at") : todayISO()
  await db
    .update(invVenture)
    .set({ currentMarkCents: Math.round(input.currentMarkCents), markedAt: at, markBasis: input.basis ?? "manual" })
    .where(eq(invVenture.id, id))
  return recordMark(principal, { holdingKind: "venture", holdingId: id, at, basis: input.basis ?? "manual", valueCents: Math.round(input.currentMarkCents), note: input.note ?? "Valuation mark" })
}

/** Delete a holding from any sleeve. The mark ledger keeps its history. */
export async function deleteHolding(principal: Principal, sleeve: "operating" | "public" | "venture" | "fund" | "real_asset" | "cash" | "liability", id: string) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  switch (sleeve) {
    case "operating":
      await db.delete(invOperating).where(eq(invOperating.id, id))
      break
    case "public":
      await db.delete(invPublic).where(eq(invPublic.id, id))
      break
    case "venture":
      await db.delete(invVenture).where(eq(invVenture.id, id))
      break
    case "fund":
      await db.delete(invFunds).where(eq(invFunds.id, id))
      break
    case "real_asset":
      await db.delete(invRealAssets).where(eq(invRealAssets.id, id))
      break
    case "cash":
      await db.delete(invCash).where(eq(invCash.id, id))
      break
    case "liability":
      await db.delete(invLiabilities).where(eq(invLiabilities.id, id))
      break
  }
  return { ok: true, id }
}

/* ------------------------------------------------------------------ */
/* Snapshots                                                           */
/* ------------------------------------------------------------------ */

/**
 * Record today's NAV snapshot.
 *
 * The row is the roll-up's own figures, so a snapshot can never disagree with the
 * desk that produced it. Re-running it on the same day replaces that day's row rather
 * than appending a second one, because a day has one closing NAV.
 */
export async function recordSnapshot(principal: Principal, options: { date?: string; source?: string } = {}) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const portfolio = await loadPortfolio(principal)
  const rollUpNow = rollUp(portfolio, { ownershipFor: ownershipResolver() })
  const date = options.date ? requireDate(options.date) : todayISO()
  const snapshot = snapshotOf(rollUpNow, date, new Date().toISOString(), options.source ?? "manual")
  const db = await getDb()
  await db
    .insert(invSnapshots)
    .values({ ...snapshot, lines: JSON.stringify(snapshot.lines) })
    .onConflictDoUpdate({
      target: invSnapshots.date,
      set: {
        at: snapshot.at,
        navCents: snapshot.navCents,
        assetsCents: snapshot.assetsCents,
        debtCents: snapshot.debtCents,
        cashCents: snapshot.cashCents,
        liquidCents: snapshot.liquidCents,
        source: snapshot.source,
        lines: JSON.stringify(snapshot.lines),
      },
    })
  return snapshot
}

/** Every persisted snapshot, oldest first — the series the hero chart draws. */
export async function listSnapshots(principal: Principal) {
  assertPortfolioAccess(principal)
  await migrateInvestments()
  const db = await getDb()
  const rows = await db.select().from(invSnapshots).orderBy(invSnapshots.date)
  return rows.map(toSnapshot)
}

/** Persist a bulk CSV import of public or venture rows, with one mark per row. */
export async function importRows(
  principal: Principal,
  kind: "public" | "venture",
  rows: Record<string, unknown>[],
) {
  assertPortfolioAccess(principal)
  if (!rows.length) throw badRequest("Nothing to import.")
  const written: string[] = []
  for (const row of rows) {
    if (kind === "public") {
      const saved = await upsertPublic(principal, { ...row, id: undefined })
      await recordMark(principal, {
        holdingKind: "public",
        holdingId: saved.id,
        basis: "market",
        valueCents: Number(saved.markCents),
        note: "CSV import",
      })
      written.push(saved.id)
    } else {
      const saved = await upsertVenture(principal, { ...row, id: undefined })
      await recordMark(principal, {
        holdingKind: "venture",
        holdingId: saved.id,
        basis: "manual",
        valueCents: Number(saved.currentMarkCents),
        note: "CSV import",
      })
      written.push(saved.id)
    }
  }
  return { written: written.length, ids: written }
}

/** The demo portfolio a test can compare a seeded read against. */
export { seedPortfolio }
