/**
 * The CRM's domain model.
 *
 * This module is deliberately pure: it holds the vocabularies, the stage
 * probabilities, the money math, the stale and overdue rules, the capacity
 * roll-up, and the automation evaluator. Nothing here reads a database, a clock
 * or the browser — a caller passes `now` and the rows, and gets a number back.
 * That is what lets the whole desk be tested without a server, and it is why the
 * API and the page can never disagree about a weighted pipeline or a stale deal:
 * they call the same function.
 *
 * The wall is *not* here. Scoping belongs to `lib/crm/repo.ts`, which narrows
 * before it serialises. This module will happily total rows from six companies;
 * it never decides who may read them.
 */

/* ------------------------------------------------------------------ */
/* Vocabularies                                                        */
/* ------------------------------------------------------------------ */

/** The pipeline, in order. The two closed stages are terminal. */
export const DEAL_STAGES = ["lead", "qualified", "discovery", "proposal", "negotiation", "won", "lost"] as const
export type DealStage = (typeof DEAL_STAGES)[number]

export const OPEN_STAGES: DealStage[] = ["lead", "qualified", "discovery", "proposal", "negotiation"]

/** A blocked item that has held for this long is escalated. Two days, as the brief asks. */
export const BLOCKED_ESCALATE_AFTER_HOURS = 48

/** A deal untouched for this long is stale. Fourteen days is the line the desk draws. */
export const STALE_AFTER_DAYS = 14

/** A renewal inside this window is "at risk" for the forecast strip. */
export const RENEWAL_RISK_DAYS = 90

/** A seat at or under this many open items is not overloaded. */
export const CAPACITY_SOFT_LIMIT = 6

/** The probability a stage carries. A won deal is certain; a lost one is worth nothing. */
export const STAGE_PROBABILITY: Record<DealStage, number> = {
  lead: 0.1,
  qualified: 0.25,
  discovery: 0.4,
  proposal: 0.55,
  negotiation: 0.75,
  won: 1,
  lost: 0,
}

export const STAGE_LABEL: Record<DealStage, string> = {
  lead: "Lead",
  qualified: "Qualified",
  discovery: "Demo / Discovery",
  proposal: "Proposal",
  negotiation: "Negotiation",
  won: "Closed Won",
  lost: "Closed Lost",
}

export function isStage(value: unknown): value is DealStage {
  return typeof value === "string" && (DEAL_STAGES as readonly string[]).includes(value)
}

export function isOpenStage(stage: DealStage) {
  return stage !== "won" && stage !== "lost"
}

/** The next stage a drag forward lands on; `null` at the end of the line. */
export function nextStage(stage: DealStage): DealStage | null {
  const index = DEAL_STAGES.indexOf(stage)
  if (index < 0 || index >= DEAL_STAGES.length - 1) return null
  return DEAL_STAGES[index + 1]
}

/** Where a deal may be dragged. A closed deal only reopens to the last open stage. */
export function droppableStages(from: DealStage): DealStage[] {
  if (from === "won" || from === "lost") return ["negotiation"]
  return DEAL_STAGES.filter((stage) => stage !== from)
}

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

export const LIFECYCLE_STAGES = ["prospect", "active", "expansion", "at_risk", "churned"] as const
export type LifecycleStage = (typeof LIFECYCLE_STAGES)[number]

export const LIFECYCLE_LABEL: Record<LifecycleStage, string> = {
  prospect: "Prospect",
  active: "Active Customer",
  expansion: "Expansion",
  at_risk: "At Risk",
  churned: "Churned",
}

export const HEALTH_LEVELS = ["healthy", "watch", "at_risk"] as const
export type HealthLevel = (typeof HEALTH_LEVELS)[number]

export const HEALTH_LABEL: Record<HealthLevel, string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At Risk",
}

export function isLifecycle(value: unknown): value is LifecycleStage {
  return typeof value === "string" && (LIFECYCLE_STAGES as readonly string[]).includes(value)
}

export function isHealth(value: unknown): value is HealthLevel {
  return typeof value === "string" && (HEALTH_LEVELS as readonly string[]).includes(value)
}

/* ------------------------------------------------------------------ */
/* Team board                                                          */
/* ------------------------------------------------------------------ */

export const WORK_STATUSES = ["on_track", "in_progress", "needs_review", "waiting", "at_risk", "blocked", "done"] as const
export type WorkStatus = (typeof WORK_STATUSES)[number]

export const WORK_STATUS_LABEL: Record<WorkStatus, string> = {
  on_track: "On Track",
  in_progress: "In Progress",
  needs_review: "Needs Review",
  waiting: "Waiting",
  at_risk: "At Risk",
  blocked: "Blocked",
  done: "Done",
}

/** The statuses that are not finished. `done` is the only closed one. */
export function isOpenWork(status: WorkStatus) {
  return status !== "done"
}

export const PRIORITIES = ["critical", "high", "medium", "low"] as const
export type Priority = (typeof PRIORITIES)[number]

export const PRIORITY_LABEL: Record<Priority, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
}

/** A rough weight for the priority, so a roll-up can rank a queue. */
export const PRIORITY_WEIGHT: Record<Priority, number> = { critical: 4, high: 3, medium: 2, low: 1 }

export function isWorkStatus(value: unknown): value is WorkStatus {
  return typeof value === "string" && (WORK_STATUSES as readonly string[]).includes(value)
}

