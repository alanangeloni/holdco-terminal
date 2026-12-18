import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { activity, agentTokens, channels, docs, memberships, posts, subtasks, taskComments, tasks, actors } from "@/lib/db/schema"
import {
  badRequest,
  canSeeChannel,
  canSeeCompany,
  companyScope,
  forbidden,
  isHoldcoWide,
  notFound,
  type Principal,
} from "@/lib/ops/access"
import { mintToken } from "@/lib/ops/tokens"
import {
  ACCESS_ROLES,
  AGENT_PLATFORMS,
  ACTOR_KINDS,
  ACTOR_STATUSES,
  POST_KINDS,
  TASK_EFFORTS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  DOC_KINDS,
  newId,
  nowIso,
  type AccessRole,
  type Actor,
  type ActorKind,
  type ActorStatus,
  type AgentPlatform,
  type DocKind,
  type DocRecord,
  type PostKind,
  type Subtask,
  type Task,
  type TaskComment,
  type TaskEffort,
  type TaskPriority,
  type TaskStatus,
  type Channel,
  type Post,
  type OpsActivity,
  type ActivityKind,
  type AgentTokenSummary,
} from "@/lib/ops/types"

const iso = (value: Date | null) => (value ? value.toISOString() : null)

function actorRow(row: typeof actors.$inferSelect, companyIds: string[]): Actor {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as ActorKind,
    jobTitle: row.jobTitle,
    platform: (row.platform as AgentPlatform | null) ?? null,
    platformNote: row.platformNote,
    accessRole: row.accessRole as AccessRole,
    status: row.status as ActorStatus,
    reportsToId: row.reportsToId,
    email: row.email,
    notes: row.notes,
    lastCheckinAt: iso(row.lastCheckinAt),
    archivedAt: iso(row.archivedAt),
    createdAt: iso(row.createdAt) ?? nowIso(),
    updatedAt: iso(row.updatedAt) ?? nowIso(),
    companyIds,
  }
}

function subtaskRow(row: typeof subtasks.$inferSelect): Subtask {
  return {
    id: row.id,
    taskId: row.taskId,
    title: row.title,
    done: row.done,
    rank: row.rank,
    createdAt: iso(row.createdAt) ?? nowIso(),
    completedAt: iso(row.completedAt),
  }
}

function taskRow(row: typeof tasks.$inferSelect, subtaskRows: Subtask[] = []): Task {
  return {
    id: row.id,
    title: row.title,
    detail: row.detail,
    companyId: row.companyId,
    status: row.status as TaskStatus,
    priority: row.priority as TaskPriority,
    dueDate: row.dueDate,
    assigneeActorId: row.assigneeActorId,
    createdByActorId: row.createdByActorId,
    blockedReason: row.blockedReason,
    sourcePostId: row.sourcePostId,
    createdAt: iso(row.createdAt) ?? nowIso(),
    updatedAt: iso(row.updatedAt) ?? nowIso(),
    completedAt: iso(row.completedAt),
    effort: (TASK_EFFORTS.includes(row.effort as TaskEffort) ? row.effort : "M") as TaskEffort,
    rank: row.rank,
    tag: row.tag,
    wikiPageId: row.wikiPageId,
    kpiId: row.kpiId,
    subtasks: subtaskRows.sort((left, right) => left.rank - right.rank || left.createdAt.localeCompare(right.createdAt)),
  }
}

function channelRow(row: typeof channels.$inferSelect): Channel {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    kind: row.kind === "thread" ? "thread" : "channel",
    companyId: row.companyId,
    description: row.description,
    createdByActorId: row.createdByActorId,
    createdAt: iso(row.createdAt) ?? nowIso(),
    archivedAt: iso(row.archivedAt),
  }
}

function postRow(row: typeof posts.$inferSelect): Post {
  return {
    id: row.id,
    channelId: row.channelId,
    authorActorId: row.authorActorId,
    kind: (POST_KINDS.includes(row.kind as PostKind) ? row.kind : "post") as PostKind,
    body: row.body,
    parentPostId: row.parentPostId,
    taskId: row.taskId,
    createdAt: iso(row.createdAt) ?? nowIso(),
    mentions: row.mentions ?? [],
  }
}

function activityRow(row: typeof activity.$inferSelect): OpsActivity {
  return {
    id: row.id,
    actorId: row.actorId,
    kind: row.kind as ActivityKind,
    companyId: row.companyId,
    taskId: row.taskId,
    channelId: row.channelId,
    postId: row.postId,
    message: row.message,
    createdAt: iso(row.createdAt) ?? nowIso(),
  }
}

async function companyIdMap(actorIds?: string[]) {
  const db = await getDb()
  const rows = actorIds?.length
    ? await db.select().from(memberships).where(inArray(memberships.actorId, actorIds))
    : await db.select().from(memberships)
  const map = new Map<string, string[]>()
  for (const row of rows) {
    const list = map.get(row.actorId) ?? []
    list.push(row.companyId)
    map.set(row.actorId, list)
  }
  return map
}

/* ------------------------------------------------------------------ */
/* Actors                                                              */
/* ------------------------------------------------------------------ */

