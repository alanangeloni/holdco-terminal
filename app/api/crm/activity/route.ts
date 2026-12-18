import { badRequest } from "@/lib/ops/access"
import { readJson, route } from "@/lib/ops/handler"
import { logActivity, parseActivityInput } from "@/lib/crm/repo"

/**
 * The activity timeline.
 *
 * A quick-log is one write: the entry itself, plus the touch that resets a deal's
 * stale clock. Posting an entry against another company's deal is refused by the
 * repository before anything is written.
 */
export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const input = parseActivityInput(body)
  if (!input.accountId && !input.dealId) throw badRequest("Log the entry against an account or a deal.")
  return { activity: await logActivity(principal, input) }
})

export const dynamic = "force-dynamic"
