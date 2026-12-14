import { agentRoute, readJson } from "@/lib/ops/handler"
import { checkIn, getActor, listTasks } from "@/lib/ops/repo"
import type { ActorStatus } from "@/lib/ops/types"

export const GET = agentRoute(async ({ principal }) => {
  const me = await getActor(principal, principal.actorId)
  const tasks = await listTasks(principal, { assigneeActorId: principal.actorId })
  return { agent: me, tasks }
})

export const POST = agentRoute(async ({ principal, request }) => {
  const body = await readJson<{ status?: ActorStatus; note?: string }>(request)
  const agent = await checkIn(principal, { status: body.status, note: body.note })
  return { agent }
})

export const dynamic = "force-dynamic"
