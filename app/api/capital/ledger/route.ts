import { capitalRoute, query, readJson } from "@/lib/capital/route"
import { createLedger, deleteLedger, listLedger, updateLedger } from "@/lib/capital/repo"
import { OpsError } from "@/lib/ops/access"

/**
 * The cash sweep, dividend and intercompany ledger.
 *
 * A list, a create, an update and a delete, all behind the capital wall. The entries
 * are holdco-level records — what the holdco swept up and what it lent down — so there
 * is no company-scoped view of this ledger to narrow.
 */
export const GET = capitalRoute(async ({ principal }) => {
  return { ledger: await listLedger(principal) }
})

export const POST = capitalRoute(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  return { entry: await createLedger(principal, body) }
})

export const PATCH = capitalRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw new OpsError(400, "Which entry?", "bad_request")
  const body = await readJson<Record<string, unknown>>(request)
  return { entry: await updateLedger(principal, id, body) }
})

export const DELETE = capitalRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw new OpsError(400, "Which entry?", "bad_request")
  return deleteLedger(principal, id)
})

export const dynamic = "force-dynamic"