export async function listActors(principal: Principal, options: { includeArchived?: boolean } = {}) {
  const db = await getDb()
  const rows = await db.select().from(actors).orderBy(actors.name)
  const map = await companyIdMap(rows.map((row) => row.id))
  const all = rows.map((row) => actorRow(row, map.get(row.id) ?? []))
  const visible = isHoldcoWide(principal)
    ? all
    : all.filter((actor) => actor.id === principal.actorId || actor.companyIds.some((id) => principal.companyIds.includes(id)))
  return options.includeArchived ? visible : visible.filter((actor) => !actor.archivedAt)
}

export async function getActor(principal: Principal, id: string) {
  const db = await getDb()
  const [row] = await db.select().from(actors).where(eq(actors.id, id))
  if (!row) throw notFound("That person or agent is not on the roster.")
  const map = await companyIdMap([id])
  const actor = actorRow(row, map.get(id) ?? [])
  const shares = actor.id === principal.actorId || actor.companyIds.some((companyId) => canSeeCompany(principal, companyId))
  if (!shares && !isHoldcoWide(principal)) throw forbidden("That person or agent is outside your access.")
  return actor
}

function pickAccessRole(value: unknown, fallback: AccessRole = "member"): AccessRole {
  return ACCESS_ROLES.includes(value as AccessRole) ? (value as AccessRole) : fallback
}

/** A member cannot hand out more reach than they have. */
function assertCanGrantRole(principal: Principal, role: AccessRole) {
  if (role === "owner") throw forbidden("Only a holdco owner can make another owner.")
  if (role === "admin" && principal.role !== "owner") throw forbidden("Only a holdco owner can add an admin.")
}

export interface ActorInput {
  name?: string
  kind?: ActorKind
  jobTitle?: string
  platform?: AgentPlatform | null
  platformNote?: string
  accessRole?: AccessRole
  status?: ActorStatus
  reportsToId?: string | null
  email?: string
  notes?: string
  companyIds?: string[]
}

export async function createActor(principal: Principal, input: ActorInput) {
  const name = input.name?.trim()
  if (!name) throw badRequest("A name is required.")
  const kind: ActorKind = ACTOR_KINDS.includes(input.kind as ActorKind) ? (input.kind as ActorKind) : "human"
  const accessRole = pickAccessRole(input.accessRole)
  assertCanGrantRole(principal, accessRole)
  const companyIds = (input.companyIds ?? []).filter((id) => canSeeCompany(principal, id))
  if (!isHoldcoWide(principal) && companyIds.some((id) => !principal.companyIds.includes(id))) {
    throw forbidden("You can only add people to companies you belong to.")
  }
  if (kind === "agent" && companyIds.length === 0 && !isHoldcoWide(principal)) {
    throw forbidden("An agent needs at least one company you can see.")
  }
  const db = await getDb()
  const id = newId(kind === "agent" ? "ag" : "hm")
  const stamp = new Date()
  await db.insert(actors).values({
    id,
    name,
    kind,
    jobTitle: input.jobTitle?.trim() ?? "",
    platform: kind === "agent" ? (AGENT_PLATFORMS.includes(input.platform as AgentPlatform) ? input.platform : "grok-bot") : null,
    platformNote: input.platformNote?.trim() ?? "",
    accessRole,
    status: ACTOR_STATUSES.includes(input.status as ActorStatus) ? (input.status as ActorStatus) : "active",
    reportsToId: input.reportsToId ?? null,
    email: input.email?.trim() ?? "",
    notes: input.notes?.trim() ?? "",
    createdAt: stamp,
    updatedAt: stamp,
  })
  for (const companyId of companyIds) {
    await db.insert(memberships).values({ id: newId("mb"), actorId: id, companyId, accessRole: "member", createdAt: stamp })
  }
  await logActivity(principal, {
    kind: "actor.added",
    actorId: id,
    companyId: companyIds[0] ?? null,
    message: `${name} (${kind}) added to the roster${companyIds.length ? ` for ${companyIds.length} compan${companyIds.length === 1 ? "y" : "ies"}` : ""}.`,
  })
  return getActor(principal, id)
}

export async function updateActor(principal: Principal, id: string, input: ActorInput) {
  const current = await getActor(principal, id)
  if (!isHoldcoWide(principal) && current.id !== principal.actorId) {
    throw forbidden("Only a holdco owner or admin can edit another person or agent.")
  }
  const db = await getDb()
  const patch: Partial<typeof actors.$inferInsert> = { updatedAt: new Date() }
  if (input.name !== undefined) {
    if (!input.name.trim()) throw badRequest("A name is required.")
    patch.name = input.name.trim()
  }
  if (input.kind !== undefined && ACTOR_KINDS.includes(input.kind)) patch.kind = input.kind
  if (input.jobTitle !== undefined) patch.jobTitle = input.jobTitle.trim()
  if (input.platform !== undefined) patch.platform = input.platform
  if (input.platformNote !== undefined) patch.platformNote = input.platformNote.trim()
  if (input.status !== undefined && ACTOR_STATUSES.includes(input.status)) patch.status = input.status
  if (input.reportsToId !== undefined) patch.reportsToId = input.reportsToId || null
  if (input.email !== undefined) patch.email = input.email.trim()
  if (input.notes !== undefined) patch.notes = input.notes.trim()
  if (input.accessRole !== undefined) {
    const role = pickAccessRole(input.accessRole, current.accessRole)
    assertCanGrantRole(principal, role)
    patch.accessRole = role
  }
  await db.update(actors).set(patch).where(eq(actors.id, id))
  if (input.companyIds) {
    const next = [...new Set(input.companyIds.filter((companyId) => canSeeCompany(principal, companyId)))]
    await db.delete(memberships).where(eq(memberships.actorId, id))
    for (const companyId of next) {
      await db.insert(memberships).values({ id: newId("mb"), actorId: id, companyId, accessRole: "member" })
    }
  }
  await logActivity(principal, { kind: "actor.updated", actorId: id, message: `Updated ${patch.name ?? current.name}.` })
  return getActor(principal, id)
}

