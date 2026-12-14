import { badRequest } from "@/lib/ops/access"
import { readJson, route } from "@/lib/ops/handler"
import { createAgentToken, listAgentTokens, revokeAgentToken } from "@/lib/ops/repo"

export const GET = route(async ({ principal }) => ({ tokens: await listAgentTokens(principal) }))

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<{ actorId?: string; label?: string }>(request)
  if (!body.actorId) throw badRequest("Which agent is this token for?")
  return createAgentToken(principal, body.actorId, body.label ?? "")
})

export const DELETE = route(async ({ principal, request }) => {
  const body = await readJson<{ id?: string }>(request)
  if (!body.id) throw badRequest("Which token?")
  return revokeAgentToken(principal, body.id)
})

export const dynamic = "force-dynamic"
