"use client"

import { useSyncExternalStore, type ReactNode } from "react"
import { cn } from "cn"
import {
  HEALTH_LABEL,
  HEALTH_TONE,
  LIFECYCLE_LABEL,
  LIFECYCLE_TONE,
  PRIORITY_LABEL,
  PRIORITY_TONE,
  STAGE_LABEL,
  STAGE_TONE,
  WORK_STATUS_LABEL,
  WORK_TONE,
  type HealthLevel,
  type LifecycleStage,
  type Priority,
  type DealStage,
  type StatusTone,
  type WorkStatus,
} from "@/lib/crm/model"
import type { CapacityRow } from "@/lib/crm/math"

/**
 * The CRM's small parts.
 *
 * Everything categorical reads from the eight palette tokens rather than a literal
 * colour, so a style that overrides `--cat-2` gets a violet pill that matches its own
 * violet chart. Green and red are the only two tones drawn from the up/down pair,
 * and nothing here is ever blue.
 *
 * The `TONE_STYLE` table is the one place a tone becomes a colour. A test in
 * `lib/crm/palette.test.ts` checks that no tone resolves to a blue or cyan hue.
 */

/** A tone's text, border and wash, all from tokens. Never a blue. */
export const TONE_STYLE: Record<StatusTone, { color: string; border: string; wash: string }> = {
  up: { color: "var(--up)", border: "color-mix(in srgb, var(--up) 55%, transparent)", wash: "color-mix(in srgb, var(--up) 12%, transparent)" },
  down: { color: "var(--down)", border: "color-mix(in srgb, var(--down) 55%, transparent)", wash: "color-mix(in srgb, var(--down) 12%, transparent)" },
  warn: { color: "var(--amber)", border: "color-mix(in srgb, var(--amber) 55%, transparent)", wash: "color-mix(in srgb, var(--amber) 12%, transparent)" },
  violet: { color: "var(--cat-2)", border: "color-mix(in srgb, var(--cat-2) 55%, transparent)", wash: "color-mix(in srgb, var(--cat-2) 12%, transparent)" },
  orange: { color: "var(--cat-7)", border: "color-mix(in srgb, var(--cat-7) 55%, transparent)", wash: "color-mix(in srgb, var(--cat-7) 12%, transparent)" },
  pink: { color: "var(--cat-4)", border: "color-mix(in srgb, var(--cat-4) 55%, transparent)", wash: "color-mix(in srgb, var(--cat-4) 12%, transparent)" },
  neutral: { color: "var(--muted-foreground)", border: "var(--border)", wash: "transparent" },
}

export function Pill({
  tone,
  children,
  title,
  onClick,
  className,
  active,
}: {
  tone: StatusTone
  children: ReactNode
  title?: string
  onClick?: () => void
  className?: string
  active?: boolean
}) {
  const style = TONE_STYLE[tone]
  const base = "inline-flex items-center gap-1 border px-1.5 py-px font-mono text-[9.5px] tracking-[0.1em] uppercase"
  const inline = {
    color: style.color,
    borderColor: style.border,
    background: active === false ? "transparent" : style.wash,
  }
  if (!onClick) {
    return (
      <span title={title} className={cn(base, className)} style={inline}>
        {children}
      </span>
    )
  }
  return (
    <button type="button" title={title} onClick={onClick} className={cn(base, "cursor-pointer hover:brightness-125", className)} style={inline}>
      {children}
    </button>
  )
}

export function StatusPill({ status, onClick }: { status: WorkStatus; onClick?: () => void }) {
  return (
    <Pill tone={WORK_TONE[status]} onClick={onClick} title={onClick ? "Click to change the status" : undefined}>
      {WORK_STATUS_LABEL[status]}
    </Pill>
  )
}

export function PriorityPill({ priority }: { priority: Priority }) {
  return <Pill tone={PRIORITY_TONE[priority]}>{PRIORITY_LABEL[priority]}</Pill>
}

export function HealthPill({ health, onClick }: { health: HealthLevel; onClick?: () => void }) {
  return (
    <Pill tone={HEALTH_TONE[health]} onClick={onClick} title={onClick ? "Click to change the health reading" : undefined}>
      {HEALTH_LABEL[health]}
    </Pill>
  )
}

export function LifecyclePill({ lifecycle, onClick }: { lifecycle: LifecycleStage; onClick?: () => void }) {
  return (
    <Pill tone={LIFECYCLE_TONE[lifecycle]} onClick={onClick} title={onClick ? "Click to change the lifecycle stage" : undefined}>
      {LIFECYCLE_LABEL[lifecycle]}
    </Pill>
  )
}

export function StagePill({ stage }: { stage: DealStage }) {
  return <Pill tone={STAGE_TONE[stage]}>{STAGE_LABEL[stage]}</Pill>
}

/** The one mark that says whether a seat is a person or an agent. */
export function KindPill({ kind }: { kind: "human" | "agent" }) {
  return (
    <span
      className="inline-flex items-center border px-1 py-px font-mono text-[8.5px] tracking-[0.14em] uppercase"
      style={
        kind === "agent"
          ? { color: "var(--cat-3)", borderColor: "color-mix(in srgb, var(--cat-3) 50%, transparent)", background: "color-mix(in srgb, var(--cat-3) 10%, transparent)" }
          : { color: "var(--cat-5)", borderColor: "color-mix(in srgb, var(--cat-5) 50%, transparent)", background: "color-mix(in srgb, var(--cat-5) 10%, transparent)" }
      }
      title={kind === "agent" ? "Owned by an AI agent" : "Owned by a person"}
    >
      {kind === "agent" ? "Agent" : "Human"}
    </span>
  )
}