export async function archiveActor(principal: Principal, id: string, archived: boolean) {
  const current = await getActor(principal, id)
  if (!isHoldcoWide(principal)) throw forbidden("Only a holdco owner or admin can archive a person or agent.")
  const db = await getDb()
  await db
    .update(actors)
    .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date(), status: archived ? "offline" : current.status })
    .where(eq(actors.id, id))
  await logActivity(principal, {
    kind: "actor.archived",
    actorId: id,
    message: `${current.name} ${archived ? "archived" : "restored"}.`,
  })
  return getActor(principal, id)
}

export async function checkIn(principal: Principal, input: { status?: ActorStatus; note?: string; actorId?: string }) {
  const target = input.actorId ?? principal.actorId
  if (target !== principal.actorId && !isHoldcoWide(principal)) throw forbidden("You can only check in for yourself.")
  const db = await getDb()
  const [row] = await db.select().from(actors).where(eq(actors.id, target))
  if (!row) throw notFound("That person or agent is not on the roster.")
  const status = ACTOR_STATUSES.includes(input.status as ActorStatus) ? (input.status as ActorStatus) : (row.status as ActorStatus)
  await db.update(actors).set({ status, lastCheckinAt: new Date(), updatedAt: new Date() }).where(eq(actors.id, target))
  const message = input.note?.trim()
    ? `${row.name} checked in (${status}): ${input.note.trim()}`
    : `${row.name} checked in (${status}).`
  await logActivity(principal, { kind: "checkin", actorId: target, message })
  return getActor(principal, target)
}

/* ------------------------------------------------------------------ */
/* Companies a principal may see                                       */
/* ------------------------------------------------------------------ */

export async function visibleCompanyIds(principal: Principal): Promise<string[] | null> {
  return companyScope(principal)
}

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

export interface TaskFilter {
  companyId?: string | null
  assigneeActorId?: string
  status?: TaskStatus[]
  includeDone?: boolean
  limit?: number
}

export async function listTasks(principal: Principal, filter: TaskFilter = {}) {
  const db = await getDb()
  const scope = companyScope(principal)
  const clauses = []
  if (scope !== null) {
    if (scope.length === 0) return []
    clauses.push(inArray(tasks.companyId, scope))
  }
  if (filter.companyId !== undefined && filter.companyId !== null) {
    if (!canSeeCompany(principal, filter.companyId)) throw forbidden("That company is outside your access.")
    clauses.push(eq(tasks.companyId, filter.companyId))
  }
  if (filter.assigneeActorId) clauses.push(eq(tasks.assigneeActorId, filter.assigneeActorId))
  if (filter.status?.length) clauses.push(inArray(tasks.status, filter.status))
  if (!filter.includeDone) clauses.push(sql`${tasks.status} <> 'done'`)
  const rows = await db
    .select()
    .from(tasks)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(tasks.updatedAt))
    .limit(filter.limit ?? 400)
  const byTask = await subtasksFor(rows.map((row) => row.id))
  return rows.map((row) => taskRow(row, byTask.get(row.id) ?? []))
}

/** Every subtask for a set of task ids, grouped by task, in one round trip. */
async function subtasksFor(taskIds: string[]) {
  const map = new Map<string, Subtask[]>()
  if (!taskIds.length) return map
  const db = await getDb()
  const rows = await db.select().from(subtasks).where(inArray(subtasks.taskId, taskIds)).orderBy(subtasks.rank)
  for (const row of rows) {
    const list = map.get(row.taskId) ?? []
    list.push(subtaskRow(row))
    map.set(row.taskId, list)
  }
  return map
}

export interface TaskInput {
  title?: string
  detail?: string
  companyId?: string | null
  status?: TaskStatus
  priority?: TaskPriority
  dueDate?: string | null
  assigneeActorId?: string | null
  blockedReason?: string
  effort?: TaskEffort
  rank?: number
  tag?: string
  wikiPageId?: string | null
  kpiId?: string | null
}

function normaliseTaskInput(principal: Principal, input: TaskInput) {
  if (input.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  } else if (!isHoldcoWide(principal)) {
    throw forbidden("A holdco-wide task is limited to holdco owners and admins.")
  }
  if (input.status !== undefined && !TASK_STATUSES.includes(input.status)) throw badRequest("Unknown task status.")
  if (input.priority !== undefined && !TASK_PRIORITIES.includes(input.priority)) throw badRequest("Unknown priority.")
  if (input.effort !== undefined && !TASK_EFFORTS.includes(input.effort)) throw badRequest("Unknown effort weight.")
}

