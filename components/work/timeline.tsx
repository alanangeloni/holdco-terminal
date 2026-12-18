"use client"

import { useCallback, useMemo } from "react"
import { cn } from "cn"
import type { Task } from "@/lib/ops/types"
import { laneProgress } from "@/lib/ops/execution"
import { statusIndex } from "@/lib/ops/work-engine"
import { LANES } from "@/lib/ops/work-engine"

/**
 * The roadmap.
 *
 * One horizontal bar per card, on a real date axis, grouped by company or by the
 * initiative tag. A card with a start and a due date draws its whole span; a card
 * with only a due date draws a short bar that ends on that date, because
 * inventing a start would be inventing a plan.
 *
 * Today is a single amber hairline down the whole chart. Anything past its date
 * and not shipped draws red. The bar's fill is the card's progress through the
 * lanes, so a card in review reads almost done without opening it.
 */

export interface TimelineProps {
  tasks: Task[]
  today: string
  groupBy: "company" | "tag"
  companyName: (id: string | null) => string
  companyCode: (id: string | null) => string
  onOpen: (task: Task) => void
}

const DAY = 86_400_000

function dayNumber(iso: string) {
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY)
}

function isoFromDay(day: number) {
  return new Date(day * DAY).toISOString().slice(0, 10)
}

export function Timeline({ tasks, today, groupBy, companyName, companyCode, onOpen }: TimelineProps) {
  const window = useMemo(() => {
    const dates = tasks.flatMap((task) => [task.dueDate, task.completedAt?.slice(0, 10)].filter((value): value is string => Boolean(value)))
    const todayDay = dayNumber(today)
    const min = dates.length ? Math.min(todayDay - 14, ...dates.map(dayNumber)) : todayDay - 14
    const max = dates.length ? Math.max(todayDay + 21, ...dates.map(dayNumber)) : todayDay + 21
    return { start: min, end: max, span: Math.max(1, max - min) }
  }, [tasks, today])

  const groups = useMemo(() => {
    const buckets = new Map<string, Task[]>()
    for (const task of tasks) {
      const key = groupBy === "company" ? (task.companyId ?? "holdco") : task.tag || "untagged"
      const list = buckets.get(key) ?? []
      list.push(task)
      buckets.set(key, list)
    }
    return [...buckets.entries()]
      .map(([key, list]) => ({ key, label: groupBy === "company" ? companyName(key === "holdco" ? null : key) : `#${key}`, tasks: list }))
      .sort((left, right) => left.label.localeCompare(right.label))
  }, [tasks, groupBy, companyName])

  const percent = useCallback((day: number) => ((day - window.start) / window.span) * 100, [window])
  const months = useMemo(() => {
    const marks: { key: string; label: string; left: number }[] = []
    const startDate = new Date(window.start * DAY)
    const cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1))
    for (let i = 0; i < 24; i += 1) {
      const day = Math.floor(cursor.getTime() / DAY)
      if (day > window.end) break
      if (day >= window.start) marks.push({ key: isoFromDay(day), label: cursor.toISOString().slice(0, 7), left: percent(day) })
      cursor.setUTCMonth(cursor.getUTCMonth() + 1)
    }
    return marks
  }, [percent, window])

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2 border border-border bg-card px-2 py-1.5 font-mono text-[9.5px] text-muted-foreground">
        <span className="tracking-[0.14em] text-amber uppercase">Roadmap</span>
        <span>{tasks.length} cards</span>
        <span className="ml-auto flex items-center gap-2">
          <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-0.5 bg-amber" /> today</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block size-2 bg-down" /> overdue</span>
        </span>
      </div>

      <div className="overflow-x-auto border border-border bg-card">
        <div className="min-w-[52rem]">
          <div className="relative h-6 border-b border-border">
            {months.map((month) => (
              <span key={month.key} className="absolute top-1 border-l border-border/60 pl-1 font-mono text-[8.5px] text-muted-foreground" style={{ left: `${month.left}%` }}>
                {month.label}
              </span>
            ))}
            <span className="absolute inset-y-0 w-px bg-amber" style={{ left: `${percent(dayNumber(today))}%` }} title={`Today · ${today}`} />
          </div>

          {groups.map((group) => (
            <div key={group.key}>
              <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-2 py-1">
                <span className="text-[10px] tracking-[0.14em] text-amber uppercase">{group.label}</span>
                <span className="font-mono text-[9px] text-muted-foreground">{group.tasks.length}</span>
              </div>
              {group.tasks.map((task) => {
                const due = task.dueDate ? dayNumber(task.dueDate) : dayNumber(today) + 7
                const start = Math.min(due - Math.max(2, Math.round(laneProgress(task) * 8 + 2)), due)
                const late = task.status !== "done" && Boolean(task.dueDate) && (task.dueDate as string) < today
                const left = Math.max(0, percent(start))
                const width = Math.max(1.5, percent(due) - left)
                return (
                  <div key={task.id} className="relative h-8 border-b border-border/40 last:border-b-0">
                    <span className="absolute inset-y-0 w-px bg-amber/40" style={{ left: `${percent(dayNumber(today))}%` }} aria-hidden />
                    <button
                      type="button"
                      onClick={() => onOpen(task)}
                      className={cn(
                        "absolute top-1.5 flex h-5 items-center gap-1 overflow-hidden border px-1 text-left",
                        late ? "border-down/60 bg-down/15" : task.status === "done" ? "border-up/50 bg-up/10" : "border-amber/50 bg-amber/10",
                      )}
                      style={{ left: `${left}%`, width: `${Math.min(96, width)}%` }}
                      title={`${task.title}${task.dueDate ? ` · due ${task.dueDate}` : ""}`}
                    >
                      <span
                        className={cn("absolute inset-y-0 left-0", late ? "bg-down/25" : task.status === "done" ? "bg-up/25" : "bg-amber/25")}
                        style={{ width: `${Math.round(laneProgress(task) * 100)}%` }}
                        aria-hidden
                      />
                      <span className="relative min-w-0 flex-1 truncate text-[10px]">{task.title}</span>
                      <span className="relative shrink-0 font-mono text-[8px] tracking-[0.1em] text-muted-foreground uppercase">{laneShort(task.status)}</span>
                    </button>
                  </div>
                )
              })}
            </div>
          ))}
          {groups.length === 0 ? <p className="px-3 py-6 text-sm text-muted-foreground">Nothing matches this filter.</p> : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border border-border bg-card px-2 py-1.5 font-mono text-[9px] text-muted-foreground">
        <span className="tracking-[0.14em] text-amber uppercase">Reading</span>
        <span>a bar runs from the work already done to the due date</span>
        <span className="ml-auto">{companyCode(null)} holds the cross-company rows</span>
      </div>
    </div>
  )
}

/** A compact legend of the lanes, for a caller that wants the sequence spelled out. */
function laneShort(status: Task["status"]) {
  return LANES.find((lane) => lane.status === status)?.short ?? "—"
}

export function laneSequence() {
  return (["backlog", "todo", "doing", "review", "blocked", "done"] as const).map((status) => ({ status, index: statusIndex(status) }))
}


