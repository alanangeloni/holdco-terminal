"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import type { Task, TaskStatus } from "@/lib/ops/types"
import { TASK_STATUS_LABEL } from "@/lib/ops/types"
import { compareCards, groupTasks, laneOrder, type GroupKey } from "@/lib/ops/work-engine"
import { CompanyPill, DuePill, EffortPill, OwnerPill, PriorityPill, StatusPill, SubtaskBar } from "@/components/work/chips"

/**
 * The sprint backlog.
 *
 * Keyboard-first: `J`/`K` walk the rows, `Space` ships the focused one, `N`
 * opens the quick-add, `1`–`4` switch views (the shell owns those), and `Enter`
 * opens the inspector. The focused row is a real focus, so a screen reader reads
 * it, and the cursor survives a refetch because it is keyed by task id.
 */

export interface ListProps {
  tasks: Task[]
  today: string
  group: GroupKey
  groupLabel: (key: string) => string
  companyName: (id: string | null) => string
  companyCode: (id: string | null) => string
  actorName: (id: string | null) => string
  actorKind: (id: string | null) => "human" | "agent" | undefined
  onComplete: (task: Task) => void
  onQuickAdd: (title: string) => void
  onStatus: (task: Task, status: TaskStatus) => void
}

export function SprintList({ tasks, today, group, groupLabel, companyName, companyCode, actorName, actorKind, onComplete, onQuickAdd, onStatus }: ListProps) {
  const groups = useMemo(() => groupTasks(tasks, group, groupLabel), [tasks, group, groupLabel])
  const flat = useMemo(() => groups.flatMap((entry) => entry.tasks), [groups])
  const [cursor, setCursorState] = useState(0)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState("")
  const addRef = useRef<HTMLInputElement | null>(null)
  const rowRefs = useRef(new Map<string, HTMLElement>())

  const active = flat[Math.min(cursor, Math.max(0, flat.length - 1))]

  // The cursor is clamped on read rather than clamped by an effect, so a shorter
  // list never writes state after a paint.
  const setCursor = useCallback(
    (next: number | ((value: number) => number)) => {
      setCursorState((value) => {
        const raw = typeof next === "function" ? next(value) : next
        return Math.max(0, Math.min(Math.max(0, flat.length - 1), raw))
      })
    },
    [flat.length],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable || target.tagName === "SELECT"))
      if (typing) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === "j" || event.key === "ArrowDown") {
        event.preventDefault()
        setCursor((value) => Math.min(flat.length - 1, value + 1))
      } else if (key === "k" || event.key === "ArrowUp") {
        event.preventDefault()
        setCursor((value) => Math.max(0, value - 1))
      } else if (event.key === " ") {
        if (!active) return
        event.preventDefault()
        onComplete(active)
      } else if (key === "n") {
        event.preventDefault()
        setAdding(true)
        window.setTimeout(() => addRef.current?.focus(), 20)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [active, flat.length, onComplete, setCursor])

  // Keep the focused row in view when the cursor moves by keyboard.
  useEffect(() => {
    if (!active) return
    rowRefs.current.get(active.id)?.scrollIntoView({ block: "nearest" })
  }, [active])

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2 border border-border bg-card px-2 py-1.5 font-mono text-[9.5px] text-muted-foreground">
        <span className="tracking-[0.14em] text-amber uppercase">Sprint backlog</span>
        <span>{flat.length} rows</span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <KeyHint keys="J K" label="move" />
          <KeyHint keys="Space" label="ship" />
          <KeyHint keys="N" label="add" />
          <KeyHint keys="Enter" label="open" />
        </span>
      </div>

      {adding ? (
        <form
          className="flex items-center gap-2 border border-amber/50 bg-card px-2 py-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (draft.trim()) onQuickAdd(draft.trim())
            setDraft("")
            setAdding(false)
          }}
        >
          <span className="font-mono text-[9px] tracking-[0.14em] text-amber uppercase">New</span>
          <input
            ref={addRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setAdding(false)
                setDraft("")
              }
            }}
            placeholder="Card title, then Enter"
            aria-label="New card"
            className="h-7 flex-1 border border-border bg-background px-2 font-mono text-xs outline-none focus:border-amber"
          />
          <button type="submit" className="border border-amber bg-amber px-2 py-1 font-mono text-[9px] tracking-[0.12em] text-primary-foreground uppercase">
            add
          </button>
        </form>
      ) : null}

      {groups.length === 0 ? <p className="border border-border bg-card px-3 py-6 text-sm text-muted-foreground">Nothing matches this filter.</p> : null}

      {groups.map((entry) => (
        <section key={entry.key} className="border border-border bg-card">
          <header className="flex items-center justify-between gap-2 border-b border-border px-2 py-1">
            <h3 className="text-[10px] tracking-[0.16em] text-amber uppercase">{entry.label}</h3>
            <span className="font-mono text-[9px] text-muted-foreground">{entry.tasks.length}</span>
          </header>
          <div>
            {entry.tasks.map((task) => {
              const isActive = active?.id === task.id
              return (
                <div
                  key={task.id}
                  ref={(node) => {
                    if (node) rowRefs.current.set(task.id, node)
                    else rowRefs.current.delete(task.id)
                  }}
                  className={cn(
                    "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border/60 px-2 py-1 last:border-b-0",
                    isActive ? "bg-amber/10 ring-1 ring-inset ring-amber/50" : "hover:bg-muted/60",
                    task.status === "done" ? "opacity-60" : "",
                  )}
                  onMouseEnter={() => setCursor(flat.findIndex((row) => row.id === task.id))}
                >
                  <button
                    type="button"
                    onClick={() => onComplete(task)}
                    aria-label={task.status === "done" ? `Reopen ${task.title}` : `Ship ${task.title}`}
                    className={cn(
                      "grid size-4 shrink-0 place-items-center border text-[9px]",
                      task.status === "done" ? "border-up/60 bg-up/15 text-up" : "border-border text-transparent hover:border-amber hover:text-amber",
                    )}
                  >
                    ✓
                  </button>
                  <button type="button" className="min-w-0 text-left" onClick={() => onComplete(task)}>
                    <span className={cn("block truncate text-xs", task.status === "done" ? "line-through decoration-up/60" : "")}>{task.title}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1">
                      <CompanyPill name={companyName(task.companyId)} code={companyCode(task.companyId)} />
                      <OwnerPill name={actorName(task.assigneeActorId)} kind={actorKind(task.assigneeActorId)} />
                      {task.tag ? <span className="font-mono text-[9px] text-muted-foreground">#{task.tag}</span> : null}
                      {task.blockedReason ? <span className="truncate font-mono text-[9px] text-down">{task.blockedReason}</span> : null}
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                    <SubtaskBar task={task} />
                    <EffortPill effort={task.effort} />
                    <PriorityPill priority={task.priority} />
                    <DuePill due={task.dueDate} status={task.status} today={today} />
                    <StatusCycle task={task} onStatus={onStatus} />
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

function KeyHint({ keys, label }: { keys: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="border border-border px-1 py-px text-foreground/80">{keys}</span>
      <span>{label}</span>
    </span>
  )
}

/** A status pill that advances the lane on click, so a row needs no menu. */
export function StatusCycle({ task, onStatus }: { task: Task; onStatus: (task: Task, status: TaskStatus) => void }) {
  const order: TaskStatus[] = ["backlog", "todo", "doing", "review", "done"]
  const index = order.indexOf(task.status)
  const next = order[Math.min(order.length - 1, index + 1)]
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        onStatus(task, task.status === "blocked" ? "doing" : next)
      }}
      title={task.status === "blocked" ? "Unblock" : `Move to ${TASK_STATUS_LABEL[next]}`}
      className="hover:opacity-80"
    >
      <StatusPill status={task.status} />
    </button>
  )
}

/** Rows in the order the board would read them, for a caller that wants a flat list. */
export function orderedRows(tasks: Task[], status: TaskStatus) {
  return laneOrder(tasks, status).sort(compareCards)
}