/** The rank a new card takes at the end of its lane. */
async function nextRank(companyId: string | null, status: TaskStatus) {
  const db = await getDb()
  const rows = await db
    .select({ rank: tasks.rank })
    .from(tasks)
    .where(companyId ? and(eq(tasks.companyId, companyId), eq(tasks.status, status)) : eq(tasks.status, status))
  return rows.reduce((max, row) => Math.max(max, row.rank), 0) + 1000
}

export async function createTask(principal: Principal, input: TaskInput) {
  const title = input.title?.trim()
  if (!title) throw badRequest("A task needs a title.")
  normaliseTaskInput(principal, input)
  const db = await getDb()
  const id = newId("tk")
  const stamp = new Date()
  const status: TaskStatus = input.status && TASK_STATUSES.includes(input.status) ? input.status : "todo"
  await db.insert(tasks).values({
    id,
    title,
    detail: input.detail?.trim() ?? "",
    companyId: input.companyId ?? null,
    status,
    priority: input.priority && TASK_PRIORITIES.includes(input.priority) ? input.priority : "normal",
    dueDate: input.dueDate ?? null,
    assigneeActorId: input.assigneeActorId ?? null,
    createdByActorId: principal.actorId,
    blockedReason: input.blockedReason?.trim() ?? "",
    effort: input.effort && TASK_EFFORTS.includes(input.effort) ? input.effort : "M",
    rank: input.rank ?? (await nextRank(input.companyId ?? null, status)),
    tag: input.tag?.trim() ?? "",
    wikiPageId: input.wikiPageId ?? null,
    kpiId: input.kpiId ?? null,
    createdAt: stamp,
    updatedAt: stamp,
    completedAt: status === "done" ? stamp : null,
  })
  await logActivity(principal, {
    kind: "task.created",
    taskId: id,
    companyId: input.companyId ?? null,
    message: `Created task “${title}”.`,
  })
  return getTask(principal, id)
}

export async function getTask(principal: Principal, id: string) {
  const db = await getDb()
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id))
  if (!row) throw notFound("That task is not on the board.")
  if (!canSeeCompany(principal, row.companyId)) throw forbidden("That task belongs to a company outside your access.")
  const map = await subtasksFor([id])
  return taskRow(row, map.get(id) ?? [])
}

export async function updateTask(principal: Principal, id: string, input: TaskInput) {
  const current = await getTask(principal, id)
  if (input.companyId !== undefined && input.companyId !== current.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  }
  normaliseTaskInput(principal, { ...input, companyId: input.companyId === undefined ? current.companyId : input.companyId })
  const db = await getDb()
  const patch: Partial<typeof tasks.$inferInsert> = { updatedAt: new Date() }
  if (input.title !== undefined) patch.title = input.title.trim()
  if (input.detail !== undefined) patch.detail = input.detail.trim()
  if (input.companyId !== undefined) patch.companyId = input.companyId
  if (input.priority !== undefined) patch.priority = input.priority
  if (input.dueDate !== undefined) patch.dueDate = input.dueDate
  if (input.assigneeActorId !== undefined) patch.assigneeActorId = input.assigneeActorId
  if (input.blockedReason !== undefined) patch.blockedReason = input.blockedReason.trim()
  if (input.effort !== undefined) patch.effort = input.effort
  if (input.rank !== undefined) patch.rank = input.rank
  if (input.tag !== undefined) patch.tag = input.tag.trim()
  if (input.wikiPageId !== undefined) patch.wikiPageId = input.wikiPageId
  if (input.kpiId !== undefined) patch.kpiId = input.kpiId
  if (input.status !== undefined) {
    patch.status = input.status
    patch.completedAt = input.status === "done" ? new Date() : null
  }
  await db.update(tasks).set(patch).where(eq(tasks.id, id))
  const next = await getTask(principal, id)
  const messages: string[] = []
  if (input.status !== undefined && input.status !== current.status) {
    messages.push(`“${next.title}” moved to ${input.status}.`)
  }
  if (input.assigneeActorId !== undefined && input.assigneeActorId !== current.assigneeActorId) {
    messages.push(`“${next.title}” ${input.assigneeActorId ? "reassigned" : "unassigned"}.`)
  }
  for (const message of messages) {
    await logActivity(principal, {
      kind: input.status === "done" ? "task.completed" : input.assigneeActorId !== undefined ? "task.assigned" : "task.status",
      taskId: id,
      companyId: next.companyId,
      message,
    })
  }
  return next
}

/**
 * Move a card to a lane and an index in one write.
 *
 * The move is resolved on the server from the lane the card will land in, so two
 * operators dragging at once cannot both take the same rank: the midpoint is
 * computed from what is stored, and a collision re-spaces the lane.
 */