/** An owner badge: initials, a name, and the human/agent mark. */
export function OwnerBadge({ seat, compact }: { seat: { name: string; kind: "human" | "agent" } | null | undefined; compact?: boolean }) {
  if (!seat) {
    return <span className="font-mono text-[10px] text-muted-foreground">Unassigned</span>
  }
  const initials = seat.name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()
  return (
    <span className="inline-flex min-w-0 items-center gap-1" title={`${seat.name} · ${seat.kind}`}>
      <span
        className="grid size-4 shrink-0 place-items-center border font-mono text-[8px]"
        style={
          seat.kind === "agent"
            ? { color: "var(--cat-3)", borderColor: "color-mix(in srgb, var(--cat-3) 55%, transparent)" }
            : { color: "var(--amber)", borderColor: "color-mix(in srgb, var(--amber) 50%, transparent)" }
        }
      >
        {initials}
      </span>
      {compact ? null : <span className="truncate text-[10.5px]">{seat.name}</span>}
      <KindPill kind={seat.kind} />
    </span>
  )
}

export function CompanyChip({ name, code, onClick, active }: { name: string; code: string; onClick?: () => void; active?: boolean }) {
  // The chip prints the code, and the name only when it adds something the code
  // does not — a chip that reads `NGL NGL` wastes the one line it has.
  const showName = name && name !== code
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={showName ? name : code}
      className={cn(
        "inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[9.5px] tracking-[0.1em] uppercase",
        active ? "border-amber bg-amber text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      <span className={showName ? "opacity-70" : undefined}>{code}</span>
      {showName ? <span className="max-w-[8rem] truncate">{name}</span> : null}
    </button>
  )
}

/** A tiny progress bar that reads in the status tone, not the accent. */
export function ProgressBar({ value, tone = "warn", height = 3 }: { value: number; tone?: StatusTone; height?: number }) {
  const style = TONE_STYLE[tone]
  const width = Math.max(0, Math.min(100, value))
  return (
    <div className="w-full bg-border" style={{ height }} title={`${Math.round(width)}%`}>
      <div style={{ width: `${width}%`, height, background: style.color }} />
    </div>
  )
}

export function SlaPill({ health }: { health: CapacityRow["slaHealth"] }) {
  const tone: StatusTone = health === "healthy" ? "up" : health === "watch" ? "warn" : "down"
  const label = health === "healthy" ? "SLA healthy" : health === "watch" ? "SLA watch" : "SLA breach"
  return <Pill tone={tone}>{label}</Pill>
}

/**
 * "Now" as an external store.
 *
 * A render never reads the clock itself — that would be impure and would make a
 * due pill change under React's feet. This ticks once a minute so an overdue date
 * flips while the desk is open, which is the same pattern the operations board uses.
 */
const clockListeners = new Set<() => void>()
let clockTimer: ReturnType<typeof setInterval> | null = null

function subscribeClock(listener: () => void) {
  clockListeners.add(listener)
  if (!clockTimer) {
    clockTimer = setInterval(() => {
      for (const notify of clockListeners) notify()
    }, 60_000)
  }
  return () => {
    clockListeners.delete(listener)
    if (clockListeners.size === 0 && clockTimer) {
      clearInterval(clockTimer)
      clockTimer = null
    }
  }
}

export function useNow() {
  return useSyncExternalStore(
    subscribeClock,
    () => Date.now(),
    () => 0,
  )
}

/** `19d ago`, `46h ago`, `just now`. Never a raw timestamp in a card. */
export function ageLabel(value: string | null | undefined, now?: number) {
  if (!value) return "never"
  const then = Date.parse(value)
  if (Number.isNaN(then)) return "never"
  const stamp = now ?? Date.now()
  const hours = Math.max(0, (stamp - then) / 3_600_000)
  if (hours < 1) return "just now"
  if (hours < 24) return `${Math.round(hours)}h ago`
  const days = Math.round(hours / 24)
  if (days < 14) return `${days}d ago`
  return `${Math.round(days / 7)}w ago`
}

/** `12 days` / `46 hours` — how long a condition has held. */
export function heldLabel(hours: number | null) {
  if (hours === null) return "—"
  if (hours < 48) return `${Math.round(hours)}h`
  return `${Math.round(hours / 24)}d`
}

/** A due date that turns red once it has passed. */
export function DuePill({ dueDate, status, now }: { dueDate: string | null; status?: WorkStatus; now?: number }) {
  const clock = useNow()
  if (!dueDate) return <span className="font-mono text-[9.5px] text-muted-foreground">No date</span>
  const stamp = now ?? (clock || 0)
  const due = Date.parse(`${dueDate}T23:59:59Z`)
  const today = Date.parse(`${new Date(stamp).toISOString().slice(0, 10)}T23:59:59Z`)
  const days = Math.ceil((due - today) / 86_400_000)
  const done = status === "done"
  const late = !done && days < 0
  const soon = !done && days >= 0 && days <= 2
  const tone: StatusTone = done ? "up" : late ? "down" : soon ? "warn" : "neutral"
  const text = done ? dueDate.slice(5) : late ? `${Math.abs(days)}d late` : days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${dueDate.slice(5)}`
  return (
    <Pill tone={tone} title={`Due ${dueDate}`}>
      {text}
    </Pill>
  )
}
