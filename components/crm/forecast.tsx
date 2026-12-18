"use client"

import { useMemo } from "react"
import { TermBars, TermHBar, usePalette } from "@/components/charts/charts"
import { Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { compactMoney, money, pct } from "@/lib/format"
import { HEALTH_LABEL, LIFECYCLE_LABEL, type Account, type Deal } from "@/lib/crm/model"
import { conversionFunnel, type CapacityRow, type LeaderRow, type MonthForecast, type StageRollup } from "@/lib/crm/math"
import type { CrmMetrics } from "@/lib/crm/repo"
import { KindPill, OwnerBadge, Pill } from "./ui"

/**
 * The forecast and the leaderboard.
 *
 * Six readings across the top, then the funnel, the monthly weighted forecast and
 * one board that ranks people and agents together. The charts use the repo's
 * categorical palette — amber, violet, teal, pink — so a bar never reads as up,
 * down or blue.
 */

export function ForecastTab({ metrics, accounts, deals }: { metrics: CrmMetrics; accounts: Account[]; deals: Deal[] }) {
  const palette = usePalette()
  const { totals } = metrics

  /**
   * Closed won this month and this quarter, from the close stamps rather than the
   * stage, so a deal won last quarter does not inflate this quarter's reading.
   */
  const { mtd, qtd } = useMemo(() => {
    const today = new Date()
    const month = today.toISOString().slice(0, 7)
    const quarterStart = `${today.getFullYear()}-${String(Math.floor(today.getMonth() / 3) * 3 + 1).padStart(2, "0")}`
    const won = deals.filter((deal) => deal.stage === "won")
    const stamp = (deal: Deal) => (deal.closedAt ?? deal.updatedAt).slice(0, 7)
    return {
      mtd: won.filter((deal) => stamp(deal) === month).reduce((sum, deal) => sum + deal.amount, 0),
      qtd: won.filter((deal) => stamp(deal) >= quarterStart).reduce((sum, deal) => sum + deal.amount, 0),
    }
  }, [deals])

  const forecastRows = useMemo(
    () =>
      metrics.forecast.map((row) => ({
        period: row.month,
        Weighted: row.weighted,
        Won: row.won,
      })),
    [metrics.forecast],
  )

  /**
   * The funnel is computed from the deals, not from the stage headers: a funnel
   * counts every deal that ever reached a stage, which the header roll-up does not.
   */
  const funnelRows = useMemo(() => conversionFunnel(deals), [deals])

  const lifecycleRows = useMemo(
    () =>
      metrics.accountsByLifecycle.map((row) => ({
        name: LIFECYCLE_LABEL[row.lifecycle],
        value: row.arr,
      })),
    [metrics.accountsByLifecycle],
  )

  const atRisk = accounts.filter((account) => account.health === "at_risk")

  return (
    <div className="grid gap-2">
      <StatStrip>
        <Stat label="Open pipeline" value={<span className="font-mono tabular-nums">{compactMoney(totals.openValue)}</span>} sub={`${totals.openCount} open deals`} />
        <Stat
          label="Weighted pipeline"
          value={<span className="font-mono tabular-nums">{compactMoney(totals.weightedValue)}</span>}
          sub={totals.openValue ? `${pct(totals.weightedValue / totals.openValue, 0)} of raw` : "no open value"}
        />
        <Stat
          label="Closed won MTD / QTD"
          value={<span className="font-mono tabular-nums text-up">{compactMoney(mtd)}</span>}
          sub={`${compactMoney(qtd)} quarter · ${compactMoney(totals.wonValue)} all told`}
        />
        <Stat
          label="Win rate"
          value={<span className="font-mono tabular-nums">{metrics.winRate === null ? "—" : pct(metrics.winRate, 0)}</span>}
          sub={`${totals.lostCount} lost`}
        />
        <Stat
          label="Avg cycle"
          value={<span className="font-mono tabular-nums">{metrics.cycleDays === null ? "—" : `${metrics.cycleDays.toFixed(0)}d`}</span>}
          sub="creation to close"
        />
        <Stat
          label="At-risk renewals"
          value={<span className={metrics.atRiskRenewals ? "font-mono tabular-nums text-down" : "font-mono tabular-nums"}>{metrics.atRiskRenewals}</span>}
          sub={`${atRisk.length} read at risk`}
        />
      </StatStrip>

      <div className="grid gap-2 xl:grid-cols-2">
        <Panel title="Stage conversion" sub="Every deal that reached a stage; the bar is the raw value, the figure is the share of the stage above.">
          <TermHBar
            data={funnelRows.map((row) => ({ name: row.label, value: row.value, color: palette[funnelRows.indexOf(row) % palette.length] }))}
            height="h-48"
            perPointColors
          />
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
            {funnelRows.map((row, index) => (
              <div key={row.stage} className="flex items-center justify-between gap-1 border-t border-border/50 pt-1 font-mono text-[9.5px]">
                <span className="truncate text-muted-foreground">{row.label}</span>
                <span className="tabular-nums">{row.count}</span>
                <span className="tabular-nums" style={{ color: palette[index % palette.length] }}>
                  {row.conversion === null ? "—" : pct(row.conversion, 0)}
                </span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Monthly weighted forecast" sub="Open value at stage probability, by the month a deal is expected to close. Won value sits beside it.">
          {forecastRows.length ? (
            <TermBars
              data={forecastRows}
              series={[
                { key: "Weighted", name: "Weighted", color: palette[0] },
                { key: "Won", name: "Won", color: palette[2] },
              ]}
              height="h-48"
            />
          ) : (
            <p className="px-2 py-6 text-sm text-muted-foreground">No deal carries an expected close in this scope.</p>
          )}
          <div className="mt-2 grid gap-1">
            {metrics.forecast.map((row) => (
              <ForecastLine key={row.month} row={row} />
            ))}
          </div>
        </Panel>
      </div>

      <div className="grid gap-2 xl:grid-cols-[1.5fr_1fr]">
        <Panel title="Human and agent leaderboard" sub="Ranked on quota attainment, then closed won, then pipeline generated. A person and an agent sit on the same board.">
          <Leaderboard rows={metrics.leaders} />
        </Panel>
        <Panel title="Account value by lifecycle" sub="Where the recurring revenue sits, and how much of it is at risk.">
          <TermHBar data={lifecycleRows} height="h-40" perPointColors color={palette[0]} />
          <div className="mt-2 grid gap-1">
            {metrics.accountsByLifecycle.map((row) => (
              <div key={row.lifecycle} className="flex items-center justify-between gap-2 font-mono text-[9.5px]">
                <span className="text-muted-foreground">{LIFECYCLE_LABEL[row.lifecycle]}</span>
                <span>{row.count}</span>
                <span className="tabular-nums">{compactMoney(row.arr)}</span>
              </div>
            ))}
          </div>
          {atRisk.length ? (
            <div className="mt-2 border-t border-border pt-1">
              <div className="mb-1 font-mono text-[9px] tracking-[0.12em] text-down uppercase">At-risk accounts</div>
              {atRisk.map((account) => (
                <div key={account.id} className="flex items-center justify-between gap-2 py-0.5 text-[10.5px]">
                  <span className="truncate">{account.name}</span>
                  <Pill tone="down">{HEALTH_LABEL[account.health]} {account.healthScore}</Pill>
                </div>
              ))}
            </div>
          ) : null}
        </Panel>
      </div>

      <div className="grid gap-2 xl:grid-cols-2">
        <Panel title="Capacity by seat" sub="The same roll-up the operations board uses, so the two desks cannot disagree.">
          <CapacityTable rows={metrics.capacity} />
        </Panel>
        <Panel title="Pipeline by owner" sub="Open lines and their weighted value, per seat.">
          <OwnerPipeline deals={deals} rows={metrics.leaders} />
        </Panel>
      </div>
    </div>
  )
}

function ForecastLine({ row }: { row: MonthForecast }) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-0.5 font-mono text-[9.5px]">
      <span className="text-muted-foreground">{row.month}</span>
      <span>{row.deals} deals</span>
      <span className="tabular-nums">{compactMoney(row.open)} raw</span>
      <span className="tabular-nums text-amber">{compactMoney(row.weighted)} w</span>
      {row.won ? <span className="tabular-nums text-up">{compactMoney(row.won)} won</span> : <span />}
    </div>
  )
}

function Leaderboard({ rows }: { rows: LeaderRow[] }) {
  const max = Math.max(1, ...rows.map((row) => row.closedWon))
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="text-[9px] tracking-[0.12em] text-amber uppercase">
            <th className="border-b border-border px-1 py-1 text-left font-medium">#</th>
            <th className="border-b border-border px-1 py-1 text-left font-medium">Seat</th>
            <th className="border-b border-border px-1 py-1 text-right font-medium">Quota</th>
            <th className="border-b border-border px-1 py-1 text-right font-medium">Won</th>
            <th className="border-b border-border px-1 py-1 text-left font-medium">Attainment</th>
            <th className="border-b border-border px-1 py-1 text-right font-medium">Pipeline</th>
            <th className="border-b border-border px-1 py-1 text-right font-medium">Response</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.actorId} className="border-b border-border/40">
              <td className="px-1 py-1 font-mono text-muted-foreground">{index + 1}</td>
              <td className="px-1 py-1">
                <div className="flex items-center gap-1">
                  <OwnerBadge seat={{ name: row.name, kind: row.kind }} compact />
                  <span className="truncate">{row.name}</span>
                </div>
              </td>
              <td className="px-1 py-1 text-right font-mono tabular-nums text-muted-foreground">{row.quota ? compactMoney(row.quota) : "—"}</td>
              <td className="px-1 py-1 text-right font-mono tabular-nums">{compactMoney(row.closedWon)}</td>
              <td className="px-1 py-1">
                <div className="flex items-center gap-1">
                  <div className="h-1 w-16 bg-border">
                    <div
                      className="h-1"
                      style={{
                        width: `${Math.min(100, ((row.attainment ?? 0) * 100))}%`,
                        background: (row.attainment ?? 0) >= 1 ? "var(--up)" : (row.attainment ?? 0) >= 0.5 ? "var(--amber)" : "var(--down)",
                      }}
                    />
                  </div>
                  <span className="font-mono text-[9.5px] tabular-nums">{row.attainment === null ? "—" : pct(row.attainment, 0)}</span>
                </div>
              </td>
              <td className="px-1 py-1 text-right font-mono tabular-nums text-muted-foreground">{compactMoney(row.pipelineGenerated)}</td>
              <td className="px-1 py-1 text-right font-mono tabular-nums text-muted-foreground">
                {row.responseHours === null ? "—" : `${row.responseHours.toFixed(0)}h`}
              </td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-2 py-6 text-center text-muted-foreground">
                No seat carries a quota or a deal in this scope.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      <div className="mt-1 flex items-center gap-2 font-mono text-[9px] text-muted-foreground">
        <KindPill kind="human" /> person
        <KindPill kind="agent" /> agent
        <span>· bar max {compactMoney(max)}</span>
      </div>
    </div>
  )
}

