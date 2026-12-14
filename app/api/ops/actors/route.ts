import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { archiveActor, checkIn, createActor, getActor, listActors, updateActor } from "@/lib/ops/repo"
import { parseActorInput } from "@/lib/ops/parse"

export const GET = route(async ({ principal, request }) => {
  const id = query(request, "id")
  if (id) {
    const actor = await getActor(principal, id)
    return { actor, canSeeHoldco: principal.role === "owner" || principal.role === "admin" }
  }
  const includeArchived = query(request, "archived") === "1"
  const actors = await listActors(principal, { includeArchived })
  return { actors, canSeeHoldco: principal.role === "owner" || principal.role === "admin" }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const input = parseActorInput(body)
  if (!input.name) throw badRequest("A name is required.")
  return { actor: await createActor(principal, input) }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which person or agent?")
  if (body.action === "archive" || body.action === "restore") {
    return { actor: await archiveActor(principal, id, body.action === "archive") }
  }
  if (body.action === "checkin") {
    return { actor: await checkIn(principal, { actorId: id, status: body.status as never, note: body.note as string }) }
  }
  return { actor: await updateActor(principal, id, parseActorInput(body)) }
})

export const DELETE = route(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw badRequest("Which person or agent?")
  return { actor: await archiveActor(principal, id, true) }
})

export const dynamic = "force-dynamic"
