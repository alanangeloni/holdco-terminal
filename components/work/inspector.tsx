"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { cn } from "cn"
import type { Actor, Task, TaskEffort, TaskPriority, TaskStatus } from "@/lib/ops/types"
import { EFFORT_XP, TASK_PRIORITIES, TASK_PRIORITY_LABEL, TASK_STATUSES, TASK_STATUS_LABEL } from "@/lib/ops/types"
import { isOverdue, subtaskProgress, shipXp } from "@/lib/ops/work-engine"
import { CompanyPill, DuePill, EffortScale, PriorityPill, StatusPill } from "@/components/work/chips"

/**
 * The inspector.
 *
 * A right-side drawer, not a dialog: the board stays visible behind it, so the
 * card being edited keeps its place. Everything on it is an inline editor —
 * title, lane, priority, company, owner, date, effort, blocker — and the write is
 * a PATCH per change rather than a save button, which is what keeps the drawer
 * from feeling like a form.
 *
 * The checklist, the notes, the linked doc and the activity log all read the same
 * task the board reads.
 */

export interface InspectorProps {
  task: Task
  actors: Actor[]
  companies: { id: string; name: string; code: string }[]
  docs: { id: string; title: string }[]
  today: string
  activity: { id: string; message: string; createdAt: string; kind: string }[]
  onClose: () => void
  onPatch: (patch: Partial<Task>) => void
  onToggleSubtask: (subtaskId: string, done?: boolean) => void
  onAddSubtask: (title: string) => void
  onRemoveSubtask: (subtaskId: string) => void
  onRenameSubtask: (subtaskId: string, title: string) => void
  onShip: () => void
}

