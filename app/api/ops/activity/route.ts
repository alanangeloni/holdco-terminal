import { query, route } from "@/lib/ops/handler"
import { listActivity } from "@/lib/ops/repo"

export const GET = route(async ({ principal, request }) => {
  const events = await listActivity(principal, {
    companyId: query(request, "companyId"),
    actorId: query(request, "actor") ?? undefined,
    kind: query(request, "kind") ?? undefined,
    limit: Number(query(request, "limit") ?? 200),
  })
  return { events }
})

export const dynamic = "force-dynamic"