export function isPriority(value: unknown): value is Priority {
  return typeof value === "string" && (PRIORITIES as readonly string[]).includes(value)
}

/* ------------------------------------------------------------------ */
/* The rows                                                            */
/* ------------------------------------------------------------------ */

export interface Account {
  id: string
  companyId: string
  name: string
  segment: string
  lifecycle: LifecycleStage
  health: HealthLevel
  healthScore: number
  acv: number
  arr: number
  renewalDate: string | null
  ownerActorId: string | null
  industry: string
  notes: string
  createdAt: string
  updatedAt: string
}

export interface Contact {
  id: string
  companyId: string
  accountId: string
  name: string
  title: string
  email: string
  phone: string
  role: string
  createdAt: string
}

export interface Deal {
  id: string
  companyId: string
  accountId: string | null
  accountName: string
  name: string
  stage: DealStage
  amount: number
  probability: number
  ownerActorId: string | null
  nextStep: string
  expectedClose: string | null
  createdAt: string
  updatedAt: string
  closedAt: string | null
  /** When the deal last moved or was touched. Drives the stale flag. */
  touchedAt: string
}

export const ACTIVITY_KINDS = ["call", "email", "demo", "note", "agent"] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  call: "Call",
  email: "Email",
  demo: "Demo",
  note: "Note",
  agent: "Agent Action",
}

export function isActivityKind(value: unknown): value is ActivityKind {
  return typeof value === "string" && (ACTIVITY_KINDS as readonly string[]).includes(value)
}

export interface ActivityEntry {
  id: string
  companyId: string
  accountId: string | null
  dealId: string | null
  kind: ActivityKind
  subject: string
  body: string
  actorActorId: string | null
  at: string
  createdAt: string
}

export interface BoardItem {
  id: string
  companyId: string
  title: string
  detail: string
  ownerActorId: string | null
  status: WorkStatus
  priority: Priority
  dueDate: string | null
  progress: number
  blockedSince: string | null
  escalatedAt: string | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export const TRIGGERS = ["deal_stage", "deal_stale", "board_blocked", "account_health"] as const
export type TriggerKind = (typeof TRIGGERS)[number]

export const TRIGGER_LABEL: Record<TriggerKind, string> = {
  deal_stage: "Deal moves to a stage",
  deal_stale: "Deal sits in a stage",
  board_blocked: "Team or agent item is Blocked",
  account_health: "Account health drops to",
}

export const ACTIONS = ["create_task", "flag_escalation", "mark_stale", "notify_owner", "revenue_alert"] as const
export type ActionKind = (typeof ACTIONS)[number]

export const ACTION_LABEL: Record<ActionKind, string> = {
  create_task: "Create a work item",
  flag_escalation: "Flag for CEO escalation",
  mark_stale: "Mark stale and notify the owner",
  notify_owner: "Notify the owner",
  revenue_alert: "Log a HoldCo revenue alert",
}

export interface AutomationRule {
  id: string
  companyId: string | null
  name: string
  trigger: TriggerKind
  /** The stage, status or health the trigger compares against. */
  condition: string
  /** How many days the condition must have held. Zero means immediately. */
  thresholdDays: number
  action: ActionKind
  actionNote: string
  active: boolean
  createdByActorId: string | null
  createdAt: string
  updatedAt: string
}

export interface AutomationRun {
  id: string
  ruleId: string
  ruleName: string
  companyId: string | null
  firedAt: string
  targetId: string | null
  targetLabel: string
  summary: string
  result: "fired" | "skipped" | "error"
}

export function isTrigger(value: unknown): value is TriggerKind {
  return typeof value === "string" && (TRIGGERS as readonly string[]).includes(value)
}

export function isAction(value: unknown): value is ActionKind {
  return typeof value === "string" && (ACTIONS as readonly string[]).includes(value)
}

/* ------------------------------------------------------------------ */
/* Colour                                                              */
/* ------------------------------------------------------------------ */

/**
 * The tone a status reads as.
 *
 * The colour rule is the repo's: green is good or finished, red is blocked or lost,
 * amber is in motion, and everything else is a categorical slot from the non-blue
 * palette. Nothing here ever resolves to blue or cyan, which `palette.test.ts`
 * checks against the tokens themselves.
 */
export type StatusTone = "up" | "down" | "warn" | "violet" | "orange" | "pink" | "neutral"

export const WORK_TONE: Record<WorkStatus, StatusTone> = {
  on_track: "up",
  in_progress: "warn",
  needs_review: "violet",
  waiting: "orange",
  at_risk: "pink",
  blocked: "down",
  done: "up",
}

export const PRIORITY_TONE: Record<Priority, StatusTone> = {
  critical: "down",
  high: "orange",
  medium: "warn",
  low: "neutral",
}

export const HEALTH_TONE: Record<HealthLevel, StatusTone> = {
  healthy: "up",
  watch: "warn",
  at_risk: "down",
}

export const LIFECYCLE_TONE: Record<LifecycleStage, StatusTone> = {
  prospect: "neutral",
  active: "up",
  expansion: "violet",
  at_risk: "down",
  churned: "pink",
}

export const STAGE_TONE: Record<DealStage, StatusTone> = {
  lead: "neutral",
  qualified: "violet",
  discovery: "orange",
  proposal: "warn",
  negotiation: "pink",
  won: "up",
  lost: "down",
}
