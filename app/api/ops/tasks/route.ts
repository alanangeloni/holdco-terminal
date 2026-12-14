import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { parseTaskInput } from "@/lib/ops/parse"
import { commentTask, createTask, listComments, listTasks, updateTask } from "@/lib/ops/repo"

export const GET = route(async ({ principal, request }) => {
  const tasks = await listTasks(principal, {
    companyId: query(request, "companyId"),
    assigneeActorId: query(request, "assignee") ?? undefined,
    includeDone: query(request, "done") === "1",
  })
  return { tasks }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  if (body.commentOn) {
    return { comment: await commentTask(principal, String(body.commentOn), String(body.body ?? "")) }
  }
  const input = parseTaskInput(body)
  if (!input.title) throw badRequest("A task needs a title.")
  return { task: await createTask(principal, input) }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which task?")
  return { task: await updateTask(principal, id, parseTaskInput(body)) }
})

export const PUT = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which task?")
  return { comments: await listComments(principal, id) }
})

export const dynamic = "force-dynamic"
