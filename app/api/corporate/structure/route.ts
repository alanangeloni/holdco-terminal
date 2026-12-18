import { badRequest } from "@/lib/ops/access"
import { readJson, route } from "@/lib/ops/handler"
import { seed } from "@/lib/seed"
import { ENTITY_TYPES } from "@/lib/hierarchy"
import {
  createEntity,
  editEntity,
  listStructureAudit,
  readStructure,
  removeEntity,
  setFlows,
} from "@/lib/corporate/repo"

/**
 * The ownership record, over HTTP.
 *
 * `GET` returns the structure the caller may read, already narrowed: a holdco
 * owner or admin gets the whole tree with every node's roll-up, and a company
 * member gets exactly one node and no edges. The narrowing happens inside
 * `readStructure` before any number is computed, so a sibling's name or figure is
 * never serialised into a response the browser could inspect.
 *
 * `POST` writes. Only a holdco owner may, and a member's attempt is a plain `403`
 * from `assertStructureWrite` with no detail about the tree.
 *
 * The book the roll-up reads is the deterministic seed, because the structure is
 * server-side and the browser book is not. That is the same choice the BI desk and
 * the agent brain make, and for the same reason: a server that answered from a
 * browser's copy of the book would be trusting the browser.
 */

export const GET = route(async ({ principal, request }) => {
  const url = new URL(request.url)
  const withAudit = url.searchParams.get("audit") === "1"
  const book = seed()
  const snapshot = await readStructure(principal, book)
  const audit = withAudit ? await listStructureAudit(principal) : undefined
  return {
    scope: snapshot.scope,
    narrowed: snapshot.narrowed,
    canEdit: snapshot.canEdit,
    asOf: snapshot.asOf,
    apexId: snapshot.apexId,
    entityCount: snapshot.entityCount,
    companies: snapshot.companies,
    entities: snapshot.entities.map((entity) => ({
      id: entity.id,
      name: entity.name,
      code: entity.code,
      entityType: entity.entityType,
      jurisdiction: entity.jurisdiction,
      companyId: entity.companyId,
      intercompanyNote: entity.intercompanyNote,
      seeded: Boolean(entity.seeded),
      financials: entity.financials ?? null,
    })),
    edges: snapshot.edges,
    rollup: {
      apexId: snapshot.rollup.apexId,
      asOf: snapshot.rollup.asOf,
      totals: snapshot.rollup.totals,
      nodes: snapshot.rollup.nodes,
    },
    issues: snapshot.issues,
    audit,
  }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const action = String(body.action ?? "")

  if (action === "add") {
    const entityType = String(body.entityType ?? "") as (typeof ENTITY_TYPES)[number]
    if (!ENTITY_TYPES.includes(entityType)) throw badRequest("Choose an entity type.")
    if (entityType === "APEX_HOLDCO") throw badRequest("There is already an apex holding company.")
    const parentId = String(body.parentId ?? "")
    if (!parentId) throw badRequest("Choose the parent this entity sits under.")
    const created = await createEntity(principal, {
      name: String(body.name ?? ""),
      code: String(body.code ?? ""),
      entityType,
      jurisdiction: String(body.jurisdiction ?? ""),
      companyId: body.companyId ? String(body.companyId) : null,
      intercompanyNote: body.intercompanyNote ? String(body.intercompanyNote) : "",
      parentId,
      ownershipPct: Number(body.ownershipPct ?? 100),
      votingPct: Number(body.votingPct ?? body.ownershipPct ?? 100),
    })
    return { ok: true, entity: created }
  }

  if (action === "edit") {
    const id = String(body.id ?? "")
    if (!id) throw badRequest("Which entity?")
    const entity = await editEntity(principal, {
      id,
      ownershipPct: Number(body.ownershipPct ?? 100),
      votingPct: Number(body.votingPct ?? body.ownershipPct ?? 100),
      jurisdiction: body.jurisdiction === undefined ? undefined : String(body.jurisdiction),
      name: body.name === undefined ? undefined : String(body.name),
      intercompanyNote: body.intercompanyNote === undefined ? undefined : String(body.intercompanyNote),
      parentId: body.parentId === undefined ? undefined : String(body.parentId),
    })
    return { ok: true, entity }
  }

  if (action === "archive") {
    const id = String(body.id ?? "")
    if (!id) throw badRequest("Which entity?")
    return { ok: true, ...(await removeEntity(principal, id)) }
  }

  if (action === "flows") {
    const id = String(body.id ?? "")
    if (!id) throw badRequest("Which ownership edge?")
    const flows = await setFlows(principal, id, {
      managementFeeAnnual: body.managementFeeAnnual === undefined ? undefined : Number(body.managementFeeAnnual),
      dividendUpstreamAnnual: body.dividendUpstreamAnnual === undefined ? undefined : Number(body.dividendUpstreamAnnual),
      intercompanyLoanBalance: body.intercompanyLoanBalance === undefined ? undefined : Number(body.intercompanyLoanBalance),
    })
    return { ok: true, edge: flows }
  }

  throw badRequest("A write is an add, an edit, an archive or a flow update.")
})

export const dynamic = "force-dynamic"
