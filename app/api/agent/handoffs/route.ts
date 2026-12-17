import { badRequest, forbidden } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { createHandoff, getHandoff, listHandoffs, resolveHandoff } from "@/lib/brain/repo"

/**
 * Structured handoffs.
 *
 * A handoff is the record behind the `handoff` post kind: who is handing what to whom,
 * in which company, what is in the way, and whether it has been picked up. The wall is
 * the company wall — a member can hand off inside their own company and nowhere else.
 */
export const GET = route(async ({ principal, request }) => {
  const id = query(request, "id")
  if (id) return { handoff: await getHandoff(principal, id) }
  const status = query(request, "status")
  return {
    handoffs: await listHandoffs(principal, {
      companyId: query(request, "companyId"),
      status: status === "open" || status === "resolved" || status === "all" ? status : "all",
    }),
  }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  return {
    handoff: await createHandoff(principal, {
      summary: String(body.summary ?? ""),
      blockers: String(body.blockers ?? ""),
      toActorId: body.toActorId ? String(body.toActorId) : null,
      companyId: body.companyId ? String(body.companyId) : null,
    }),
  }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which handoff?")
  if (body.action !== "resolve" && body.action !== "reopen") throw forbidden("Only resolve or reopen is allowed here.")
  return { handoff: await resolveHandoff(principal, id, body.action === "resolve") }
})

export const dynamic = "force-dynamic"
