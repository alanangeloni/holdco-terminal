"use client"

import { useCallback, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import type { Task, TaskStatus } from "@/lib/ops/types"
import { TASK_STATUS_LABEL } from "@/lib/ops/types"
import { buildBoard, wipReading, type BoardLane } from "@/lib/ops/work-engine"
import { CompanyPill, DuePill, EffortPill, OwnerPill, PriorityPill, SubtaskBar } from "@/components/work/chips"

/**
 * The board.
 *
 * Pointer-driven drag and drop, built on the browser's own drag events so a card
 * is a card and not a re-rendered ghost: the drag image is the element itself,
 * the drop zones are the lanes, and the insertion point is a hairline that follows
 * the pointer between cards. A keyboard path (Alt+arrow) does the same move
 * without a pointer, and every drop is a single write.
 *
 * The lane's WIP reading is live: at the limit it reads amber, past it red, and
 * the badge prints the count against the limit so the number is never a mood.
 */

export interface BoardProps {
  tasks: Task[]
  today: string
  companyName: (id: string | null) => string
  companyCode: (id: string | null) => string
  actorName: (id: string | null) => string
  actorKind: (id: string | null) => "human" | "agent" | undefined
  onOpen: (task: Task) => void
  onMove: (id: string, status: TaskStatus, index: number) => void
  onQuickAdd: (status: TaskStatus, title: string) => void
  /** A just-shipped card id, so its lane can flash green once. */
  flashId?: string | null
}

const WIP_STYLE: Record<string, string> = {
  none: "border-border text-muted-foreground",
  ok: "border-border text-muted-foreground",
  at: "border-amber/60 bg-amber/10 text-amber",
  over: "border-down/60 bg-down/10 text-down",
}

export function KanbanBoard({ tasks, today, companyName, companyCode, actorName, actorKind, onOpen, onMove, onQuickAdd, flashId }: BoardProps) {
  const lanes = useMemo(() => buildBoard(tasks), [tasks])
  const [dragId, setDragId] = useState<string | null>(null)
  const [hover, setHover] = useState<{ status: TaskStatus; index: number } | null>(null)
  const [adding, setAdding] = useState<TaskStatus | null>(null)
  const [draft, setDraft] = useState("")
  const addRef = useRef<HTMLInputElement | null>(null)

  const beginAdd = useCallback((status: TaskStatus) => {
    setAdding(status)
    setDraft("")
    window.setTimeout(() => addRef.current?.focus(), 20)
  }, [])

  const commitAdd = useCallback(() => {
    if (adding && draft.trim()) onQuickAdd(adding, draft.trim())
    setDraft("")
    setAdding(null)
  }, [adding, draft, onQuickAdd])

  const drop = useCallback(
    (status: TaskStatus) => {
      if (dragId) {
        const index = hover && hover.status === status ? hover.index : lanes.find((lane) => lane.spec.status === status)?.count ?? 0
        onMove(dragId, status, index)
      }
      setDragId(null)
      setHover(null)
    },
    [dragId, hover, lanes, onMove],
  )

  return (
    <div className="grid gap-2 lg:grid-cols-5">
      {lanes.map((lane) => (
        <Lane
          key={lane.spec.status}
          lane={lane}
          today={today}
          companyName={companyName}
          companyCode={companyCode}
          actorName={actorName}
          actorKind={actorKind}
          dragId={dragId}
          hover={hover}
          adding={adding === lane.spec.status}
          draft={draft}
          addRef={addRef}
          flashId={flashId}
          onDragStart={setDragId}
          onDragEnd={() => {
            setDragId(null)
            setHover(null)
          }}
          onHover={(index) => setHover({ status: lane.spec.status, index })}
          onDrop={() => drop(lane.spec.status)}
          onOpen={onOpen}
          onBeginAdd={() => beginAdd(lane.spec.status)}
          onDraft={setDraft}
          onCommitAdd={commitAdd}
          onCancelAdd={() => {
            setAdding(null)
            setDraft("")
          }}
          onKeyboardMove={(task, direction) => {
            const order = lane.tasks
            const index = order.findIndex((row) => row.id === task.id)
            onMove(task.id, lane.spec.status, Math.max(0, Math.min(order.length - 1, index + direction)))
          }}
        />
      ))}
    </div>
  )
}

function Lane({
  lane,
  today,
  companyName,
  companyCode,
  actorName,
  actorKind,
  dragId,
  hover,
  adding,
  draft,
  addRef,
  flashId,
  onDragStart,
  onDragEnd,
  onHover,
  onDrop,
  onOpen,
  onBeginAdd,
  onDraft,
  onCommitAdd,
  onCancelAdd,
  onKeyboardMove,
}: {
  lane: BoardLane
  today: string
  companyName: (id: string | null) => string
  companyCode: (id: string | null) => string
  actorName: (id: string | null) => string
  actorKind: (id: string | null) => "human" | "agent" | undefined
  dragId: string | null
  hover: { status: TaskStatus; index: number } | null
  adding: boolean
  draft: string
  addRef: React.RefObject<HTMLInputElement | null>
  flashId?: string | null
  onDragStart: (id: string) => void
  onDragEnd: () => void
  onHover: (index: number) => void
  onDrop: () => void
  onOpen: (task: Task) => void
  onBeginAdd: () => void
  onDraft: (value: string) => void
  onCommitAdd: () => void
  onCancelAdd: () => void
  onKeyboardMove: (task: Task, direction: number) => void
}) {
  const [over, setOver] = useState(false)
  const showLine = (index: number) => Boolean(dragId) && over && hover?.status === lane.spec.status && hover.index === index

  return (
    <section
      className={cn(
        "flex min-w-0 flex-col border bg-card transition-colors",
        over && dragId ? "border-amber shadow-[0_0_0_1px_var(--amber),0_0_24px_-8px_var(--amber)]" : "border-border",
        lane.wip === "over" ? "border-down/40" : "",
      )}
      aria-label={`${lane.spec.label} lane`}
      onDragOver={(event) => {
        if (!dragId) return
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={(event) => {
        // Moving onto a card inside the lane also fires a leave on the lane, so
        // the glow only clears when the pointer has actually left the column.
        const next = event.relatedTarget as Node | null
        if (next && event.currentTarget.contains(next)) return
        setOver(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        onDrop()
      }}
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-2 py-1.5">
        <div className="min-w-0">
          <h3 className="text-[10px] font-medium tracking-[0.16em] text-amber uppercase">{lane.spec.label}</h3>
          <p className="truncate font-mono text-[9px] text-muted-foreground">{lane.spec.hint}</p>
        </div>
        <span className={cn("shrink-0 border px-1.5 py-px font-mono text-[9px] tabular-nums", WIP_STYLE[lane.wip])} title={lane.spec.wip === null ? "Uncapped lane" : `WIP limit ${lane.spec.wip}`}>
          {lane.wipLabel}
        </span>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-1.5 p-1.5" onDragOver={() => onHover(lane.count)}>
        {lane.count === 0 && !adding ? <p className="px-1 py-3 font-mono text-[9.5px] text-muted-foreground">Nothing here. Drop a card or add one.</p> : null}
        {lane.tasks.map((task, index) => (
          <div key={task.id}>
            {showLine(index) ? <div className="mb-1 h-0.5 bg-amber" aria-hidden /> : null}
            <article
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move"
                event.dataTransfer.setData("text/plain", task.id)
                onDragStart(task.id)
              }}
              onDragEnd={onDragEnd}
              onDragOver={(event) => {
                event.preventDefault()
                // The lane still needs to see the pointer so it keeps its amber
                // glow while the cursor is over a card rather than empty space.
                setOver(true)
                const rect = event.currentTarget.getBoundingClientRect()
                const after = event.clientY - rect.top > rect.height / 2
                onHover(index + (after ? 1 : 0))
              }}
              onKeyDown={(event) => {
                if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
                  event.preventDefault()
                  onKeyboardMove(task, event.key === "ArrowUp" ? -1 : 1)
                }
              }}
              tabIndex={0}
              className={cn(
                "group cursor-grab border border-border bg-background p-1.5 transition-all hover:border-amber/60 focus-visible:border-amber focus-visible:outline-none active:cursor-grabbing",
                dragId === task.id ? "opacity-40" : "",
                flashId === task.id ? "wr-flash" : "",
                task.status === "blocked" ? "border-l-2 border-l-down/70" : "",
              )}
            >
              <div className="flex items-start justify-between gap-1">
                <button type="button" className="min-w-0 flex-1 text-left text-xs leading-snug hover:text-amber" onClick={() => onOpen(task)}>
                  {task.title}
                </button>
                <PriorityPill priority={task.priority} />
              </div>
              {task.tag ? <div className="mt-0.5 font-mono text-[9px] text-muted-foreground">#{task.tag}</div> : null}
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <CompanyPill name={companyName(task.companyId)} code={companyCode(task.companyId)} />
                <OwnerPill name={actorName(task.assigneeActorId)} kind={actorKind(task.assigneeActorId)} />
                <EffortPill effort={task.effort} />
              </div>
              <div className="mt-1 flex items-center justify-between gap-1">
                <DuePill due={task.dueDate} status={task.status} today={today} />
                <SubtaskBar task={task} />
              </div>
              {task.status === "blocked" && task.blockedReason ? (
                <p className="mt-1 border-l-2 border-down/60 pl-1.5 text-[10px] text-down/90">{task.blockedReason}</p>
              ) : null}
            </article>
          </div>
        ))}
        {showLine(lane.count) ? <div className="h-0.5 bg-amber" aria-hidden /> : null}

        {adding ? (
          <form
            className="border border-amber/50 bg-background p-1.5"
            onSubmit={(event) => {
              event.preventDefault()
              onCommitAdd()
            }}
          >
            <input
              ref={addRef}
              value={draft}
              onChange={(event) => onDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault()
                  onCancelAdd()
                }
              }}
              placeholder="Card title, then Enter"
              aria-label={`New card in ${lane.spec.label}`}
              className="h-7 w-full border border-border bg-background px-1.5 font-mono text-[11px] outline-none focus:border-amber"
            />
            <div className="mt-1 flex items-center gap-1">
              <button type="submit" className="border border-amber bg-amber px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-primary-foreground uppercase">
                add
              </button>
              <button type="button" onClick={onCancelAdd} className="border border-border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase hover:text-foreground">
                esc
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={onBeginAdd}
            className="mt-auto border border-dashed border-border px-1.5 py-1 text-left font-mono text-[9.5px] tracking-[0.08em] text-muted-foreground uppercase hover:border-amber/60 hover:text-amber"
          >
            + Quick add
          </button>
        )}
      </div>
    </section>
  )
}

/** The board's own footer: what the lanes add up to. */
export function BoardSummary({ lanes }: { lanes: BoardLane[] }) {
  const over = lanes.filter((lane) => lane.wip === "over")
  return (
    <div className="flex flex-wrap items-center gap-2 border border-border bg-card px-2 py-1.5 font-mono text-[9.5px] text-muted-foreground">
      <span className="tracking-[0.14em] text-amber uppercase">Board</span>
      {lanes.map((lane) => (
        <span key={lane.spec.status} className="flex items-center gap-1">
          <span className="text-muted-foreground/70">{lane.spec.short}</span>
          <span className={cn("tabular-nums", lane.wip === "over" ? "text-down" : lane.wip === "at" ? "text-amber" : "")}>{lane.count}</span>
        </span>
      ))}
      <span className="ml-auto">
        {over.length ? `${over.length} lane${over.length === 1 ? "" : "s"} over the limit` : "every lane inside its limit"}
      </span>
    </div>
  )
}

export function laneStatusLabel(status: TaskStatus) {
  return TASK_STATUS_LABEL[status]
}

export function wipFor(tasks: Task[], status: TaskStatus) {
  return wipReading(status, tasks.filter((task) => task.status === status).length)
}
