import { dealsRoute, query, readJson } from "@/lib/deals/route"
import { buildDealsPayload, createDeal, deleteDeal, moveDeal, updateDeal, setDiligence } from "@/lib/deals/repo"
import { OpsError } from "@/lib/ops/access"
import type { AcquisitionStage, DiligenceKey } from "@/lib/deals/types"

/**
 * The acquisition pipeline.
 *
 * `GET` returns the whole desk — both pipelines — so the two tabs open from one
 * request and cannot disagree about what the holdco is looking at. `POST` creates,
 * `PATCH` updates or moves a card, and `DELETE` removes one. A move is validated
 * against the stage rule on the server, so a crafted request cannot skip diligence.
 */
export const GET = dealsRoute(async ({ principal }) => {
  return buildDealsPayload(principal)
})

export const POST = dealsRoute(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  return { deal: await createDeal(principal, body) }
})

export const PATCH = dealsRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw new OpsError(400, "Which target?", "bad_request")
  const body = await readJson<{ action?: string; stage?: AcquisitionStage; key?: DiligenceKey; done?: boolean } & Record<string, unknown>>(request)
  if (body.action === "move") {
    if (!body.stage) throw new OpsError(400, "Which stage?", "bad_request")
    return { deal: await moveDeal(principal, id, body.stage) }
  }
  if (body.action === "diligence") {
    if (!body.key) throw new OpsError(400, "Which diligence line?", "bad_request")
    return { deal: await setDiligence(principal, id, body.key, Boolean(body.done)) }
  }
  return { deal: await updateDeal(principal, id, body) }
})

export const DELETE = dealsRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw new OpsError(400, "Which target?", "bad_request")
  return deleteDeal(principal, id)
})

export const dynamic = "force-dynamic"
