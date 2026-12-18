import { route } from "@/lib/ops/handler"
import { buildWorkspacePayload } from "@/lib/ops/workspace"

/**
 * The work workspace payload for the session that is asking.
 *
 * There is no company parameter: the scope is the principal's. A company member
 * gets their own board, roster, pages and metrics, and `leaderboard` comes back
 * `null` — the cross-company Master View and the execution leaderboard are the
 * holdco owner's, and the server is what makes that true.
 */
export const GET = route(async ({ principal }) => {
  return buildWorkspacePayload(principal)
})

export const dynamic = "force-dynamic"
