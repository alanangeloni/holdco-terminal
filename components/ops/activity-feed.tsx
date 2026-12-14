"use client"

import { useMemo, useState } from "react"
import { Empty, FilterChip, PageHead, Panel, SegTabs, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { ActivityRow, ActorBadge, relativeTime } from "@/components/ops/ui"
import { useOpsActivity, useOpsRoster } from "@/lib/ops/client"
import { OPS_COMPANIES, companyName } from "@/lib/ops/companies"
import type { OpsActivity } from "@/lib/ops/types"

function eventsWithin(events: OpsActivity[], hours: number) {
  const cutoff = Date.now() - hours * 3_600_000
  return events.filter((event) => Date.parse(event.createdAt) > cutoff)
}

const KINDS = [
  { value: "all", label: "Everything" },
  { value: "task", label: "Tasks" },
  { value: "checkin", label: "Check-ins" },
  { value: "post", label: "Posts" },
  { value: "handoff", label: "Handoffs" },
  { value: "token", label: "Tokens" },
] as const

type View = "stream" | "table"

export function ActivityFeed() {
  const roster = useOpsRoster()
  const [company, setCompany] = useState<string>("all")
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("all")
  const [actorId, setActorId] = useState<string>("all")
  const [view, setView] = useState<View>("stream")

  const activity = useOpsActivity({ companyId: company === "all" ? null : company })
  const people = roster.data?.actors ?? []

  const events = useMemo(() => {
    const rows = activity.data?.events ?? []
    return rows
      .filter((event) => (kind === "all" ? true : kind === "task" ? event.kind.startsWith("task.") : kind === "token" ? event.kind.startsWith("token.") : event.kind === kind || (kind === "post" && event.kind === "reply")))
      .filter((event) => (actorId === "all" ? true : event.actorId === actorId))
  }, [activity.data, kind, actorId])

  const grouped = useMemo(() => {
    const buckets = new Map<string, OpsActivity[]>()
    for (const event of events) {
      const day = event.createdAt.slice(0, 10)
      const list = buckets.get(day) ?? []
      list.push(event)
      buckets.set(day, list)
    }
    return [...buckets.entries()].sort((left, right) => right[0].localeCompare(left[0]))
  }, [events])

  const today = eventsWithin(events, 24)

  return (
    <div>
      <PageHead
        kicker="Command center"
        title="Activity"
        job="A single feed for the book: what changed, who changed it, and when."
        lede="Everything a company member writes stays inside their wall. The feed is narrowed on the server before it reaches the browser."
        actions={
          <SegTabs
            value={view}
            onChange={setView}
            options={[
              { value: "stream", label: "Stream" },
              { value: "table", label: "Table" },
            ]}
          />
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Events" value={String(events.length)} sub="in this filter" />
          <Stat label="Last 24 hours" value={String(today.length)} sub="most recent first" />
          <Stat label="People" value={String(people.filter((actor) => actor.kind === "human").length)} sub="on the roster" />
          <Stat label="Agents" value={String(people.filter((actor) => actor.kind === "agent").length)} sub="reporting in" />
          <Stat label="Companies" value={String(OPS_COMPANIES.length)} sub="in the book" />
          <Stat label="Latest" value={events[0] ? relativeTime(events[0].createdAt) : "—"} sub="newest event" />
        </StatStrip>

        <div className="flex flex-wrap items-center gap-1">
          <FilterChip on={company === "all"} onClick={() => setCompany("all")} label="All companies" />
          {OPS_COMPANIES.map((entry) => (
            <FilterChip key={entry.id} on={company === entry.id} onClick={() => setCompany(entry.id)} label={entry.code} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {KINDS.map((entry) => (
            <FilterChip key={entry.value} on={kind === entry.value} onClick={() => setKind(entry.value)} label={entry.label} />
          ))}
          <select
            value={actorId}
            onChange={(event) => setActorId(event.target.value)}
            className="ml-2 border border-border bg-background px-1.5 py-1 font-mono text-[10px]"
            aria-label="Filter by person or agent"
          >
            <option value="all">Anyone</option>
            {people.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.name}
              </option>
            ))}
          </select>
        </div>

        {activity.error ? <p className="font-mono text-[10px] text-down">{activity.error}</p> : null}

        {view === "stream" ? (
          <div className="grid gap-2">
            {events.length === 0 && !activity.loading ? (
              <Panel title="Nothing logged">
                <Empty>No activity in this filter yet.</Empty>
              </Panel>
            ) : null}
            {grouped.map(([day, rows]) => (
              <Panel key={day} title={day} sub={`${rows.length} events`}>
                <div className="flex flex-col">
                  {rows.map((event) => (
                    <ActivityRow key={event.id} event={event} actor={people.find((actor) => actor.id === event.actorId) ?? null} />
                  ))}
                </div>
              </Panel>
            ))}
          </div>
        ) : (
          <Panel title={`${events.length} events`} bodyClassName="p-0">
            <TermTable
              rows={events}
              getKey={(row) => row.id}
              empty="No activity in this filter."
              dense
              columns={[
                { key: "at", header: "When", align: "right", render: (row) => <span className="whitespace-nowrap text-muted-foreground">{row.createdAt.replace("T", " ").slice(0, 16)}</span> },
                {
                  key: "who",
                  header: "Who",
                  render: (row) => {
                    const actor = people.find((entry) => entry.id === row.actorId)
                    return (
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <ActorBadge actor={actor ?? null} size="xs" />
                        {actor?.name ?? "System"}
                      </span>
                    )
                  },
                },
                { key: "kind", header: "Kind", render: (row) => <Tag tone="neutral">{row.kind}</Tag> },
                { key: "co", header: "Scope", render: (row) => <Tag tone={row.companyId ? "neutral" : "warn"}>{row.companyId ? companyName(row.companyId) : "Holdco"}</Tag> },
                { key: "message", header: "Message", render: (row) => <span className="block max-w-[30rem] truncate">{row.message}</span> },
              ]}
            />
          </Panel>
        )}
      </div>
    </div>
  )
}
