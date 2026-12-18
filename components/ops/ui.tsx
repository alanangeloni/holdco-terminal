"use client"

import Link from "next/link"
import { useMemo } from "react"
import { cn } from "cn"
import { Tag, type Tone } from "@/components/terminal/kit"
import { companyCode, companyName } from "@/lib/ops/companies"
import type { Actor, ActorStatus, OpsActivity, Task, TaskPriority, TaskStatus } from "@/lib/ops/types"
import { PLATFORM_LABEL, STATUS_LABEL, TASK_PRIORITY_LABEL, TASK_STATUS_LABEL } from "@/lib/ops/types"

export const STATUS_TONE: Record<ActorStatus, Tone> = {
  active: "up",
  idle: "info",
  blocked: "down",
  offline: "neutral",
}

export const TASK_TONE: Record<TaskStatus, Tone> = {
  backlog: "neutral",
  todo: "info",
  doing: "warn",
  review: "accent",
  blocked: "down",
  done: "up",
}

export const PRIORITY_TONE: Record<TaskPriority, Tone> = {
  low: "neutral",
  normal: "info",
  high: "warn",
  urgent: "down",
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()
}

export function ActorBadge({ actor, size = "md" }: { actor: Pick<Actor, "name" | "kind"> | null | undefined; size?: "xs" | "sm" | "md" }) {
  const box = size === "xs" ? "size-4 text-[8px]" : size === "sm" ? "size-5 text-[9px]" : "size-7 text-[10px]"
  if (!actor) {
    return (
      <span className={cn("grid shrink-0 place-items-center border border-dashed border-border font-mono text-muted-foreground", box)} title="Unassigned">
        —
      </span>
    )
  }
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center border font-mono",
        box,
        actor.kind === "agent" ? "border-steel/60 bg-steel/10 text-steel" : "border-amber/50 bg-amber/10 text-amber",
      )}
      title={`${actor.name} · ${actor.kind}`}
    >
      {initials(actor.name)}
    </span>
  )
}

export function StatusDot({ status }: { status: ActorStatus }) {
  const color =
    status === "active" ? "bg-up" : status === "blocked" ? "bg-down" : status === "idle" ? "bg-amber" : "bg-muted-foreground"
  return <span className={cn("inline-block size-1.5 shrink-0 rounded-full", color)} title={STATUS_LABEL[status]} />
}

export function relativeTime(value: string | null | undefined) {
  if (!value) return "never"
  const then = Date.parse(value)
  if (Number.isNaN(then)) return "never"
  const minutes = Math.round((Date.now() - then) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 14) return `${days}d ago`
  return `${Math.round(days / 7)}w ago`
}

/** Two days without a check-in is the line the terminal draws for "stale". */
export const STALE_AFTER_HOURS = 48

export function isStale(actor: Actor) {
  if (actor.status === "offline") return true
  if (!actor.lastCheckinAt) return true
  return Date.now() - Date.parse(actor.lastCheckinAt) > STALE_AFTER_HOURS * 3_600_000
}

/** Counted in a helper so a render never reads the clock directly. */
export function completedWithin(tasks: Task[], hours: number) {
  const cutoff = Date.now() - hours * 3_600_000
  return tasks.filter((task) => task.completedAt && Date.parse(task.completedAt) > cutoff)
}

export function isOverdue(task: Task) {
  return task.status !== "done" && Boolean(task.dueDate) && Date.parse(`${task.dueDate}T23:59:59Z`) < Date.now()
}

export function daysUntil(dueDate: string | null) {
  if (!dueDate) return null
  return Math.ceil((Date.parse(`${dueDate}T23:59:59Z`) - Date.now()) / 86_400_000)
}

export function dueLabel(task: Task) {
  const days = daysUntil(task.dueDate)
  if (days === null) return "no date"
  if (task.status === "done") return task.dueDate ?? "no date"
  if (days < 0) return `${Math.abs(days)}d late`
  if (days === 0) return "due today"
  if (days === 1) return "due tomorrow"
  return `due in ${days}d`
}

export function CompanyTag({ id, link = true }: { id: string | null; link?: boolean }) {
  if (!id) {
    return <Tag tone="warn">Holdco</Tag>
  }
  const label = companyName(id)
  return link ? (
    <Link href={`/companies/${id}`} className="hover:text-amber">
      <Tag tone="neutral" title={label}>
        {companyCode(id)} · {label}
      </Tag>
    </Link>
  ) : (
    <Tag tone="neutral" title={label}>
      {companyCode(id)} · {label}
    </Tag>
  )
}

export function TaskStatusTag({ status }: { status: TaskStatus }) {
  return <Tag tone={TASK_TONE[status]}>{TASK_STATUS_LABEL[status]}</Tag>
}

export function PriorityTag({ priority }: { priority: TaskPriority }) {
  return <Tag tone={PRIORITY_TONE[priority]}>{TASK_PRIORITY_LABEL[priority]}</Tag>
}

export function ActorStatusTag({ status }: { status: ActorStatus }) {
  return <Tag tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Tag>
}

export function PlatformTag({ platform }: { platform: Actor["platform"] }) {
  if (!platform) return null
  return (
    <Tag tone={platform === "muse" ? "info" : platform === "grok-bot" ? "warn" : "neutral"} title="Agent platform">
      {PLATFORM_LABEL[platform]}
    </Tag>
  )
}

const ACTIVITY_TONE: Record<string, Tone> = {
  "task.completed": "up",
  "task.status": "warn",
  "task.created": "info",
  "task.assigned": "info",
  "task.comment": "neutral",
  checkin: "neutral",
  note: "neutral",
  post: "info",
  reply: "neutral",
  handoff: "warn",
  "channel.created": "info",
  "token.created": "warn",
  "token.revoked": "down",
  "actor.added": "up",
  "actor.updated": "neutral",
  "actor.archived": "down",
  "membership.granted": "up",
  "membership.revoked": "down",
}

export function ActivityRow({ event, actor }: { event: OpsActivity; actor?: Actor | null }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 border-b border-border/60 py-1.5">
      <span className="pt-0.5 font-mono text-[9.5px] whitespace-nowrap text-muted-foreground">{relativeTime(event.createdAt)}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag tone={ACTIVITY_TONE[event.kind] ?? "neutral"}>{event.kind.replace(/\./g, " ")}</Tag>
          {actor ? <span className="text-[11px] font-medium">{actor.name}</span> : null}
        </div>
        <div className="truncate text-xs" title={event.message}>
          {event.message}
        </div>
      </div>
      <span className="pt-0.5 font-mono text-[9.5px] whitespace-nowrap text-muted-foreground">{event.companyId ? companyCode(event.companyId) : "HOLD"}</span>
    </div>
  )
}

/** Mentions are rendered as accent spans so a name reads like a person, not text. */
export function PostBody({ body }: { body: string }) {
  const parts = useMemo(() => body.split(/(@[\w.-]+)/g), [body])
  return (
    <p className="text-xs leading-relaxed whitespace-pre-wrap">
      {parts.map((part, index) =>
        part.startsWith("@") ? (
          <span key={index} className="font-mono text-[11px] text-amber">
            {part}
          </span>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </p>
  )
}
