/** Domain types for the people-and-agents command center. */

export type ActorKind = "human" | "agent"
export type AccessRole = "owner" | "admin" | "member"
export type ActorStatus = "active" | "idle" | "blocked" | "offline"
export type AgentPlatform = "grok-bot" | "muse" | "other"
export type TaskStatus = "backlog" | "todo" | "doing" | "review" | "blocked" | "done"
export type TaskPriority = "low" | "normal" | "high" | "urgent"
/** The effort weight a card carries. It sets the points a ship pays. */
export type TaskEffort = "XS" | "S" | "M" | "L" | "XL"
export type ChannelKind = "channel" | "thread"
export type PostKind = "post" | "status" | "handoff"

export const ACTOR_KINDS: ActorKind[] = ["human", "agent"]
export const ACCESS_ROLES: AccessRole[] = ["owner", "admin", "member"]
export const ACTOR_STATUSES: ActorStatus[] = ["active", "idle", "blocked", "offline"]
export const AGENT_PLATFORMS: AgentPlatform[] = ["grok-bot", "muse", "other"]
export const TASK_STATUSES: TaskStatus[] = ["backlog", "todo", "doing", "review", "blocked", "done"]
export const TASK_PRIORITIES: TaskPriority[] = ["low", "normal", "high", "urgent"]
export const TASK_EFFORTS: TaskEffort[] = ["XS", "S", "M", "L", "XL"]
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
  todo: "Up next",
  doing: "In progress",
  review: "In review",
  blocked: "Blocked",
  done: "Shipped",
}

export const TASK_PRIORITY_LABEL: Record<TaskPriority, string> = {
  low: "P3",
  normal: "P2",
  high: "P1",
  urgent: "P0",
}

/** The executive reading of a priority: P0 is the one that cannot wait. */
export const TASK_PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
}

/** Points a ship pays, by effort weight. A blocker cleared pays the same as a ship. */
export const EFFORT_XP: Record<TaskEffort, number> = {
  XS: 3,
  S: 5,
  M: 8,
  L: 13,
  XL: 21,
}

export const EFFORT_LABEL: Record<TaskEffort, string> = {
  XS: "XS",
  S: "S",
  M: "M",
  L: "L",
  XL: "XL",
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
  /** Effort weight, which sets the points a ship pays. */
  effort: TaskEffort
  /** Order inside a status lane. Lower sorts first. */
  rank: number
  /** Tag the board can filter on, e.g. the initiative a card belongs to. */
  tag: string
  /** The `/wiki` page this card is documented on, when there is one. */
  wikiPageId: string | null
  /** The KPI this card moves, when it names one. */
  kpiId: string | null
  subtasks: Subtask[]
}

export interface Subtask {
  id: string
  taskId: string
  title: string
  done: boolean
  rank: number
  createdAt: string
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

export type DocKind = "brief" | "meeting" | "decision" | "sop"

export const DOC_KINDS: DocKind[] = ["brief", "meeting", "decision", "sop"]

export const DOC_KIND_LABEL: Record<DocKind, string> = {
  brief: "Brief",
  meeting: "Meeting",
  decision: "Decision",
  sop: "SOP",
}

/** A live block document. The body is the serialized block list. */
export interface DocRecord {
  id: string
  companyId: string | null
  kind: DocKind
  title: string
  body: string
  parentId: string | null
  template: string
  pinned: boolean
  createdByActorId: string | null
  createdAt: string
  updatedAt: string
  archivedAt: string | null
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
