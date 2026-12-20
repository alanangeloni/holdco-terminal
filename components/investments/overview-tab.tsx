"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Panel, Stat, Tag, TermTable, Empty, Num } from "@/components/terminal/kit"
import { cn } from "cn"
import { AllocationDonut, CapitalFlowSankey, InlineSpark, LiquidityLadder, NavHeroChart } from "./charts"
import { KpiCard, KpiStrip, MarkBadge, Reading, bpsPercent, compactDollars, dollars, multiple, signedPercent, toneClass } from "./kit"
import type { PortfolioPayload } from "./use-portfolio"
import { TIMEFRAMES, sliceTimeframe, type Timeframe, type TrailingReturn } from "@/lib/investments/nav"
import { SLEEVES, type SleeveId } from "@/lib/investments/types"
import { periodTick } from "@/lib/chart-model"
import { pct } from "@/lib/format"

/**
 * The portfolio overview.
 *
 * The reference layout, in this repo's own design language: a six-card KPI strip, a
 * hero NAV chart with the full timeframe bar, the allocation donut and the liquidity
 * ladder beside it, then the balance sheet, trailing returns, top movers and
 * concentration. Every figure comes from the one roll-up the API returned, so no two
 * panels can disagree.
 */

export function OverviewTab({
  data,
  onSleeve,
  onRecord,
  recording,
  onMarkDate,
}: {
  data: PortfolioPayload
  onSleeve: (sleeve: SleeveId) => void
  onRecord: () => void
  recording: boolean
  onMarkDate?: (date: string) => void
}) {
  const [timeframe, setTimeframe] = useState<Timeframe>("1Y")
  const roll = data.rollUp
  // The series is the record, so its newest point is the desk's own as-of. The live
  // roll-up and that point are the same figures on a seeded book.
  const seriesAsOf = data.series[data.series.length - 1]?.date ?? data.asOf

  const window = useMemo(() => {
    const sorted = [...data.series].sort((a, b) => a.date.localeCompare(b.date))
    return sliceTimeframe(sorted, timeframe, seriesAsOf)
  }, [data.series, timeframe, seriesAsOf])

  const first = window[0]?.navCents ?? 0
  const last = window[window.length - 1]?.navCents ?? 0
  const periodDelta = first === 0 ? null : (last - first) / Math.abs(first)
  const dayDelta = last - (window[0]?.navCents ?? last)

  const topMovers = useMemo(() => {
    return [...roll.positions]
      .filter((position) => position.sleeve === "public" || position.sleeve === "venture" || position.sleeve === "operating")
      .sort((a, b) => Math.abs(b.valueCents) - Math.abs(a.valueCents))
      .slice(0, 8)
  }, [roll.positions])

  const concentration = useMemo(() => {
    const sorted = [...roll.positions].sort((a, b) => b.valueCents - a.valueCents)
    return { top: sorted.slice(0, 5), hhi: roll.hhi }
  }, [roll.positions, roll.hhi])

  const income = roll.incomeCents
  const incomeSpark = data.series.map((point) => point.navCents)

  return (
    <div className="grid gap-2">
      <KpiStrip>
        <KpiCard
          label="Total HoldCo NAV"
          value={compactDollars(roll.navCents)}
          delta={signedPercent(periodDelta)}
          deltaTone={periodDelta === null ? "muted" : periodDelta >= 0 ? "up" : "down"}
          sub={`${dollars(roll.navCents)} · ${roll.positions.length} positions`}
          hint="Operating and incubated companies at the holdco's pro-rata share, plus every other sleeve, less holdco debt."
          active
        />
        <KpiCard
          label="1D / Period Change"
          value={dayDelta === 0 ? "$0" : `${dayDelta > 0 ? "+" : "-"}${compactDollars(Math.abs(dayDelta))}`}
          delta={signedPercent(periodDelta)}
          deltaTone={dayDelta === 0 ? "muted" : dayDelta > 0 ? "up" : "down"}
          sub={`${timeframe} window`}
          hint="Today's change against the prior close, and the change across the selected timeframe."
          onClick={() => onSleeve("operating")}
        />
        <KpiCard
          label="Total Assets"
          value={compactDollars(roll.assetsCents)}
          sub={`${dollars(roll.assetsCents)} · ${(roll.liquidCents / (roll.assetsCents || 1) * 100).toFixed(1)}% liquid`}
          hint="Every sleeve before debt. Operating company cash sits inside its mark, not in the cash sleeve."
          onClick={() => onSleeve("public")}
        />
        <KpiCard
          label="Total Debt & Leverage"
          value={compactDollars(roll.debtCents)}
          delta={bpsPercent(roll.leverageBps, 1)}
          deltaTone={roll.leverageBps > 2_500 ? "down" : "muted"}
          sub={`${dollars(roll.debtCents)} · ${bpsPercent(roll.leverageBps, 1)} of assets`}
          hint="HoldCo debt only. An operating company's debt is netted out inside its mark."
        />
        <KpiCard
          label="Liquid Assets, Net of HoldCo Debt"
          value={compactDollars(roll.liquidAssetsNetOfDebtCents)}
          sub={`${dollars(roll.liquidCents)} T+0 / T+1 · ${dollars(roll.debtCents)} debt`}
          hint="What the holdco could raise by tomorrow, less every HoldCo liability."
          onClick={() => onSleeve("cash")}
        />
        <KpiCard
          label="Unrealized G/L"
          value={compactDollars(roll.unrealizedCents)}
          delta={multiple(roll.moicBps)}
          deltaTone={roll.unrealizedCents >= 0 ? "up" : "down"}
          sub={`${dollars(roll.unrealizedCents)} on ${dollars(roll.costCents)} cost`}
          hint="Marked value less cost on every position that carries a cost, and the multiple that implies."
          onClick={() => onSleeve("venture")}
        />
      </KpiStrip>

      <div className="grid gap-2 xl:grid-cols-[1.65fr_1fr]">
        <Panel
          title="Total HoldCo NAV · mark-to-market"
          sub={`${data.series.length} persisted snapshots. Every point is a recorded mark-to-market, never a simulated walk.`}
          action={
            <Button size="xs" variant="outline" onClick={onRecord} disabled={recording}>
              {recording ? "Recording" : "Record today"}
            </Button>
          }
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[30px] leading-none tabular-nums">{dollars(roll.navCents)}</span>
              <span className={cn("font-mono text-[12px] tabular-nums", toneClass(periodDelta))}>{signedPercent(periodDelta)}</span>
              <InlineSpark values={incomeSpark.slice(-24)} />
            </div>
            <div className="span-toggle flex flex-wrap border border-border">
              {TIMEFRAMES.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setTimeframe(option)}
                  aria-pressed={timeframe === option}
                  className={cn(
                    "px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] uppercase",
                    timeframe === option ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-1">
            <NavHeroChart points={window} onSelect={(point) => onMarkDate?.(point.date)} />
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 font-mono text-[9px] text-muted-foreground">
            <span>
              {window.length ? `${periodTick(window[0].date)} → ${periodTick(window[window.length - 1].date)}` : "No window"}
            </span>
            <span>Click a point to read that day&rsquo;s mark ledger</span>
          </div>
        </Panel>

        <div className="grid gap-2">
          <Panel title="Allocation — sleeve" sub="Click a slice to open the sleeve.">
            <AllocationDonut
              slices={roll.lines.map((line) => ({ id: line.id, label: line.label, valueCents: line.valueCents, weightBps: line.weightBps }))}
              centerLabel="TOTAL ASSETS"
              centerValue={compactDollars(roll.assetsCents)}
              onSelect={(id) => onSleeve(id as SleeveId)}
            />
          </Panel>
          <Panel title="Liquidity ladder" sub="T+0 and T+1 are what the holdco can raise by tomorrow.">
            <LiquidityLadder rows={roll.liquidity} coverBps={roll.liquidCoverBps} />
          </Panel>
        </div>
      </div>

      <div className="grid gap-2 xl:grid-cols-3">
        <Panel title="Balance sheet roll-up" sub="Every sleeve, then debt, then the total." bodyClassName="p-0">
          <table className="w-full border-collapse text-[11px]">
            <tbody>
              {roll.lines.map((line) => (
                <tr key={line.id} className="border-b border-border/50">
                  <td className="px-2 py-1">{line.label}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{dollars(line.valueCents)}</td>
                  <td className="px-2 py-1 text-right font-mono text-[10px] text-muted-foreground tabular-nums">{bpsPercent(line.weightBps, 1)}</td>
                </tr>
              ))}
              <tr className="border-b border-border bg-foreground/[0.03] font-medium">
                <td className="px-2 py-1">Total assets</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">{dollars(roll.assetsCents)}</td>
                <td className="px-2 py-1 text-right font-mono text-[10px] text-muted-foreground">100%</td>
              </tr>
              <tr className="border-b border-border">
                <td className="px-2 py-1 text-down">Less: debt &amp; liabilities</td>
                <td className="px-2 py-1 text-right font-mono text-down tabular-nums">−{dollars(roll.debtCents)}</td>
                <td className="px-2 py-1 text-right font-mono text-[10px] text-muted-foreground tabular-nums">{bpsPercent(roll.leverageBps, 1)}</td>
              </tr>
              <tr className="bg-amber/[0.08] font-medium">
                <td className="px-2 py-1.5">Total HoldCo NAV</td>
                <td className="px-2 py-1.5 text-right font-mono text-[12px] tabular-nums">{dollars(roll.navCents)}</td>
                <td className="px-2 py-1.5" />
              </tr>
            </tbody>
          </table>
          <p className="border-t border-border px-2 py-1.5 font-mono text-[9px] leading-relaxed text-muted-foreground">
            Operating companies carry their own cash and net their own debt inside the mark, so the cash sleeve holds only the holdco&rsquo;s cash
            and the debt line only the holdco&rsquo;s liabilities. {dollars(roll.operatingCashExcludedCents)} of company cash and{" "}
            {dollars(roll.operatingDebtExcludedCents)} of company debt are therefore already counted and are not added again.
          </p>
        </Panel>

        <Panel title="Trailing returns" sub="From the persisted snapshot series." bodyClassName="p-0">
          <div className="grid grid-cols-2">
            {data.returns.map((row) => (
              <div key={row.timeframe} className="flex items-baseline justify-between gap-2 border-b border-border/50 px-2 py-1">
                <span className="font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">{row.timeframe}</span>
                <span className={cn("font-mono text-[11px] tabular-nums", toneClass(row.value))}>{signedPercent(row.value)}</span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Income & carry" sub="Contracted annual income from dividends and real assets.">
          <div className="grid grid-cols-2 gap-2">
            <Reading label="Annual income" value={dollars(income)} hint="Dividends on public holdings plus income from real assets." />
            <Reading label="Yield on assets" value={roll.assetsCents ? pct(income / roll.assetsCents, 2) : "—"} />
            <Reading label="Cost basis" value={dollars(roll.costCents)} />
            <Reading label="Unrealised" value={dollars(roll.unrealizedCents)} tone={roll.unrealizedCents >= 0 ? "up" : "down"} />
          </div>
          <div className="mt-2">
            <InlineSpark values={incomeSpark} width={260} height={30} />
          </div>
        </Panel>
      </div>

      <div className="grid gap-2 xl:grid-cols-[1.4fr_1fr]">
        <Panel title="Top positions" sub="The largest lines in NAV, and the concentration they imply." bodyClassName="p-0">
          <TermTable
            rows={topMovers}
            empty="No positions yet."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "name", header: "Position", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "sleeve", header: "Sleeve", render: (row) => <Tag tone="neutral">{SLEEVES.find((s) => s.id === row.sleeve)?.short ?? row.sleeve}</Tag> },
              { key: "value", header: "Value", align: "right", render: (row) => <Num value={row.valueCents / 100} /> },
              {
                key: "weight",
                header: "Weight",
                align: "right",
                render: (row) => <span className="font-mono text-[10px] text-muted-foreground">{roll.assetsCents ? pct(row.valueCents / roll.assetsCents, 1) : "—"}</span>,
              },
              { key: "basis", header: "Basis", render: (row) => <MarkBadge basis={row.basis} /> },
            ]}
          />
        </Panel>

        <Panel title="Concentration" sub="HHI on position weights, on the classic 0–10,000 scale.">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-[22px] tabular-nums">{concentration.hhi.toLocaleString("en-US")}</span>
            <Tag tone={concentration.hhi > 2_500 ? "warn" : "neutral"}>{concentration.hhi > 2_500 ? "Concentrated" : "Diversified"}</Tag>
          </div>
          <p className="mt-1 text-[10.5px] text-muted-foreground">
            A higher score means fewer positions carry more of the portfolio. Below 1,500 is broadly diversified; above 2,500 is concentrated.
          </p>
          <div className="mt-2 flex flex-col gap-1">
            {concentration.top.map((position, index) => (
              <div key={position.id} className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-2">
                <span className="font-mono text-[9px] text-muted-foreground">{index + 1}</span>
                <span className="truncate text-[10.5px]">{position.name}</span>
                <span className="font-mono text-[10px] tabular-nums">{roll.assetsCents ? pct(position.valueCents / roll.assetsCents, 1) : "—"}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <CapitalFlow data={data} />
    </div>
  )
}

/**
 * The capital allocation flow.
 *
 * Four columns: the sources the operating book throws off, the total inflow, then the
 * five uses the holdco puts it to. Every leg is a stored figure from the API's own
 * `flows` block — the cash the operating book holds, contracted income, the interest
 * the liability register implies, what is deployed in each sleeve, and the reserve —
 * so a flow is never a number invented to make the diagram balance.
 */
function CapitalFlow({ data }: { data: PortfolioPayload }) {
  const flows = data.flows
  const sources = Math.max(0, flows.inflowCents)
  const nodes = [
    { id: "src_operating", column: 0, label: "Operating cash", valueCents: flows.operatingCashCents },
    { id: "src_income", column: 0, label: "Income & carry", valueCents: flows.incomeCents },
    { id: "total", column: 1, label: "Total inflow", valueCents: sources },
    { id: "use_public", column: 2, label: "Public markets", valueCents: flows.publicDeployedCents },
    { id: "use_venture", column: 2, label: "Venture checks", valueCents: flows.ventureDeployedCents },
    { id: "use_incubate", column: 3, label: "New incubations", valueCents: flows.incubatingCents },
    { id: "use_debt", column: 3, label: "Debt service", valueCents: flows.debtServiceCents },
    { id: "use_reserve", column: 3, label: "Cash reserve", valueCents: flows.reserveCents },
  ]
  const links = [
    { from: "src_operating", to: "total", valueCents: flows.operatingCashCents },
    { from: "src_income", to: "total", valueCents: flows.incomeCents },
    { from: "total", to: "use_public", valueCents: flows.publicDeployedCents },
    { from: "total", to: "use_venture", valueCents: flows.ventureDeployedCents },
    { from: "total", to: "use_incubate", valueCents: flows.incubatingCents },
    { from: "total", to: "use_debt", valueCents: flows.debtServiceCents },
    { from: "total", to: "use_reserve", valueCents: flows.reserveCents },
  ]

  return (
    <Panel
      title="Capital allocation flow"
      sub="Operating cash and income, into the total inflow, then out to the five uses. Sleeve colours only — no direction colours."
    >
      <CapitalFlowSankey nodes={nodes} links={links} />
    </Panel>
  )
}

/** A trailing-return row, shared by the overview table and the sleeve headers. */
export function ReturnRow({ row }: { row: TrailingReturn }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-border/50 px-2 py-1 last:border-b-0">
      <span className="font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">{row.timeframe}</span>
      <span className={cn("font-mono text-[11px] tabular-nums", toneClass(row.value))}>{signedPercent(row.value)}</span>
    </div>
  )
}

/** The balance-sheet mini table the sleeve headers reuse. */
export function SleeveStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="border border-border bg-card px-2.5 py-1.5">
      <Stat label={label} value={<span className="font-mono tabular-nums">{value}</span>} sub={sub} />
    </div>
  )
}

export { Empty, Link }
