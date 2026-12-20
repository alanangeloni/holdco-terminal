"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { cn } from "cn"
import { ConvictionMeter, DataRow, OpsLink, OpsPanel, Readout, ReadoutStrip, SectionRule, SettlingNumber, StatusPip, Track } from "@/components/warroom/kit"
import { HEALTH_LABEL, RECOMMENDATION_LABEL } from "@/lib/capital"
import { allocationOptions } from "@/lib/alloc"
import { compactMoney, money, pct, todayISO } from "@/lib/format"
import { deploymentStatus, rankedUnits, riskBoard, tickerFor, unitsFor, type TickerItem, type Unit } from "@/lib/warroom"
import { alertHref } from "@/lib/scope"
import type { Book } from "@/lib/types"
import type { Actor, Task } from "@/lib/ops/types"
import { relativeTime } from "@/components/ops/ui"

/**
 * The pieces the Command desk is built from. Every figure comes from the book or
 * the command-center API — there is no sample data in here.
 */

/**
 * The live feed ribbon. Two copies of the same list scroll as one tape; the strip
 * holds still when the pointer is on it, and it stops entirely under
 * prefers-reduced-motion. It is only rendered on the Command desk, so the terminal
 * never runs two animated tapes at once.
 */
export function Ticker({ items, label = "FEED" }: { items: TickerItem[]; label?: string }) {
  if (!items.length) return null
  const tape = [...items, ...items]
  return (
    <div className="wr-ticker flex min-w-0 items-center gap-2 overflow-hidden border-b border-border/80 bg-background/40">
      <span className="flex shrink-0 items-center gap-1.5 border-r border-border/80 px-2 py-1">
        <StatusPip tone="up" live label="Feed live" />
        <span className="font-mono text-[9px] tracking-[0.2em] text-amber">{label}</span>
      </span>
      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="wr-ticker-track font-mono text-[11px]">
          {tape.map((item, index) => (
            <span key={`${item.label}-${index}`} className="flex items-center gap-2 whitespace-nowrap px-3">
              <span className="text-[9px] tracking-[0.14em] text-muted-foreground">{item.label}</span>
              <span className={item.tone === "up" ? "text-up" : item.tone === "down" ? "text-down" : "text-foreground/90"}>{item.text}</span>
              <span className="text-border">|</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

/** One company as a card on the portfolio grid. */
export function UnitCard({ unit, currency, href }: { unit: Unit; currency: string; href: string }) {
  const ownership = unit.company.ownershipPct
  return (
    <Link
      href={href}
      className={cn(
        "group relative block border border-border/80 bg-card/70 p-2 transition-colors hover:border-amber/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber",
        unit.highAlerts ? "border-down/40" : unit.flagship ? "border-amber/40" : "",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <StatusPip tone={unit.highAlerts ? "down" : unit.flagship ? "warn" : "up"} live={unit.flagship} label={unit.highAlerts ? "Under alert" : "Nominal"} />
            <span className="truncate text-[12px] font-medium">{unit.company.name}</span>
          </div>
          <div className="mt-0.5 font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
            {HEALTH_LABEL[unit.company.health]} · {ownership}% owned
          </div>
        </div>
        {unit.flagship ? <span className="shrink-0 border border-amber/50 px-1 font-mono text-[8.5px] tracking-[0.16em] text-amber">FLAGSHIP</span> : null}
      </div>

      <dl className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono text-[10px]">
        <div>
          <dt className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Rev</dt>
          <dd className="tabular-nums">
            <SettlingNumber value={unit.revenue === null ? "—" : compactMoney(unit.revenue, currency)}>
              {unit.revenue === null ? "—" : compactMoney(unit.revenue, currency)}
            </SettlingNumber>
          </dd>
        </div>
        <div>
          <dt className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Cash</dt>
          <dd className="tabular-nums">{unit.cash === null ? "—" : compactMoney(unit.cash, currency)}</dd>
        </div>
        <div>
          <dt className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">M/M</dt>
          <dd className={unit.momentum === null ? "text-muted-foreground" : unit.momentum >= 0 ? "text-up" : "text-down"}>
            {unit.momentum === null ? "—" : `${unit.momentum >= 0 ? "+" : ""}${(unit.momentum * 100).toFixed(1)}%`}
          </dd>
        </div>
      </dl>

      <div className="mt-1.5 grid gap-1">
        <div className="flex items-center justify-between font-mono text-[8.5px] tracking-[0.12em] text-muted-foreground uppercase">
          <span>Ownership</span>
          <span>{ownership}%</span>
        </div>
        <Track value={ownership} tone={ownership >= 100 ? "up" : "warn"} label={`${ownership}% ownership`} />
        <div className="flex items-center justify-between font-mono text-[8.5px] tracking-[0.12em] text-muted-foreground uppercase">
          <span>Alert load</span>
          <span>{unit.alerts.length ? `${unit.highAlerts} high / ${unit.alerts.length}` : "clear"}</span>
        </div>
        <Track
          value={100 - unit.readiness}
          tone={unit.highAlerts ? "down" : "up"}
          label={unit.alerts.length ? `${unit.highAlerts} of ${unit.alerts.length} alerts are elevated` : "No alerts this close"}
        />
      </div>

      {unit.openAsks ? (
        <div className="mt-1.5 flex items-center justify-between border-t border-border/60 pt-1 font-mono text-[9px]">
          <span className="text-muted-foreground">{unit.openAsks} open ask{unit.openAsks === 1 ? "" : "s"}</span>
          <span className="text-amber">{unit.openAskCash ? compactMoney(unit.openAskCash, currency) : "attention"}</span>
        </div>
      ) : null}
    </Link>
  )
}

export function PortfolioGrid({ book, currency, holdcoWide }: { book: Book; currency: string; holdcoWide: boolean }) {
  const units = useMemo(() => rankedUnits(unitsFor(book, undefined, { includeCapital: holdcoWide })), [book, holdcoWide])
  return (
    <OpsPanel
      code="GRID"
      title="Portfolio grid"
      sub={`${units.length} compan${units.length === 1 ? "y" : "ies"} · health, cash, momentum, ownership · ranked by live alerts`}
      action={
        <OpsLink href={holdcoWide ? "/holdings" : "/scorecard"}>
          {holdcoWide ? "Holdings" : "Scorecard"}
        </OpsLink>
      }
      power
    >
      <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {units.map((unit) => (
          <UnitCard key={unit.company.id} unit={unit} currency={currency} href={`/companies/${unit.company.id}`} />
        ))}
      </div>
    </OpsPanel>
  )
}

export function Deployment({ book, currency, holdcoWide }: { book: Book; currency: string; holdcoWide: boolean }) {
  const status = useMemo(() => deploymentStatus(book), [book])
  const options = useMemo(() => allocationOptions(book), [book])
  const leader = options[0]
  const pressure = status.pressure === null ? null : Math.min(100, status.pressure * 100)
  return (
    <OpsPanel
      code="CAP"
      title="Capital deployment"
      sub={`decision dated ${status.callDate || "—"}`}
      tone={status.pressure !== null && status.pressure > 1 ? "critical" : "neutral"}
      action={<OpsLink href={holdcoWide ? "/capital" : `/companies/${book.capital.priorityCompanyId ?? ""}`} tone="amber">Allocation</OpsLink>}
      power
    >
      <ReadoutStrip className="border-0 border-b border-border/70">
        <Readout label="Dry powder" code="DRY" value={money(status.deployable, currency)} sub="available to deploy" />
        <Readout label="Requested" code="ASK" value={money(status.requested, currency)} sub={`${status.cashAsks} cash asks`} />
        <Readout
          label="Pressure"
          code="PRS"
          value={status.pressure === null ? "—" : pct(status.pressure)}
          sub={status.pressure === null ? "no dry powder" : status.pressure > 1 ? "asks exceed the powder" : "within the powder"}
          tone={status.pressure !== null && status.pressure > 1 ? "down" : "neutral"}
          glow
        />
      </ReadoutStrip>
      <div className="mt-2 grid gap-1">
        <SectionRule right={<span className="font-mono text-[9px] text-muted-foreground">{status.openAsks} open</span>}>Requests in order</SectionRule>
        {leader ? (
          <div className="border border-border/70 bg-background/40 p-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate text-[11px]">{leader.ask.title}</span>
              <span className="shrink-0 font-mono text-[10px] text-amber">
                {leader.ask.kind === "cash" ? money(leader.ask.cashAmount ?? 0, currency) : "attention"}
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[9px] text-muted-foreground">
              {leader.company?.name ?? "Holdco"} · {RECOMMENDATION_LABEL[leader.ask.recommendation]}
            </div>
            <div className="mt-1">
              <ConvictionMeter value={leader.conviction} label="Highest-Conviction Allocation" />
            </div>
          </div>
        ) : (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">No open request. Deployable capital is uncommitted.</p>
        )}
        <DataRow label="#1 priority" value={status.priorityName ?? "None set"} tone="warn" />
        <p className="mt-1 border-l border-amber/40 pl-2 text-[11px] text-muted-foreground">{status.callNote || "No allocation decision recorded."}</p>
        {pressure !== null ? <Track value={pressure} tone={pressure > 100 ? "down" : "warn"} label="Requested against dry powder" /> : null}
      </div>
    </OpsPanel>
  )
}

export function RiskBoard({ book, holdcoWide }: { book: Book; holdcoWide: boolean }) {
  const risks = useMemo(() => riskBoard(book, todayISO()), [book])
  const high = risks.filter((risk) => risk.severity === "high")
  return (
    <OpsPanel
      code="ALR"
      title={`Risk & alerts · ${risks.length}`}
      sub={`${high.length} elevated · read the close, not the noise`}
      tone={high.length ? "critical" : "neutral"}
      action={<OpsLink href="/alerts">All alerts</OpsLink>}
      power
    >
      {risks.length === 0 ? <p className="px-1 py-4 text-[11px] text-muted-foreground">No alerts on this close.</p> : null}
      <div className="flex flex-col">
        {risks.slice(0, 6).map((threat) => (
          <Link
            key={threat.id}
            href={alertHref(threat.href, threat.companyId, holdcoWide)}
            className={cn(
              "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 border-b border-border/60 py-1.5 text-[11px] last:border-b-0 hover:bg-muted/40",
              threat.severity === "high" ? "" : "opacity-90",
            )}
          >
            <span className={cn("mt-0.5 border px-1 font-mono text-[8.5px] tracking-[0.14em] uppercase", threat.severity === "high" ? "border-down/60 text-down" : "border-amber/50 text-amber")}>
              {threat.severity === "high" ? "high" : "watch"}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">{threat.companyName}</span>
              <span className="block truncate">{threat.title}</span>
            </span>
          </Link>
        ))}
      </div>
    </OpsPanel>
  )
}

interface OpsState {
  tasks: Task[]
  actors: Actor[]
}

/**
 * The unit-status board: agents and people as operators with a current item and a
 * state. It reads the same server routes the operations board does, so a scoped
 * session gets its own slice and never the wider roster.
 */
export function AgentOps({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<OpsState | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetch("/api/ops/tasks", { cache: "no-store" }),
      fetch("/api/ops/actors", { cache: "no-store" }),
    ])
      .then(async ([taskResponse, actorResponse]) => {
        if (!taskResponse.ok || !actorResponse.ok) return
        const taskBody = (await taskResponse.json()) as { tasks: Task[] }
        const actorBody = (await actorResponse.json()) as { actors: Actor[] }
        if (cancelled) return
        setState({ tasks: taskBody.tasks ?? [], actors: actorBody.actors ?? [] })
      })
      .catch(() => {
        // The rest of the desk keeps working when the operations board is down.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const operators = state?.actors ?? []
  const agents = operators.filter((actor) => actor.kind === "agent")
  const humans = operators.filter((actor) => actor.kind === "human")
  const currentWork = (actor: Actor) => {
    const mine = (state?.tasks ?? []).filter((task) => task.assigneeActorId === actor.id && task.status !== "done")
    const doing = mine.find((task) => task.status === "doing") ?? mine.find((task) => task.status === "blocked") ?? mine[0]
    return doing ?? null
  }

  return (
    <OpsPanel
      code="OPS"
      title="Agent operations"
      sub={state ? `${agents.length} agents · ${humans.length} people on the roster` : "reading the roster"}
      action={<OpsLink href="/operations/who">Team board</OpsLink>}
      power
    >
      {!state ? <p className="px-1 py-4 font-mono text-[10px] text-muted-foreground">Reading the roster and the board…</p> : null}
      {state && agents.length === 0 ? <p className="px-1 py-4 text-[11px] text-muted-foreground">No agents on the roster.</p> : null}
      <div className={cn("grid gap-1", compact ? "" : "sm:grid-cols-2")}>
        {(compact ? agents : [...agents, ...humans]).slice(0, compact ? 6 : 12).map((actor) => {
          const task = currentWork(actor)
          const tone = actor.status === "blocked" ? "down" : actor.status === "active" ? "up" : actor.status === "idle" ? "warn" : "idle"
          return (
            <Link
              key={actor.id}
              href={`/operations/team/${actor.id}`}
              className="flex items-start gap-2 border border-border/60 bg-background/30 p-1.5 hover:border-amber/50"
            >
              <StatusPip tone={tone} live={actor.status === "active"} label={actor.status} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-medium">{actor.name}</span>
                <span className="block truncate font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                  {actor.kind} · {actor.status} · {relativeTime(actor.lastCheckinAt)}
                </span>
                <span className="mt-0.5 block truncate text-[10.5px] text-foreground/80">
                  {task ? task.title : "No task assigned"}
                </span>
              </span>
              {task?.status === "blocked" ? <span className="shrink-0 font-mono text-[8.5px] tracking-[0.14em] text-down">BLOCKED</span> : null}
            </Link>
          )
        })}
      </div>
      {state && compact ? (
        <div className="mt-1.5 flex items-center justify-between border-t border-border/60 pt-1 font-mono text-[9px] text-muted-foreground">
          <span>{humans.length} people also on the roster</span>
          <Link href="/operations/who" className="text-amber hover:underline">
            Open the full board
          </Link>
        </div>
      ) : null}
    </OpsPanel>
  )
}

export function useDeskTicker(book: Book, currency: string, holdcoWide: boolean) {
  return useMemo(
    () => tickerFor(book, unitsFor(book, undefined, { includeCapital: holdcoWide }), currency, holdcoWide),
    [book, currency, holdcoWide],
  )
}

