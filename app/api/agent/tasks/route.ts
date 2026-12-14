import { agentRoute, query, readJson } from "@/lib/ops/handler"
import { parseTaskInput } from "@/lib/ops/parse"
import { commentTask, createTask, getTask, listComments, listTasks, updateTask } from "@/lib/ops/repo"
import { badRequest } from "@/lib/ops/access"

export const GET = agentRoute(async ({ principal, request }) => {
  const id = query(request, "id")
  if (id) {
    const task = await getTask(principal, id)
    return { task, comments: await listComments(principal, id) }
  }
  const tasks = await listTasks(principal, {
    companyId: query(request, "companyId"),
    status: query(request, "status") ? [query(request, "status") as never] : undefined,
    assigneeActorId: query(request, "assignee") ?? undefined,
    includeDone: query(request, "done") === "1",
  })
  return { tasks }
})

export const POST = agentRoute(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const input = parseTaskInput(body)
  if (!input.title) throw badRequest("A task needs a title.")
  return { task: await createTask(principal, { ...input, assigneeActorId: input.assigneeActorId ?? principal.actorId }) }
})

/**
 * One endpoint covers claim, status changes, and completion so an agent never has
 * to guess which verb applies. Everything still runs through `getTask`, so a task
 * in another company answers 403 rather than 404-and-then-some.
 */
export const PATCH = agentRoute(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which task?")
  if (body.action === "claim") {
    return { task: await updateTask(principal, id, { assigneeActorId: principal.actorId, status: "doing" }) }
  }
  if (body.action === "complete") {
    return { task: await updateTask(principal, id, { status: "done" }) }
  }
  if (body.action === "comment") {
    return { comment: await commentTask(principal, id, String(body.body ?? "")) }
  }
  return { task: await updateTask(principal, id, parseTaskInput(body)) }
})

export const dynamic = "force-dynamic"
