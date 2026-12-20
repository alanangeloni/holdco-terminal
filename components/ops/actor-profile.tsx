"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Empty, Meter, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { CostAndAllocation } from "@/components/ops/cost-panel"
import { ActivityRow, ActorBadge, ActorStatusTag, CompanyTag, PlatformTag, PriorityTag, TaskStatusTag, completedWithin, dueLabel, isOverdue, isStale, relativeTime } from "@/components/ops/ui"
import { api, useOpsActivity, useOpsRoster, useOpsTasks } from "@/lib/ops/client"
import { companyName } from "@/lib/ops/companies"
import type { Actor } from "@/lib/ops/types"
import { ACCESS_ROLE_LABEL } from "@/lib/ops/labels"

export function ActorProfile({ actorId }: { actorId: string }) {
  const roster = useOpsRoster()
  const tasks = useOpsTasks()
  const activity = useOpsActivity()
  const [actor, setActor] = useState<Actor | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checkinNote, setCheckinNote] = useState("")

  useEffect(() => {
    let cancelled = false
    api<{ actor: Actor }>(`/api/ops/actors?id=${encodeURIComponent(actorId)}`)
      .then((result) => {
        if (!cancelled) setActor(result.actor)
      })
      .catch((problem: Error) => {
        if (!cancelled) setError(problem.message)
      })
    return () => {
      cancelled = true
    }
  }, [actorId])

  const people = roster.data?.actors ?? []
  const work = (tasks.data?.tasks ?? []).filter((task) => task.assigneeActorId === actorId)
  const events = (activity.data?.events ?? []).filter((event) => event.actorId === actorId)
  const open = work.filter((task) => task.status !== "done")
  const done = work.filter((task) => task.status === "done").sort((left, right) => (right.completedAt ?? "").localeCompare(left.completedAt ?? ""))
  const owner = people.find((person) => person.id === actor?.reportsToId) ?? null
  const reports = people.filter((person) => person.reportsToId === actorId)
  const blocked = work.filter((task) => task.status === "blocked")
  const doneThisWeek = completedWithin(done, 24 * 7)

  const checkIn = async () => {
    if (!actor) return
    try {
      await api("/api/ops/actors", {
        method: "PATCH",
        body: JSON.stringify({ id: actor.id, action: "checkin", status: actor.status, note: checkinNote }),
      })
      setCheckinNote("")
      const result = await api<{ actor: Actor }>(`/api/ops/actors?id=${encodeURIComponent(actor.id)}`)
      setActor(result.actor)
      activity.refresh()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  if (error)
    return (
      <div className="p-4 lg:p-6">
        <Panel title="Profile">
          <div className="grid gap-2 text-xs">
            <p className="text-down">{error}</p>
            <p className="text-muted-foreground">
              The account may have been archived, or it may sit on a company outside your access. Both answer the same way on purpose, so
              the page cannot be used to find out whether someone exists.
            </p>
            <Link href="/operations/team" className="w-fit border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase hover:text-amber">
              Back to the roster
            </Link>
          </div>
        </Panel>
      </div>
    )
  if (!actor) return <div className="p-6 font-mono text-xs tracking-[0.16em] text-amber">LOADING PROFILE</div>

  return (
    <div>
      <PageHead
        kicker={`${actor.kind} · ${ACCESS_ROLE_LABEL[actor.accessRole]}`}
        title={actor.name}
        job={actor.jobTitle || "No title recorded."}
        lede={actor.notes || undefined}
        meta={
          <>
            <span className="flex items-center gap-1">
              <ActorStatusTag status={actor.status} /> {isStale(actor) ? <Tag tone="warn">stale</Tag> : null}
            </span>
            {actor.platform ? <PlatformTag platform={actor.platform} /> : null}
            <span>checked in {relativeTime(actor.lastCheckinAt)}</span>
            {owner ? (
              <span>
                reports to{" "}
                <Link href={`/operations/team/${owner.id}`} className="hover:text-amber">
                  {owner.name}
                </Link>
              </span>
            ) : null}
            {actor.email ? <span>{actor.email}</span> : null}
            <Link href="/operations/team" className="hover:text-amber">
              ← roster
            </Link>
          </>
        }
        actions={
          <div className="flex items-end gap-2">
            <label className="grid gap-1">
              <span className="text-[9px] tracking-wider text-muted-foreground uppercase">Check in with a note</span>
              <input
                value={checkinNote}
                onChange={(event) => setCheckinNote(event.target.value)}
                placeholder="What changed?"
                className="h-7 w-56 border border-border bg-background px-2 font-mono text-[11px]"
              />
            </label>
            <Button size="sm" onClick={() => void checkIn()}>
              Check in
            </Button>
          </div>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Open work" value={String(open.length)} sub={`${blocked.length} blocked`} />
          <Stat label="Done, 7 days" value={String(doneThisWeek.length)} sub={`${done.length} all time`} />
          <Stat label="Companies" value={actor.accessRole === "member" ? String(actor.companyIds.length) : "All"} sub={actor.accessRole === "member" ? "on the wall" : "holdco wide"} />
          <Stat label="Reports" value={String(reports.length)} sub="directly to this one" />
          <Stat label="Activity" value={String(events.length)} sub="logged events" />
          <Stat label="Last check-in" value={relativeTime(actor.lastCheckinAt)} sub={actor.status} />
        </StatStrip>

        <div className="grid gap-2 xl:grid-cols-[1.4fr_1fr]">
          <Panel title="Current work" sub="Open items, blocked first." bodyClassName="p-0">
            <TermTable
              rows={[...blocked, ...open.filter((task) => task.status !== "blocked")]}
              getKey={(row) => row.id}
              empty="Nothing open right now."
              dense
              columns={[
                { key: "title", header: "Task", render: (row) => <span className="block max-w-[22rem] truncate">{row.title}</span> },
                { key: "co", header: "Company", render: (row) => <CompanyTag id={row.companyId} link={false} /> },
                { key: "status", header: "Status", render: (row) => <TaskStatusTag status={row.status} /> },
                { key: "prio", header: "Priority", render: (row) => <PriorityTag priority={row.priority} /> },
                { key: "due", header: "Due", align: "right", render: (row) => <span className={isOverdue(row) ? "text-down" : ""}>{dueLabel(row)}</span> },
              ]}
            />
          </Panel>
          <Panel title="Company access" sub="What this account can reach.">
            {actor.accessRole === "member" ? (
              actor.companyIds.length === 0 ? (
                <Empty>No company assigned yet. This account sees nothing until one is added.</Empty>
              ) : (
                <div className="grid gap-1.5">
                  {actor.companyIds.map((id) => (
                    <div key={id} className="flex items-center justify-between border-b border-border/60 pb-1 text-xs">
                      <Link href={`/companies/${id}`} className="hover:text-amber">
                        {companyName(id)}
                      </Link>
                      <Tag tone="neutral">member</Tag>
                    </div>
                  ))}
                  <p className="pt-1 font-mono text-[9.5px] text-muted-foreground">
                    Holdco rollups, treasury, capital, owner earnings, the board pack and other companies stay hidden.
                  </p>
                </div>
              )
            ) : (
              <div className="grid gap-1 text-xs">
                <div className="flex items-center justify-between">
                  <span>Every company in the portfolio</span>
                  <Tag tone="accent">holdco wide</Tag>
                </div>
                <p className="font-mono text-[9.5px] text-muted-foreground">Owners and admins see the rollups, the capital desk, and the board pack.</p>
              </div>
            )}
          </Panel>
        </div>

        <CostAndAllocation actorId={actorId} />

        <div className="grid gap-2 xl:grid-cols-[1.4fr_1fr]">
          <Panel title="Completed work" sub="Newest first, with the company it closed on." bodyClassName="p-0">
            <TermTable
              rows={done}
              getKey={(row) => row.id}
              empty="No completed work recorded yet."
              dense
              columns={[
                { key: "title", header: "Task", render: (row) => <span className="block max-w-[22rem] truncate">{row.title}</span> },
                { key: "co", header: "Company", render: (row) => <CompanyTag id={row.companyId} link={false} /> },
                { key: "done", header: "Completed", align: "right", render: (row) => relativeTime(row.completedAt) },
              ]}
            />
          </Panel>
          <Panel title="Load" sub="Share of open work by company.">
            {open.length === 0 ? (
              <Empty>No open work to weigh.</Empty>
            ) : (
              <div className="grid gap-2">
                {Object.entries(
                  open.reduce<Record<string, number>>((acc, task) => {
                    const key = task.companyId ?? "holdco"
                    acc[key] = (acc[key] ?? 0) + 1
                    return acc
                  }, {}),
                ).map(([id, count]) => (
                  <div key={id} className="grid gap-1">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span>{id === "holdco" ? "Holdco" : companyName(id)}</span>
                      <span>{count}</span>
                    </div>
                    <Meter value={(count / open.length) * 100} tone={id === "holdco" ? "warn" : "info"} />
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <Panel title="Activity timeline" sub="Every logged event for this account.">
          {events.length === 0 ? <Empty>Nothing logged for {actor.name} yet.</Empty> : null}
          <div className="flex flex-col">
            {events.map((event) => (
              <ActivityRow key={event.id} event={event} actor={actor} />
            ))}
          </div>
        </Panel>

        {reports.length ? (
          <Panel title="Direct reports" bodyClassName="p-0">
            <TermTable
              rows={reports}
              getKey={(row) => row.id}
              empty="No direct reports."
              dense
              columns={[
                {
                  key: "name",
                  header: "Name",
                  render: (row) => (
                    <Link href={`/operations/team/${row.id}`} className="flex items-center gap-1.5 hover:text-amber">
                      <ActorBadge actor={row} size="xs" />
                      {row.name}
                    </Link>
                  ),
                },
                { key: "kind", header: "Type", render: (row) => <Tag tone={row.kind === "agent" ? "info" : "warn"}>{row.kind}</Tag> },
                { key: "status", header: "Status", render: (row) => <ActorStatusTag status={row.status} /> },
                { key: "checkin", header: "Checked in", align: "right", render: (row) => relativeTime(row.lastCheckinAt) },
              ]}
            />
          </Panel>
        ) : null}
      </div>
    </div>
  )
}
