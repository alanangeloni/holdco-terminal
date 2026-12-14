"use client"

import Link from "next/link"
import { useState } from "react"
import { cn } from "cn"
import { BarList, Empty, FilterChip, PageHead, Panel, SegTabs, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { ActorBadge, ActorStatusTag, CompanyTag, PriorityTag, StatusDot, TaskStatusTag, completedWithin, dueLabel, isOverdue, isStale, relativeTime } from "@/components/ops/ui"
import { StatusPip } from "@/components/warroom/kit"
import { useOpsRoster, useOpsTasks } from "@/lib/ops/client"
import { companyName } from "@/lib/ops/companies"
import type { Actor, Task } from "@/lib/ops/types"
import { TASK_STATUS_LABEL } from "@/lib/ops/types"

type Grouping = "person" | "company"

const EMPTY_ACTORS: Actor[] = []
const EMPTY_TASKS: Task[] = []

export function WhoBoard() {
  const roster = useOpsRoster()
  const tasks = useOpsTasks()
  const [grouping, setGrouping] = useState<Grouping>("person")
  const [filter, setFilter] = useState<"all" | "blocked" | "stale" | "humans" | "agents">("all")

  const people = roster.data?.actors ?? EMPTY_ACTORS
  const work = tasks.data?.tasks ?? EMPTY_TASKS

  const byActor = new Map<string, Task[]>()
  for (const task of work) {
    const key = task.assigneeActorId ?? "unassigned"
    const list = byActor.get(key) ?? []
    list.push(task)
    byActor.set(key, list)
  }

  const lanes = (() => {
    const rows = people
      .filter((actor) => (byActor.get(actor.id) ?? []).length > 0 || actor.status !== "offline")
      .filter((actor) => {
        if (filter === "humans") return actor.kind === "human"
        if (filter === "agents") return actor.kind === "agent"
        if (filter === "stale") return isStale(actor)
        if (filter === "blocked") return actor.status === "blocked" || (byActor.get(actor.id) ?? []).some((task) => task.status === "blocked")
        return true
      })
      .map((actor) => ({ actor, tasks: byActor.get(actor.id) ?? [] }))
      .sort((left, right) => {
        const rank = (value: { actor: Actor; tasks: Task[] }) =>
          (value.actor.status === "blocked" ? 0 : 0) + (isStale(value.actor) ? 1 : 0) + (value.tasks.some((task) => task.status === "blocked") ? 0 : 2)
        return rank(left) - rank(right) || right.tasks.length - left.tasks.length
      })
    const unassigned = byActor.get("unassigned") ?? []
    if (unassigned.length) rows.push({ actor: null as unknown as Actor, tasks: unassigned })
    return rows
  })()

  const companies = [...new Set(work.map((task) => task.companyId))].map((id) => ({
    id,
    name: companyName(id),
    tasks: work.filter((task) => task.companyId === id),
  }))

  const blocked = work.filter((task) => task.status === "blocked")
  const stale = people.filter((actor) => isStale(actor))
  const inFlight = work.filter((task) => task.status === "doing")

  return (
    <div>
      <PageHead
        kicker="Command center"
        title="Who is working on what"
        job="One board for the people and the agents, and the work they are holding right now."
        lede="Grouped by person or by company. Anyone who has not checked in for two days is flagged, and a blocked item keeps its reason on the card."
        actions={
          <>
            <SegTabs
              value={grouping}
              onChange={setGrouping}
              options={[
                { value: "person", label: "By person" },
                { value: "company", label: "By company" },
              ]}
            />
            <Link href="/operations/tasks" className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Task board
            </Link>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="On the roster" value={String(people.length)} sub={`${people.filter((actor) => actor.kind === "agent").length} agents`} />
          <Stat label="In flight" value={String(inFlight.length)} sub="status doing" />
          <Stat label="Blocked" value={String(blocked.length)} sub="needs a decision" deltaTone={blocked.length ? "down" : "flat"} delta={blocked.length ? "act" : "clear"} />
          <Stat label="Stale" value={String(stale.length)} sub="48h without a check-in" />
          <Stat label="Open tasks" value={String(work.length)} sub="across the book" />
          <Stat label="Done today" value={String(completedWithin(work, 24).length)} sub="last 24 hours" />
        </StatStrip>

        <OperatorStatusStrip actors={people} tasks={work} />

        <div className="flex flex-wrap items-center gap-1">
          {([
            ["all", "Everyone"],
            ["blocked", "Blocked"],
            ["stale", "Stale"],
            ["humans", "People"],
            ["agents", "Agents"],
          ] as const).map(([value, label]) => (
            <FilterChip key={value} on={filter === value} onClick={() => setFilter(value)} label={label} />
          ))}
          {roster.error || tasks.error ? <span className="ml-2 font-mono text-[10px] text-down">{roster.error ?? tasks.error}</span> : null}
        </div>

        {roster.loading || tasks.loading ? <Panel title="Loading"><Empty>Reading the roster and the board…</Empty></Panel> : null}

        {!roster.loading && grouping === "person" ? (
          <div className="grid gap-2 xl:grid-cols-2">
            {lanes.length === 0 ? <Panel title="Nobody matches"><Empty>No person or agent matches this filter.</Empty></Panel> : null}
            {lanes.map(({ actor, tasks: laneTasks }) => {
              const blockedHere = laneTasks.filter((task) => task.status === "blocked")
              const active = laneTasks.filter((task) => task.status === "doing")
              const open = laneTasks.filter((task) => task.status !== "done")
              return (
                <Panel
                  key={actor?.id ?? "unassigned"}
                  className={cn(blockedHere.length ? "border-down/40" : isStale(actor) && actor ? "border-amber/40" : "")}
                  title={actor?.name ?? "Unassigned"}
                  sub={
                    <span className="flex flex-wrap items-center gap-1.5">
                      {actor ? <StatusDot status={actor.status} /> : null}
                      <span>{actor ? `${actor.kind} · ${actor.jobTitle || "no title"}` : "work with nobody on it"}</span>
                      {actor && isStale(actor) ? <Tag tone="warn">stale · {relativeTime(actor.lastCheckinAt)}</Tag> : null}
                      {blockedHere.length ? <Tag tone="down">{blockedHere.length} blocked</Tag> : null}
                    </span>
                  }
                  action={
                    actor ? (
                      <Link href={`/operations/team/${actor.id}`} className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                        Profile
                      </Link>
                    ) : null
                  }
                  bodyClassName="p-0"
                >
                  {laneTasks.length === 0 ? (
                    <p className="px-2.5 py-3 text-xs text-muted-foreground">
                      Nothing assigned. {actor?.status === "active" ? "Checked in and idle." : "No current work."}
                    </p>
                  ) : (
                    <div className="flex flex-col">
                      {[...active, ...open.filter((task) => task.status !== "doing"), ...laneTasks.filter((task) => task.status === "done")].slice(0, 6).map((task) => (
                        <div key={task.id} className="border-b border-border/60 px-2.5 py-1.5 last:border-b-0">
                          <div className="flex items-start justify-between gap-2">
                            <Link href="/operations/tasks" className="min-w-0 text-xs hover:text-amber">
                              {task.title}
                            </Link>
                            <TaskStatusTag status={task.status} />
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] text-muted-foreground">
                            <CompanyTag id={task.companyId} link={false} />
                            <PriorityTag priority={task.priority} />
                            <span className={cn(isOverdue(task) ? "text-down" : "")}>{dueLabel(task)}</span>
                            <span>· updated {relativeTime(task.updatedAt)}</span>
                          </div>
                          {task.status === "blocked" && task.blockedReason ? (
                            <p className="mt-1 border-l-2 border-down/60 pl-2 text-[11px] text-down/90">{task.blockedReason}</p>
                          ) : null}
                          {task.status === "done" && task.completedAt ? (
                            <p className="mt-1 font-mono text-[9.5px] text-up">completed {relativeTime(task.completedAt)}</p>
                          ) : null}
                        </div>
                      ))}
                      {laneTasks.length > 6 ? (
                        <div className="px-2.5 py-1 font-mono text-[9.5px] text-muted-foreground">+{laneTasks.length - 6} more on the task board</div>
                      ) : null}
                    </div>
                  )}
                </Panel>
              )
            })}
            {!lanes.length && !roster.loading ? null : null}
          </div>
        ) : null}

        {!roster.loading && grouping === "company" ? (
          <div className="grid gap-2 xl:grid-cols-2">
            {companies.map((company) => {
              const blockedHere = company.tasks.filter((task) => task.status === "blocked")
              return (
                <Panel
                  key={company.id ?? "holdco"}
                  title={company.name}
                  sub={`${company.tasks.filter((task) => task.status !== "done").length} open · ${blockedHere.length} blocked`}
                  className={cn(blockedHere.length ? "border-down/40" : "")}
                  bodyClassName="p-0"
                >
                  {company.tasks.length === 0 ? (
                    <Empty>No work on this company yet.</Empty>
                  ) : (
                    <div className="flex flex-col">
                      {company.tasks.slice(0, 8).map((task) => {
                        const owner = people.find((actor) => actor.id === task.assigneeActorId)
                        return (
                          <div key={task.id} className="flex items-start gap-2 border-b border-border/60 px-2.5 py-1.5 last:border-b-0">
                            <ActorBadge actor={owner ?? null} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs">{task.title}</div>
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] text-muted-foreground">
                                <span>{owner?.name ?? "Unassigned"}</span>
                                <span>· {TASK_STATUS_LABEL[task.status]}</span>
                                <span className={cn(isOverdue(task) ? "text-down" : "")}>· {dueLabel(task)}</span>
                              </div>
                            </div>
                            <TaskStatusTag status={task.status} />
                          </div>
                        )
                      })}
                    </div>
                  )}
                </Panel>
              )
            })}
            {companies.length === 0 ? <Panel title="No work"><Empty>Nothing is assigned across the book yet.</Empty></Panel> : null}
          </div>
        ) : null}

        <div className="grid gap-2 lg:grid-cols-3">
          <Panel title="Blocked, with the reason">
            {blocked.length === 0 ? (
              <Empty>Nothing is blocked. Every agent has what it needs.</Empty>
            ) : (
              blocked.map((task) => {
                const owner = people.find((actor) => actor.id === task.assigneeActorId)
                return (
                  <div key={task.id} className="border-b border-border/60 py-1.5 last:border-0">
                    <div className="text-xs">{task.title}</div>
                    <div className="font-mono text-[9.5px] text-muted-foreground">
                      {owner?.name ?? "Unassigned"} · {companyName(task.companyId)}
                    </div>
                    <p className="mt-0.5 text-[11px] text-down/90">{task.blockedReason || "No reason recorded."}</p>
                  </div>
                )
              })
            )}
          </Panel>
          <Panel title="Stale check-ins">
            {stale.length === 0 ? (
              <Empty>Everyone has reported in inside two days.</Empty>
            ) : (
              stale.map((actor) => (
                <div key={actor.id} className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 last:border-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <ActorBadge actor={actor} size="sm" />
                    <div className="min-w-0">
                      <Link href={`/operations/team/${actor.id}`} className="block truncate text-xs hover:text-amber">
                        {actor.name}
                      </Link>
                      <div className="font-mono text-[9.5px] text-muted-foreground">{actor.kind} · checked in {relativeTime(actor.lastCheckinAt)}</div>
                    </div>
                  </div>
                  <ActorStatusTag status={actor.status} />
                </div>
              ))
            )}
          </Panel>
          <Panel title="Load by assignee">
            <BarList
              rows={people
                .map((actor) => ({
                  label: actor.name,
                  value: (byActor.get(actor.id) ?? []).filter((task) => task.status !== "done").length,
                  tone: actor.kind === "agent" ? ("info" as const) : ("warn" as const),
                  note: actor.kind,
                }))
                .filter((row) => row.value > 0)
                .sort((left, right) => right.value - left.value)
                .slice(0, 10)}
              format={(value) => `${value}`}
              empty="Nobody is holding open work."
            />
          </Panel>
        </div>
      </div>
    </div>
  )
}

