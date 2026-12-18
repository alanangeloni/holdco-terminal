"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Panel, SegTabs } from "@/components/terminal/kit"
import { pct } from "@/lib/format"
import {
  PRIORITIES,
  PRIORITY_LABEL,
  WORK_STATUSES,
  WORK_STATUS_LABEL,
  type BoardItem,
  type Priority,
  type WorkStatus,
} from "@/lib/crm/model"
import { groupBoard, isOverdue, type BoardGrouping, type CapacityRow } from "@/lib/crm/math"
import type { CrmSeat } from "@/lib/crm/repo"
import { DuePill, KindPill, OwnerBadge, Pill, PriorityPill, ProgressBar, SlaPill, StatusPill, TONE_STYLE, ageLabel } from "./ui"

/**
 * The team and AI-agent operations board.
 *
 * A high-density matrix where every row shows the four things a CEO needs at a
 * glance: who holds it, what state it is in, when it is due, and how far along it is.
 * The status pill is the control — clicking it cycles the status in place — so the
 * board is editable without a modal.
 *
 * Above it sits the accountability strip: every person and every agent with their
 * load, their blocks, their seven-day output and their SLA health, plus the two
 * one-click controls that actually change something (reassign, escalate).
 */

export function OperationsBoard({
  board,
  seats,
  companies,
  capacity,
  grouping,
  onGrouping,
  onOpen,
  onUpdate,
  onReassign,
  onEscalate,
  canEdit,
}: {
  board: BoardItem[]
  seats: CrmSeat[]
  companies: { id: string; name: string; code: string }[]
  capacity: CapacityRow[]
  grouping: BoardGrouping
  onGrouping: (grouping: BoardGrouping) => void
  onOpen: (item: BoardItem) => void
  onUpdate: (id: string, input: Record<string, unknown>) => void
  onReassign: (id: string, ownerActorId: string) => void
  onEscalate: (id: string, flag?: boolean) => void
  canEdit: boolean
}) {
  const [ownerFilter, setOwnerFilter] = useState<string | null>(null)
  const [query, setQuery] = useState("")

  const seatFor = useMemo(() => new Map(seats.map((seat) => [seat.actorId, seat])), [seats])
  const companyFor = useMemo(() => new Map(companies.map((company) => [company.id, company])), [companies])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return board.filter((item) => {
      if (ownerFilter && item.ownerActorId !== ownerFilter) return false
      if (!needle) return true
      return `${item.title} ${item.detail} ${seatFor.get(item.ownerActorId ?? "")?.name ?? ""}`.toLowerCase().includes(needle)
    })
  }, [board, ownerFilter, query, seatFor])

  const groups = useMemo(
    () =>
      groupBoard(filtered, grouping, {
        company: (id) => companyFor.get(id)?.name ?? id,
        owner: (id) => seatFor.get(id ?? "")?.name ?? "Unassigned",
      }),
    [filtered, grouping, companyFor, seatFor],
  )

  const blocked = board.filter((item) => item.status === "blocked")
  const overdue = board.filter((item) => isOverdue(item.dueDate, undefined, item.status))

  return (
    <div className="grid gap-2">
      <CapacityStrip rows={capacity} onSelect={(actorId) => setOwnerFilter((current) => (current === actorId ? null : actorId))} selected={ownerFilter} />

      <Panel
        title="Operations board"
        sub={`${filtered.length} items · ${blocked.length} blocked · ${overdue.length} overdue · grouped by ${grouping}`}
        bodyClassName="p-0"
        action={
          <div className="flex flex-wrap items-center gap-1">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter items"
              className="h-6 w-32 text-[10px]"
              aria-label="Filter items"
            />
            <SegTabs
              value={grouping}
              onChange={onGrouping}
              options={[
                { value: "company", label: "Company" },
                { value: "owner", label: "Owner" },
                { value: "status", label: "Status" },
                { value: "attention", label: "Blocked & overdue" },
              ]}
            />
          </div>
        }
      >
        <div className="max-h-[40rem] overflow-auto">
          <table className="w-full border-collapse text-[11px]">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="text-[9px] tracking-[0.12em] text-amber uppercase">
                <th className="border-b border-border px-2 py-1 text-left font-medium">Item</th>
                <th className="border-b border-border px-2 py-1 text-left font-medium">Company</th>
                <th className="border-b border-border px-2 py-1 text-left font-medium">Owner</th>
                <th className="border-b border-border px-2 py-1 text-left font-medium">Status</th>
                <th className="border-b border-border px-2 py-1 text-left font-medium">Priority</th>
                <th className="border-b border-border px-2 py-1 text-left font-medium">Due</th>
                <th className="border-b border-border px-2 py-1 text-left font-medium">Progress</th>
                <th className="border-b border-border px-2 py-1 text-right font-medium">Actions</th>
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.key}>
                <tr className="bg-accent/30">
                  <td colSpan={8} className="border-y border-border px-2 py-1 font-mono text-[9.5px] tracking-[0.12em] text-muted-foreground uppercase">
                    {group.label} <span className="text-amber">· {group.items.length}</span>
                  </td>
                </tr>
                {group.items.map((item) => {
                  const seat = seatFor.get(item.ownerActorId ?? "")
                  const company = companyFor.get(item.companyId)
                  const late = isOverdue(item.dueDate, undefined, item.status)
                  const blockedHours = item.blockedSince ? (Date.now() - Date.parse(item.blockedSince)) / 3_600_000 : null
                  return (
                    <tr key={item.id} className={cn("border-b border-border/40 hover:bg-accent/20", late && "bg-down/5")}>
                      <td className="max-w-[20rem] px-2 py-1">
                        <button type="button" className="block w-full truncate text-left hover:text-amber" onClick={() => onOpen(item)}>
                          {item.title}
                        </button>
                        <div className="flex items-center gap-1 font-mono text-[8.5px] text-muted-foreground">
                          {item.escalatedAt ? <span className="text-amber">escalated</span> : null}
                          {item.status === "blocked" && blockedHours !== null ? <span className="text-down">blocked {ageLabel(item.blockedSince)}</span> : null}
                          <span>{ageLabel(item.updatedAt)}</span>
                        </div>
                      </td>
                      <td className="px-2 py-1">
                        <span className="font-mono text-[9px] tracking-[0.1em] uppercase" title={company?.name}>
                          {company?.code ?? "—"}
                        </span>
                      </td>
                      <td className="px-2 py-1">
                        <OwnerBadge seat={seat} />
                      </td>
                      <td className="px-2 py-1">
                        {canEdit ? (
                          <StatusPill
                            status={item.status}
                            onClick={() => {
                              const index = WORK_STATUSES.indexOf(item.status)
                              const next = WORK_STATUSES[(index + 1) % WORK_STATUSES.length]
                              onUpdate(item.id, { status: next })
                            }}
                          />
                        ) : (
                          <StatusPill status={item.status} />
                        )}
                      </td>
                      <td className="px-2 py-1">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => {
                              const index = PRIORITIES.indexOf(item.priority)
                              onUpdate(item.id, { priority: PRIORITIES[(index + 1) % PRIORITIES.length] as Priority })
                            }}
                            title="Click to cycle the priority"
                          >
                            <PriorityPill priority={item.priority} />
                          </button>
                        ) : (
                          <PriorityPill priority={item.priority} />
                        )}
                      </td>
                      <td className="px-2 py-1">
                        <DuePill dueDate={item.dueDate} status={item.status} />
                      </td>
                      <td className="w-32 px-2 py-1">
                        <div className="flex items-center gap-1">
                          <ProgressBar value={item.progress} tone={item.status === "blocked" ? "down" : item.status === "done" ? "up" : "warn"} />
                          <span className="w-7 shrink-0 text-right font-mono text-[9px] tabular-nums">{item.progress}%</span>
                        </div>
                      </td>
                      <td className="px-2 py-1">
                        {canEdit ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => {
                                const options = seats.map((row) => row.actorId).filter((id) => id !== item.ownerActorId)
                                const next = options[0]
                                if (next) onReassign(item.id, next)
                              }}
                              title="Hand to the next seat"
                            >
                              Reassign
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              className={item.escalatedAt ? "text-amber" : "text-down"}
                              onClick={() => onEscalate(item.id, !item.escalatedAt)}
                            >
                              {item.escalatedAt ? "Clear" : "Escalate"}
                            </Button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
          </table>
          {groups.length === 0 ? <p className="px-3 py-6 text-center text-muted-foreground">Nothing on the board matches that filter.</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-2 py-1 font-mono text-[9px] text-muted-foreground">
          <span>Click a status or a priority to cycle it in place.</span>
          {WORK_STATUSES.map((status) => (
            <Pill key={status} tone={statusTone(status)}>
              {WORK_STATUS_LABEL[status]}
            </Pill>
          ))}
        </div>
      </Panel>
    </div>
  )
}

