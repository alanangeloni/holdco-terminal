import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { createDeal, moveDeal, parseDealInput, readCrm, updateDeal } from "@/lib/crm/repo"
import { isStage } from "@/lib/crm/model"

/**
 * Deals, and the drag-and-drop move.
 *
 * `PATCH` with a `stage` and no other field is a move: it resets the stale clock
 * and stamps a close, which is exactly what the board's drop handler sends. The
 * route is separate from the snapshot so a drag does not re-read the whole desk.
 */
export const GET = route(async ({ principal, request }) => {
  const companyId = query(request, "companyId")
  const snapshot = await readCrm(principal, { companyId })
  return { deals: snapshot.deals, stages: snapshot.metrics.stages, totals: snapshot.metrics.totals }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const input = parseDealInput(body)
  if (!input.name) throw badRequest("A deal needs a name.")
  return { deal: await createDeal(principal, input) }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which deal?")
  // A move is its own write, so a drag cannot accidentally clear a next step.
  if (body.stage !== undefined && body.move === true) {
    if (!isStage(body.stage)) throw badRequest("That is not a pipeline stage.")
    return { deal: await moveDeal(principal, id, body.stage) }
  }
  return { deal: await updateDeal(principal, id, parseDealInput(body)) }
})

export const dynamic = "force-dynamic"