export async function moveTask(principal: Principal, id: string, toStatus: TaskStatus, toIndex: number) {
  const current = await getTask(principal, id)
  if (!TASK_STATUSES.includes(toStatus)) throw badRequest("Unknown task status.")
  const db = await getDb()
  const laneRows = await db
    .select()
    .from(tasks)
    .where(current.companyId ? and(eq(tasks.companyId, current.companyId), eq(tasks.status, toStatus)) : eq(tasks.status, toStatus))
  const lane = laneRows
    .filter((row) => row.id !== id)
    .sort((left, right) => left.rank - right.rank || left.title.localeCompare(right.title))
  const index = Math.max(0, Math.min(lane.length, Math.round(toIndex)))
  const before = index > 0 ? lane[index - 1].rank : null
  const after = index < lane.length ? lane[index].rank : null
  let rank: number
  if (before === null && after === null) rank = 1000
  else if (before === null) rank = (after as number) - 1000
  else if (after === null) rank = before + 1000
  else if (after - before > 1) rank = before + Math.floor((after - before) / 2)
  else {
    // No integer between the neighbours: re-space the lane, then take the midpoint.
    for (let cursor = 0; cursor < lane.length; cursor += 1) {
      await db.update(tasks).set({ rank: (cursor + 1) * 1000 }).where(eq(tasks.id, lane[cursor].id))
    }
    rank = (index + 1) * 1000
  }
  const shipped = toStatus === "done" && current.status !== "done"
  await db
    .update(tasks)
    .set({ status: toStatus, rank, updatedAt: new Date(), completedAt: shipped ? new Date() : toStatus !== "done" ? null : current.completedAt ? new Date(current.completedAt) : null })
    .where(eq(tasks.id, id))
  const next = await getTask(principal, id)
  await logActivity(principal, {
    kind: shipped ? "task.completed" : "task.status",
    taskId: id,
    companyId: next.companyId,
    message: shipped ? `“${next.title}” shipped.` : `“${next.title}” moved to ${toStatus}.`,
  })
  return next
}

/** Bulk lane change, for the spreadsheet's multi-select. */
export async function moveTasks(principal: Principal, ids: string[], toStatus: TaskStatus) {
  const moved: Task[] = []
  for (const id of ids) moved.push(await moveTask(principal, id, toStatus, 1_000_000))
  return moved
}

/* ------------------------------------------------------------------ */
/* Subtasks                                                            */
/* ------------------------------------------------------------------ */

export async function addSubtask(principal: Principal, taskId: string, title: string) {
  const task = await getTask(principal, taskId)
  const text = title.trim()
  if (!text) throw badRequest("A checklist item needs a title.")
  const db = await getDb()
  const id = newId("st")
  const rows = await db.select({ rank: subtasks.rank }).from(subtasks).where(eq(subtasks.taskId, taskId))
  const rank = rows.reduce((max, row) => Math.max(max, row.rank), 0) + 1000
  await db.insert(subtasks).values({ id, taskId, title: text, rank })
  await logActivity(principal, { kind: "task.status", taskId, companyId: task.companyId, message: `Added a checklist item to “${task.title}”.` })
  return getTask(principal, taskId)
}

export async function toggleSubtask(principal: Principal, taskId: string, subtaskId: string, done?: boolean) {
  await getTask(principal, taskId)
  const db = await getDb()
  const [row] = await db.select().from(subtasks).where(and(eq(subtasks.id, subtaskId), eq(subtasks.taskId, taskId)))
  if (!row) throw notFound("That checklist item is not on this card.")
  const next = done ?? !row.done
  await db.update(subtasks).set({ done: next, completedAt: next ? new Date() : null }).where(eq(subtasks.id, subtaskId))
  return getTask(principal, taskId)
}

export async function updateSubtask(principal: Principal, taskId: string, subtaskId: string, input: { title?: string; rank?: number }) {
  await getTask(principal, taskId)
  const db = await getDb()
  const [row] = await db.select().from(subtasks).where(and(eq(subtasks.id, subtaskId), eq(subtasks.taskId, taskId)))
  if (!row) throw notFound("That checklist item is not on this card.")
  const patch: Partial<typeof subtasks.$inferInsert> = {}
  if (input.title !== undefined) {
    if (!input.title.trim()) throw badRequest("A checklist item needs a title.")
    patch.title = input.title.trim()
  }
  if (input.rank !== undefined) patch.rank = input.rank
  if (Object.keys(patch).length) await db.update(subtasks).set(patch).where(eq(subtasks.id, subtaskId))
  return getTask(principal, taskId)
}

export async function deleteSubtask(principal: Principal, taskId: string, subtaskId: string) {
  await getTask(principal, taskId)
  const db = await getDb()
  await db.delete(subtasks).where(and(eq(subtasks.id, subtaskId), eq(subtasks.taskId, taskId)))
  return getTask(principal, taskId)
}

export async function commentTask(principal: Principal, taskId: string, body: string) {
  const text = body.trim()
  if (!text) throw badRequest("Write something first.")
  const task = await getTask(principal, taskId)
  const db = await getDb()
  const id = newId("tc")
  await db.insert(taskComments).values({ id, taskId, authorActorId: principal.actorId, body: text })
  await logActivity(principal, {
    kind: "task.comment",
    taskId,
    companyId: task.companyId,
    message: `Commented on “${task.title}”.`,
  })
  return (await listComments(principal, taskId)).at(-1) as TaskComment
}

export async function listComments(principal: Principal, taskId: string) {
  await getTask(principal, taskId)
  const db = await getDb()
  const rows = await db.select().from(taskComments).where(eq(taskComments.taskId, taskId)).orderBy(taskComments.createdAt)
  return rows.map<TaskComment>((row) => ({
    id: row.id,
    taskId: row.taskId,
    authorActorId: row.authorActorId,
    body: row.body,
    createdAt: iso(row.createdAt) ?? nowIso(),
  }))
}

