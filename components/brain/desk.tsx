"use client"

import Link from "next/link"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Empty, FilterChip, PageHead, Panel, SegTabs, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { monthLabel, num } from "@/lib/format"
import { api, useOpsData } from "@/lib/ops/client"
import { companyCode, companyName } from "@/lib/ops/companies"
import { relativeTime } from "@/components/ops/ui"
import type { BriefingPacket, BrainEvent, Decision, Handoff, Subscription } from "@/lib/brain/repo"
import { useScope } from "@/lib/scope"

/**
 * The shared agent brain.
 *
 * One desk where every agent in the holdco reads the same live context: the briefing
 * packet, the handoffs in flight, the decision queue, the event feed and the webhook
 * subscriptions. The packet is narrowed by the server before it arrives, so a company
 * member sees their own company and the desk says so rather than pretending the view
 * is the whole book.
 *
 * Nothing on this desk is a rating. The rating system lives behind the owner wall and
 * never reaches this wire.
 */

interface PanelPayload {
  events: BrainEvent[]
  handoffs: Handoff[]
  decisions: Decision[]
  subscriptions: Subscription[]
}

export function AgentBrainDesk() {
  const scope = useScope()
  const [company, setCompany] = useState<string>("all")
  const briefPath = company === "all" ? "/api/agent/brief" : `/api/agent/brief?companyId=${encodeURIComponent(company)}`
  const brief = useOpsData<BriefingPacket>(briefPath, `brain-brief:${company}`)
  const panels = useOpsData<PanelPayload>("/api/agent/brief", "brain-panels")
  const [tab, setTab] = useState<"brief" | "handoffs" | "decisions" | "wire">("brief")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = () => {
    brief.refresh()
    panels.refresh()
  }

  const packet = brief.data
  const holdcoWide = scope.companyIds === null
  const decision = panels.data?.decisions ?? []
  const handoffs = panels.data?.handoffs ?? []
  const subscriptions = panels.data?.subscriptions ?? []

  const resolve = async (handoff: Handoff, resolved: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await api("/api/agent/handoffs", { method: "PATCH", body: JSON.stringify({ id: handoff.id, action: resolved ? "resolve" : "reopen" }) })
      refresh()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const decide = async (row: Decision, outcome: "approved" | "rejected" | "deferred") => {
    setBusy(true)
    setError(null)
    try {
      await api("/api/agent/decisions", { method: "PATCH", body: JSON.stringify({ id: row.id, outcome }) })
      refresh()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHead
        kicker="People & Agents · Agent brain"
        title="Shared agent brain"
        job="One live briefing every agent in the holdco reads from, plus the handoffs and decisions that need a human."
        lede="The packet is narrowed before it is assembled: a company-scoped agent or member gets their own company and nothing about the rest of the portfolio. Ratings never reach this wire."
        meta={
          <>
            <span>{packet ? `${packet.companies.length} companies in scope` : "loading"}</span>
            <span>·</span>
            <span>{packet ? `${packet.counts.agents} agents awake` : "—"}</span>
            <span>·</span>
            <span>{holdcoWide ? "holdco-wide" : "company scope"}</span>
            {packet ? (
              <>
                <span>·</span>
                <span>as of {monthLabel(packet.asOf)}</span>
              </>
            ) : null}
          </>
        }
        actions={
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" onClick={() => refresh()}>
              Refresh
            </Button>
            <a
              href={briefPath}
              className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber"
              title="The raw briefing packet, exactly as an agent receives it"
            >
              GET /api/agent/brief
            </a>
          </div>
        }
      />

      <div className="grid gap-2 p-2 lg:p-3">
        {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}

        <StatStrip>
          <Stat label="KPIs" value={String(packet?.counts.kpis ?? 0)} sub={`${packet?.counts.offTarget ?? 0} off target`} />
          <Stat label="Alerts" value={String(packet?.counts.alerts ?? 0)} sub={`${packet?.counts.highAlerts ?? 0} elevated`} />
          <Stat label="Open handoffs" value={String(packet?.counts.openHandoffs ?? 0)} sub="waiting to be picked up" />
          <Stat label="Pending decisions" value={String(packet?.counts.pendingDecisions ?? 0)} sub="need owner sign-off" />
          <Stat label="Agents awake" value={String(packet?.counts.agents ?? 0)} sub="on the roster" />
          <Stat label="Priorities" value={String(packet?.priorities.length ?? 0)} sub="in the queue" />
        </StatStrip>

        <div className="flex flex-wrap items-center gap-1">
          <FilterChip on={company === "all"} onClick={() => setCompany("all")} label="Whole scope" />
          {(packet?.companies ?? []).map((row) => (
            <FilterChip key={row.id} on={company === row.id} onClick={() => setCompany(row.id)} label={companyCode(row.id)} />
          ))}
          <span className="mx-auto" />
          <SegTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: "brief", label: "Briefing", count: packet?.kpis.length },
              { value: "handoffs", label: "Handoffs", count: handoffs.filter((row) => row.status === "open").length },
              { value: "decisions", label: "Decisions", count: decision.filter((row) => row.status === "pending").length },
              { value: "wire", label: "Wire", count: subscriptions.length },
            ]}
          />
        </div>

        {tab === "brief" ? (
          <div className="grid gap-2 xl:grid-cols-[1.15fr_1fr]">
            <Panel title="Current KPIs" sub="The scorecard in scope, with the gap to target on each line." bodyClassName="p-0">
              <TermTable
                rows={packet?.kpis ?? []}
                empty="No KPIs in scope."
                getKey={(row) => `${row.companyId}:${row.name}`}
                dense
                maxHeight={360}
                columns={[
                  { key: "company", header: "Company", render: (row) => <span className="text-muted-foreground">{companyCode(row.companyId)}</span> },
                  { key: "name", header: "KPI", render: (row) => row.name },
                  { key: "actual", header: "Actual", align: "right", render: (row) => <span className="font-mono tabular-nums">{num(row.actual)}</span> },
                  { key: "target", header: "Target", align: "right", render: (row) => <span className="font-mono tabular-nums text-muted-foreground">{num(row.target)}</span> },
                  {
                    key: "state",
                    header: "State",
                    align: "right",
                    render: (row) => <Tag tone={row.onTarget ? "up" : "down"}>{row.onTarget ? "on target" : "off target"}</Tag>,
                  },
                ]}
              />
            </Panel>
            <div className="grid gap-2">
              <Panel title="Open alerts" sub="Everything that crossed a line in scope." bodyClassName="p-0">
                {(packet?.alerts ?? []).length === 0 ? (
                  <Empty>Nothing is over a line in this scope.</Empty>
                ) : (
                  <div className="max-h-52 overflow-y-auto">
                    {packet?.alerts.slice(0, 12).map((alert) => (
                      <Link key={`${alert.companyId}:${alert.title}`} href={alert.href} className="flex items-start justify-between gap-2 border-b border-border/60 px-2.5 py-1.5 text-xs last:border-0 hover:bg-muted/40">
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <Tag tone={alert.severity === "high" ? "down" : "warn"}>{alert.severity}</Tag>
                            <span className="truncate">{alert.title}</span>
                          </span>
                          <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                            {alert.companyName} · {alert.detail}
                          </span>
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>
              <Panel title="Top priorities" sub="Urgent first, then anything overdue." bodyClassName="p-0">
                {(packet?.priorities ?? []).length === 0 ? (
                  <Empty>The queue is clear.</Empty>
                ) : (
                  <div className="max-h-52 overflow-y-auto">
                    {packet?.priorities.map((row) => (
                      <Link key={row.id} href={`/operations/tasks/${row.id}`} className="flex items-center justify-between gap-2 border-b border-border/60 px-2.5 py-1.5 text-xs last:border-0 hover:bg-muted/40">
                        <span className="min-w-0">
                          <span className="block truncate">{row.title}</span>
                          <span className="block truncate font-mono text-[9.5px] text-muted-foreground">
                            {row.companyId ? companyCode(row.companyId) : "HOLD"} · {row.assigneeName ?? "unassigned"}
                            {row.dueDate ? ` · due ${row.dueDate}` : ""}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {row.overdue ? <Tag tone="down">late</Tag> : null}
                          <Tag tone={row.priority === "urgent" ? "down" : row.priority === "high" ? "warn" : "neutral"}>{row.priority}</Tag>
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>
            </div>
          </div>
        ) : null}

        {tab === "brief" ? (
          <div className="grid gap-2 xl:grid-cols-[1fr_1.15fr]">
            <Panel title="Recent handoffs" sub="The structured record behind the handoff post kind." bodyClassName="p-0">
              {handoffs.filter((row) => row.status === "open").length === 0 ? (
                <Empty>Nothing in flight.</Empty>
              ) : (
                handoffs
                  .filter((row) => row.status === "open")
                  .slice(0, 6)
                  .map((row) => (
                    <div key={row.id} className="border-b border-border/60 px-2.5 py-1.5 text-xs last:border-0">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0">{row.summary}</span>
                        <Tag tone="warn">open</Tag>
                      </div>
                      <div className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">
                        {row.fromName} → {row.toName} · {row.companyId ? companyName(row.companyId) : "holdco"} · {relativeTime(row.createdAt)}
                      </div>
                      {row.blockers ? <div className="mt-0.5 text-[10px] text-down">{row.blockers}</div> : null}
                    </div>
                  ))
              )}
            </Panel>
            <div className="grid gap-2">
              <Panel title="Decision escalation queue" sub="Waiting on owner sign-off. Open the Decisions tab to approve, reject or defer." bodyClassName="p-0">
                {decision.filter((row) => row.status === "pending").length === 0 ? (
                  <Empty>The queue is clear.</Empty>
                ) : (
                  decision
                    .filter((row) => row.status === "pending")
                    .slice(0, 5)
                    .map((row) => (
                      <div key={row.id} className="flex items-start justify-between gap-2 border-b border-border/60 px-2.5 py-1.5 text-xs last:border-0">
                        <span className="min-w-0">
                          <span className="block truncate">{row.title}</span>
                          <span className="block font-mono text-[9.5px] text-muted-foreground">
                            {row.companyId ? companyName(row.companyId) : "holdco"} · raised by {row.raisedByName}
                          </span>
                        </span>
                        <Tag tone="warn">pending</Tag>
                      </div>
                    ))
                )}
              </Panel>
              <Panel title="Active agents" sub="Who is awake, and on which companies." bodyClassName="p-0">
                <TermTable
                  rows={packet?.activeAgents ?? []}
                  empty="No agents in scope."
                  getKey={(row) => row.id}
                  dense
                  maxHeight={260}
                  columns={[
                    { key: "name", header: "Agent", render: (row) => row.name },
                    { key: "role", header: "Function", render: (row) => <span className="text-muted-foreground">{row.jobTitle}</span> },
                    { key: "platform", header: "Platform", render: (row) => <Tag tone="info">{row.platform ?? "other"}</Tag> },
                    { key: "status", header: "Status", render: (row) => <Tag tone={row.status === "active" ? "up" : row.status === "blocked" ? "down" : "neutral"}>{row.status}</Tag> },
                    { key: "checkin", header: "Checked in", align: "right", render: (row) => relativeTime(row.lastCheckinAt) },
                  ]}
                />
              </Panel>
            </div>
          </div>
        ) : null}

        {tab === "handoffs" ? (
          <HandoffBoard handoffs={handoffs} busy={busy} onResolve={(row, resolved) => void resolve(row, resolved)} onCreated={() => refresh()} companies={packet?.companies ?? []} />
        ) : null}

        {tab === "decisions" ? (
          <DecisionQueue
            decisions={decision}
            busy={busy}
            canSignOff={scope.role === "owner"}
            onDecide={(row, outcome) => void decide(row, outcome)}
            onCreated={() => refresh()}
            companies={packet?.companies ?? []}
          />
        ) : null}

        {tab === "wire" ? (
          <WirePanel
            events={panels.data?.events ?? []}
            subscriptions={subscriptions}
            onChanged={() => refresh()}
            companies={packet?.companies ?? []}
            holdcoWide={holdcoWide}
          />
        ) : null}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Handoffs                                                           */
/* ------------------------------------------------------------------ */

function HandoffBoard({
  handoffs,
  busy,
  onResolve,
  onCreated,
  companies,
}: {
  handoffs: Handoff[]
  busy: boolean
  onResolve: (row: Handoff, resolved: boolean) => void
  onCreated: () => void
  companies: { id: string; name: string }[]
}) {
  const [summary, setSummary] = useState("")
  const [blockers, setBlockers] = useState("")
  const [to, setTo] = useState("none")
  const [company, setCompany] = useState("none")
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const open = handoffs.filter((row) => row.status === "open")
  const done = handoffs.filter((row) => row.status === "resolved")

  const create = async () => {
    if (!summary.trim()) {
      setError("Say what is being handed over.")
      return
    }
    setSaving(true)
    setError(null)
    try {
      await api("/api/agent/handoffs", {
        method: "POST",
        body: JSON.stringify({ summary, blockers, toActorId: to === "none" ? null : to, companyId: company === "none" ? null : company }),
      })
      setSummary("")
      setBlockers("")
      onCreated()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-2 xl:grid-cols-[1.3fr_1fr]">
      <Panel title="Handoffs in flight" sub="Every open handoff, newest first. Resolve one when it has been picked up." bodyClassName="p-0">
        {open.length === 0 ? <Empty>Nothing in flight.</Empty> : null}
        {open.map((row) => (
          <div key={row.id} className="border-b border-border/60 px-2.5 py-2 last:border-0">
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 text-xs">{row.summary}</span>
              <Button size="xs" variant="outline" disabled={busy} onClick={() => onResolve(row, true)}>
                Resolve
              </Button>
            </div>
            <div className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">
              {row.fromName} → {row.toName} · {row.companyId ? companyName(row.companyId) : "holdco"} · {relativeTime(row.createdAt)}
            </div>
            {row.blockers ? <div className="mt-0.5 text-[10px] text-down">{row.blockers}</div> : null}
          </div>
        ))}
        {done.length ? (
          <div className="border-t border-border px-2.5 py-1.5">
            <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Resolved</div>
            {done.slice(0, 5).map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-2 py-0.5 text-[10.5px] text-muted-foreground">
                <span className="truncate">{row.summary}</span>
                <Button size="xs" variant="ghost" disabled={busy} onClick={() => onResolve(row, false)}>
                  Reopen
                </Button>
              </div>
            ))}
          </div>
        ) : null}
      </Panel>
      <Panel title="Raise a handoff" sub="A structured handoff, so a stuck one is visible rather than buried in a channel.">
        <div className="grid gap-2">
          <label className="grid gap-1">
            <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">What is being handed over</span>
            <Input value={summary} onChange={(event) => setSummary(event.target.value)} className="h-8 text-xs" placeholder="The binder is drafted; two items need a sign-off." />
          </label>
          <label className="grid gap-1">
            <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Blockers</span>
            <Textarea value={blockers} onChange={(event) => setBlockers(event.target.value)} className="min-h-14 text-xs" placeholder="What is in the way, if anything." />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1">
              <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Company</span>
              <Select value={company} onValueChange={setCompany}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Holdco</SelectItem>
                  {companies.map((row) => (
                    <SelectItem key={row.id} value={row.id}>
                      {row.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1">
              <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Receiving seat</span>
              <Input value={to === "none" ? "" : to} onChange={(event) => setTo(event.target.value || "none")} className="h-8 text-xs" placeholder="Actor id, e.g. hm_imani" />
            </label>
          </div>
          {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
          <div className="flex justify-end">
            <Button size="sm" onClick={() => void create()} disabled={saving}>
              {saving ? "Raising…" : "Raise handoff"}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Decisions                                                          */
/* ------------------------------------------------------------------ */

function DecisionQueue({
  decisions,
  busy,
  canSignOff,
  onDecide,
  onCreated,
  companies,
}: {
  decisions: Decision[]
  busy: boolean
  canSignOff: boolean
  onDecide: (row: Decision, outcome: "approved" | "rejected" | "deferred") => void
  onCreated: () => void
  companies: { id: string; name: string }[]
}) {
  const [title, setTitle] = useState("")
  const [detail, setDetail] = useState("")
  const [company, setCompany] = useState("none")
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const pending = decisions.filter((row) => row.status === "pending")
  const settled = decisions.filter((row) => row.status !== "pending")

  const create = async () => {
    if (!title.trim()) {
      setError("Give the decision a title.")
      return
    }
    setSaving(true)
    setError(null)
    try {
      await api("/api/agent/decisions", {
        method: "POST",
        body: JSON.stringify({ title, detail, companyId: company === "none" ? null : company }),
      })
      setTitle("")
      setDetail("")
      onCreated()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-2 xl:grid-cols-[1.3fr_1fr]">
      <Panel
        title="Decision escalation queue"
        sub={canSignOff ? "Approve, reject or defer. Every outcome is written back with who decided." : "Sign-off is the owner's; a member can raise a decision but not clear one."}
        bodyClassName="p-0"
      >
        {pending.length === 0 ? <Empty>The queue is clear.</Empty> : null}
        {pending.map((row) => (
          <div key={row.id} className="border-b border-border/60 px-2.5 py-2 last:border-0">
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block text-xs">{row.title}</span>
                <span className="block font-mono text-[9.5px] text-muted-foreground">
                  {row.companyId ? companyName(row.companyId) : "holdco"} · raised by {row.raisedByName} · {relativeTime(row.createdAt)}
                </span>
              </span>
              {canSignOff ? (
                <span className="flex shrink-0 gap-1">
                  <Button size="xs" disabled={busy} onClick={() => onDecide(row, "approved")}>
                    Approve
                  </Button>
                  <Button size="xs" variant="outline" disabled={busy} onClick={() => onDecide(row, "deferred")}>
                    Defer
                  </Button>
                  <Button size="xs" variant="ghost" className="text-down" disabled={busy} onClick={() => onDecide(row, "rejected")}>
                    Reject
                  </Button>
                </span>
              ) : (
                <Tag tone="warn">awaiting owner</Tag>
              )}
            </div>
            {row.detail ? <p className="mt-0.5 text-[10.5px] text-muted-foreground">{row.detail}</p> : null}
          </div>
        ))}
        {settled.length ? (
          <div className="border-t border-border px-2.5 py-1.5">
            <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Settled</div>
            {settled.slice(0, 6).map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-2 py-0.5 text-[10.5px]">
                <span className="truncate text-muted-foreground">{row.title}</span>
                <Tag tone={row.status === "approved" ? "up" : row.status === "rejected" ? "down" : "neutral"}>{row.status}</Tag>
              </div>
            ))}
          </div>
        ) : null}
      </Panel>
      <Panel title="Raise a decision" sub="An agent or an operator escalates; the owner signs off.">
        <div className="grid gap-2">
          <label className="grid gap-1">
            <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Decision</span>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} className="h-8 text-xs" placeholder="Approve the paid mix budget shift." />
          </label>
          <label className="grid gap-1">
            <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Detail</span>
            <Textarea value={detail} onChange={(event) => setDetail(event.target.value)} className="min-h-16 text-xs" placeholder="What the owner is being asked to decide, and why." />
          </label>
          <label className="grid gap-1">
            <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Company</span>
            <Select value={company} onValueChange={setCompany}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Holdco</SelectItem>
                {companies.map((row) => (
                  <SelectItem key={row.id} value={row.id}>
                    {row.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
          <div className="flex justify-end">
            <Button size="sm" onClick={() => void create()} disabled={saving}>
              {saving ? "Raising…" : "Raise decision"}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The wire                                                           */
/* ------------------------------------------------------------------ */

function WirePanel({
  events,
  subscriptions,
  onChanged,
  companies,
  holdcoWide,
}: {
  events: BrainEvent[]
  subscriptions: Subscription[]
  onChanged: () => void
  companies: { id: string; name: string }[]
  holdcoWide: boolean
}) {
  const [label, setLabel] = useState("")
  const [url, setUrl] = useState("")
  const [company, setCompany] = useState("none")
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const create = async () => {
    setSaving(true)
    setError(null)
    try {
      await api("/api/agent/events", {
        method: "POST",
        body: JSON.stringify({ action: "subscribe", label, url, companyId: company === "none" ? null : company }),
      })
      setLabel("")
      setUrl("")
      onChanged()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const toggle = async (row: Subscription) => {
    setError(null)
    try {
      await api("/api/agent/events", { method: "POST", body: JSON.stringify({ action: "toggle", id: row.id, active: !row.active }) })
      onChanged()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  return (
    <div className="grid gap-2 xl:grid-cols-[1.3fr_1fr]">
      <Panel title="Event feed" sub="The live wire, newest first. Every event is narrowed to your companies before it is read." bodyClassName="p-0">
        <div className="max-h-[26rem] overflow-y-auto">
          {events.length === 0 ? <Empty>Nothing on the wire yet.</Empty> : null}
          {events.map((event) => (
            <div key={event.id} className="flex items-start justify-between gap-2 border-b border-border/60 px-2.5 py-1.5 text-xs last:border-0">
              <span className="min-w-0">
                <span className="flex items-center gap-1.5">
                  <Tag tone={event.kind.includes("decision") ? "warn" : event.kind.includes("handoff") ? "info" : "neutral"}>{event.kind.replace(/\./g, " ")}</Tag>
                  <span className="truncate">{event.message}</span>
                </span>
                <span className="mt-0.5 block font-mono text-[9px] text-muted-foreground">
                  {event.companyId ? companyCode(event.companyId) : "HOLD"} · {relativeTime(event.createdAt)}
                </span>
              </span>
            </div>
          ))}
        </div>
      </Panel>
      <div className="grid gap-2">
        <Panel title="Webhook subscriptions" sub="Stored configuration, not delivery. This book has no outbound network, so a subscription is a durable record a receiver could be pointed at." bodyClassName="p-0">
          {subscriptions.length === 0 ? <Empty>No subscriptions yet.</Empty> : null}
          {subscriptions.map((row) => (
            <div key={row.id} className="flex items-start justify-between gap-2 border-b border-border/60 px-2.5 py-1.5 text-xs last:border-0">
              <span className="min-w-0">
                <span className="block truncate">{row.label}</span>
                <span className="block truncate font-mono text-[9px] text-muted-foreground">{row.url}</span>
                <span className="block font-mono text-[9px] text-muted-foreground">
                  {row.companyId ? companyName(row.companyId) : "holdco"} · {row.kinds.length ? row.kinds.join(", ") : "all events"}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <Tag tone={row.active ? "up" : "neutral"}>{row.active ? "active" : "paused"}</Tag>
                <Button size="xs" variant="ghost" onClick={() => void toggle(row)}>
                  {row.active ? "Pause" : "Resume"}
                </Button>
              </span>
            </div>
          ))}
        </Panel>
        <Panel title="Add a subscription" sub={holdcoWide ? "An https endpoint, and the event kinds it wants." : "A subscription for your own company."}>
          <div className="grid gap-2">
            <label className="grid gap-1">
              <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Label</span>
              <Input value={label} onChange={(event) => setLabel(event.target.value)} className="h-8 text-xs" placeholder="Ops floor receiver" />
            </label>
            <label className="grid gap-1">
              <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Endpoint</span>
              <Input value={url} onChange={(event) => setUrl(event.target.value)} className="h-8 font-mono text-[11px]" placeholder="https://hooks.example.com/holdco/ops" />
            </label>
            <label className="grid gap-1">
              <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Company</span>
              <Select value={company} onValueChange={setCompany}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Holdco</SelectItem>
                  {companies.map((row) => (
                    <SelectItem key={row.id} value={row.id}>
                      {row.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
            <div className="flex justify-end">
              <Button size="sm" onClick={() => void create()} disabled={saving}>
                {saving ? "Adding…" : "Add subscription"}
              </Button>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  )
}