export function TaskInspector({
  task,
  actors,
  companies,
  docs,
  today,
  activity,
  onClose,
  onPatch,
  onToggleSubtask,
  onAddSubtask,
  onRemoveSubtask,
  onRenameSubtask,
  onShip,
}: InspectorProps) {
  const [title, setTitle] = useState(task.title)
  const [detail, setDetail] = useState(task.detail)
  const [blocker, setBlocker] = useState(task.blockedReason)
  const [newItem, setNewItem] = useState("")
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const itemRef = useRef<HTMLInputElement | null>(null)
  const titleRef = useRef<HTMLTextAreaElement | null>(null)

  // A different card resets the local editors. The reset is keyed by the card id
  // so it happens during the first render of the new card rather than in an
  // effect that would write state after the paint.
  const [editedFor, setEditedFor] = useState(task.id)
  if (editedFor !== task.id) {
    setEditedFor(task.id)
    setTitle(task.title)
    setDetail(task.detail)
    setBlocker(task.blockedReason)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const target = event.target as HTMLElement | null
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return
        onClose()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const done = task.subtasks.filter((item) => item.done).length
  const progress = subtaskProgress(task)
  const points = shipXp({ ...task, completedAt: task.completedAt ?? new Date().toISOString() }, today)
  const owner = actors.find((actor) => actor.id === task.assigneeActorId) ?? null
  const linkedDoc = docs.find((doc) => doc.id === task.wikiPageId) ?? null

  const commitTitle = useCallback(() => {
    const next = title.trim()
    if (next && next !== task.title) onPatch({ title: next })
    else setTitle(task.title)
  }, [onPatch, task.title, title])

  const commitDetail = useCallback(() => {
    if (detail !== task.detail) onPatch({ detail })
  }, [detail, onPatch, task.detail])

  const commitBlocker = useCallback(() => {
    if (blocker !== task.blockedReason) onPatch({ blockedReason: blocker })
  }, [blocker, onPatch, task.blockedReason])

  const stats = useMemo(
    () => [
      { label: "Lane", value: TASK_STATUS_LABEL[task.status] },
      { label: "Priority", value: TASK_PRIORITY_LABEL[task.priority] },
      { label: "Effort", value: `${task.effort} · ${EFFORT_XP[task.effort]} pts` },
      { label: "Ship pays", value: `${points} pts` },
      { label: "Checklist", value: task.subtasks.length ? `${done}/${task.subtasks.length}` : "none" },
      { label: "Updated", value: task.updatedAt.slice(0, 10) },
    ],
    [done, points, task],
  )

  return (
    <aside className="fixed inset-y-0 right-0 z-[100] flex w-full max-w-[30rem] flex-col border-l border-amber/40 bg-card shadow-[-24px_0_48px_-24px_rgba(0,0,0,0.8)]" role="dialog" aria-modal="true" aria-label={`Inspector for ${task.title}`}>
      <header className="flex items-start gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            <StatusPill status={task.status} />
            <PriorityPill priority={task.priority} />
            <CompanyPill name={companies.find((company) => company.id === task.companyId)?.name ?? "Holdco"} code={companies.find((company) => company.id === task.companyId)?.code ?? "HOLD"} />
            <DuePill due={task.dueDate} status={task.status} today={today} />
          </div>
          <span className="mt-1 block font-mono text-[9px] tracking-[0.14em] text-amber uppercase">Task inspector</span>
        </div>
        <button type="button" onClick={onClose} className="border border-border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase hover:border-amber hover:text-amber" aria-label="Close the inspector">
          esc
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-3 p-3">
          <label className="grid gap-1">
            <span className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Title</span>
            <textarea
              ref={titleRef}
              value={title}
              rows={2}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={commitTitle}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault()
                  event.currentTarget.blur()
                }
              }}
              className="w-full resize-none border border-border bg-background px-2 py-1 text-sm leading-snug outline-none focus:border-amber"
              aria-label="Card title"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <Field label="Lane">
              <select
                value={task.status}
                onChange={(event) => onPatch({ status: event.target.value as TaskStatus })}
                className="h-7 w-full border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
                aria-label="Lane"
              >
                {TASK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {TASK_STATUS_LABEL[status]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select
                value={task.priority}
                onChange={(event) => onPatch({ priority: event.target.value as TaskPriority })}
                className="h-7 w-full border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
                aria-label="Priority"
              >
                {TASK_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {TASK_PRIORITY_LABEL[priority]} · {priority}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Company">
              <select
                value={task.companyId ?? "holdco"}
                onChange={(event) => onPatch({ companyId: event.target.value === "holdco" ? null : event.target.value })}
                className="h-7 w-full border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
                aria-label="Company"
              >
                <option value="holdco">Holdco</option>
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.code} · {company.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Owner">
              <select
                value={task.assigneeActorId ?? ""}
                onChange={(event) => onPatch({ assigneeActorId: event.target.value || null })}
                className="h-7 w-full border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
                aria-label="Owner"
              >
                <option value="">Unassigned</option>
                {actors.map((actor) => (
                  <option key={actor.id} value={actor.id}>
                    {actor.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Due date">
              <input
                type="date"
                value={task.dueDate ?? ""}
                onChange={(event) => onPatch({ dueDate: event.target.value || null })}
                className="h-7 w-full border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
                aria-label="Due date"
              />
            </Field>
            <Field label="Effort weight">
              <EffortScale value={task.effort} onChange={(effort: TaskEffort) => onPatch({ effort })} />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2 border border-border bg-background px-2 py-1.5">
            <button
              type="button"
              onClick={() => onPatch({ status: task.status === "blocked" ? "doing" : "blocked", blockedReason: task.status === "blocked" ? "" : blocker || task.blockedReason })}
              className={cn(
                "border px-2 py-1 font-mono text-[9px] tracking-[0.12em] uppercase",
                task.status === "blocked" ? "border-up/60 bg-up/10 text-up" : "border-down/50 text-down hover:bg-down/10",
              )}
            >
              {task.status === "blocked" ? "Clear blocker" : "Mark blocked"}
            </button>
            <input
              value={blocker}
              onChange={(event) => setBlocker(event.target.value)}
              onBlur={commitBlocker}
              placeholder="What is in the way"
              aria-label="Blocker reason"
              className="h-7 min-w-0 flex-1 border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
            />
          </div>

          <div className="grid grid-cols-3 gap-px border border-border bg-border">
            {stats.map((stat) => (
              <div key={stat.label} className="bg-card px-2 py-1.5">
                <div className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">{stat.label}</div>
                <div className="truncate font-mono text-[10.5px] tabular-nums">{stat.value}</div>
              </div>
            ))}
          </div>

          <section className="border border-border">
            <header className="flex items-center justify-between gap-2 border-b border-border px-2 py-1.5">
              <span className="text-[9px] tracking-[0.14em] text-amber uppercase">Checklist</span>
              <span className="font-mono text-[9px] text-muted-foreground">{task.subtasks.length ? `${done}/${task.subtasks.length} · ${Math.round(progress * 100)}%` : "no items"}</span>
            </header>
            <div className="px-2 pt-1.5">
              <div className="relative h-1.5 bg-border">
                <div className="absolute inset-y-0 left-0 bg-up transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
              </div>
            </div>
            <ul className="grid gap-0.5 px-2 py-1.5">
              {task.subtasks.map((item) => (
                <li key={item.id} className="group flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleSubtask(item.id, !item.done)}
                    aria-label={item.done ? `Reopen ${item.title}` : `Complete ${item.title}`}
                    className={cn("grid size-4 shrink-0 place-items-center border text-[9px]", item.done ? "border-up/60 bg-up/15 text-up" : "border-border text-transparent hover:border-amber hover:text-amber")}
                  >
                    ✓
                  </button>
                  {renaming?.id === item.id ? (
                    <input
                      autoFocus
                      value={renaming.title}
                      onChange={(event) => setRenaming({ id: item.id, title: event.target.value })}
                      onBlur={() => {
                        if (renaming.title.trim()) onRenameSubtask(item.id, renaming.title.trim())
                        setRenaming(null)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur()
                        if (event.key === "Escape") setRenaming(null)
                      }}
                      className="h-6 min-w-0 flex-1 border border-amber bg-background px-1 font-mono text-[10px] outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRenaming({ id: item.id, title: item.title })}
                      className={cn("min-w-0 flex-1 truncate text-left text-[11px]", item.done ? "text-muted-foreground line-through" : "")}
                    >
                      {item.title}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveSubtask(item.id)}
                    className="shrink-0 font-mono text-[9px] text-muted-foreground/50 opacity-0 hover:text-down group-hover:opacity-100"
                    aria-label={`Remove ${item.title}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="flex items-center gap-1 border-t border-border px-2 py-1.5"
              onSubmit={(event) => {
                event.preventDefault()
                if (newItem.trim()) onAddSubtask(newItem.trim())
                setNewItem("")
                itemRef.current?.focus()
              }}
            >
              <input
                ref={itemRef}
                value={newItem}
                onChange={(event) => setNewItem(event.target.value)}
                placeholder="Add a checklist item, then Enter"
                aria-label="New checklist item"
                className="h-6 min-w-0 flex-1 border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
              />
              <button type="submit" className="border border-border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase hover:border-amber hover:text-amber">
                add
              </button>
            </form>
          </section>

          <label className="grid gap-1">
            <span className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Notes</span>
            <textarea
              value={detail}
              rows={4}
              onChange={(event) => setDetail(event.target.value)}
              onBlur={commitDetail}
              placeholder="Context, decisions, what the next person needs to know."
              className="w-full resize-y border border-border bg-background px-2 py-1 text-[11px] leading-relaxed outline-none focus:border-amber"
              aria-label="Notes"
            />
          </label>

          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Linked page">
              <select
                value={task.wikiPageId ?? ""}
                onChange={(event) => onPatch({ wikiPageId: event.target.value || null })}
                className="h-7 w-full border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
                aria-label="Linked page"
              >
                <option value="">None</option>
                {docs.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tag">
              <input
                value={task.tag}
                onChange={(event) => onPatch({ tag: event.target.value })}
                placeholder="initiative"
                className="h-7 w-full border border-border bg-background px-1.5 font-mono text-[10px] outline-none focus:border-amber"
                aria-label="Tag"
              />
            </Field>
          </div>

          {linkedDoc ? (
            <Link href={`/wiki?page=${linkedDoc.id}`} className="flex items-center justify-between gap-2 border border-border px-2 py-1.5 font-mono text-[10px] text-muted-foreground hover:border-amber hover:text-amber">
              <span className="truncate">Open “{linkedDoc.title}”</span>
              <span aria-hidden>↗</span>
            </Link>
          ) : null}

          <section className="border border-border">
            <header className="border-b border-border px-2 py-1.5">
              <span className="text-[9px] tracking-[0.14em] text-amber uppercase">Activity</span>
            </header>
            <div className="max-h-40 overflow-y-auto">
              {activity.length === 0 ? <p className="px-2 py-2 font-mono text-[10px] text-muted-foreground">Nothing recorded on this card yet.</p> : null}
              {activity.map((event) => (
                <div key={event.id} className="flex items-start gap-2 border-b border-border/50 px-2 py-1 last:border-b-0">
                  <span className="shrink-0 font-mono text-[8.5px] whitespace-nowrap text-muted-foreground">{event.createdAt.slice(5, 16).replace("T", " ")}</span>
                  <span className="min-w-0 flex-1 text-[10px]">{event.message}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <footer className="flex items-center gap-2 border-t border-border px-3 py-2">
        <button
          type="button"
          onClick={onShip}
          className={cn(
            "border px-2.5 py-1.5 font-mono text-[10px] tracking-[0.12em] uppercase",
            task.status === "done" ? "border-border text-muted-foreground hover:border-amber hover:text-amber" : "border-up/60 bg-up/10 text-up hover:bg-up/20",
          )}
        >
          {task.status === "done" ? "Reopen card" : `Ship · +${points} pts`}
        </button>
        <span className="ml-auto font-mono text-[9px] text-muted-foreground">
          {owner ? owner.name : "Unassigned"}
          {isOverdue(task, today) ? <span className="ml-1 text-down">· late</span> : null}
        </span>
      </footer>
    </aside>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">{label}</span>
      {children}
    </label>
  )
}
