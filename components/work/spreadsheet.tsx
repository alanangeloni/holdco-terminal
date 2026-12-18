"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import type { Task, TaskEffort, TaskPriority, TaskStatus } from "@/lib/ops/types"
import { EFFORT_LABEL, TASK_PRIORITIES, TASK_PRIORITY_LABEL, TASK_STATUS_LABEL } from "@/lib/ops/types"
import { sortTasks, type SortKey, type SortSpec } from "@/lib/ops/work-engine"
import { DuePill, PriorityPill, StatusPill } from "@/components/work/chips"

/**
 * The spreadsheet.
 *
 * Every cell is an editor: a click on a title is a text field, a click on a
 * status is a cycle, a click on a priority is a cycle, a click on a date is a
 * date field. There is no modal in the path — a change is a PATCH and a re-read,
 * which is what makes the table feel like a table rather than a form.
 *
 * Multi-select lives in the left gutter so a bulk lane change is two clicks, and
 * the header sorts on every column with the sort arrow always visible.
 */

export interface SheetProps {
  tasks: Task[]
  today: string
  companies: { id: string; name: string; code: string }[]
  actors: { id: string; name: string }[]
  companyName: (id: string | null) => string
  companyCode: (id: string | null) => string
  onPatch: (task: Task, patch: Partial<Task>) => void
  onBulkStatus: (ids: string[], status: TaskStatus) => void
  onBulkDelete: (ids: string[]) => void
}

const COLUMNS: { key: SortKey; label: string; width: string; align?: "right" }[] = [
  { key: "title", label: "Card", width: "minmax(12rem,1.6fr)" },
  { key: "status", label: "Lane", width: "6.5rem" },
  { key: "priority", label: "Priority", width: "5rem" },
  { key: "company", label: "Company", width: "10rem" },
  { key: "owner", label: "Owner", width: "9rem" },
  { key: "due", label: "Due", width: "7.5rem" },
  { key: "effort", label: "Effort", width: "5.5rem" },
  { key: "blocker", label: "Blocker", width: "minmax(8rem,1fr)" },
]

