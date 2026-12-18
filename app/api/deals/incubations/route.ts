import { dealsRoute, query, readJson } from "@/lib/deals/route"
import { createIncubation, deleteIncubation, graduateIncubation, listIncubations, moveIncubation, updateIncubation } from "@/lib/deals/repo"
import { OpsError } from "@/lib/ops/access"
import type { IncubationStage } from "@/lib/deals/types"

/**
 * The incubation lab.
 *
 * A stage-gated board of studio theses, with the same one-step move rule the board
 * enforces and a graduation endpoint that records the spin-out. Nothing here creates
 * a company: graduation writes the decision and the company id, and the desk opens the
 * books through the Books layer, so there is one way to create a company in this app.
 */
export const GET = dealsRoute(async ({ principal }) => {
  return { incubations: await listIncubations(principal) }
})

export const POST = dealsRoute(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  return { incubation: await createIncubation(principal, body) }
})

export const PATCH = dealsRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw new OpsError(400, "Which thesis?", "bad_request")
  const body = await readJson<{ action?: string; stage?: IncubationStage } & Record<string, unknown>>(request)
  if (body.action === "move") {
    if (!body.stage) throw new OpsError(400, "Which stage?", "bad_request")
    return { incubation: await moveIncubation(principal, id, body.stage) }
  }
  if (body.action === "graduate") {
    return graduateIncubation(principal, id)
  }
  return { incubation: await updateIncubation(principal, id, body) }
})

export const DELETE = dealsRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw new OpsError(400, "Which thesis?", "bad_request")
  return deleteIncubation(principal, id)
})

export const dynamic = "force-dynamic"
