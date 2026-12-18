import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { parseTaskInput } from "@/lib/ops/parse"
import {
  addSubtask,
  commentTask,
  createTask,
  deleteSubtask,
  getTask,
  listComments,
  listTasks,
  moveTask,
  moveTasks,
  toggleSubtask,
  updateSubtask,
  updateTask,
} from "@/lib/ops/repo"
import { TASK_STATUSES, type TaskStatus } from "@/lib/ops/types"

export const GET = route(async ({ principal, request }) => {
  const id = query(request, "id")
  if (id) {
    return { task: await getTask(principal, id), comments: await listComments(principal, id) }
  }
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
  if (body.subtaskOn) {
    return { task: await addSubtask(principal, String(body.subtaskOn), String(body.title ?? "")) }
  }
  const input = parseTaskInput(body)
  if (!input.title) throw badRequest("A task needs a title.")
  return { task: await createTask(principal, input) }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which task?")

  // A lane move carries an index, so the board and the list can share one write.
  if (body.move) {
    const toStatus = String(body.status ?? "") as TaskStatus
    if (!TASK_STATUSES.includes(toStatus)) throw badRequest("Unknown task status.")
    return { task: await moveTask(principal, id, toStatus, Number(body.index ?? 0)) }
  }
  if (Array.isArray(body.ids) && body.status) {
    const toStatus = String(body.status) as TaskStatus
    if (!TASK_STATUSES.includes(toStatus)) throw badRequest("Unknown task status.")
    return { tasks: await moveTasks(principal, body.ids.map(String), toStatus) }
  }
  if (body.subtask) {
    return { task: await toggleSubtask(principal, id, String(body.subtask), typeof body.done === "boolean" ? body.done : undefined) }
  }
  if (body.renameSubtask) {
    return { task: await updateSubtask(principal, id, String(body.renameSubtask), { title: String(body.title ?? ""), rank: typeof body.rank === "number" ? body.rank : undefined }) }
  }
  return { task: await updateTask(principal, id, parseTaskInput(body)) }
})

export const PUT = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which task?")
  return { comments: await listComments(principal, id) }
})

export const DELETE = route(async ({ principal, request }) => {
  const id = query(request, "id")
  const subtaskId = query(request, "subtask")
  if (!id) throw badRequest("Which task?")
  if (subtaskId) return { task: await deleteSubtask(principal, id, subtaskId) }
  throw badRequest("Say which checklist item to remove.")
})

export const dynamic = "force-dynamic"
