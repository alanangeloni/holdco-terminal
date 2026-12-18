"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import { PageHead } from "@/components/terminal/kit"
import { ExecutionHud } from "@/components/work/execution-hud"
import { KanbanBoard, BoardSummary } from "@/components/work/kanban"
import { SprintList } from "@/components/work/sprint-list"
import { Spreadsheet } from "@/components/work/spreadsheet"
import { Timeline } from "@/components/work/timeline"
import { TaskInspector } from "@/components/work/inspector"
import { CompanyPill, PriorityPill, StatusPill } from "@/components/work/chips"
import { useWorkspace } from "@/lib/ops/workspace-client"
import { EMPTY_FILTER, activeFilterCount, buildBoard, filterTasks, type WorkFilter, type GroupKey } from "@/lib/ops/work-engine"
import { sprintReading } from "@/lib/ops/execution"
import { TASK_PRIORITIES, TASK_PRIORITY_LABEL, type Task, type TaskStatus } from "@/lib/ops/types"
import { useHudOptional } from "@/components/warroom/hud-state"
import { cue } from "@/lib/sound"

/**
 * The Work desk.
 *
 * One task database, four views, one inspector. `1`–`4` switch the view without
 * a page change, `L` enters Lock-In, `/` focuses the search, and the HUD above
 * the board reads the same rows the board draws.
 *
 * The company wall is not drawn here: the payload the server sent is already
 * narrowed to the session's companies, and the leaderboard is `null` for anyone
 * but a holdco-wide session. The filters below only narrow what is already in
 * scope.
 */

type View = "board" | "list" | "sheet" | "timeline"

const VIEWS: { id: View; label: string; key: string; hint: string }[] = [
  { id: "board", label: "Board", key: "1", hint: "Drag cards across the lanes" },
  { id: "list", label: "Sprint backlog", key: "2", hint: "J/K to move, Space to ship" },
  { id: "sheet", label: "Spreadsheet", key: "3", hint: "Click any cell to edit" },
  { id: "timeline", label: "Roadmap", key: "4", hint: "Bars against a real date axis" },
]