/* ------------------------------------------------------------------ */
/* Channels and posts                                                  */
/* ------------------------------------------------------------------ */

export async function listChannels(principal: Principal) {
  const db = await getDb()
  const rows = await db.select().from(channels).where(isNull(channels.archivedAt)).orderBy(channels.name)
  return rows.map(channelRow).filter((channel) => canSeeChannel(principal, channel))
}

export async function getChannel(principal: Principal, idOrSlug: string) {
  const db = await getDb()
  const [row] = await db
    .select()
    .from(channels)
    .where(or(eq(channels.id, idOrSlug), eq(channels.slug, idOrSlug)))
  if (!row) throw notFound("That channel does not exist.")
  const channel = channelRow(row)
  if (!canSeeChannel(principal, channel)) throw forbidden("That channel belongs to a company outside your access.")
  return channel
}

export async function createChannel(
  principal: Principal,
  input: { name?: string; companyId?: string | null; description?: string; kind?: "channel" | "thread" },
) {
  const name = input.name?.trim()
  if (!name) throw badRequest("A channel needs a name.")
  if (input.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  } else if (!isHoldcoWide(principal)) {
    throw forbidden("Only a holdco owner or admin can open a holdco-wide channel.")
  }
  const db = await getDb()
  const id = newId("ch")
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}-${id.slice(-4)}`
  await db.insert(channels).values({
    id,
    slug,
    name,
    kind: input.kind === "thread" ? "thread" : "channel",
    companyId: input.companyId ?? null,
    description: input.description?.trim() ?? "",
    createdByActorId: principal.actorId,
  })
  await logActivity(principal, {
    kind: "channel.created",
    channelId: id,
    companyId: input.companyId ?? null,
    message: `Opened #${name}.`,
  })
  return getChannel(principal, id)
}

export interface PostFilter {
  channelId?: string
  since?: string | null
  limit?: number
  parentPostId?: string | null
}

export async function listPosts(principal: Principal, filter: PostFilter = {}) {
  const db = await getDb()
  const allowed = await listChannels(principal)
  const allowedIds = allowed.map((channel) => channel.id)
  if (allowedIds.length === 0) return []
  const clauses = [inArray(posts.channelId, allowedIds)]
  if (filter.channelId) {
    const channel = await getChannel(principal, filter.channelId)
    clauses.push(eq(posts.channelId, channel.id))
  }
  if (filter.since) clauses.push(gte(posts.createdAt, new Date(filter.since)))
  if (filter.parentPostId !== undefined && filter.parentPostId !== null) clauses.push(eq(posts.parentPostId, filter.parentPostId))
  const rows = await db
    .select()
    .from(posts)
    .where(and(...clauses))
    .orderBy(desc(posts.createdAt))
    .limit(filter.limit ?? 200)
  return rows.map(postRow)
}

export interface PostInput {
  channelId?: string
  channelSlug?: string
  body?: string
  kind?: PostKind
  parentPostId?: string | null
  taskId?: string | null
}

