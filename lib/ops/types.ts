/** Domain types for the people-and-agents command center. */

export type ActorKind = "human" | "agent"
export type AccessRole = "owner" | "admin" | "member"
export type ActorStatus = "active" | "idle" | "blocked" | "offline"
export type AgentPlatform = "grok-bot" | "muse" | "other"
export type TaskStatus = "backlog" | "todo" | "doing" | "blocked" | "done"
export type TaskPriority = "low" | "normal" | "high" | "urgent"
export type ChannelKind = "channel" | "thread"
export type PostKind = "post" | "status" | "handoff"

export const ACTOR_KINDS: ActorKind[] = ["human", "agent"]
export const ACCESS_ROLES: AccessRole[] = ["owner", "admin", "member"]
export const ACTOR_STATUSES: ActorStatus[] = ["active", "idle", "blocked", "offline"]
export const AGENT_PLATFORMS: AgentPlatform[] = ["grok-bot", "muse", "other"]
export const TASK_STATUSES: TaskStatus[] = ["backlog", "todo", "doing", "blocked", "done"]
export const TASK_PRIORITIES: TaskPriority[] = ["low", "normal", "high", "urgent"]
export const POST_KINDS: PostKind[] = ["post", "status", "handoff"]

export const PLATFORM_LABEL: Record<AgentPlatform, string> = {
  "grok-bot": "Grok Bot",
  muse: "Muse",
  other: "Other",
}

export const STATUS_LABEL: Record<ActorStatus, string> = {
  active: "Active",
  idle: "Idle",
  blocked: "Blocked",
  offline: "Offline",
}

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  backlog: "Backlog",
  todo: "To do",
  doing: "Doing",
  blocked: "Blocked",
  done: "Done",
}

export const TASK_PRIORITY_LABEL: Record<TaskPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
}

export const POST_KIND_LABEL: Record<PostKind, string> = {
  post: "Post",
  status: "Status update",
  handoff: "Handoff",
}

export interface Actor {
  id: string
  name: string
  kind: ActorKind
  jobTitle: string
  platform: AgentPlatform | null
  platformNote: string
  accessRole: AccessRole
  status: ActorStatus
  reportsToId: string | null
  email: string
  notes: string
  lastCheckinAt: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
  companyIds: string[]
}

export interface Task {
  id: string
  title: string
  detail: string
  companyId: string | null
  status: TaskStatus
  priority: TaskPriority
  dueDate: string | null
  assigneeActorId: string | null
  createdByActorId: string | null
  blockedReason: string
  sourcePostId: string | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export interface TaskComment {
  id: string
  taskId: string
  authorActorId: string | null
  body: string
  createdAt: string
}

export interface Channel {
  id: string
  slug: string
  name: string
  kind: ChannelKind
  companyId: string | null
  description: string
  createdByActorId: string | null
  createdAt: string
  archivedAt: string | null
}

export interface Post {
  id: string
  channelId: string
  authorActorId: string | null
  kind: PostKind
  body: string
  parentPostId: string | null
  taskId: string | null
  createdAt: string
  mentions: string[]
}

export type ActivityKind =
  | "actor.added"
  | "actor.updated"
  | "actor.archived"
  | "task.created"
  | "task.assigned"
  | "task.status"
  | "task.comment"
  | "task.completed"
  | "checkin"
  | "note"
  | "post"
  | "reply"
  | "handoff"
  | "channel.created"
  | "token.created"
  | "token.revoked"
  | "membership.granted"
  | "membership.revoked"

export interface OpsActivity {
  id: string
  actorId: string | null
  kind: ActivityKind
  companyId: string | null
  taskId: string | null
  channelId: string | null
  postId: string | null
  message: string
  createdAt: string
}

export interface AgentTokenSummary {
  id: string
  actorId: string
  label: string
  prefix: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"

export function newId(prefix: string) {
  const bytes = new Uint8Array(10)
  crypto.getRandomValues(bytes)
  let body = ""
  for (const byte of bytes) body += ALPHABET[byte % ALPHABET.length]
  return `${prefix}_${body}`
}

export function nowIso() {
  return new Date().toISOString()
}