function statusTone(status: WorkStatus) {
  if (status === "on_track" || status === "done") return "up" as const
  if (status === "blocked") return "down" as const
  if (status === "needs_review") return "violet" as const
  if (status === "waiting") return "orange" as const
  if (status === "at_risk") return "pink" as const
  return "warn" as const
}

/**
 * The accountability strip.
 *
 * Every seat, human and agent, with the five readings that answer "is this person
 * or this agent overloaded, and what is in their way". Selecting a seat filters the
 * board below it, which is the fastest path from "who is blocked" to "on what".
 */
function CapacityStrip({ rows, onSelect, selected }: { rows: CapacityRow[]; onSelect: (actorId: string) => void; selected: string | null }) {
  const maxLoad = Math.max(1, ...rows.map((row) => row.activeLoad))
  return (
    <Panel
      title="Capacity and accountability"
      sub="Every person and every agent. A blocked item past 48 hours, or two blocked at once, is an SLA breach."
      bodyClassName="p-0"
    >
      <div className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((row) => (
          <button
            key={row.actorId}
            type="button"
            onClick={() => onSelect(row.actorId)}
            aria-pressed={selected === row.actorId}
            className={cn("min-w-0 bg-card p-2 text-left hover:bg-accent/30", selected === row.actorId && "bg-accent/50")}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate text-[11px]">{row.name}</span>
                <KindPill kind={row.kind} />
              </span>
              <SlaPill health={row.slaHealth} />
            </div>
            <div className="mt-1 grid grid-cols-4 gap-1 font-mono text-[9px]">
              <Metric label="Load" value={String(row.activeLoad)} tone={row.activeLoad > 6 ? "warn" : undefined} />
              <Metric label="Blocked" value={String(row.blocked)} tone={row.blocked ? "down" : undefined} />
              <Metric label="Late" value={String(row.overdue)} tone={row.overdue ? "down" : undefined} />
              <Metric label="7d" value={String(row.velocity7d)} tone={row.velocity7d ? "up" : undefined} />
            </div>
            <div className="mt-1 flex items-center gap-1">
              <div className="h-1 flex-1 bg-border">
                <div
                  className="h-1"
                  style={{
                    width: `${(row.activeLoad / maxLoad) * 100}%`,
                    background: row.blocked ? "var(--down)" : row.slaHealth === "watch" ? "var(--amber)" : "var(--up)",
                  }}
                />
              </div>
              <span className="font-mono text-[8.5px] text-muted-foreground">{pct(row.progress / 100, 0)}</span>
            </div>
            {row.escalationCount ? (
              <div className="mt-0.5 font-mono text-[8.5px] text-amber">{row.escalationCount} escalated</div>
            ) : null}
          </button>
        ))}
        {rows.length === 0 ? <p className="bg-card px-3 py-6 text-center text-muted-foreground">No seat holds work in this scope.</p> : null}
      </div>
    </Panel>
  )
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" | "warn" }) {
  const color = tone === "up" ? "text-up" : tone === "down" ? "text-down" : tone === "warn" ? "text-amber" : "text-muted-foreground"
  return (
    <div>
      <div className={cn("font-mono text-[8px] tracking-[0.1em] uppercase", color)}>{label}</div>
      <div className="font-mono text-[11px] tabular-nums">{value}</div>
    </div>
  )
}

export { TONE_STYLE, PRIORITY_LABEL }