function CapacityTable({ rows }: { rows: CapacityRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="text-[9px] tracking-[0.12em] text-amber uppercase">
            <th className="border-b border-border px-1 py-1 text-left font-medium">Seat</th>
            <th className="border-b border-border px-1 py-1 text-right font-medium">Load</th>
            <th className="border-b border-border px-1 py-1 text-right font-medium">Blocked</th>
            <th className="border-b border-border px-1 py-1 text-right font-medium">Overdue</th>
            <th className="border-b border-border px-1 py-1 text-right font-medium">7d</th>
            <th className="border-b border-border px-1 py-1 text-left font-medium">SLA</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.actorId} className="border-b border-border/40">
              <td className="px-1 py-1">
                <div className="flex items-center gap-1">
                  <OwnerBadge seat={{ name: row.name, kind: row.kind }} compact />
                  <span className="truncate">{row.name}</span>
                </div>
              </td>
              <td className="px-1 py-1 text-right font-mono tabular-nums">{row.activeLoad}</td>
              <td className={`px-1 py-1 text-right font-mono tabular-nums ${row.blocked ? "text-down" : "text-muted-foreground"}`}>{row.blocked}</td>
              <td className={`px-1 py-1 text-right font-mono tabular-nums ${row.overdue ? "text-down" : "text-muted-foreground"}`}>{row.overdue}</td>
              <td className="px-1 py-1 text-right font-mono tabular-nums text-muted-foreground">{row.velocity7d}</td>
              <td className="px-1 py-1">
                <Pill tone={row.slaHealth === "healthy" ? "up" : row.slaHealth === "watch" ? "warn" : "down"}>{row.slaHealth}</Pill>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function OwnerPipeline({ deals, rows }: { deals: Deal[]; rows: LeaderRow[] }) {
  const byOwner = useMemo(() => {
    const map = new Map<string, { open: number; weighted: number }>()
    for (const deal of deals) {
      if (deal.stage === "won" || deal.stage === "lost") continue
      const row = map.get(deal.ownerActorId ?? "unassigned") ?? { open: 0, weighted: 0 }
      row.open += deal.amount
      row.weighted += deal.amount * deal.probability
      map.set(deal.ownerActorId ?? "unassigned", row)
    }
    return map
  }, [deals])
  const list = rows
    .map((row) => ({ row, value: byOwner.get(row.actorId) ?? { open: 0, weighted: 0 } }))
    .filter((entry) => entry.value.open > 0)
    .sort((left, right) => right.value.open - left.value.open)
  return (
    <div className="grid gap-1">
      {list.map(({ row, value }) => (
        <div key={row.actorId} className="border border-border px-2 py-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="flex min-w-0 items-center gap-1">
              <OwnerBadge seat={{ name: row.name, kind: row.kind }} compact />
              <span className="truncate">{row.name}</span>
            </span>
            <span className="font-mono text-[10px] tabular-nums">{money(value.open)}</span>
          </div>
          <div className="mt-1 h-1 w-full bg-border">
            <div className="h-1 bg-amber" style={{ width: `${Math.min(100, (value.weighted / Math.max(1, value.open)) * 100)}%` }} />
          </div>
          <div className="font-mono text-[8.5px] text-muted-foreground">{money(value.weighted)} weighted</div>
        </div>
      ))}
      {list.length === 0 ? <p className="py-4 text-center text-muted-foreground">No open pipeline by owner.</p> : null}
      <Tag tone="neutral">{deals.filter((deal) => deal.stage !== "won" && deal.stage !== "lost").length} open lines</Tag>
    </div>
  )
}

export type { StageRollup }
