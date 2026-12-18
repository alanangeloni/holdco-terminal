import { dealsRoute } from "@/lib/deals/route"
import { underwrite, underwritingVerdict } from "@/lib/deals/model"
import { getDeal } from "@/lib/deals/repo"
import { getPool } from "@/lib/capital/repo"
import { OpsError } from "@/lib/ops/access"
import { query } from "@/lib/deals/route"

/**
 * The live underwriting calculator for one target.
 *
 * The drawer asks for this on every keystroke of the model, so the answer is the
 * server's arithmetic against the holdco's own hurdles. A target is read through the
 * deals wall first, so an unauthenticated or company-scoped caller learns nothing
 * about which targets exist.
 */
export const GET = dealsRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw new OpsError(400, "Which target?", "bad_request")
  const deal = await getDeal(principal, id)
  const pool = await getPool(principal)
  const reading = underwrite(deal)
  return {
    deal,
    underwriting: reading,
    verdict: underwritingVerdict(reading, pool.targetIrr, pool.targetRoic),
    pool,
  }
})

export const dynamic = "force-dynamic"
