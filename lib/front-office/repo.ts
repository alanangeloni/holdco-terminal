import { desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { ratingAudit, scoutOverrides } from "@/lib/db/schema"
import { badRequest, canSeeCompany, isHoldcoWide, type Principal } from "@/lib/ops/access"
import { newId } from "@/lib/ops/types"
import { assertOwner, RATING_WALL_MESSAGE } from "./access"
import { seededSubjects, subjectById } from "./subjects"
import { eventsFor } from "./events"
import { rateSubject } from "./rating"
import type { Rating, Subject } from "./types"

/**
 * The front-office repository.
 *
 * Every read here starts with `assertOwner`, so a wall that is forgotten in a route
 * still fails closed: there is no path through this module that returns a rating to a
 * non-owner. The owner check is the first statement in each function, before any row
 * is touched, so a refused caller cannot even learn whether a subject exists.
 */

/** The owner's scout reading for one seat, as it is stored. */
export interface StoredScout {
  subjectId: string
  scoutOvr: number
  note: string
  createdAt: string
  updatedAt: string
}

function scoutRow(row: typeof scoutOverrides.$inferSelect): StoredScout {
  return {
    subjectId: row.subjectId,
    scoutOvr: row.scoutOvr,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/* ------------------------------------------------------------------ */
/* Audit                                                               */
/* ------------------------------------------------------------------ */

export type RatingAuditKind = "scout.set" | "scout.cleared"

export interface RatingAuditEntry {
  id: string
  actorId: string | null
  kind: RatingAuditKind
  subjectId: string | null
  message: string
  createdAt: string
}

async function logRatingAudit(principal: Principal, entry: { kind: RatingAuditKind; subjectId: string | null; message: string }) {
  const db = await getDb()
  await db.insert(ratingAudit).values({
    id: newId("fa"),
    actorId: principal.actorId,
    kind: entry.kind,
    subjectId: entry.subjectId,
    message: entry.message,
  })
}

/** The rating audit trail, owner-only. Newest first. */
export async function listRatingAudit(principal: Principal, limit = 100): Promise<RatingAuditEntry[]> {
  assertOwner(principal)
  const db = await getDb()
  const rows = await db.select().from(ratingAudit).orderBy(desc(ratingAudit.createdAt)).limit(limit)
  return rows.map((row) => ({
    id: row.id,
    actorId: row.actorId,
    kind: row.kind as RatingAuditKind,
    subjectId: row.subjectId,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
  }))
}

/* ------------------------------------------------------------------ */
/* Scout overrides                                                     */
/* ------------------------------------------------------------------ */

/** Every stored override, owner-only. */
export async function listScoutOverrides(principal: Principal): Promise<StoredScout[]> {
  assertOwner(principal)
  const db = await getDb()
  const rows = await db.select().from(scoutOverrides).orderBy(desc(scoutOverrides.updatedAt))
  return rows.map(scoutRow)
}

/** One override, or `null`. Owner-only. */
export async function getScoutOverride(principal: Principal, subjectId: string): Promise<StoredScout | null> {
  assertOwner(principal)
  const db = await getDb()
  const [row] = await db.select().from(scoutOverrides).where(eq(scoutOverrides.subjectId, subjectId))
  return row ? scoutRow(row) : null
}

/**
 * Set the owner's scout reading for a seat.
 *
 * The computed OVR is never touched: this writes to its own table and the card shows
 * both readings. The write is logged, so the difference between the owner's judgement
 * and the book is always attributable.
 */
export async function setScoutOverride(
  principal: Principal,
  subjectId: string,
  input: { scoutOvr: number; note?: string },
): Promise<StoredScout> {
  assertOwner(principal)
  const subject = subjectById(subjectId)
  if (!subject) throw badRequest("That seat is not on the register.")
  const scoutOvr = Math.round(Number(input.scoutOvr))
  if (!Number.isFinite(scoutOvr) || scoutOvr < 0 || scoutOvr > 99) {
    throw badRequest("A scout OVR is a whole number from 0 to 99.")
  }
  const db = await getDb()
  const stamp = new Date()
  const note = (input.note ?? "").trim().slice(0, 800)
  await db
    .insert(scoutOverrides)
    .values({ subjectId, scoutOvr, note, createdByActorId: principal.actorId, createdAt: stamp, updatedAt: stamp })
    .onConflictDoUpdate({
      target: scoutOverrides.subjectId,
      set: { scoutOvr, note, createdByActorId: principal.actorId, updatedAt: stamp },
    })
  const rating = rateSubject(subject, eventsFor(subject))
  await logRatingAudit(principal, {
    kind: "scout.set",
    subjectId,
    message: `Scout override on ${subject.name}: telemetry ${rating.ovr}, scout ${scoutOvr}${note ? ` — “${note}”` : ""}.`,
  })
  return (await getScoutOverride(principal, subjectId)) as StoredScout
}

/** Clear the owner's scout reading, leaving the telemetry untouched. */
export async function clearScoutOverride(principal: Principal, subjectId: string): Promise<{ cleared: boolean }> {
  assertOwner(principal)
  const subject = subjectById(subjectId)
  if (!subject) throw badRequest("That seat is not on the register.")
  const db = await getDb()
  const existing = await getScoutOverride(principal, subjectId)
  if (!existing) return { cleared: false }
  await db.delete(scoutOverrides).where(eq(scoutOverrides.subjectId, subjectId))
  await logRatingAudit(principal, {
    kind: "scout.cleared",
    subjectId,
    message: `Cleared the scout override on ${subject.name}; the telemetry reading stands.`,
  })
  return { cleared: true }
}

/* ------------------------------------------------------------------ */
/* Ratings                                                             */
/* ------------------------------------------------------------------ */

export interface RatedSeat {
  subject: Subject
  rating: Rating
  scout: StoredScout | null
}

/** Every seat with its rating and the owner's scout reading, if one is stored. */
export async function listRatedSeats(principal: Principal): Promise<RatedSeat[]> {
  assertOwner(principal)
  const subjects = seededSubjects()
  const overrides = await listScoutOverrides(principal)
  const bySubject = new Map(overrides.map((row) => [row.subjectId, row]))
  return subjects.map((subject) => ({
    subject,
    rating: rateSubject(subject, eventsFor(subject)),
    scout: bySubject.get(subject.id) ?? null,
  }))
}

/** One seat, owner-only. `null` when the seat is not on the register. */
export async function getRatedSeat(principal: Principal, subjectId: string): Promise<RatedSeat | null> {
  assertOwner(principal)
  const subject = subjectById(subjectId)
  if (!subject) return null
  const scout = await getScoutOverride(principal, subjectId)
  return { subject, rating: rateSubject(subject, eventsFor(subject)), scout }
}

/**
 * A guard the tests and the page gate can share: a non-owner gets the fixed message
 * and nothing else. Kept here so the wording lives in one place.
 */
export function refusalMessage() {
  return RATING_WALL_MESSAGE
}

/** Rows scoped to a company, for a caller that already holds owner clearance. */
export async function listRatedSeatsForCompany(principal: Principal, companyId: string): Promise<RatedSeat[]> {
  assertOwner(principal)
  if (!canSeeCompany(principal, companyId)) return []
  const seats = await listRatedSeats(principal)
  return seats.filter((seat) => seat.subject.companyIds.includes(companyId))
}

/** Re-exported so a route can say what a principal is without importing access twice. */
export { assertOwner, isHoldcoWide }
