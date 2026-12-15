import { badRequest } from "@/lib/ops/access"
import { readJson, route } from "@/lib/ops/handler"
import { EDITABLE, assertCanWrite, canWrite, refusedComputed, ruleFor, validateWrite, type WriteKind } from "@/lib/ops/edit"
import { logActivity } from "@/lib/ops/repo"

/**
 * The edit gate.
 *
 * The book lives in the browser, so this route is the one authority a write has to
 * pass through before it is applied: it checks the company wall, checks the role,
 * validates every field, and refuses a value for a computed column. The client
 * only applies a write this route said yes to, and the response carries the
 * cleaned values so the row it writes is the row the server checked.
 *
 * `GET` returns what this principal may write, so a desk can hide an edit button
 * for a form that would be refused rather than offer it and fail later.
 */

const KINDS: WriteKind[] = ["create", "update", "archive"]

export const GET = route(async ({ principal }) => {
  const writable: Record<string, string[]> = {}
  for (const rule of Object.values(EDITABLE)) {
    if (rule.collection === "companies") {
      if (canWrite(principal, rule.collection, null)) writable[rule.collection] = rule.fields.map((field) => field.key)
      continue
    }
    writable[rule.collection] = rule.fields.map((field) => field.key)
  }
  return {
    principal: { actorId: principal.actorId, name: principal.name, role: principal.role, kind: principal.kind, companyIds: principal.companyIds },
    holdcoWide: principal.role === "owner" || principal.role === "admin",
    /** Companies this principal may write in. `null` means all of them. */
    companies: principal.role === "owner" || principal.role === "admin" ? null : principal.companyIds,
    writable,
  }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const collection = String(body.collection ?? "")
  if (!collection) throw badRequest("Which collection?")
  const kind = String(body.kind ?? "update") as WriteKind
  if (!KINDS.includes(kind)) throw badRequest("A write is a create, an update or an archive.")

  const rule = ruleFor(collection)
  const companyId = typeof body.companyId === "string" ? body.companyId : body.companyId === null ? null : undefined
  const id = typeof body.id === "string" ? body.id : null

  assertCanWrite(principal, { collection, companyId, kind, id })

  const raw = body.values && typeof body.values === "object" ? (body.values as Record<string, unknown>) : {}
  // A computed column is never an input: the field is dropped by the rule, and a
  // caller that sent one is told rather than quietly ignored.
  const smuggled = refusedComputed(rule, raw)
  if (kind !== "archive" && smuggled.length) {
    throw badRequest(`“${smuggled[0]}” is computed and cannot be edited. Change its inputs instead.`)
  }

  const { values, issues } = kind === "archive" ? { values: {}, issues: [] } : validateWrite(rule, raw, { partial: kind === "update" })
  if (issues.length) {
    return { ok: false, issues }
  }
  if (kind === "create" && rule.company && !companyId) throw badRequest(`Choose the company ${rule.noun} belongs to.`)
  if (kind !== "create" && !id) throw badRequest("Which record?")

  await logActivity(principal, {
    kind: kind === "create" ? "note" : "note",
    companyId: companyId ?? null,
    message:
      kind === "create"
        ? `Added ${rule.noun} from the desk.`
        : kind === "archive"
          ? `Archived ${rule.noun}.`
          : `Edited ${rule.noun}.`,
  })

  return { ok: true, values, collection, kind, id, companyId: companyId ?? null }
})

export const dynamic = "force-dynamic"
