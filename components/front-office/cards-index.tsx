"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { FilterChip, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { num } from "@/lib/format"
import { useOpsData } from "@/lib/ops/client"
import { companyName } from "@/lib/ops/companies"
import type { RatedSeat } from "@/lib/front-office/repo"
import { BADGE_LABEL, DEPARTMENT_LABEL, FORM_LABEL, TIER_LABEL } from "@/lib/front-office/types"
import { BackToBoard, formTone, tierTone } from "@/components/front-office/kit"

/**
 * The cards index.
 *
 * Every seat on the register, grouped by tier, with the badge that explains the
 * reading. This is the list a reader uses to pick a card; the board is where the
 * team is read.
 */
export function CardsIndex() {
  const squad = useOpsData<{ seats: RatedSeat[] }>("/api/ratings/squad", "ratings-cards")
  const [kind, setKind] = useState<"all" | "person" | "agent">("all")
  const seats = useMemo(() => {
    const rows = squad.data?.seats ?? []
    return rows.filter((seat) => kind === "all" || seat.subject.kind === kind)
  }, [squad.data, kind])

  const tiers = useMemo(() => {
    const rows = squad.data?.seats ?? []
    return {
      franchise: rows.filter((seat) => seat.rating.tier === "franchise").length,
      allStar: rows.filter((seat) => seat.rating.tier === "all-star").length,
      solid: rows.filter((seat) => seat.rating.tier === "solid-starter").length,
      developing: rows.filter((seat) => seat.rating.tier === "developing").length,
      watch: rows.filter((seat) => seat.rating.tier === "watch").length,
    }
  }, [squad.data])

  return (
    <div>
      <PageHead
        kicker="Owner only · Performance Cards"
        title="Every card"
        job="The whole register as cards, so a reader can pick one and open it."
        lede="The rating is a weighted reading off verified events. The tier places it on the scale, and the badges say why."
        actions={<BackToBoard />}
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Preeminent" value={String(tiers.franchise)} sub="95–99" />
          <Stat label="Outstanding" value={String(tiers.allStar)} sub="85–94" />
          <Stat label="Established" value={String(tiers.solid)} sub="75–84" />
          <Stat label="Developing" value={String(tiers.developing)} sub="65–74" />
          <Stat label="Watch" value={String(tiers.watch)} sub="below 65" />
          <Stat label="Cards" value={String(squad.data?.seats.length ?? 0)} sub="on the register" />
        </StatStrip>

        <div className="flex flex-wrap items-center gap-1">
          <FilterChip on={kind === "all"} onClick={() => setKind("all")} label="Everyone" />
          <FilterChip on={kind === "person"} onClick={() => setKind("person")} label="People" />
          <FilterChip on={kind === "agent"} onClick={() => setKind("agent")} label="Agents" />
          <Link href="/front-office/agents" className="ml-auto border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
            Agent ratings →
          </Link>
        </div>

        <Panel title="The Register" sub="Open a card for the six sub-scores, the evaluation summary and the score over time." bodyClassName="p-0">
          <TermTable
            rows={seats}
            empty="No seats in this filter."
            getKey={(row) => row.subject.id}
            dense
            maxHeight={620}
            exportName="front-office-cards"
            search={{ placeholder: "Filter by name or role", keys: (row) => `${row.subject.name} ${row.subject.role}` }}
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
                      <span className="block truncate font-mono text-[9.5px] text-muted-foreground">{row.subject.role}</span>
                    </span>
                  </Link>
                ),
              },
              { key: "kind", header: "Type", render: (row) => <Tag tone={row.subject.kind === "agent" ? "info" : "warn"}>{row.subject.kind}</Tag> },
              { key: "tier", header: "Tier", render: (row) => <Tag tone={tierTone(row.rating.tier)}>{TIER_LABEL[row.rating.tier]}</Tag> },
              { key: "dept", header: "Department", render: (row) => <span className="text-muted-foreground">{DEPARTMENT_LABEL[row.subject.department]}</span> },
              { key: "form", header: "Form", render: (row) => <Tag tone={formTone(row.rating.form)}>{FORM_LABEL[row.rating.form]}</Tag> },
              {
                key: "badges",
                header: "Badges",
                render: (row) =>
                  row.rating.badges.length ? (
                    <span className="flex flex-wrap gap-1">
                      {row.rating.badges.map((badge) => (
                        <Tag key={badge} tone={badge === "bottleneck" ? "down" : badge === "underutilized" ? "warn" : "up"}>
                          {BADGE_LABEL[badge]}
                        </Tag>
                      ))}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  ),
              },
              { key: "pts", header: "Points", align: "right", sort: (row) => row.rating.points.net, render: (row) => <span className="font-mono tabular-nums">{num(row.rating.points.net)}</span> },
              { key: "company", header: "Company", render: (row) => <span className="text-muted-foreground">{row.subject.companyIds.map(companyName).join(", ")}</span> },
              {
                key: "prov",
                header: "",
                align: "right",
                render: (row) => (row.rating.provisional ? <Tag tone="neutral">Provisional</Tag> : null),
              },
            ]}
          />
        </Panel>
      </div>
    </div>
  )
}
