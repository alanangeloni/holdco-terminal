"use client"

import Link from "next/link"
import { useMemo } from "react"
import { usePalette } from "@/components/charts/charts"
import { Empty, Num, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { compactMoney, money, num, pct } from "@/lib/format"
import { useOpsData } from "@/lib/ops/client"
import type { RatedSeat } from "@/lib/front-office/repo"
import { BADGE_LABEL, FORM_LABEL, TIER_LABEL } from "@/lib/front-office/types"
import { BackToBoard, formTone, tierTone } from "@/components/front-office/kit"

/**
 * Agent cards.
 *
 * Every agent on the roster as a card of its own: the rating, the throughput it puts to
 * work, the reliability of what it ships, and the human seat that owns it. The
 * owning-human link is the point of the view — an agent's credit lands on the seat
 * above it, so this page is where that line is drawn.
 */

interface SquadPayload {
  seats: RatedSeat[]
}

export function AgentCards() {
  const squad = useOpsData<SquadPayload>("/api/ratings/squad", "ratings-agents")
  const palette = usePalette()
  const agents = useMemo(() => (squad.data?.seats ?? []).filter((seat) => seat.subject.kind === "agent"), [squad.data])
  const owners = useMemo(() => (squad.data?.seats ?? []).filter((seat) => seat.subject.kind === "person"), [squad.data])

  const totalPoints = agents.reduce((sum, seat) => sum + seat.rating.points.net, 0)
  const totalRuns = agents.reduce((sum, seat) => sum + seat.subject.monthlyRuns, 0)
  const totalCost = agents.reduce((sum, seat) => sum + (seat.subject.annualCost ?? 0), 0)

  return (
    <div>
      <PageHead
        kicker="Owner only · Agent leverage"
        title="Agent cards"
        job="Every agent as a card of its own, with the human seat that owns the credit above it."
        lede="An agent is scored the same way a person is: the same six readings, the same points rules. Its credit lands on the seat above it, and the card shows that link."
        meta={
          <>
            <span>{agents.length} agents</span>
            <span>·</span>
            <span>{num(totalRuns)} runs a month</span>
            <span>·</span>
            <span>{compactMoney(totalCost)} a year</span>
          </>
        }
        actions={<BackToBoard />}
      />

      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Agents rated" value={String(agents.length)} sub="on the roster" />
          <Stat label="Runs a month" value={<span className="font-mono tabular-nums">{num(totalRuns)}</span>} sub="across the roster" />
          <Stat label="Points banked" value={<span className="font-mono tabular-nums">{num(totalPoints)}</span>} sub="net of clawback and cap" />
          <Stat label="Annual cost" value={<span className="font-mono tabular-nums">{compactMoney(totalCost)}</span>} sub="all agents" />
          <Stat label="Best card" value={<span className="font-mono tabular-nums">{agents.length ? Math.max(...agents.map((seat) => seat.rating.ovr)) : "—"}</span>} sub="highest agent rating" />
          <Stat label="Owners" value={String(new Set(agents.map((seat) => seat.subject.reportsToId)).size)} sub="human seats carrying the credit" />
        </StatStrip>

        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {agents.map((seat, index) => {
            const owner = owners.find((person) => person.subject.id === seat.subject.reportsToId)
            const colour = palette[index % palette.length]
            return (
              <section key={seat.subject.id} className="border border-border bg-card">
                <header className="flex items-start justify-between gap-2 border-b border-border px-2.5 py-1.5">
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium">{seat.subject.name}</div>
                    <div className="truncate font-mono text-[9.5px] text-muted-foreground">{seat.subject.role}</div>
                  </div>
                  <div className="flex flex-col items-end gap-0.5">
                    <span className="font-mono text-2xl leading-none tabular-nums" style={{ color: colour }}>
                      {seat.rating.ovr}
                    </span>
                    <Tag tone={tierTone(seat.rating.tier)}>{TIER_LABEL[seat.rating.tier]}</Tag>
                  </div>
                </header>
                <div className="grid gap-1.5 px-2.5 py-2">
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                    <div className="border border-border/70 px-1.5 py-1">
                      <div className="text-[8.5px] tracking-[0.1em] text-muted-foreground uppercase">Throughput</div>
                      <div className="tabular-nums">{num(seat.subject.monthlyRuns)} / mo</div>
                    </div>
                    <div className="border border-border/70 px-1.5 py-1">
                      <div className="text-[8.5px] tracking-[0.1em] text-muted-foreground uppercase">Reliability</div>
                      <div className="tabular-nums">{pct(seat.rating.onTimeRate, 0)} on time</div>
                    </div>
                    <div className="border border-border/70 px-1.5 py-1">
                      <div className="text-[8.5px] tracking-[0.1em] text-muted-foreground uppercase">Cost efficiency</div>
                      <div className="tabular-nums">{money(seat.subject.annualCost ?? 0)} / yr</div>
                    </div>
                    <div className="border border-border/70 px-1.5 py-1">
                      <div className="text-[8.5px] tracking-[0.1em] text-muted-foreground uppercase">Points</div>
                      <div className="tabular-nums">{num(seat.rating.points.net)}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {seat.rating.badges.map((badge) => (
                      <Tag key={badge} tone={badge === "bottleneck" ? "down" : badge === "underutilized" ? "warn" : "up"}>
                        {BADGE_LABEL[badge]}
                      </Tag>
                    ))}
                    {seat.rating.provisional ? <Tag tone="neutral">Provisional</Tag> : null}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-border pt-1.5 font-mono text-[9.5px]">
                    <span className="truncate text-muted-foreground">
                      Owned by{" "}
                      {owner ? (
                        <Link href={`/front-office/${owner.subject.id}`} className="text-amber hover:underline">
                          {owner.subject.name}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">no seat linked</span>
                      )}
                    </span>
                    <Link href={`/front-office/${seat.subject.id}`} className="shrink-0 tracking-wider text-muted-foreground uppercase hover:text-amber">
                      Card →
                    </Link>
                  </div>
                  <div className="flex items-center justify-between gap-2 font-mono text-[9px] text-muted-foreground">
                    <span>{FORM_LABEL[seat.rating.form]}</span>
                    <span>load {Math.round(seat.rating.load)} · eff {Math.round(seat.rating.efficiency)}</span>
                  </div>
                </div>
              </section>
            )
          })}
          {agents.length === 0 ? (
            <div className="sm:col-span-2 xl:col-span-3">
              <Panel title="Agent cards">
                <Empty>No agents on the register yet.</Empty>
              </Panel>
            </div>
          ) : null}
        </div>

        <Panel title="Agents, Side by Side" sub="Every agent on one table, so a reader can see the spread rather than one card at a time." bodyClassName="p-0">
          <TermTable
            rows={agents}
            empty="No agents on the register."
            getKey={(row) => row.subject.id}
            dense
            exportName="front-office-agents"
            columns={[
              {
                key: "name",
                header: "Agent",
                render: (row) => (
                  <Link href={`/front-office/${row.subject.id}`} className="hover:text-amber">
                    <span className="block truncate">{row.subject.name}</span>
                    <span className="block truncate font-mono text-[9.5px] text-muted-foreground">{row.subject.role}</span>
                  </Link>
                ),
              },
              { key: "ovr", header: "Rating", align: "right", sort: (row) => row.rating.ovr, render: (row) => <span className="font-mono tabular-nums">{row.rating.ovr}</span> },
              { key: "tier", header: "Tier", render: (row) => <Tag tone={tierTone(row.rating.tier)}>{TIER_LABEL[row.rating.tier]}</Tag> },
              { key: "form", header: "Form", render: (row) => <Tag tone={formTone(row.rating.form)}>{FORM_LABEL[row.rating.form]}</Tag> },
              { key: "runs", header: "Runs / mo", align: "right", sort: (row) => row.subject.monthlyRuns, render: (row) => <span className="font-mono tabular-nums">{num(row.subject.monthlyRuns)}</span> },
              { key: "ontime", header: "On time", align: "right", render: (row) => <span className="font-mono tabular-nums">{pct(row.rating.onTimeRate, 0)}</span> },
              { key: "pts", header: "Points", align: "right", sort: (row) => row.rating.points.net, render: (row) => <span className="font-mono tabular-nums">{num(row.rating.points.net)}</span> },
              { key: "cost", header: "Cost / yr", align: "right", sort: (row) => row.subject.annualCost ?? 0, render: (row) => <Num value={row.subject.annualCost ?? 0} /> },
              {
                key: "owner",
                header: "Owning seat",
                render: (row) => {
                  const owner = owners.find((person) => person.subject.id === row.subject.reportsToId)
                  return owner ? (
                    <Link href={`/front-office/${owner.subject.id}`} className="hover:text-amber">
                      {owner.subject.name}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )
                },
              },
            ]}
          />
        </Panel>
      </div>
    </div>
  )
}