/**
 * The unit-status board: every operator as a lamp with the work they are holding.
 * It reads the same roster and task rows the board above does, so it can never
 * disagree with them, and it adds no new source of truth.
 */
function OperatorStatusStrip({ actors, tasks }: { actors: Actor[]; tasks: Task[] }) {
  if (!actors.length) return null
  const mission = (actor: Actor) => {
    const mine = tasks.filter((task) => task.assigneeActorId === actor.id && task.status !== "done")
    return mine.find((task) => task.status === "blocked") ?? mine.find((task) => task.status === "doing") ?? mine[0] ?? null
  }
  const ordered = [...actors].sort((left, right) => {
    const weight = (actor: Actor) => (actor.status === "blocked" ? 0 : actor.status === "active" ? 1 : actor.status === "idle" ? 2 : 3)
    return weight(left) - weight(right) || left.name.localeCompare(right.name)
  })
  return (
    <Panel title={`Unit status · ${ordered.length}`} sub="Agents and people as operators, with the mission in front of them." bodyClassName="p-0">
      <div className="grid gap-px bg-border/70 sm:grid-cols-2 xl:grid-cols-3">
        {ordered.map((actor) => {
          const next = mission(actor)
          const tone = actor.status === "blocked" ? "down" : actor.status === "active" ? "up" : actor.status === "idle" ? "warn" : "idle"
          return (
            <Link
              key={actor.id}
              href={`/operations/team/${actor.id}`}
              className="flex min-w-0 items-start gap-2 bg-card px-2.5 py-2 hover:bg-muted/40"
            >
              <StatusPip tone={tone} live={actor.status === "active"} label={actor.status} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">{actor.name}</span>
                <span className="block truncate font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">
                  {actor.kind} · {actor.status} · {relativeTime(actor.lastCheckinAt)}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-foreground/85">{next ? next.title : "No mission assigned"}</span>
              </span>
              {next?.status === "blocked" ? <Tag tone="down">blocked</Tag> : actor.kind === "agent" ? <Tag tone="info">agent</Tag> : null}
            </Link>
          )
        })}
      </div>
    </Panel>
  )
}
