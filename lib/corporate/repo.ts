import { asc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { structureAudit, structureEdges, structureEntities } from "@/lib/db/structure-schema"
import { migrateStructure } from "./migrate"
import {
  addEntity,
  archiveEntity,
  apexId,
  entityById,
  HierarchyError,
  narrowStructure,
  rollUp,
  updateEntity,
  updateFlows,
  validateStructure,
  type EntityDraft,
  type IntercompanyFlows,
  type NarrowStructure,
  type OwnershipDraft,
  type StructureRollup,
} from "@/lib/hierarchy"
import { badRequest, forbidden, isHoldcoWide, type Principal } from "@/lib/ops/access"
import { seedStructure } from "@/lib/hierarchy"
import type { Book, ConsolidationMethod, CorporateStructure, HierarchyEntity, HierarchyEntityType, OwnershipEdge } from "@/lib/types"

/**
 * The structure, server-side.
 *
 * Every read and every write starts here, and every read is narrowed by the
 * principal before it is returned. That ordering is the wall: a company member's
 * request is answered with their own node and nothing else, so no sibling name, no
 * parent name and no other group's figures are ever serialised into a response the
 * browser could inspect.
 *
 * The structure lives in the database rather than the browser book for the same
 * reason. A structure that only existed in localStorage could be narrowed in the
 * UI but would still have been sent in full.
 */

const SEED_KEY = "structure_seed_v1"

export interface StructureSnapshot extends NarrowStructure {
  /** Every node's roll-up, computed only over the rows this principal may read. */
  rollup: StructureRollup
  /** The companies this structure touches that the principal may see. */
  companies: { id: string; name: string }[]
  /** The as-of month the figures are read at. */
  asOf: string
  /** True when this principal may edit the structure. */
  canEdit: boolean
  /** The full tree's entity count, only for a holdco-wide session. `null` otherwise. */
  entityCount: number | null
  issues: { kind: string; message: string }[]
}

/* ------------------------------------------------------------------ */
/* Seeding                                                             */
/* ------------------------------------------------------------------ */

/**
 * Write the default structure once, guarded by a marker in the audit table.
 *
 * The guard is a row rather than a table so a reviewer can clear the structure
 * without also having to clear a marker table, and so the seed cannot run twice
 * over an edited structure.
 */
export async function ensureStructureSeed() {
  await migrateStructure()
  const db = await getDb()
  const [marker] = await db.select().from(structureAudit).where(eq(structureAudit.id, SEED_KEY))
  if (marker) return { seeded: false }
  const structure = seedStructure()
  const rows = await db.select().from(structureEntities)
  // A structure that already has entities was written by an earlier boot; do not
  // overwrite it, only record that the seed has run.
  if (!rows.length) {
    await writeStructure(structure)
  }
  await db.insert(structureAudit).values({
    id: SEED_KEY,
    actorId: "system",
    actorName: "Seed",
    kind: "seed",
    action: "seedStructure",
    summary: "Loaded the group's ownership record.",
  })
  return { seeded: true }
}

async function writeStructure(structure: CorporateStructure) {
  const db = await getDb()
  await db.delete(structureEdges)
  await db.delete(structureEntities)
  if (structure.entities.length) {
    await db.insert(structureEntities).values(
      structure.entities.map((entity, index) => ({
        id: entity.id,
        name: entity.name,
        code: entity.code,
        entityType: entity.entityType,
        jurisdiction: entity.jurisdiction,
        companyId: entity.companyId,
        intercompanyNote: entity.intercompanyNote,
        revenue: entity.financials?.revenue ?? 0,
        netIncome: entity.financials?.netIncome ?? 0,
        cash: entity.financials?.cash ?? 0,
        debt: entity.financials?.debt ?? 0,
        receivables: entity.financials?.receivables ?? 0,
        seeded: entity.seeded ? 1 : 0,
        archived: entity.archived ? 1 : 0,
        sortOrder: index,
      })),
    )
  }
  if (structure.edges.length) {
    await db.insert(structureEdges).values(
      structure.edges.map((edgeRow, index) => ({
        id: edgeRow.id,
        parentId: edgeRow.parentId,
        childId: edgeRow.childId,
        ownershipBps: Math.round(edgeRow.ownershipPct * 100),
        votingBps: Math.round(edgeRow.votingPct * 100),
        consolidationMethod: edgeRow.consolidationMethod,
        managementFeeAnnual: edgeRow.managementFeeAnnual,
        dividendUpstreamAnnual: edgeRow.dividendUpstreamAnnual,
        intercompanyLoanBalance: edgeRow.intercompanyLoanBalance,
        sortOrder: index,
      })),
    )
  }
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

/** The whole structure, exactly as stored. Server-internal: never send this to a member. */
export async function loadStructure(): Promise<CorporateStructure> {
  await migrateStructure()
  const db = await getDb()
  const entityRows = await db.select().from(structureEntities).orderBy(asc(structureEntities.sortOrder))
  const edgeRows = await db.select().from(structureEdges).orderBy(asc(structureEdges.sortOrder))
  const entities: HierarchyEntity[] = entityRows.map((row) => ({
    id: row.id,
    name: row.name,
    code: row.code,
    entityType: row.entityType as HierarchyEntityType,
    jurisdiction: row.jurisdiction,
    companyId: row.companyId,
    intercompanyNote: row.intercompanyNote,
    financials:
      row.revenue || row.netIncome || row.cash || row.debt || row.receivables
        ? { revenue: row.revenue, netIncome: row.netIncome, cash: row.cash, debt: row.debt, receivables: row.receivables }
        : undefined,
    seeded: row.seeded === 1,
    archived: row.archived === 1,
  }))
  const edges: OwnershipEdge[] = edgeRows.map((row) => ({
    id: row.id,
    parentId: row.parentId,
    childId: row.childId,
    ownershipPct: row.ownershipBps / 100,
    votingPct: row.votingBps / 100,
    consolidationMethod: row.consolidationMethod as ConsolidationMethod,
    managementFeeAnnual: row.managementFeeAnnual,
    dividendUpstreamAnnual: row.dividendUpstreamAnnual,
    intercompanyLoanBalance: row.intercompanyLoanBalance,
  }))
  return { entities, edges }
}

/**
 * What this principal may read, with the roll-up computed over exactly those rows.
 *
 * The narrowing happens first and the roll-up second, so a company member's
 * figures are the figures of one node. Nothing is computed over the full tree and
 * then filtered: that would put a sibling's number in memory on the way out even
 * if it were dropped later.
 */
export async function readStructure(principal: Principal, book: Book): Promise<StructureSnapshot> {
  await ensureStructureSeed()
  const structure = await loadStructure()
  const narrowed = narrowStructure(structure, {
    holdcoWide: isHoldcoWide(principal),
    companyIds: principal.companyIds,
  })
  const visible: CorporateStructure = { entities: narrowed.entities, edges: narrowed.edges }
  // A narrowed structure has no apex path to multiply down, so effective ownership
  // is reported as unknown rather than as the 100% a root would otherwise carry.
  const rollup = rollUp(visible, book, book.asOf, { effectiveKnown: !narrowed.narrowed })
  const allowed = isHoldcoWide(principal) ? null : new Set(principal.companyIds)
  const companyIds = new Set(narrowed.entities.map((entity) => entity.companyId).filter((id): id is string => Boolean(id)))
  const companies = book.companies
    .filter((company) => companyIds.has(company.id) && (!allowed || allowed.has(company.id)))
    .map((company) => ({ id: company.id, name: company.name }))
  const issues = isHoldcoWide(principal) ? validateStructure(structure) : []
  return {
    ...narrowed,
    rollup,
    companies,
    asOf: book.asOf,
    canEdit: principal.role === "owner",
    entityCount: isHoldcoWide(principal) ? narrowed.entities.length : null,
    issues: issues.map((issue) => ({ kind: issue.kind, message: issue.message })),
  }
}

/* ------------------------------------------------------------------ */
/* Writing                                                             */
/* ------------------------------------------------------------------ */

/**
 * The write wall.
 *
 * Only a holdco owner edits the ownership record. An admin reads it, the same way
 * an admin reads the company profile and the cap table but does not rewrite them,
 * and a member is refused outright. The refusal is a plain 403 with no detail
 * about the structure, so a member cannot learn the tree's shape by probing.
 */
export function assertStructureWrite(principal: Principal) {
  if (principal.role !== "owner") {
    throw forbidden("The ownership record is a holdco owner's write.")
  }
}

async function audit(
  principal: Principal,
  kind: string,
  action: string,
  summary: string,
  entityId: string | null = null,
) {
  const db = await getDb()
  await db.insert(structureAudit).values({
    id: `csa_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    actorId: principal.actorId,
    actorName: principal.name,
    kind,
    action,
    summary,
    entityId,
  })
}

function rethrow(error: unknown): never {
  if (error instanceof HierarchyError) throw badRequest(error.message)
  throw error
}

export interface AddEntityInput extends Omit<EntityDraft, "ownershipPct" | "votingPct"> {
  ownershipPct: number
  votingPct: number
}

export async function createEntity(principal: Principal, input: AddEntityInput) {
  assertStructureWrite(principal)
  const structure = await loadStructure()
  let next: CorporateStructure
  try {
    next = addEntity(structure, input)
  } catch (error) {
    rethrow(error)
  }
  const added = next.entities[next.entities.length - 1]
  await persist(structure, next)
  await audit(principal, "create", "addEntity", `Added ${added.name} (${added.code}) under ${entityById(structure, input.parentId)?.name ?? "the group"}.`, added.id)
  return added
}

export interface EditEntityInput extends OwnershipDraft {
  id: string
}

export async function editEntity(principal: Principal, input: EditEntityInput) {
  assertStructureWrite(principal)
  const structure = await loadStructure()
  let next: CorporateStructure
  try {
    next = updateEntity(structure, input.id, input)
  } catch (error) {
    rethrow(error)
  }
  await persist(structure, next)
  const entity = entityById(next, input.id)
  const moved = entityById(structure, input.id) && next.edges.find((row) => row.childId === input.id)?.parentId !== structure.edges.find((row) => row.childId === input.id)?.parentId
  await audit(
    principal,
    "update",
    moved ? "reparentEntity" : "editEntity",
    moved
      ? `Moved ${entity?.name ?? "an entity"} under ${entityById(next, next.edges.find((row) => row.childId === input.id)?.parentId)?.name ?? "a new parent"}.`
      : `Edited ${entity?.name ?? "an entity"}: ${input.ownershipPct}% owned, ${input.votingPct}% voting.`,
    input.id,
  )
  return entity
}

export async function removeEntity(principal: Principal, id: string) {
  assertStructureWrite(principal)
  const structure = await loadStructure()
  const entity = entityById(structure, id)
  let next: CorporateStructure
  try {
    next = archiveEntity(structure, id)
  } catch (error) {
    rethrow(error)
  }
  await persist(structure, next)
  await audit(principal, "delete", "archiveEntity", `Archived ${entity?.name ?? "an entity"} and its subtree.`, id)
  return { id, archived: true }
}

export async function setFlows(principal: Principal, id: string, flows: Partial<IntercompanyFlows>) {
  assertStructureWrite(principal)
  const structure = await loadStructure()
  let next: CorporateStructure
  try {
    next = updateFlows(structure, id, flows)
  } catch (error) {
    rethrow(error)
  }
  await persist(structure, next)
  await audit(principal, "update", "setFlows", `Updated the intercompany flows on one ownership edge.`, id)
  return next.edges.find((row) => row.id === id) ?? null
}

/**
 * Write the whole structure back, in one transaction-shaped pass.
 *
 * Rewriting every row rather than diffing keeps the persisted shape and the
 * in-memory shape identical, and the structure is small enough (tens of rows) that
 * the cost does not matter. The seeded rows carry their flag, so a rewrite cannot
 * turn a seeded entity into a removable one.
 */
async function persist(before: CorporateStructure, after: CorporateStructure) {
  const db = await getDb()
  await db.delete(structureEdges)
  await db.delete(structureEntities)
  await writeStructure({
    entities: after.entities,
    edges: after.edges,
  })
  void before
}

export interface StructureAuditRow {
  id: string
  at: string
  actorId: string
  actorName: string
  kind: string
  action: string
  summary: string
  entityId: string | null
}

/** The structure's own audit trail, newest first. Holdco-wide sessions only. */
export async function listStructureAudit(principal: Principal, limit = 40): Promise<StructureAuditRow[]> {
  if (!isHoldcoWide(principal)) return []
  await migrateStructure()
  const db = await getDb()
  const rows = await db.select().from(structureAudit).orderBy(asc(structureAudit.at))
  return rows
    .filter((row) => row.id !== SEED_KEY)
    .reverse()
    .slice(0, limit)
    .map((row) => ({
      id: row.id,
      at: row.at.toISOString(),
      actorId: row.actorId,
      actorName: row.actorName,
      kind: row.kind,
      action: row.action,
      summary: row.summary,
      entityId: row.entityId,
    }))
}

/** The apex id, for a caller that only has a structure. Re-exported so routes need one import. */
export { apexId }