function parseMentions(body: string, actors: Actor[]) {
  const found = new Set<string>()
  for (const match of body.matchAll(/@([\w.-]+)/g)) {
    const handle = match[1].toLowerCase()
    const actor = actors.find((row) => row.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").startsWith(handle) || row.name.split(" ")[0].toLowerCase() === handle)
    if (actor) found.add(actor.id)
  }
  return [...found]
}

export async function createPost(principal: Principal, input: PostInput) {
  const body = input.body?.trim()
  if (!body) throw badRequest("A post needs something in it.")
  const key = input.channelId ?? input.channelSlug
  if (!key) throw badRequest("Choose a channel.")
  const channel = await getChannel(principal, key)
  if (input.parentPostId) {
    const db = await getDb()
    const [parent] = await db.select().from(posts).where(eq(posts.id, input.parentPostId))
    if (!parent || parent.channelId !== channel.id) throw badRequest("That reply target is in a different channel.")
  }
  const roster = await listActors(principal)
  const db = await getDb()
  const id = newId("po")
  const kind: PostKind = POST_KINDS.includes(input.kind as PostKind) ? (input.kind as PostKind) : "post"
  await db.insert(posts).values({
    id,
    channelId: channel.id,
    authorActorId: principal.actorId,
    kind,
    body,
    parentPostId: input.parentPostId ?? null,
    taskId: input.taskId ?? null,
    mentions: parseMentions(body, roster),
  })
  await logActivity(principal, {
    kind: kind === "handoff" ? "handoff" : input.parentPostId ? "reply" : "post",
    channelId: channel.id,
    postId: id,
    companyId: channel.companyId,
    message:
      kind === "handoff"
        ? `Handoff in #${channel.name}.`
        : input.parentPostId
          ? `Replied in #${channel.name}.`
          : `Posted in #${channel.name}.`,
  })
  const [row] = await db.select().from(posts).where(eq(posts.id, id))
  return postRow(row)
}

/** Turn a message into a task, keeping a link back to the thread it came from. */
export async function postToTask(principal: Principal, postId: string, input: TaskInput = {}) {
  const db = await getDb()
  const [row] = await db.select().from(posts).where(eq(posts.id, postId))
  if (!row) throw notFound("That post does not exist.")
  const channel = await getChannel(principal, row.channelId)
  const post = postRow(row)
  const title = input.title?.trim() || post.body.split("\n")[0].slice(0, 90)
  const task = await createTask(principal, {
    title,
    detail: `From #${channel.name}:\n${post.body}`,
    companyId: input.companyId ?? channel.companyId,
    priority: input.priority ?? "normal",
    dueDate: input.dueDate ?? null,
    assigneeActorId: input.assigneeActorId ?? null,
  })
  await db.update(posts).set({ taskId: task.id }).where(eq(posts.id, postId))
  await db.update(tasks).set({ sourcePostId: postId }).where(eq(tasks.id, task.id))
  return getTask(principal, task.id)
}

export async function linkTaskToPost(principal: Principal, postId: string, taskId: string) {
  const db = await getDb()
  const [row] = await db.select().from(posts).where(eq(posts.id, postId))
  if (!row) throw notFound("That post does not exist.")
  await getChannel(principal, row.channelId)
  await getTask(principal, taskId)
  await db.update(posts).set({ taskId }).where(eq(posts.id, postId))
  return postRow((await db.select().from(posts).where(eq(posts.id, postId)))[0])
}

/* ------------------------------------------------------------------ */
/* Activity                                                            */
/* ------------------------------------------------------------------ */

export async function logActivity(
  principal: Principal | null,
  input: { kind: ActivityKind; message: string; actorId?: string | null; companyId?: string | null; taskId?: string | null; channelId?: string | null; postId?: string | null },
) {
  const db = await getDb()
  await db.insert(activity).values({
    id: newId("ac"),
    actorId: input.actorId ?? principal?.actorId ?? null,
    kind: input.kind,
    companyId: input.companyId ?? null,
    taskId: input.taskId ?? null,
    channelId: input.channelId ?? null,
    postId: input.postId ?? null,
    message: input.message,
  })
}

export async function listActivity(
  principal: Principal,
  filter: { companyId?: string | null; actorId?: string; kind?: string; since?: string | null; limit?: number } = {},
) {
  const db = await getDb()
  const scope = companyScope(principal)
  const clauses = []
  if (scope !== null) {
    if (scope.length === 0) return []
    clauses.push(inArray(activity.companyId, scope))
  }
  if (filter.companyId) {
    if (!canSeeCompany(principal, filter.companyId)) throw forbidden("That company is outside your access.")
    clauses.push(eq(activity.companyId, filter.companyId))
  }
  if (filter.actorId) clauses.push(eq(activity.actorId, filter.actorId))
  if (filter.kind) clauses.push(eq(activity.kind, filter.kind))
  if (filter.since) clauses.push(gte(activity.createdAt, new Date(filter.since)))
  const rows = await db
    .select()
    .from(activity)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(activity.createdAt))
    .limit(filter.limit ?? 200)
  return rows.map(activityRow)
}

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

export async function createAgentToken(principal: Principal, actorId: string, label: string) {
  const actor = await getActor(principal, actorId)
  if (actor.kind !== "agent") throw badRequest("Agent tokens belong to agents. Add the agent first.")
  if (!isHoldcoWide(principal) && !actor.companyIds.some((id) => principal.companyIds.includes(id))) {
    throw forbidden("That agent is outside your access.")
  }
  const db = await getDb()
  const minted = mintToken()
  const id = newId("at")
  await db.insert(agentTokens).values({ id, actorId, label: label.trim() || "Agent token", prefix: minted.prefix, tokenHash: minted.hash })
  await logActivity(principal, {
    kind: "token.created",
    actorId,
    companyId: actor.companyIds[0] ?? null,
    message: `Issued a token for ${actor.name}.`,
  })
  return { id, label: label.trim() || "Agent token", prefix: minted.prefix, token: minted.plaintext, actorId }
}

export async function listAgentTokens(principal: Principal, actorId?: string) {
  const db = await getDb()
  const rows = actorId
    ? await db.select().from(agentTokens).where(eq(agentTokens.actorId, actorId)).orderBy(desc(agentTokens.createdAt))
    : await db.select().from(agentTokens).orderBy(desc(agentTokens.createdAt))
  const visible = isHoldcoWide(principal)
    ? rows
    : rows.filter((row) => row.actorId === principal.actorId)
  return visible.map<AgentTokenSummary>((row) => ({
    id: row.id,
    actorId: row.actorId,
    label: row.label,
    prefix: row.prefix,
    createdAt: iso(row.createdAt) ?? nowIso(),
    lastUsedAt: iso(row.lastUsedAt),
    revokedAt: iso(row.revokedAt),
  }))
}

export async function revokeAgentToken(principal: Principal, id: string) {
  const db = await getDb()
  const [row] = await db.select().from(agentTokens).where(eq(agentTokens.id, id))
  if (!row) throw notFound("That token does not exist.")
  if (!isHoldcoWide(principal) && row.actorId !== principal.actorId) throw forbidden("That token belongs to someone else.")
  await db.update(agentTokens).set({ revokedAt: new Date(), revoked: true }).where(eq(agentTokens.id, id))
  await logActivity(principal, { kind: "token.revoked", actorId: row.actorId, message: `Revoked token ${row.prefix}…` })
  return { id, revoked: true }
}

