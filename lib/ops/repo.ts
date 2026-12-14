import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { activity, agentTokens, channels, memberships, posts, taskComments, tasks, actors } from "@/lib/db/schema"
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
  TASK_PRIORITIES,
  TASK_STATUSES,
  newId,
  nowIso,
  type AccessRole,
  type Actor,
  type ActorKind,
  type ActorStatus,
  type AgentPlatform,
  type PostKind,
  type Task,
  type TaskComment,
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

function taskRow(row: typeof tasks.$inferSelect): Task {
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
  return rows.map(taskRow)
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
}

function normaliseTaskInput(principal: Principal, input: TaskInput) {
  if (input.companyId) {
    if (!canSeeCompany(principal, input.companyId)) throw forbidden("That company is outside your access.")
  } else if (!isHoldcoWide(principal)) {
    throw forbidden("A holdco-wide task is limited to holdco owners and admins.")
  }
  if (input.status !== undefined && !TASK_STATUSES.includes(input.status)) throw badRequest("Unknown task status.")
  if (input.priority !== undefined && !TASK_PRIORITIES.includes(input.priority)) throw badRequest("Unknown priority.")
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
  return taskRow(row)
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
