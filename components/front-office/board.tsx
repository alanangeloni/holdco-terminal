"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { usePalette } from "@/components/charts/charts"
import { BarList, Empty, FilterChip, Num, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { compactMoney, money, num } from "@/lib/format"
import { useOpsData } from "@/lib/ops/client"
import { companyName } from "@/lib/ops/companies"
import { OPS_COMPANIES } from "@/lib/ops/companies"
import type { RatedSeat } from "@/lib/front-office/repo"
import type { SquadBoard as SquadBoardShape, ValueRow } from "@/lib/front-office/squad"
import { DEPARTMENTS, DEPARTMENT_LABEL, FORM_LABEL, TIER_BAND, TIER_LABEL } from "@/lib/front-office/types"
import { tierTone, formTone, FormDiagnostic } from "@/components/front-office/kit"

/**
 * The team performance board.
 *
 * The one screen a holdco owner reads to see the whole front office at a glance: the
 * team rating, the department split, the value-for-cost table, and the form diagnostic. Every
 * figure on it is read from `/api/ratings/squad`, which refuses a non-owner with a
 * `403` and a fixed body — the page itself is gated on the server as well, so the
 * board never renders for anyone else even if the route were guessed.
 */

interface SquadPayload {
  seats: RatedSeat[]
  squad: SquadBoardShape
  values: ValueRow[]
  periods: string[]
}

export function FrontOfficeBoard() {
  const squad = useOpsData<SquadPayload>("/api/ratings/squad", "ratings-squad")
  const [department, setDepartment] = useState<string>("all")
  const [company, setCompany] = useState<string>("all")
  const palette = usePalette()

  const seats = useMemo(() => squad.data?.seats ?? [], [squad.data?.seats])
  const rows = useMemo(
    () =>
      seats.filter((seat) => {
        if (department !== "all" && seat.subject.department !== department) return false
        if (company !== "all" && !seat.subject.companyIds.includes(company)) return false
        return true
      }),
    [seats, department, company],
  )
  const values = useMemo(() => {
    const allowed = new Set(rows.map((row) => row.subject.id))
    return (squad.data?.values ?? []).filter((row) => allowed.has(row.subject.id))
  }, [rows, squad.data?.values])

  const squadBoard = squad.data?.squad
  const topValues = [...values].slice(0, 6)
  const overpaid = values.filter((row) => row.verdict === "overpaid")

  return (
    <div>
      <PageHead
        kicker="Owner only · Front office"
        title="Team Performance"
        job="The whole front office as one team: the rating, the department split, and what each seat is worth against its cost."
        lede="Every reading is built from verified output. The owner override on a card is the owner's own evaluation and never overwrites the telemetry. This desk is not rendered, linked, or served to anyone but the holdco owner."
        meta={
          <>
            <span>Close {squadBoard ? "" : ""}2026-12</span>
            <span>·</span>
            <span>{seats.length} seats rated</span>
            <span>·</span>
            <span>Owner Review</span>
          </>
        }
        actions={
          <Link href="/front-office/cards" className="border border-amber bg-amber px-2.5 py-1 font-mono text-[10px] tracking-wider text-primary-foreground uppercase hover:opacity-90">
            Open the cards
          </Link>
        }
      />

      <div className="grid gap-2 p-2 lg:p-3">
        {squad.error ? (
          <Panel title="Not available">
            <Empty>{squad.error}</Empty>
          </Panel>
        ) : null}

        <StatStrip>
          <Stat label="Team Rating" value={<span className="font-mono tabular-nums text-[18px]">{squadBoard?.ovr ?? "—"}</span>} sub={`${squadBoard?.seats ?? 0} seats rated`} />
          <Stat label="Verified output" value={<span className="font-mono tabular-nums">{num(squadBoard?.verifiedEvents ?? 0)}</span>} sub="events cleared this window" />
          <Stat label="Points banked" value={<span className="font-mono tabular-nums">{num(squadBoard?.points ?? 0)}</span>} sub="net of clawback and the small-task cap" />
          <Stat label="Total comp" value={<span className="font-mono tabular-nums">{compactMoney(squadBoard?.annualCost ?? 0)}</span>} sub="people and seats" />
          <Stat label="Agent spend" value={<span className="font-mono tabular-nums">{compactMoney(squadBoard?.agentSpend ?? 0)}</span>} sub="under the seats" />
          <Stat
            label="Value efficiency"
            value={<span className="font-mono tabular-nums">{squadBoard ? squadBoard.valueEfficiency.toFixed(1) : "—"}</span>}
            sub="Rating per $100k of comp plus agent spend"
          />
        </StatStrip>

        <div className="grid gap-2 xl:grid-cols-[1.2fr_1fr]">
          <Panel title="Team by Department" sub="Weighted by verified output, so a seat that produced nothing does not drag the team." bodyClassName="p-2">
            {squadBoard ? (
              <div className="grid gap-2 sm:grid-cols-3">
                {squadBoard.departments.map((row, index) => (
                  <div key={row.department} className="border border-border bg-background/40 p-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">{row.label}</span>
                      <span className="font-mono text-[9px] text-muted-foreground">{row.seats} seats</span>
                    </div>
                    <div className="mt-1 font-mono text-2xl tabular-nums" style={{ color: palette[index % palette.length] }}>
                      {row.ovr}
                    </div>
                    <div className="mt-1 h-1 bg-border">
                      <div className="h-1" style={{ width: `${row.ovr}%`, background: palette[index % palette.length] }} />
                    </div>
                    <div className="mt-1.5 grid gap-0.5 font-mono text-[9.5px] text-muted-foreground">
                      <span>{num(row.verifiedEvents)} verified</span>
                      <span>{num(row.points)} points</span>
                      <span>{compactMoney(row.annualCost + row.agentSpend)} cost</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty>Loading the team ratings.</Empty>
            )}
          </Panel>

          <Panel title="Highest-Value Seats" sub="Rating per $100k of total comp plus agent spend. The seat that carries its cost best.">
            {topValues.length ? (
              <BarList
                rows={topValues.map((row) => ({
                  label: `${row.subject.name} · ${row.rating.ovr}`,
                  value: row.valueEfficiency,
                  tone: row.verdict === "overpaid" ? "down" : "up",
                  note: `${money(row.totalCost)} all-in · rank ${row.rank} of ${values.length}`,
                }))}
                format={(value) => value.toFixed(1)}
                empty="No seats in this filter."
              />
            ) : (
              <Empty>No seats in this filter.</Empty>
            )}
          </Panel>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <FilterChip on={department === "all"} onClick={() => setDepartment("all")} label="All departments" />
          {DEPARTMENTS.map((id) => (
            <FilterChip key={id} on={department === id} onClick={() => setDepartment(id)} label={DEPARTMENT_LABEL[id]} />
          ))}
          <span className="mx-1 h-4 w-px bg-border" />
          <FilterChip on={company === "all"} onClick={() => setCompany("all")} label="Whole holdco" />
          {OPS_COMPANIES.map((row) => (
            <FilterChip key={row.id} on={company === row.id} onClick={() => setCompany(row.id)} label={row.code} />
          ))}
        </div>

        <Panel
          title="Team Performance"
          sub="The card, the tier, the form and the value-for-cost verdict, seat by seat. Open a card for the six sub-scores and the evaluation summary."
          bodyClassName="p-0"
        >
          <TermTable
            rows={rows}
            empty="No seats in this filter."
            getKey={(row) => row.subject.id}
            dense
            maxHeight={520}
            exportName="front-office-squad"
            search={{ placeholder: "Filter by name, role or company", keys: (row) => `${row.subject.name} ${row.subject.role} ${row.subject.companyIds.map(companyName).join(" ")}` }}
            columns={[
              {
                key: "name",
                header: "Seat",
                render: (row) => (
                  <Link href={`/front-office/${row.subject.id}`} className="flex min-w-0 items-center gap-2 hover:text-amber">
                    <span className="grid size-8 shrink-0 place-items-center border border-amber/40 bg-amber/10 font-mono text-[13px] tabular-nums text-amber">
                      {row.rating.ovr}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate">{row.subject.name}</span>
                      <span className="block truncate font-mono text-[9.5px] text-muted-foreground">
                        {row.subject.role} · {row.subject.kind === "agent" ? "agent" : "person"}
                      </span>
                    </span>
                  </Link>
                ),
              },
              {
                key: "tier",
                header: "Tier",
                render: (row) => (
                  <span className="flex flex-col gap-0.5">
                    <Tag tone={tierTone(row.rating.tier)}>{TIER_LABEL[row.rating.tier]}</Tag>
                    <span className="font-mono text-[9px] text-muted-foreground">{TIER_BAND[row.rating.tier]}</span>
                  </span>
                ),
              },
              {
                key: "dept",
                header: "Department",
                render: (row) => <span className="text-muted-foreground">{DEPARTMENT_LABEL[row.subject.department]}</span>,
              },
              {
                key: "form",
                header: "Form",
                render: (row) => (
                  <span className="flex items-center gap-1">
                    <Tag tone={formTone(row.rating.form)}>{FORM_LABEL[row.rating.form]}</Tag>
                    {row.rating.provisional ? <Tag tone="neutral" title="Fewer than ten verified events">Provisional</Tag> : null}
                  </span>
                ),
              },
              {
                key: "load",
                header: "Load",
                align: "right",
                sort: (row) => row.rating.load,
                render: (row) => <span className="font-mono tabular-nums">{Math.round(row.rating.load)}</span>,
              },
              {
                key: "eff",
                header: "Efficiency",
                align: "right",
                sort: (row) => row.rating.efficiency,
                render: (row) => <span className="font-mono tabular-nums">{Math.round(row.rating.efficiency)}</span>,
              },
              {
                key: "pts",
                header: "Points",
                align: "right",
                sort: (row) => row.rating.points.net,
                render: (row) => <span className="font-mono tabular-nums">{num(row.rating.points.net)}</span>,
              },
              {
                key: "cost",
                header: "All-in cost",
                align: "right",
                sort: (row) => (row.subject.annualCost ?? 0) + row.subject.agentSpend,
                render: (row) => <Num value={(row.subject.annualCost ?? 0) + row.subject.agentSpend} />,
              },
              {
                key: "value",
                header: "OVR / $100k",
                align: "right",
                sort: (row) => values.find((entry) => entry.subject.id === row.subject.id)?.valueEfficiency ?? 0,
                render: (row) => {
                  const value = values.find((entry) => entry.subject.id === row.subject.id)
                  if (!value) return <span className="text-muted-foreground">—</span>
                  return (
                    <span className="flex items-center justify-end gap-1.5">
                      <span className="font-mono tabular-nums">{value.valueEfficiency.toFixed(1)}</span>
                      {value.verdict === "overpaid" ? <Tag tone="down">Overpaid</Tag> : null}
                      {value.verdict === "high-value" ? <Tag tone="up">High value</Tag> : null}
                    </span>
                  )
                },
              },
              {
                key: "scout",
                header: "Benchmark",
                align: "right",
                render: (row) =>
                  row.scout ? (
                    <span className="flex items-center justify-end gap-1 font-mono tabular-nums">
                      <span className="text-muted-foreground">{row.rating.ovr}</span>
                      <span className="text-amber">→ {row.scout.scoutOvr}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  ),
              },
            ]}
          />
        </Panel>

        <div className="grid gap-2 xl:grid-cols-[1.3fr_1fr]">
          <Panel title="Load vs. efficiency" sub="The form diagnostic: overloaded seats, quiet seats, and the two that need a conversation.">
            <FormDiagnostic seats={rows} />
          </Panel>
          <Panel title="Contracts to Renegotiate" sub="Bottom quarter on value efficiency and above the team median cost." bodyClassName="p-0">
            <TermTable
              rows={overpaid}
              empty="No contract is both expensive and underperforming. That is the point of the board."
              getKey={(row) => row.subject.id}
              dense
              columns={[
                { key: "name", header: "Seat", render: (row) => <Link href={`/front-office/${row.subject.id}`} className="hover:text-amber">{row.subject.name}</Link> },
                { key: "ovr", header: "Rating", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.rating.ovr}</span> },
                { key: "cost", header: "All-in", align: "right", render: (row) => <Num value={row.totalCost} /> },
                { key: "value", header: "Rating / $100k", align: "right", render: (row) => <span className="font-mono tabular-nums text-down">{row.valueEfficiency.toFixed(1)}</span> },
              ]}
            />
          </Panel>
        </div>

        <p className="font-mono text-[10px] text-muted-foreground">
          A card is a reading off verified events, not a review. Fewer than ten verified events and the card is marked provisional. The
          owner override is the owner&apos;s own evaluation, shown beside the telemetry and never in place of it; every override is written to
          the rating audit trail.
        </p>
      </div>
    </div>
  )
}
