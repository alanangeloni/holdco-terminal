"use client"

import { cn } from "cn"
import type { Task, TaskEffort, TaskPriority, TaskStatus } from "@/lib/ops/types"
import { EFFORT_LABEL, TASK_PRIORITY_LABEL, TASK_STATUS_LABEL } from "@/lib/ops/types"
import { LANES, effortRank, isOverdue, subtaskLabel, subtaskProgress } from "@/lib/ops/work-engine"
import { EFFORT_XP } from "@/lib/ops/types"

/**
 * The chips a card and a row are made of.
 *
 * One implementation per chip, so the board, the list, the spreadsheet and the
 * inspector all print the same pill for the same fact. Tones follow the house
 * rule: amber is the accent, green reads shipped, red reads blocked or late.
 */

const STATUS_STYLE: Record<TaskStatus, string> = {
  backlog: "border-border text-muted-foreground",
  todo: "border-border text-foreground/80",
  doing: "border-amber/60 bg-amber/10 text-amber",
  // Review reads in the pink slot: clear of the up/down pair, and clear of the
  // blue band the violet slot sits at the edge of.
  review: "border-[color:var(--cat-4)]/60 bg-[color:var(--cat-4)]/10 text-[color:var(--cat-4)]",
  blocked: "border-down/60 bg-down/10 text-down",
  done: "border-up/60 bg-up/10 text-up",
}

export function StatusPill({ status, className }: { status: TaskStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 border px-1.5 py-px font-mono text-[9px] tracking-[0.1em] uppercase", STATUS_STYLE[status], className)}>
      {TASK_STATUS_LABEL[status]}
    </span>
  )
}

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  urgent: "border-down/70 bg-down/10 text-down",
  high: "border-amber/70 bg-amber/10 text-amber",
  normal: "border-border text-muted-foreground",
  low: "border-border text-muted-foreground/70",
}

export function PriorityPill({ priority, className }: { priority: TaskPriority; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center border px-1 py-px font-mono text-[9px] tracking-[0.08em]", PRIORITY_STYLE[priority], className)}
      title={`Priority ${TASK_PRIORITY_LABEL[priority]}`}
    >
      {TASK_PRIORITY_LABEL[priority]}
    </span>
  )
}

export function EffortPill({ effort, className }: { effort: TaskEffort; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center border border-border px-1 py-px font-mono text-[9px] text-muted-foreground", className)}
      title={`Effort ${EFFORT_LABEL[effort]} · pays ${EFFORT_XP[effort]} points`}
    >
      {EFFORT_LABEL[effort]}
      <span className="ml-0.5 text-amber/70">+{EFFORT_XP[effort]}</span>
    </span>
  )
}

export function CompanyPill({ name, code, className }: { name: string; code: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 border border-border px-1 py-px font-mono text-[9px] tracking-[0.06em] text-muted-foreground", className)} title={name}>
      <span className="text-amber/80">{code}</span>
      <span className="max-w-[7rem] truncate">{name}</span>
    </span>
  )
}

export function OwnerPill({ name, kind, className }: { name: string; kind?: "human" | "agent"; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()
  return (
    <span className={cn("inline-flex items-center gap-1 border border-border px-1 py-px font-mono text-[9px] text-muted-foreground", className)} title={name}>
      <span className={cn("grid size-3.5 place-items-center text-[7px]", kind === "agent" ? "bg-[color:var(--cat-3)]/15 text-[color:var(--cat-3)]" : "bg-amber/15 text-amber")}>
        {initials || "—"}
      </span>
      <span className="max-w-[6.5rem] truncate">{name}</span>
    </span>
  )
}

export function DuePill({ due, status, today, className }: { due: string | null; status: TaskStatus; today: string; className?: string }) {
  if (!due) return <span className={cn("font-mono text-[9px] text-muted-foreground/70", className)}>no date</span>
  const late = isOverdue({ status, dueDate: due }, today)
  const soon = !late && status !== "done" && (due === today || due === new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10))
  return (
    <span className={cn("font-mono text-[9px] tabular-nums", late ? "text-down" : soon ? "text-amber" : "text-muted-foreground", className)}>
      {due}
      {late ? " · late" : due === today ? " · today" : ""}
    </span>
  )
}

export function SubtaskBar({ task, className }: { task: Pick<Task, "subtasks">; className?: string }) {
  const label = subtaskLabel(task)
  if (!label) return null
  return (
    <span className={cn("inline-flex items-center gap-1", className)} title={`${label} checklist items done`}>
      <span className="relative block h-1 w-10 bg-border">
        <span className="absolute inset-y-0 left-0 bg-up" style={{ width: `${subtaskProgress(task) * 100}%` }} />
      </span>
      <span className="font-mono text-[9px] text-muted-foreground">{label}</span>
    </span>
  )
}

export function LaneIndex({ status }: { status: TaskStatus }) {
  const index = LANES.findIndex((lane) => lane.status === status)
  return (
    <span className="font-mono text-[8px] tracking-[0.14em] text-muted-foreground/70 uppercase" title={TASK_STATUS_LABEL[status]}>
      {LANES[index]?.short ?? "—"}
    </span>
  )
}

/** The effort scale, printed as a five-step control. */
export function EffortScale({ value, onChange }: { value: TaskEffort; onChange: (effort: TaskEffort) => void }) {
  const options: TaskEffort[] = ["XS", "S", "M", "L", "XL"]
  return (
    <div className="flex border border-border" role="group" aria-label="Effort weight">
      {options.map((effort) => (
        <button
          key={effort}
          type="button"
          aria-pressed={value === effort}
          onClick={() => onChange(effort)}
          className={cn(
            "px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em]",
            value === effort ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
          title={`${EFFORT_LABEL[effort]} · ${EFFORT_XP[effort]} points`}
        >
          {effort}
        </button>
      ))}
    </div>
  )
}

export function effortSortValue(effort: TaskEffort) {
  return effortRank(effort)
}
