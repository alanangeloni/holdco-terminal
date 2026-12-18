import type { TaskInput } from "@/lib/ops/repo"
import type { DocInput } from "@/lib/ops/repo"
import type { ActorInput } from "@/lib/ops/repo"
import {
  ACCESS_ROLES,
  ACTOR_KINDS,
  ACTOR_STATUSES,
  AGENT_PLATFORMS,
  DOC_KINDS,
  POST_KINDS,
  TASK_EFFORTS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type AccessRole,
  type ActorKind,
  type ActorStatus,
  type AgentPlatform,
  type DocKind,
  type PostKind,
  type TaskEffort,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/ops/types"

function text(value: unknown) {
  return typeof value === "string" ? value : undefined
}

function idList(value: unknown) {
  if (!Array.isArray(value)) return undefined
  return value.filter((item): item is string => typeof item === "string")
}

export function parseActorInput(body: Record<string, unknown>): ActorInput {
  const input: ActorInput = {}
  if (text(body.name) !== undefined) input.name = text(body.name)
  if (text(body.jobTitle) !== undefined) input.jobTitle = text(body.jobTitle)
  if (text(body.platformNote) !== undefined) input.platformNote = text(body.platformNote)
  if (text(body.email) !== undefined) input.email = text(body.email)
  if (text(body.notes) !== undefined) input.notes = text(body.notes)
  if (text(body.kind) && ACTOR_KINDS.includes(text(body.kind) as ActorKind)) input.kind = text(body.kind) as ActorKind
  if (text(body.accessRole) && ACCESS_ROLES.includes(text(body.accessRole) as AccessRole)) {
    input.accessRole = text(body.accessRole) as AccessRole
  }
  if (text(body.status) && ACTOR_STATUSES.includes(text(body.status) as ActorStatus)) {
    input.status = text(body.status) as ActorStatus
  }
  if (body.platform === null) input.platform = null
  else if (text(body.platform) && AGENT_PLATFORMS.includes(text(body.platform) as AgentPlatform)) {
    input.platform = text(body.platform) as AgentPlatform
  }
  if (body.reportsToId === null) input.reportsToId = null
  else if (text(body.reportsToId) !== undefined) input.reportsToId = text(body.reportsToId)
  const companies = idList(body.companyIds)
  if (companies) input.companyIds = companies
  return input
}

export function parseTaskInput(body: Record<string, unknown>): TaskInput {
  const input: TaskInput = {}
  if (text(body.title) !== undefined) input.title = text(body.title)
  if (text(body.detail) !== undefined) input.detail = text(body.detail)
  if (text(body.blockedReason) !== undefined) input.blockedReason = text(body.blockedReason)
  if (body.companyId === null) input.companyId = null
  else if (text(body.companyId) !== undefined) input.companyId = text(body.companyId)
  if (text(body.status) && TASK_STATUSES.includes(text(body.status) as TaskStatus)) {
    input.status = text(body.status) as TaskStatus
  }
  if (text(body.priority) && TASK_PRIORITIES.includes(text(body.priority) as TaskPriority)) {
    input.priority = text(body.priority) as TaskPriority
  }
  if (text(body.effort) && TASK_EFFORTS.includes(text(body.effort) as TaskEffort)) {
    input.effort = text(body.effort) as TaskEffort
  }
  if (typeof body.rank === "number" && Number.isFinite(body.rank)) input.rank = Math.round(body.rank)
  if (text(body.tag) !== undefined) input.tag = text(body.tag)
  if (body.wikiPageId === null) input.wikiPageId = null
  else if (text(body.wikiPageId) !== undefined) input.wikiPageId = text(body.wikiPageId)
  if (body.kpiId === null) input.kpiId = null
  else if (text(body.kpiId) !== undefined) input.kpiId = text(body.kpiId)
  if (body.dueDate === null) input.dueDate = null
  else if (text(body.dueDate) !== undefined) input.dueDate = text(body.dueDate)
  if (body.assigneeActorId === null) input.assigneeActorId = null
  else if (text(body.assigneeActorId) !== undefined) input.assigneeActorId = text(body.assigneeActorId)
  return input
}

export function parseDocInput(body: Record<string, unknown>): DocInput {
  const input: DocInput = {}
  if (text(body.title) !== undefined) input.title = text(body.title)
  if (text(body.body) !== undefined) input.body = text(body.body)
  if (text(body.template) !== undefined) input.template = text(body.template)
  if (body.companyId === null) input.companyId = null
  else if (text(body.companyId) !== undefined) input.companyId = text(body.companyId)
  if (body.parentId === null) input.parentId = null
  else if (text(body.parentId) !== undefined) input.parentId = text(body.parentId)
  if (text(body.kind) && DOC_KINDS.includes(text(body.kind) as DocKind)) input.kind = text(body.kind) as DocKind
  if (typeof body.pinned === "boolean") input.pinned = body.pinned
  return input
}

export function parsePostKind(value: unknown): PostKind | undefined {
  return POST_KINDS.includes(value as PostKind) ? (value as PostKind) : undefined
}