/* ------------------------------------------------------------------ */
/* Live block docs                                                     */
/* ------------------------------------------------------------------ */

function docRow(row: typeof docs.$inferSelect): DocRecord {
  return {
    id: row.id,
    companyId: row.companyId,
    kind: (DOC_KINDS.includes(row.kind as DocKind) ? row.kind : "brief") as DocKind,
    title: row.title,
    body: row.body,
    parentId: row.parentId,
    template: row.template,
    pinned: row.pinned,
    createdByActorId: row.createdByActorId,
    createdAt: iso(row.createdAt) ?? nowIso(),
    updatedAt: iso(row.updatedAt) ?? nowIso(),
    archivedAt: iso(row.archivedAt),
  }
}

export interface DocFilter {
  companyId?: string | null
  kind?: DocKind
  includeArchived?: boolean
  limit?: number
}

/**
 * Every doc the principal may read.
 *
 * A member reads only their own companies' docs. A holdco-level doc (`companyId`
 * null) reaches a holdco-wide session only, exactly as a holdco-level task does,
 * so the Master View can carry a shared page without leaking it to a member.
 */
export async function listDocs(principal: Principal, filter: DocFilter = {}) {
  const db = await getDb()
  const scope = companyScope(principal)
  const clauses = []
  if (scope !== null) {
    if (scope.length === 0) return []
    clauses.push(inArray(docs.companyId, scope))
  }
  if (filter.companyId !== undefined && filter.companyId !== null) {
    if (!canSeeCompany(principal, filter.companyId)) throw forbidden("That company is outside your access.")
    clauses.push(eq(docs.companyId, filter.companyId))
  }
  if (filter.kind) clauses.push(eq(docs.kind, filter.kind))
  if (!filter.includeArchived) clauses.push(isNull(docs.archivedAt))
  const rows = await db
    .select()
    .from(docs)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(docs.pinned), desc(docs.updatedAt))
    .limit(filter.limit ?? 300)
  return rows.map(docRow)
}

export async function getDoc(principal: Principal, id: string) {
  const db = await getDb()
  const [row] = await db.select().from(docs).where(eq(docs.id, id))
  if (!row) throw notFound("That page is not in the book.")
  if (!canSeeCompany(principal, row.companyId)) throw forbidden("That page belongs to a company outside your access.")
  return docRow(row)
}

export interface DocInput {
  title?: string
  body?: string
  companyId?: string | null
  kind?: DocKind
  parentId?: string | null
  template?: string
  pinned?: boolean
}

function normaliseDocInput(principal: Principal, input: DocInput) {
  if (input.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  } else if (!isHoldcoWide(principal)) {
    throw forbidden("A holdco-wide page is limited to holdco owners and admins.")
  }
  if (input.kind !== undefined && !DOC_KINDS.includes(input.kind)) throw badRequest("Unknown page kind.")
}

export async function createDoc(principal: Principal, input: DocInput) {
  const title = input.title?.trim()
  if (!title) throw badRequest("A page needs a title.")
  normaliseDocInput(principal, input)
  const db = await getDb()
  const id = newId("dc")
  const stamp = new Date()
  await db.insert(docs).values({
    id,
    companyId: input.companyId ?? null,
    kind: input.kind && DOC_KINDS.includes(input.kind) ? input.kind : "brief",
    title,
    body: input.body ?? "",
    parentId: input.parentId ?? null,
    template: input.template ?? "",
    pinned: Boolean(input.pinned),
    createdByActorId: principal.actorId,
    createdAt: stamp,
    updatedAt: stamp,
  })
  await logActivity(principal, { kind: "note", companyId: input.companyId ?? null, message: `Wrote “${title}”.` })
  return getDoc(principal, id)
}

export async function updateDoc(principal: Principal, id: string, input: DocInput) {
  const current = await getDoc(principal, id)
  if (input.companyId !== undefined && input.companyId !== current.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  }
  normaliseDocInput(principal, { ...input, companyId: input.companyId === undefined ? current.companyId : input.companyId })
  const db = await getDb()
  const patch: Partial<typeof docs.$inferInsert> = { updatedAt: new Date() }
  if (input.title !== undefined) {
    if (!input.title.trim()) throw badRequest("A page needs a title.")
    patch.title = input.title.trim()
  }
  if (input.body !== undefined) patch.body = input.body
  if (input.companyId !== undefined) patch.companyId = input.companyId
  if (input.kind !== undefined) patch.kind = input.kind
  if (input.parentId !== undefined) patch.parentId = input.parentId
  if (input.template !== undefined) patch.template = input.template
  if (input.pinned !== undefined) patch.pinned = input.pinned
  await db.update(docs).set(patch).where(eq(docs.id, id))
  return getDoc(principal, id)
}

export async function archiveDoc(principal: Principal, id: string, archived: boolean) {
  const current = await getDoc(principal, id)
  const db = await getDb()
  await db.update(docs).set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() }).where(eq(docs.id, id))
  await logActivity(principal, { kind: "note", companyId: current.companyId, message: `${archived ? "Archived" : "Restored"} “${current.title}”.` })
  return getDoc(principal, id)
}
