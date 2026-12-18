"use client"

import { Panel, Empty, Num } from "@/components/terminal/kit"
import { cn } from "cn"
import { MarkBadge, bpsPercent, compactDollars, dollars, multiple, signedPercent, toneClass } from "./kit"
import { usePortfolio } from "./use-portfolio"
import { SLEEVES } from "@/lib/investments/types"

/**
 * The HoldCo NAV summary, for the board pack.
 *
 * A compact roll-up rather than the whole desk: the total, the sleeves, the debt and
 * the mark basis behind the biggest lines. It is mounted only where the page is
 * already holdco-scoped, and it reads the walled endpoint, so a company member never
 * reaches it — and if one did, the request behind it answers `403` and the panel says
 * so rather than printing a figure.
 *
 * The portfolio is deliberately not part of a company member's pack: Total HoldCo NAV
 * is the holdco's own book, and putting it in a company report would leak it.
 */
export function NavSummary({ compact = false }: { compact?: boolean }) {
  const { data, error, loading } = usePortfolio()

  if (loading) {
    return (
      <Panel title="Portfolio & NAV">
        <Empty>Reading the portfolio…</Empty>
      </Panel>
    )
  }
  if (error || !data) {
    return (
      <Panel title="Portfolio & NAV">
        <Empty>{error ?? "The portfolio is not available to this session."}</Empty>
      </Panel>
    )
  }

  const roll = data.rollUp
  const dayDelta = roll.navCents - (data.series[data.series.length - 2]?.navCents ?? roll.navCents)
  const biggest = [...roll.positions].sort((a, b) => b.valueCents - a.valueCents).slice(0, compact ? 4 : 8)

  return (
    <Panel
      title="Portfolio & Total HoldCo NAV"
      sub={`${roll.positions.length} positions · ${data.counts.marks} marks · ${data.series.length} NAV snapshots`}
      bodyClassName="p-0"
    >
      <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
        <Cell label="Total NAV" value={dollars(roll.navCents)} />
        <Cell label="1D change" value={dollars(dayDelta)} tone={dayDelta === 0 ? undefined : dayDelta > 0 ? "up" : "down"} />
        <Cell label="Total assets" value={dollars(roll.assetsCents)} />
        <Cell label="Debt" value={dollars(roll.debtCents)} tone="down" />
      </div>

      <table className="w-full border-collapse text-[11px]">
        <tbody>
          {roll.lines.map((line) => (
            <tr key={line.id} className="border-b border-border/50">
              <td className="px-2 py-0.5">{line.label}</td>
              <td className="px-2 py-0.5 text-right font-mono tabular-nums">{dollars(line.valueCents)}</td>
              <td className="px-2 py-0.5 text-right font-mono text-[10px] text-muted-foreground tabular-nums">{bpsPercent(line.weightBps, 1)}</td>
            </tr>
          ))}
          <tr className="border-b border-border bg-foreground/[0.03]">
            <td className="px-2 py-0.5 font-medium">Total assets</td>
            <td className="px-2 py-0.5 text-right font-mono font-medium tabular-nums">{dollars(roll.assetsCents)}</td>
            <td className="px-2 py-0.5 text-right font-mono text-[10px] text-muted-foreground">100%</td>
          </tr>
          <tr className="border-b border-border">
            <td className="px-2 py-0.5 text-down">Less: debt</td>
            <td className="px-2 py-0.5 text-right font-mono text-down tabular-nums">−{dollars(roll.debtCents)}</td>
            <td className="px-2 py-0.5 text-right font-mono text-[10px] text-muted-foreground tabular-nums">{bpsPercent(roll.leverageBps, 1)}</td>
          </tr>
          <tr className="bg-amber/[0.08]">
            <td className="px-2 py-1 font-medium">Total HoldCo NAV</td>
            <td className="px-2 py-1 text-right font-mono font-medium tabular-nums">{dollars(roll.navCents)}</td>
            <td />
          </tr>
        </tbody>
      </table>

      {compact ? null : (
        <div className="border-t border-border">
          <div className="px-2 py-1 font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Largest positions</div>
          <table className="w-full border-collapse text-[11px]">
            <tbody>
              {biggest.map((row) => (
                <tr key={row.id} className="border-b border-border/50 last:border-b-0">
                  <td className="px-2 py-0.5">
                    <span className="truncate">{row.name}</span>
                  </td>
                  <td className="px-2 py-0.5 text-[9px] uppercase text-muted-foreground">{SLEEVES.find((s) => s.id === row.sleeve)?.short ?? row.sleeve}</td>
                  <td className="px-2 py-0.5 text-right font-mono tabular-nums">{dollars(row.valueCents)}</td>
                  <td className="px-2 py-0.5 text-right">
                    <MarkBadge basis={row.basis} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-2 py-1 font-mono text-[9.5px] text-muted-foreground">
        <span>
          Liquid {compactDollars(roll.liquidCents)} · cover {roll.liquidCoverBps === null ? "n/a" : multiple(roll.liquidCoverBps)}
        </span>
        <span className={cn("tabular-nums", toneClass(roll.unrealizedCents))}>
          Unrealised {dollars(roll.unrealizedCents)} ({signedPercent(roll.costCents ? roll.unrealizedCents / roll.costCents : null)})
        </span>
      </div>
    </Panel>
  )
}

function Cell({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="bg-card px-2.5 py-1.5">
      <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">{label}</div>
      <div className={cn("font-mono text-[13px] tabular-nums", tone === "up" ? "text-up" : tone === "down" ? "text-down" : "")}>{value}</div>
    </div>
  )
}

export { Num }
