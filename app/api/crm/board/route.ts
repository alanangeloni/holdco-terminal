import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import {
  createBoardItem,
  escalateBoardItem,
  parseBoardInput,
  readCrm,
  reassignBoardItem,
  updateBoardItem,
} from "@/lib/crm/repo"

/**
 * The team and agent board.
 *
 * `reassign` and `escalate` are their own verbs rather than a generic patch, because
 * both are one-click controls on the accountability strip and both write a stamp
 * the desk reads back (an escalation time, a new owner).
 */
export const GET = route(async ({ principal, request }) => {
  const companyId = query(request, "companyId")
  const snapshot = await readCrm(principal, { companyId })
  return { board: snapshot.board, capacity: snapshot.metrics.capacity }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const input = parseBoardInput(body)
  if (!input.title) throw badRequest("A board item needs a title.")
  return { item: await createBoardItem(principal, input) }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which item?")
  if (body.action === "reassign") {
    return { item: await reassignBoardItem(principal, id, String(body.ownerActorId ?? "")) }
  }
  if (body.action === "escalate") {
    return { item: await escalateBoardItem(principal, id, body.flag !== false) }
  }
  return { item: await updateBoardItem(principal, id, parseBoardInput(body)) }
})

export const dynamic = "force-dynamic"
