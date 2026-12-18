"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { ActorBadge, CompanyTag, PriorityTag, TaskStatusTag, completedWithin, dueLabel, isOverdue, relativeTime } from "@/components/ops/ui"
import { api, commentOnTask, useOpsRoster, useOpsTasks } from "@/lib/ops/client"
import { OPS_COMPANIES } from "@/lib/ops/companies"
import type { Actor, Task, TaskComment, TaskPriority, TaskStatus } from "@/lib/ops/types"
import { TASK_PRIORITIES, TASK_PRIORITY_LABEL, TASK_STATUSES, TASK_STATUS_LABEL } from "@/lib/ops/types"

const BOARD: TaskStatus[] = ["backlog", "todo", "doing", "review", "blocked", "done"]
const EMPTY_ACTORS: Actor[] = []
const EMPTY_TASKS: Task[] = []

export function TasksPage({ focusTaskId }: { focusTaskId?: string } = {}) {
  const roster = useOpsRoster()
  const [company, setCompany] = useState<string>("all")
  const tasks = useOpsTasks(company === "all" ? null : company)
  const [view, setView] = useState<"board" | "list">("board")
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Task | null>(null)
  const [detail, setDetail] = useState<Task | null>(null)
  const [openedFocus, setOpenedFocus] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const people = roster.data?.actors ?? EMPTY_ACTORS
  const rows = tasks.data?.tasks ?? EMPTY_TASKS
  const actorFor = (id: string | null) => people.find((actor) => actor.id === id) ?? null

  const refresh = () => {
    tasks.refresh()
    roster.refresh()
  }

  const move = async (task: Task, status: TaskStatus) => {
    setError(null)
    try {
      await api("/api/ops/tasks", { method: "PATCH", body: JSON.stringify({ id: task.id, status }) })
      refresh()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  // A permalink opens the same dialog the board does, once the task has loaded.
  if (focusTaskId && !openedFocus && detail === null) {
    const focused = rows.find((task) => task.id === focusTaskId)
    if (focused) {
      setOpenedFocus(true)
      setDetail(focused)
    }
  }

  const grouped = new Map<TaskStatus, Task[]>()
  for (const status of BOARD) grouped.set(status, rows.filter((task) => task.status === status))

  const overdue = rows.filter(isOverdue)
  const blocked = rows.filter((task) => task.status === "blocked")

  return (
    <div>
      <PageHead
        kicker="Command center"
        title="Tasks"
        job="Every piece of work in the book, with an owner, a company, and a due date."
        lede="The board moves a task by status. The list keeps the same rows with the fields spelled out."
        actions={
          <>
            <Select value={company} onValueChange={setCompany}>
              <SelectTrigger size="sm" className="font-mono" aria-label="Company filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All companies</SelectItem>
                {OPS_COMPANIES.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex border border-border">
              {(["board", "list"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setView(value)}
                  aria-pressed={view === value}
                  className={cn(
                    "px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
                    view === value ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {value}
                </button>
              ))}
            </div>
            <Button size="sm" onClick={() => setCreating(true)}>
              New task
            </Button>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Open" value={String(rows.length)} sub="not done" />
          <Stat label="Doing" value={String(rows.filter((task) => task.status === "doing").length)} sub="in flight" />
          <Stat label="Blocked" value={String(blocked.length)} sub="waiting on something" />
          <Stat label="Overdue" value={String(overdue.length)} sub="past the due date" />
          <Stat label="On agents" value={String(rows.filter((task) => actorFor(task.assigneeActorId)?.kind === "agent").length)} sub="automated work" />
          <Stat
            label="Done"
            value={String(completedWithin(rows, 24 * 7).length)}
            sub="last 7 days"
          />
        </StatStrip>
        <div className="flex flex-wrap items-center gap-1">
          {error ? <span className="font-mono text-[10px] text-down">{error}</span> : null}
          {tasks.loading ? <span className="font-mono text-[10px] text-muted-foreground">Reading the board…</span> : null}
        </div>

        {view === "board" ? (
          <div className="grid gap-2 lg:grid-cols-6">
            {BOARD.map((status) => {
              const lane = grouped.get(status) ?? []
              return (
                <Panel
                  key={status}
                  title={`${TASK_STATUS_LABEL[status]} · ${lane.length}`}
                  className={cn(status === "blocked" && lane.length ? "border-down/40" : "")}
                  bodyClassName="p-1.5"
                >
                  {lane.length === 0 ? <p className="px-1 py-2 font-mono text-[10px] text-muted-foreground">—</p> : null}
                  <div className="flex flex-col gap-1.5">
                    {lane.map((task) => {
                      const owner = actorFor(task.assigneeActorId)
                      return (
                        <article
                          key={task.id}
                          className="border border-border bg-background p-1.5 transition-colors hover:border-amber/50 focus-within:border-amber/60"
                        >
                          <div className="flex items-start justify-between gap-1">
                            <button
                              type="button"
                              className="min-w-0 flex-1 text-left text-xs leading-snug hover:text-amber"
                              onClick={() => setDetail(task)}
                            >
                              {task.title}
                            </button>
                            <button
                              type="button"
                              className="font-mono text-[9px] text-muted-foreground hover:text-amber"
                              onClick={() => setEditing(task)}
                              aria-label={`Edit ${task.title}`}
                            >
                              edit
                            </button>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <CompanyTag id={task.companyId} link={false} />
                            <PriorityTag priority={task.priority} />
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-1 font-mono text-[9px] text-muted-foreground">
                            <span className="flex min-w-0 items-center gap-1 truncate">
                              <ActorBadge actor={owner} size="xs" />
                              {owner ? owner.name.split(" ")[0] : "—"}
                            </span>
                            <span className={cn("shrink-0", isOverdue(task) ? "text-down" : "")}>{dueLabel(task)}</span>
                          </div>
                          {status === "blocked" && task.blockedReason ? (
                            <p className="mt-1 border-l-2 border-down/60 pl-1.5 text-[10px] text-down/90">{task.blockedReason}</p>
                          ) : null}
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {status !== "doing" && status !== "done" ? (
                              <Button size="xs" variant="outline" onClick={() => move(task, "doing")}>
                                Start
                              </Button>
                            ) : null}
                            {status !== "done" ? (
                              <Button size="xs" variant="outline" onClick={() => move(task, "done")}>
                                Done
                              </Button>
                            ) : (
                              <Button size="xs" variant="ghost" onClick={() => move(task, "todo")}>
                                Reopen
                              </Button>
                            )}
                            {status !== "blocked" && status !== "done" ? (
                              <Button size="xs" variant="ghost" className="text-down" onClick={() => move(task, "blocked")}>
                                Block
                              </Button>
                            ) : null}
                          </div>
                        </article>
                      )
                    })}
                  </div>
                </Panel>
              )
            })}
          </div>
        ) : (
          <Panel title={`${rows.length} tasks`} bodyClassName="p-0">
            <TermTable
              rows={rows}
              getKey={(row) => row.id}
              onRow={(row) => setDetail(row)}
              empty="No tasks in this filter."
              dense
              columns={[
                { key: "title", header: "Task", render: (row) => <span className="block max-w-[24rem] truncate">{row.title}</span> },
                { key: "co", header: "Company", render: (row) => <CompanyTag id={row.companyId} link={false} /> },
                {
                  key: "who",
                  header: "Owner",
                  render: (row) => {
                    const owner = actorFor(row.assigneeActorId)
                    return (
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <ActorBadge actor={owner} size="xs" />
                        {owner?.name ?? "Unassigned"}
                      </span>
                    )
                  },
                },
                { key: "status", header: "Status", render: (row) => <TaskStatusTag status={row.status} /> },
                { key: "prio", header: "Priority", render: (row) => <PriorityTag priority={row.priority} /> },
                { key: "due", header: "Due", align: "right", render: (row) => <span className={cn(isOverdue(row) ? "text-down" : "")}>{row.dueDate ?? "—"}</span> },
                { key: "upd", header: "Updated", align: "right", render: (row) => relativeTime(row.updatedAt) },
              ]}
            />
          </Panel>
        )}
      </div>
      {creating || editing ? (
        <TaskDialog
          task={editing}
          people={people}
          onClose={() => {
            setCreating(false)
            setEditing(null)
          }}
          onSaved={() => {
            setCreating(false)
            setEditing(null)
            refresh()
          }}
        />
      ) : null}
      {detail ? (
        <TaskDetail
          task={detail}
          people={people}
          onClose={() => setDetail(null)}
          onChanged={() => {
            refresh()
            setDetail(null)
          }}
        />
      ) : null}
    </div>
  )
}

function TaskDialog({
  task,
  people,
  onClose,
  onSaved,
}: {
  task: Task | null
  people: Actor[]
  onClose: () => void
  onSaved: () => void
}) {
  const [title, setTitle] = useState(task?.title ?? "")
  const [detail, setDetail] = useState(task?.detail ?? "")
  const [companyId, setCompanyId] = useState(task?.companyId ?? OPS_COMPANIES[0].id)
  const [assignee, setAssignee] = useState(task?.assigneeActorId ?? "none")
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "todo")
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "normal")
  const [due, setDue] = useState(task?.dueDate ?? "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await api("/api/ops/tasks", {
        method: task ? "PATCH" : "POST",
        body: JSON.stringify({
          id: task?.id,
          title,
          detail,
          companyId,
          assigneeActorId: assignee === "none" ? null : assignee,
          status,
          priority,
          dueDate: due || null,
        }),
      })
      onSaved()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-mono text-xs tracking-[0.16em] text-amber uppercase">{task ? "Edit task" : "New task"}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Title</span>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} className="h-8 text-xs" required />
          </label>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Detail</span>
            <Textarea value={detail} onChange={(event) => setDetail(event.target.value)} className="min-h-16 text-xs" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Company</span>
              <Select value={companyId ?? ""} onValueChange={setCompanyId}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OPS_COMPANIES.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entry.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Owner</span>
              <Select value={assignee} onValueChange={setAssignee}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unassigned</SelectItem>
                  {people.map((person) => (
                    <SelectItem key={person.id} value={person.id}>
                      {person.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Status</span>
              <Select value={status} onValueChange={(value) => setStatus(value as TaskStatus)}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_STATUSES.map((entry) => (
                    <SelectItem key={entry} value={entry}>
                      {TASK_STATUS_LABEL[entry]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Priority</span>
              <Select value={priority} onValueChange={(value) => setPriority(value as TaskPriority)}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_PRIORITIES.map((entry) => (
                    <SelectItem key={entry} value={entry}>
                      {TASK_PRIORITY_LABEL[entry]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Due date</span>
            <Input type="date" value={due ?? ""} onChange={(event) => setDue(event.target.value)} className="h-8 font-mono text-xs" />
          </label>
          {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? "Saving…" : "Save task"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TaskDetail({ task, people, onClose, onChanged }: { task: Task; people: Actor[]; onClose: () => void; onChanged: () => void }) {
  const [comments, setComments] = useState<TaskComment[] | null>(null)
  const [body, setBody] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    api<{ comments: TaskComment[] }>("/api/ops/tasks", { method: "PUT", body: JSON.stringify({ id: task.id }) })
      .then((result) => {
        if (!cancelled) setComments(result.comments)
      })
      .catch((problem: Error) => {
        if (!cancelled) setError(problem.message)
      })
    return () => {
      cancelled = true
    }
  }, [task.id, tick])

  const send = async () => {
    if (!body.trim()) return
    try {
      await commentOnTask(task.id, body)
      setBody("")
      setComments(null)
      setTick((value) => value + 1)
      onChanged()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  const owner = people.find((person) => person.id === task.assigneeActorId)

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-sm">{task.title}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <TaskStatusTag status={task.status} />
            <PriorityTag priority={task.priority} />
            <CompanyTag id={task.companyId} />
            <Tag tone="neutral">{owner?.name ?? "Unassigned"}</Tag>
            <Tag tone={isOverdue(task) ? "down" : "neutral"}>{dueLabel(task)}</Tag>
          </div>
          {task.detail ? <p className="whitespace-pre-wrap text-muted-foreground">{task.detail}</p> : null}
          {task.blockedReason ? <p className="border-l-2 border-down/60 pl-2 text-down/90">{task.blockedReason}</p> : null}
          <div className="grid gap-1 border-t border-border pt-2">
            <div className="font-mono text-[10px] tracking-wider text-amber uppercase">Comments</div>
            {comments === null ? <p className="text-muted-foreground">Loading…</p> : null}
            {comments?.length === 0 ? <p className="text-muted-foreground">No comments yet.</p> : null}
            {comments?.map((comment) => (
              <div key={comment.id} className="border-b border-border/60 py-1">
                <div className="font-mono text-[9.5px] text-muted-foreground">
                  {people.find((person) => person.id === comment.authorActorId)?.name ?? "Someone"} · {relativeTime(comment.createdAt)}
                </div>
                <p className="whitespace-pre-wrap">{comment.body}</p>
              </div>
            ))}
            <div className="mt-1 flex gap-2">
              <Input value={body} onChange={(event) => setBody(event.target.value)} placeholder="Comment, mention an agent…" className="h-8 text-xs" />
              <Button size="sm" onClick={() => void send()}>
                Send
              </Button>
            </div>
          </div>
          {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
          <div className="flex justify-between pt-1">
            <Link href={`/operations/tasks/${task.id}`} className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Permalink
            </Link>
            <Button size="sm" variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
