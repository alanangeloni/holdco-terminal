import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { parseDocInput } from "@/lib/ops/parse"
import { archiveDoc, createDoc, getDoc, listDocs, updateDoc } from "@/lib/ops/repo"
import { DOC_KINDS, type DocKind } from "@/lib/ops/types"

/**
 * Live block docs.
 *
 * A page's body is the serialized block list, so the route is a plain read and
 * write of text. The wall is applied on every call: a member reads only their own
 * companies' pages and a holdco-level page never reaches them at all.
 */
export const GET = route(async ({ principal, request }) => {
  const id = query(request, "id")
  if (id) return { doc: await getDoc(principal, id) }
  const kind = query(request, "kind")
  const docs = await listDocs(principal, {
    companyId: query(request, "companyId"),
    kind: kind && DOC_KINDS.includes(kind as DocKind) ? (kind as DocKind) : undefined,
    includeArchived: query(request, "archived") === "1",
  })
  return { docs }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const input = parseDocInput(body)
  if (!input.title) throw badRequest("A page needs a title.")
  return { doc: await createDoc(principal, input) }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which page?")
  if (body.action === "archive" || body.action === "restore") {
    return { doc: await archiveDoc(principal, id, body.action === "archive") }
  }
  return { doc: await updateDoc(principal, id, parseDocInput(body)) }
})

export const DELETE = route(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw badRequest("Which page?")
  return { doc: await archiveDoc(principal, id, true) }
})

export const dynamic = "force-dynamic"
