"use client"

import { useState } from "react"
import Link from "next/link"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FilterChip, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { ActorBadge, ActorStatusTag, PlatformTag, isStale, relativeTime } from "@/components/ops/ui"
import { api, useOpsRoster, useOpsTasks, useOpsTokens } from "@/lib/ops/client"
import { OPS_COMPANIES, companyName } from "@/lib/ops/companies"
import type { Actor, AccessRole, ActorKind, ActorStatus, AgentPlatform, AgentTokenSummary, Task } from "@/lib/ops/types"
import { ACCESS_ROLES, ACTOR_STATUSES, ACTOR_STATUS_LABELS, AGENT_PLATFORMS, PLATFORM_LABEL } from "@/lib/ops/labels"

type KindFilter = "all" | ActorKind

const EMPTY_ACTORS: Actor[] = []
const EMPTY_TASKS: Task[] = []

export function TeamPage() {
  const roster = useOpsRoster()
  const tasks = useOpsTasks()
  const tokens = useOpsTokens()
  const [kind, setKind] = useState<KindFilter>("all")
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<Actor | null>(null)
  const [creating, setCreating] = useState(false)
  const [tokenFor, setTokenFor] = useState<Actor | null>(null)
  const [issued, setIssued] = useState<{ token: string; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const people = roster.data?.actors ?? EMPTY_ACTORS
  const work = tasks.data?.tasks ?? EMPTY_TASKS
  const canManage = roster.data?.canSeeHoldco ?? false

  const rows = people
    .filter((actor) => (kind === "all" ? true : actor.kind === kind))
    .filter((actor) => (showArchived ? true : !actor.archivedAt))

  const refresh = () => {
    roster.refresh()
    tasks.refresh()
    tokens.refresh()
  }

  const archive = async (actor: Actor, restore = false) => {
    setError(null)
    try {
      await api("/api/ops/actors", {
        method: "PATCH",
        body: JSON.stringify({ id: actor.id, action: restore ? "restore" : "archive" }),
      })
      refresh()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  const mint = async (actor: Actor, label: string) => {
    setError(null)
    try {
      const result = await api<{ token: string }>("/api/ops/tokens", { method: "POST", body: JSON.stringify({ actorId: actor.id, label }) })
      setIssued({ token: result.token, name: actor.name })
      setTokenFor(null)
      tokens.refresh()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  const revoke = async (token: AgentTokenSummary) => {
    setError(null)
    try {
      await api("/api/ops/tokens", { method: "DELETE", body: JSON.stringify({ id: token.id }) })
      tokens.refresh()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  const counts = {
    humans: people.filter((actor) => actor.kind === "human" && !actor.archivedAt).length,
    agents: people.filter((actor) => actor.kind === "agent" && !actor.archivedAt).length,
    blocked: people.filter((actor) => actor.status === "blocked").length,
    stale: people.filter((actor) => !actor.archivedAt && isStale(actor)).length,
  }

  return (
    <div>
      <PageHead
        kicker="People & Agents"
        title="People & Agents"
        job="The roster: one identity record for every person and agent, with the companies each one may see."
        lede="This is the canonical record — name, title, platform, access role, companies, status, check-ins, tasks and tokens — and the one the walls and the agent API resolve against. Cost and allocation live on People economics and appear on each profile."
        actions={
          canManage ? (
            <Button size="sm" onClick={() => setCreating(true)}>
              Add person or agent
            </Button>
          ) : null
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="People" value={String(counts.humans)} sub="humans on the roster" />
          <Stat label="Agents" value={String(counts.agents)} sub="tokens can be issued" />
          <Stat label="Blocked" value={String(counts.blocked)} sub="status blocked" />
          <Stat label="Stale" value={String(counts.stale)} sub="48h without a check-in" />
          <Stat label="Open tasks" value={String(work.length)} sub="across the portfolio" />
          <Stat label="Tokens" value={String(tokens.data?.tokens.filter((token) => !token.revokedAt).length ?? 0)} sub="active" />
        </StatStrip>

        <div className="flex flex-wrap items-center gap-1">
          <FilterChip on={kind === "all"} onClick={() => setKind("all")} label="Everyone" />
          <FilterChip on={kind === "human"} onClick={() => setKind("human")} label="People" />
          <FilterChip on={kind === "agent"} onClick={() => setKind("agent")} label="Agents" />
          <button
            type="button"
            onClick={() => setShowArchived((value) => !value)}
            className={cn(
              "ml-2 border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
              showArchived ? "text-amber" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {showArchived ? "Hiding nothing" : "Show archived"}
          </button>
          {error ? <span className="font-mono text-[10px] text-down">{error}</span> : null}
        </div>

        <Panel title="Roster and members" sub={`${rows.length} on the roster. Select a row for the profile, or use edit to change the companies and the role.`} bodyClassName="p-0">
          <TermTable
            rows={rows}
            getKey={(row) => row.id}
            empty="Nobody on the roster yet."
            columns={[
              {
                key: "name",
                header: "Name",
                render: (row) => (
                  <div className="flex items-center gap-2">
                    <ActorBadge actor={row} size="sm" />
                    <div className="min-w-0">
                      <Link href={`/operations/team/${row.id}`} className="block truncate hover:text-amber">
                        {row.name}
                      </Link>
                      <div className="truncate font-mono text-[9.5px] text-muted-foreground">{row.jobTitle || "no title"}</div>
                    </div>
                    {row.archivedAt ? <Tag tone="neutral">archived</Tag> : null}
                  </div>
                ),
              },
              { key: "kind", header: "Type", render: (row) => <Tag tone={row.kind === "agent" ? "info" : "warn"}>{row.kind}</Tag> },
              {
                key: "platform",
                header: "Platform",
                render: (row) => (row.kind === "agent" ? <PlatformTag platform={row.platform} /> : <span className="text-muted-foreground">—</span>),
              },
              {
                key: "role",
                header: "Access",
                render: (row) => (
                  <Tag tone={row.accessRole === "owner" ? "accent" : row.accessRole === "admin" ? "warn" : "neutral"}>{row.accessRole}</Tag>
                ),
              },
              {
                key: "companies",
                header: "Companies",
                render: (row) =>
                  row.accessRole === "owner" || row.accessRole === "admin" ? (
                    <Tag tone="accent">All companies</Tag>
                  ) : row.companyIds.length === 0 ? (
                    <Tag tone="down">No company yet</Tag>
                  ) : (
                    <span className="flex flex-wrap gap-1">
                      {row.companyIds.map((id) => (
                        <Tag key={id} tone="neutral" title={companyName(id)}>
                          {companyName(id)}
                        </Tag>
                      ))}
                    </span>
                  ),
              },
              { key: "reports", header: "Reports to", render: (row) => <span className="text-muted-foreground">{people.find((actor) => actor.id === row.reportsToId)?.name ?? "—"}</span> },
              {
                key: "status",
                header: "Status",
                render: (row) => (
                  <span className="flex items-center gap-1.5">
                    <ActorStatusTag status={row.status} />
                    {isStale(row) && !row.archivedAt ? <Tag tone="warn">stale</Tag> : null}
                  </span>
                ),
              },
              { key: "checkin", header: "Checked in", align: "right", render: (row) => relativeTime(row.lastCheckinAt) },
              {
                key: "actions",
                header: "",
                align: "right",
                render: (row) =>
                  canManage ? (
                    <span className="flex justify-end gap-1">
                      <Button size="xs" variant="ghost" onClick={() => setEditing(row)}>
                        Edit
                      </Button>
                      {row.kind === "agent" ? (
                        <Button size="xs" variant="ghost" onClick={() => setTokenFor(row)}>
                          Token
                        </Button>
                      ) : null}
                      <Button
                        size="xs"
                        variant="ghost"
                        className={row.archivedAt ? "" : "text-down"}
                        onClick={() => void archive(row, Boolean(row.archivedAt))}
                      >
                        {row.archivedAt ? "Restore" : "Archive"}
                      </Button>
                    </span>
                  ) : (
                    <Link href={`/operations/team/${row.id}`} className="font-mono text-[10px] uppercase hover:text-amber">
                      Open
                    </Link>
                  ),
              },
            ]}
          />
        </Panel>

        <div className="grid gap-2 lg:grid-cols-2">
          <Panel title="Company teams" sub="Who is on each company, by access role." bodyClassName="p-0">
            <TermTable
              rows={OPS_COMPANIES.map((company) => ({
                company,
                members: people.filter((actor) => !actor.archivedAt && (actor.accessRole === "member" ? actor.companyIds.includes(company.id) : false)),
                admins: people.filter((actor) => !actor.archivedAt && actor.accessRole !== "member" && actor.kind === "human"),
              }))}
              getKey={(row) => row.company.id}
              empty="No companies."
              columns={[
                { key: "company", header: "Company", render: (row) => <Link href={`/companies/${row.company.id}`} className="hover:text-amber">{row.company.name}</Link> },
                {
                  key: "team",
                  header: "Team",
                  render: (row) => (
                    <span className="flex flex-wrap items-center gap-1">
                      {row.members.length === 0 ? <span className="text-muted-foreground">No member yet</span> : null}
                      {row.members.map((member) => (
                        <Tag key={member.id} tone={member.kind === "agent" ? "info" : "warn"} title={member.jobTitle}>
                          {member.name}
                        </Tag>
                      ))}
                    </span>
                  ),
                },
                { key: "admins", header: "Holdco oversight", align: "right", render: (row) => <span className="font-mono text-[10px] text-muted-foreground">{row.admins.length}</span> },
              ]}
            />
          </Panel>
          <Panel title="Agent tokens" sub="Only the hash is stored. A token is shown once, when it is issued." bodyClassName="p-0">
            <TermTable
              rows={tokens.data?.tokens ?? []}
              getKey={(row) => row.id}
              empty="No tokens issued yet. Open an agent on the roster and choose Token."
              dense
              columns={[
                { key: "agent", header: "Agent", render: (row) => people.find((actor) => actor.id === row.actorId)?.name ?? row.actorId },
                { key: "label", header: "Label", render: (row) => <span className="text-muted-foreground">{row.label}</span> },
                { key: "prefix", header: "Prefix", render: (row) => <code className="font-mono text-[10px]">{row.prefix}…</code> },
                { key: "used", header: "Last used", align: "right", render: (row) => relativeTime(row.lastUsedAt) },
                {
                  key: "state",
                  header: "State",
                  align: "right",
                  render: (row) =>
                    row.revokedAt ? (
                      <Tag tone="down">revoked</Tag>
                    ) : canManage ? (
                      <Button size="xs" variant="ghost" className="text-down" onClick={() => void revoke(row)}>
                        Revoke
                      </Button>
                    ) : (
                      <Tag tone="up">active</Tag>
                    ),
                },
              ]}
            />
          </Panel>
        </div>
        <p className="font-mono text-[10px] text-muted-foreground">
          The agent API is documented in <code>docs/AGENT_API.md</code>. Tokens are sent as <code>Authorization: Bearer hct_…</code> and never as a query parameter.
        </p>
      </div>

      {creating || editing ? (
        <ActorDialog
          actor={editing}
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
      {tokenFor ? <TokenDialog actor={tokenFor} onClose={() => setTokenFor(null)} onIssue={(label) => void mint(tokenFor, label)} /> : null}
      {issued ? (
        <Dialog open onOpenChange={() => setIssued(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="font-mono text-xs tracking-[0.16em] text-amber uppercase">Token for {issued.name}</DialogTitle>
            </DialogHeader>
            <div className="grid gap-2 text-xs">
              <p className="text-down">Copy this now. It is stored hashed and will not be shown again.</p>
              <code className="block break-all border border-border bg-background p-2 font-mono text-[11px]">{issued.token}</code>
              <div className="flex justify-end">
                <Button size="sm" onClick={() => setIssued(null)}>
                  Done
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}

function ActorDialog({ actor, people, onClose, onSaved }: { actor: Actor | null; people: Actor[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(actor?.name ?? "")
  const [kind, setKind] = useState<ActorKind>(actor?.kind ?? "human")
  const [jobTitle, setJobTitle] = useState(actor?.jobTitle ?? "")
  const [platform, setPlatform] = useState<AgentPlatform>(actor?.platform ?? "grok-bot")
  const [platformNote, setPlatformNote] = useState(actor?.platformNote ?? "")
  const [accessRole, setAccessRole] = useState<AccessRole>(actor?.accessRole ?? "member")
  const [status, setStatus] = useState<ActorStatus>(actor?.status ?? "active")
  const [reportsToId, setReportsToId] = useState(actor?.reportsToId ?? "none")
  const [email, setEmail] = useState(actor?.email ?? "")
  const [notes, setNotes] = useState(actor?.notes ?? "")
  const [companyIds, setCompanyIds] = useState<string[]>(actor?.companyIds ?? [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const toggleCompany = (id: string) =>
    setCompanyIds((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]))

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await api("/api/ops/actors", {
        method: actor ? "PATCH" : "POST",
        body: JSON.stringify({
          id: actor?.id,
          name,
          kind,
          jobTitle,
          platform: kind === "agent" ? platform : null,
          platformNote,
          accessRole,
          status,
          reportsToId: reportsToId === "none" ? null : reportsToId,
          email,
          notes,
          companyIds,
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
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-mono text-xs tracking-[0.16em] text-amber uppercase">{actor ? "Edit" : "Add"} person or agent</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Name</span>
              <Input value={name} onChange={(event) => setName(event.target.value)} className="h-8 text-xs" required />
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Type</span>
              <Select value={kind} onValueChange={(value) => setKind(value as ActorKind)}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="human">Human</SelectItem>
                  <SelectItem value="agent">Agent</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Role or title</span>
              <Input value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} className="h-8 text-xs" />
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Access role</span>
              <Select value={accessRole} onValueChange={(value) => setAccessRole(value as AccessRole)}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACCESS_ROLES.map((role) => (
                    <SelectItem key={role} value={role}>
                      {role === "owner" ? "Holdco owner" : role === "admin" ? "Holdco admin" : "Company member"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {kind === "agent" ? (
              <>
                <label className="grid gap-1">
                  <span className="text-[10px] tracking-wider text-amber uppercase">Platform</span>
                  <Select value={platform} onValueChange={(value) => setPlatform(value as AgentPlatform)}>
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {AGENT_PLATFORMS.map((entry) => (
                        <SelectItem key={entry} value={entry}>
                          {PLATFORM_LABEL[entry]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="grid gap-1">
                  <span className="text-[10px] tracking-wider text-amber uppercase">Status</span>
                  <Select value={status} onValueChange={(value) => setStatus(value as ActorStatus)}>
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ACTOR_STATUSES.map((entry) => (
                        <SelectItem key={entry} value={entry}>
                          {ACTOR_STATUS_LABELS[entry]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
              </>
            ) : (
              <label className="grid gap-1">
                <span className="text-[10px] tracking-wider text-amber uppercase">Status</span>
                <Select value={status} onValueChange={(value) => setStatus(value as ActorStatus)}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTOR_STATUSES.map((entry) => (
                      <SelectItem key={entry} value={entry}>
                        {ACTOR_STATUS_LABELS[entry]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            )}
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Reports to / owner</span>
              <Select value={reportsToId ?? "none"} onValueChange={setReportsToId}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nobody</SelectItem>
                  {people
                    .filter((person) => person.id !== actor?.id)
                    .map((person) => (
                      <SelectItem key={person.id} value={person.id}>
                        {person.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">Email</span>
              <Input value={email} onChange={(event) => setEmail(event.target.value)} className="h-8 text-xs" type="email" />
            </label>
          </div>
          {kind === "agent" ? (
            <label className="grid gap-1">
              <span className="text-[10px] tracking-wider text-amber uppercase">What it does</span>
              <Input value={platformNote} onChange={(event) => setPlatformNote(event.target.value)} className="h-8 text-xs" />
            </label>
          ) : null}
          <div className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Companies</span>
            <div className="flex flex-wrap gap-1">
              {OPS_COMPANIES.map((company) => (
                <button
                  key={company.id}
                  type="button"
                  onClick={() => toggleCompany(company.id)}
                  aria-pressed={companyIds.includes(company.id)}
                  className={cn(
                    "border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
                    companyIds.includes(company.id) ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {company.name}
                </button>
              ))}
            </div>
            <span className="font-mono text-[9.5px] text-muted-foreground">
              Owners and admins see everything; a member sees only the companies selected here.
            </span>
          </div>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Notes</span>
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="min-h-14 text-xs" />
          </label>
          {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TokenDialog({ actor, onClose, onIssue }: { actor: Actor; onClose: () => void; onIssue: (label: string) => void }) {
  const [label, setLabel] = useState(`${actor.name} token`)
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-mono text-xs tracking-[0.16em] text-amber uppercase">Issue a token</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2 text-xs">
          <p className="text-muted-foreground">
            {actor.name} gets its own token. It can read and write only{" "}
            {actor.accessRole === "member" ? `the ${actor.companyIds.length} compan${actor.companyIds.length === 1 ? "y" : "ies"} on its list` : "the whole holding company"}.
          </p>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Label</span>
            <Input value={label} onChange={(event) => setLabel(event.target.value)} className="h-8 text-xs" />
          </label>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => onIssue(label)}>
              Issue token
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