export function WorkWorkspace({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const workspace = useWorkspace()
  const hud = useHudOptional()
  const [view, setView] = useState<View>("board")
  const [filter, setFilter] = useState<WorkFilter>({ ...EMPTY_FILTER, companyId: companyId ?? null })
  const [group, setGroup] = useState<GroupKey>("status")
  const [timelineGroup, setTimelineGroup] = useState<"company" | "tag">("company")
  const [openId, setOpenId] = useState<string | null>(null)
  const [flashId, setFlashId] = useState<string | null>(null)
  const [shipPulse, setShipPulse] = useState(false)
  const searchRef = useRef<HTMLInputElement | null>(null)

  const payload = workspace.payload
  const tasks = workspace.tasks
  const today = payload?.today ?? new Date().toISOString().slice(0, 10)
  const companies = useMemo(() => payload?.companies ?? [], [payload?.companies])
  const actors = useMemo(() => payload?.actors ?? [], [payload?.actors])

  // The HUD reading is recomputed from the live task list, not from the payload,
  // so a drag updates the velocity number without a refetch.
  const reading = useMemo(() => sprintReading(tasks, today), [tasks, today])

  const companyName = useCallback(
    (id: string | null) => (id ? (companies.find((company) => company.id === id)?.name ?? "Company") : "Holdco"),
    [companies],
  )
  const companyCode = useCallback(
    (id: string | null) => (id ? (companies.find((company) => company.id === id)?.code ?? "—") : "HOLD"),
    [companies],
  )
  const actorName = useCallback((id: string | null) => actors.find((actor) => actor.id === id)?.name ?? "Unassigned", [actors])
  const actorKind = useCallback((id: string | null) => actors.find((actor) => actor.id === id)?.kind, [actors])

  const visible = useMemo(() => filterTasks(tasks, filter), [tasks, filter])
  const open = openId ? (tasks.find((task) => task.id === openId) ?? null) : null
  const filterCount = activeFilterCount(filter)

  const pulse = useCallback(() => {
    setShipPulse(true)
    window.setTimeout(() => setShipPulse(false), 900)
  }, [])

  const onMove = useCallback(
    async (id: string, status: TaskStatus, index: number) => {
      const before = tasks.find((task) => task.id === id)
      const shipped = status === "done" && before?.status !== "done"
      const task = await workspace.move(id, status, index)
      if (task && shipped) {
        cue("clear")
        setFlashId(id)
        window.setTimeout(() => setFlashId(null), 900)
        pulse()
        hud?.refresh()
      }
    },
    [hud, pulse, tasks, workspace],
  )

  const onPatch = useCallback(
    async (task: Task, patch: Partial<Task>) => {
      const shipped = patch.status === "done" && task.status !== "done"
      await workspace.update(task.id, patch)
      if (shipped) {
        cue("clear")
        pulse()
        hud?.refresh()
      }
    },
    [hud, pulse, workspace],
  )

  const onShip = useCallback(
    async (task: Task) => {
      await onPatch(task, { status: task.status === "done" ? "doing" : "done" })
    },
    [onPatch],
  )

  const onQuickAdd = useCallback(
    async (status: TaskStatus, title: string) => {
      const company = filter.companyId ?? (companies.length === 1 ? companies[0].id : null)
      const created = await workspace.create({ title, status, companyId: company, priority: "normal", effort: "M" })
      if (created) {
        cue("commit")
        hud?.refresh()
      }
    },
    [companies, filter.companyId, hud, workspace],
  )

  const onBulkStatus = useCallback(
    async (ids: string[], status: TaskStatus) => {
      for (const id of ids) await workspace.update(id, { status })
      hud?.refresh()
    },
    [hud, workspace],
  )

  const onBulkDelete = useCallback(
    async (ids: string[]) => {
      for (const id of ids) await workspace.update(id, { status: "backlog" })
      hud?.refresh()
    },
    [hud, workspace],
  )

  // View hotkeys. The shell owns the global ones; these are scoped to the desk.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable || target.tagName === "SELECT"))
      if (typing) {
        if (event.key === "Escape") (target as HTMLElement).blur()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === "1" || event.key === "2" || event.key === "3" || event.key === "4") {
        event.preventDefault()
        const next = VIEWS[Number(event.key) - 1]
        if (next) {
          setView(next.id)
          cue("tick")
        }
        return
      }
      if (event.key === "/") {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const activity = useMemo(() => {
    if (!open) return []
    return (hud?.payload?.feed ?? [])
      .filter((line) => line.companyId === open.companyId)
      .slice(0, 12)
      .map((line) => ({ id: line.id, message: line.message, createdAt: line.at, kind: line.code }))
  }, [hud?.payload?.feed, open])

  const lanes = useMemo(() => buildBoard(visible), [visible])

  if (workspace.loading && !payload) {
    return (
      <div className="grid gap-2 p-3">
        <p className="font-mono text-[10px] text-muted-foreground">Reading the board…</p>
      </div>
    )
  }

  return (
    <div className={cn(embedded ? "grid gap-2" : "")}>
      {embedded ? null : (
        <PageHead
          kicker="Operations"
          title="Work"
          job="One board, four views, and a readout that says whether the week is actually moving."
          lede="Drag a card to change its lane, click one to open the inspector, and press 1–4 to switch the view. Shift L enters Lock-In."
          meta={
            <>
              <span>{tasks.length} cards</span>
              <span>{reading.shipped} shipped</span>
              <span className={reading.blocked > 0 ? "text-down" : "text-up"}>{reading.blocked} blocked</span>
              <span>{payload?.holdcoWide ? "cross-company master view" : "company view"}</span>
            </>
          }
          actions={
            <button
              type="button"
              onClick={() => hud?.setLockIn(true, "header")}
              className="border border-amber/60 bg-amber/10 px-2.5 py-1.5 font-mono text-[10px] tracking-[0.14em] text-amber uppercase hover:bg-amber/20"
            >
              Enter Lock-In
            </button>
          }
        />
      )}

      <div className={cn("grid gap-2", embedded ? "" : "p-2 lg:p-3")}>
        <ExecutionHud reading={reading} leaderboard={payload?.leaderboard ?? null} holdcoWide={Boolean(payload?.holdcoWide)} onEnterLockIn={() => hud?.setLockIn(true, "header")} shipPulse={shipPulse} />

        <div className="flex flex-wrap items-center gap-2 border border-border bg-card px-2 py-1.5">
          <div className="flex border border-border" role="tablist" aria-label="Work views">
            {VIEWS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={view === entry.id}
                onClick={() => setView(entry.id)}
                title={`${entry.hint} · press ${entry.key}`}
                className={cn(
                  "flex items-center gap-1 px-2 py-1 font-mono text-[10px] tracking-[0.1em] uppercase",
                  view === entry.id ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className={cn("text-[8px]", view === entry.id ? "text-primary-foreground/70" : "text-amber/70")}>{entry.key}</span>
                {entry.label}
              </button>
            ))}
          </div>

          <input
            ref={searchRef}
            value={filter.search ?? ""}
            onChange={(event) => setFilter((current) => ({ ...current, search: event.target.value }))}
            placeholder="Search the board  /"
            aria-label="Search the board"
            className="h-7 w-44 border border-border bg-background px-2 font-mono text-[11px] outline-none focus:border-amber"
          />

          <FilterSelect
            label="Company"
            value={filter.companyId ?? "all"}
            onChange={(value) => setFilter((current) => ({ ...current, companyId: value === "all" ? null : value }))}
            options={[{ value: "all", label: "All companies" }, ...companies.map((company) => ({ value: company.id, label: `${company.code} · ${company.name}` }))]}
          />
          <FilterSelect
            label="Owner"
            value={filter.ownerId ?? "all"}
            onChange={(value) => setFilter((current) => ({ ...current, ownerId: value === "all" ? null : value }))}
            options={[{ value: "all", label: "Anyone" }, ...actors.map((actor) => ({ value: actor.id, label: actor.name }))]}
          />
          <FilterSelect
            label="Priority"
            value={filter.priority ?? "all"}
            onChange={(value) => setFilter((current) => ({ ...current, priority: value === "all" ? null : (value as Task["priority"]) }))}
            options={[{ value: "all", label: "Any priority" }, ...TASK_PRIORITIES.map((priority) => ({ value: priority, label: `${TASK_PRIORITY_LABEL[priority]} · ${priority}` }))]}
          />
          <button
            type="button"
            aria-pressed={filter.blockersOnly}
            onClick={() => setFilter((current) => ({ ...current, blockersOnly: !current.blockersOnly }))}
            className={cn(
              "border px-2 py-1 font-mono text-[9.5px] tracking-[0.1em] uppercase",
              filter.blockersOnly ? "border-down/60 bg-down/10 text-down" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            Blockers only
          </button>
          {filterCount > 0 ? (
            <button type="button" onClick={() => setFilter({ ...EMPTY_FILTER, companyId: companyId ?? null })} className="font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase hover:text-amber">
              clear {filterCount}
            </button>
          ) : null}
          <span className="ml-auto font-mono text-[9.5px] text-muted-foreground">
            {visible.length} of {tasks.length}
          </span>
        </div>

        {workspace.error ? <p className="border border-down/40 bg-down/10 px-2 py-1 font-mono text-[10px] text-down">{workspace.error}</p> : null}

        {view === "board" ? (
          <>
            <KanbanBoard
              tasks={visible}
              today={today}
              companyName={companyName}
              companyCode={companyCode}
              actorName={actorName}
              actorKind={actorKind}
              onOpen={(task) => setOpenId(task.id)}
              onMove={onMove}
              onQuickAdd={onQuickAdd}
              flashId={flashId}
            />
            <BoardSummary lanes={lanes} />
          </>
        ) : null}

        {view === "list" ? (
          <>
            <div className="flex flex-wrap items-center gap-1">
              {(["status", "company", "owner", "priority"] as GroupKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={group === key}
                  onClick={() => setGroup(key)}
                  className={cn(
                    "border px-2 py-1 font-mono text-[9.5px] tracking-[0.1em] uppercase",
                    group === key ? "border-amber bg-amber/10 text-amber" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  by {key}
                </button>
              ))}
            </div>
            <SprintList
              tasks={visible}
              today={today}
              group={group}
              groupLabel={(key) =>
                group === "status"
                  ? (TASK_STATUS_LABEL_FOR(key) ?? key)
                  : group === "company"
                    ? companyName(key === "holdco" ? null : key)
                    : group === "owner"
                      ? actorName(key === "unassigned" ? null : key)
                      : (TASK_PRIORITY_LABEL[key as Task["priority"]] ?? key)
              }
              companyName={companyName}
              companyCode={companyCode}
              actorName={actorName}
              actorKind={actorKind}
              onComplete={(task) => void onShip(task)}
              onQuickAdd={(title) => void onQuickAdd(filter.companyId ? "todo" : "todo", title)}
              onStatus={(task, status) => void onPatch(task, { status })}
            />
          </>
        ) : null}

        {view === "sheet" ? (
          <Spreadsheet
            tasks={visible}
            today={today}
            companies={companies}
            actors={actors.map((actor) => ({ id: actor.id, name: actor.name }))}
            companyName={companyName}
            companyCode={companyCode}
            onPatch={(task, patch) => void onPatch(task, patch)}
            onBulkStatus={(ids, status) => void onBulkStatus(ids, status)}
            onBulkDelete={(ids) => void onBulkDelete(ids)}
          />
        ) : null}

        {view === "timeline" ? (
          <>
            <div className="flex flex-wrap items-center gap-1">
              {(["company", "tag"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={timelineGroup === key}
                  onClick={() => setTimelineGroup(key)}
                  className={cn(
                    "border px-2 py-1 font-mono text-[9.5px] tracking-[0.1em] uppercase",
                    timelineGroup === key ? "border-amber bg-amber/10 text-amber" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  by {key}
                </button>
              ))}
            </div>
            <Timeline tasks={visible} today={today} groupBy={timelineGroup} companyName={companyName} companyCode={companyCode} onOpen={(task) => setOpenId(task.id)} />
          </>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border border-border bg-card px-2 py-1.5 font-mono text-[9px] text-muted-foreground">
          <span className="tracking-[0.14em] text-amber uppercase">Keys</span>
          <span>1–4 views</span>
          <span>Shift L lock-in</span>
          <span>/ search</span>
          <span>Alt ↑↓ reorder in a lane</span>
          <span className="ml-auto">{payload?.holdcoWide ? "owner: master view across every company" : `company view: ${payload?.scope.map((id) => companyCode(id)).join(" · ") || "none"}`}</span>
        </div>
      </div>

      {open ? (
        <TaskInspector
          task={open}
          actors={actors}
          companies={companies}
          docs={workspace.docs.map((doc) => ({ id: doc.id, title: doc.title }))}
          today={today}
          activity={activity}
          onClose={() => setOpenId(null)}
          onPatch={(patch) => void onPatch(open, patch)}
          onToggleSubtask={(subtaskId, done) => void workspace.toggleSubtask(open.id, subtaskId, done)}
          onAddSubtask={(title) => void workspace.addSubtask(open.id, title)}
          onRemoveSubtask={(subtaskId) => void workspace.removeSubtask(open.id, subtaskId)}
          onRenameSubtask={(subtaskId, title) => void workspace.renameSubtask(open.id, subtaskId, title)}
          onShip={() => void onShip(open)}
        />
      ) : null}
    </div>
  )
}

function TASK_STATUS_LABEL_FOR(key: string) {
  const map: Record<string, string> = { backlog: "Backlog", todo: "Up next", doing: "In progress", review: "In review", blocked: "Blocked", done: "Shipped" }
  return map[key]
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="flex items-center gap-1">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        className="h-7 border border-border bg-background px-1.5 font-mono text-[10px] text-muted-foreground outline-none focus:border-amber"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function WorkStatStrip({ tasks, today }: { tasks: Task[]; today: string }) {
  const reading = sprintReading(tasks, today)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <StatusPill status="doing" />
      <span className="font-mono text-[10px] text-muted-foreground">{reading.doing}</span>
      <PriorityPill priority="urgent" />
      <span className="font-mono text-[10px] text-muted-foreground">{tasks.filter((task) => task.priority === "urgent").length}</span>
      <CompanyPill name="Holdco" code="HOLD" />
    </div>
  )
}
