import { route } from "@/lib/ops/handler"
import { buildHudPayload } from "@/lib/ops/hud"

/**
 * The command HUD for the session that is asking.
 *
 * There is no company parameter: the scope is the principal's, resolved from the
 * cookie or the bearer token, and the payload is built from a book already
 * narrowed to it. A company member gets one company's readiness, radar, missions
 * and feed — never the holdco rollup, and never a hidden company's row.
 */
export const GET = route(async ({ principal }) => {
  return buildHudPayload(principal)
})

export const dynamic = "force-dynamic"
