import { agentRoute, query } from "@/lib/ops/handler"
import { listActivity } from "@/lib/ops/repo"

export const GET = agentRoute(async ({ principal, request }) => {
  const events = await listActivity(principal, {
    companyId: query(request, "companyId"),
    since: query(request, "since"),
    limit: Number(query(request, "limit") ?? 100),
  })
  return { events, cursor: new Date().toISOString() }
})

export const dynamic = "force-dynamic"