export function Spreadsheet({ tasks, today, companies, actors, companyName, companyCode, onPatch, onBulkStatus, onBulkDelete }: SheetProps) {
  const [sort, setSort] = useState<SortSpec>({ key: "rank", direction: "asc" })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<{ id: string; field: "title" | "due" | "blocker" } | null>(null)
  const rows = useMemo(() => sortTasks(tasks, sort), [tasks, sort])

  const toggleSort = (key: SortKey) => {
    setSort((current) => (current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" }))
  }

  const toggleRow = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allOn = rows.length > 0 && rows.every((task) => selected.has(task.id))

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2 border border-border bg-card px-2 py-1.5">
        <span className="font-mono text-[9px] tracking-[0.14em] text-amber uppercase">Spreadsheet</span>
        <span className="font-mono text-[9.5px] text-muted-foreground">{rows.length} rows · click any cell to edit</span>
        {selected.size > 0 ? (
          <span className="ml-auto flex flex-wrap items-center gap-1">
            <span className="font-mono text-[9.5px] text-amber">{selected.size} selected</span>
            {(["todo", "doing", "review", "done"] as TaskStatus[]).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  onBulkStatus([...selected], status)
                  setSelected(new Set())
                }}
                className="border border-border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase hover:border-amber hover:text-amber"
              >
                → {TASK_STATUS_LABEL[status]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                onBulkDelete([...selected])
                setSelected(new Set())
              }}
              className="border border-down/50 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] text-down uppercase hover:bg-down/10"
            >
              archive
            </button>
          </span>
        ) : (
          <span className="ml-auto font-mono text-[9px] text-muted-foreground">select a row to act in bulk</span>
        )}
      </div>

      <div className="overflow-x-auto border border-border bg-card">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="w-7 border-b border-border px-1.5 py-1.5">
                <input
                  type="checkbox"
                  checked={allOn}
                  onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((task) => task.id)))}
                  aria-label="Select every row"
                  className="size-3 accent-[var(--amber)]"
                />
              </th>
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  className={cn("border-b border-border px-1.5 py-1.5 text-left text-[9px] tracking-[0.12em] text-amber uppercase", column.align === "right" ? "text-right" : "")}
                  style={{ width: column.width }}
                >
                  <button type="button" onClick={() => toggleSort(column.key)} className="inline-flex items-center gap-1 hover:text-foreground">
                    {column.label}
                    <span className={cn("text-[8px]", sort.key === column.key ? "text-amber" : "text-muted-foreground/40")}>{sort.key === column.key ? (sort.direction === "asc" ? "▲" : "▼") : "↕"}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((task) => (
              <tr key={task.id} className={cn("border-b border-border/50", selected.has(task.id) ? "bg-amber/[0.06]" : "hover:bg-muted/50")}>
                <td className="px-1.5 py-1">
                  <input type="checkbox" checked={selected.has(task.id)} onChange={() => toggleRow(task.id)} aria-label={`Select ${task.title}`} className="size-3 accent-[var(--amber)]" />
                </td>
                <td className="px-1.5 py-1">
                  {editing?.id === task.id && editing.field === "title" ? (
                    <input
                      autoFocus
                      defaultValue={task.title}
                      onBlur={(event) => {
                        if (event.target.value.trim() && event.target.value !== task.title) onPatch(task, { title: event.target.value.trim() })
                        setEditing(null)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur()
                        if (event.key === "Escape") setEditing(null)
                      }}
                      className="h-6 w-full border border-amber bg-background px-1 font-mono text-[11px] outline-none"
                    />
                  ) : (
                    <button type="button" onClick={() => setEditing({ id: task.id, field: "title" })} className="block max-w-[26rem] truncate text-left hover:text-amber">
                      {task.title}
                    </button>
                  )}
                </td>
                <td className="px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => {
                      const order: TaskStatus[] = ["backlog", "todo", "doing", "review", "done"]
                      const next = order[(order.indexOf(task.status) + 1) % order.length]
                      onPatch(task, { status: next })
                    }}
                    className="hover:opacity-80"
                    title="Cycle the lane"
                  >
                    <StatusPill status={task.status} />
                  </button>
                </td>
                <td className="px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => {
                      const next = TASK_PRIORITIES[(TASK_PRIORITIES.indexOf(task.priority) + 1) % TASK_PRIORITIES.length]
                      onPatch(task, { priority: next })
                    }}
                    className="hover:opacity-80"
                    title="Cycle the priority"
                  >
                    <PriorityPill priority={task.priority} />
                  </button>
                </td>
                <td className="px-1.5 py-1">
                  <select
                    value={task.companyId ?? "holdco"}
                    onChange={(event) => onPatch(task, { companyId: event.target.value === "holdco" ? null : event.target.value })}
                    aria-label={`Company for ${task.title}`}
                    className="h-6 w-full border border-transparent bg-transparent font-mono text-[10px] text-muted-foreground hover:border-border focus:border-amber focus:outline-none"
                  >
                    <option value="holdco">Holdco</option>
                    {companies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.code} · {company.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-1.5 py-1">
                  <select
                    value={task.assigneeActorId ?? ""}
                    onChange={(event) => onPatch(task, { assigneeActorId: event.target.value || null })}
                    aria-label={`Owner for ${task.title}`}
                    className="h-6 w-full border border-transparent bg-transparent font-mono text-[10px] text-muted-foreground hover:border-border focus:border-amber focus:outline-none"
                  >
                    <option value="">Unassigned</option>
                    {actors.map((actor) => (
                      <option key={actor.id} value={actor.id}>
                        {actor.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-1.5 py-1">
                  {editing?.id === task.id && editing.field === "due" ? (
                    <input
                      autoFocus
                      type="date"
                      defaultValue={task.dueDate ?? ""}
                      onBlur={(event) => {
                        onPatch(task, { dueDate: event.target.value || null })
                        setEditing(null)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur()
                        if (event.key === "Escape") setEditing(null)
                      }}
                      className="h-6 w-full border border-amber bg-background px-1 font-mono text-[10px] outline-none"
                    />
                  ) : (
                    <button type="button" onClick={() => setEditing({ id: task.id, field: "due" })} className="block w-full text-left">
                      <DuePill due={task.dueDate} status={task.status} today={today} />
                    </button>
                  )}
                </td>
                <td className="px-1.5 py-1">
                  <select
                    value={task.effort}
                    onChange={(event) => onPatch(task, { effort: event.target.value as TaskEffort })}
                    aria-label={`Effort for ${task.title}`}
                    className="h-6 w-full border border-transparent bg-transparent font-mono text-[10px] text-muted-foreground hover:border-border focus:border-amber focus:outline-none"
                  >
                    {(["XS", "S", "M", "L", "XL"] as TaskEffort[]).map((effort) => (
                      <option key={effort} value={effort}>
                        {EFFORT_LABEL[effort]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-1.5 py-1">
                  {editing?.id === task.id && editing.field === "blocker" ? (
                    <input
                      autoFocus
                      defaultValue={task.blockedReason}
                      placeholder="What is in the way"
                      onBlur={(event) => {
                        onPatch(task, { blockedReason: event.target.value })
                        setEditing(null)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur()
                        if (event.key === "Escape") setEditing(null)
                      }}
                      className="h-6 w-full border border-amber bg-background px-1 font-mono text-[10px] outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditing({ id: task.id, field: "blocker" })}
                      className={cn("block w-full truncate text-left font-mono text-[10px]", task.blockedReason ? "text-down" : "text-muted-foreground/50")}
                    >
                      {task.blockedReason || "—"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length + 1} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  Nothing matches this filter.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="font-mono text-[9px] text-muted-foreground">
        {companyName(null)} holds the cross-company rows. Every cell writes through the same route the board does, so a change here and a drag there are the same record.
        <span className="ml-1">{companyCode(null)}</span>
      </p>
    </div>
  )
}

export function priorityLabel(priority: TaskPriority) {
  return TASK_PRIORITY_LABEL[priority]
}

export function statusLabel(status: TaskStatus) {
  return TASK_STATUS_LABEL[status]
}
