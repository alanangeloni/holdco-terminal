"use client"

import { cn } from "cn"
import { Meter, Panel, Stat, StatStrip } from "@/components/terminal/kit"
import { compactMoney, money, pct } from "@/lib/format"
import type { PoolSummary } from "@/lib/capital/types"
import { GradeBadge, Rate } from "./kit"

/**
 * The capital pool HUD.
 *
 * Six readings, and the grade that summarises them. The strip is the first thing a
 * reader sees on the desk, so each figure carries the sentence that explains how it
 * was computed: deployable free cash flow, the weighted holdco ROIC, the spread over
 * the configurable hurdle, the cash swept year to date, the grade, and the
 * compounding score behind it.
 */

export function CapitalHud({
  summary,
  onEditHurdles,
}: {
  summary: PoolSummary
  onEditHurdles?: () => void
}) {
  const spread = summary.hurdleSpread
  const spreadTone = spread === null ? "text-muted-foreground" : spread > 0 ? "text-up" : spread < 0 ? "text-down" : "text-muted-foreground"
  return (
    <div className="grid gap-2">
      <StatStrip className="grid-cols-2 xl:grid-cols-6">
        <Stat
          label="Deployable free cash flow"
          value={<span className="font-mono tabular-nums text-amber">{compactMoney(summary.deployableCash)}</span>}
          sub="waiting for a decision"
          hint="The pool the holdco can deploy without touching an operating company's reserve."
        />
        <Stat
          label="Weighted holdco ROIC"
          value={<span className={cn("font-mono tabular-nums", summary.roic === null ? "text-muted-foreground" : summary.roic >= summary.targetRoic ? "text-up" : "text-down")}>{summary.roic === null ? "—" : pct(summary.roic, 1)}</span>}
          sub={`${compactMoney(summary.totalOwnerEarnings)} on ${compactMoney(summary.totalCapitalEmployed)}`}
          hint="Owner earnings summed across the portfolio, over capital employed summed across the portfolio."
        />
        <Stat
          label="Hurdle spread"
          value={<span className={cn("font-mono tabular-nums", spreadTone)}>{spread === null ? "—" : `${spread > 0 ? "+" : ""}${pct(spread, 1)}`}</span>}
          sub={`vs ${pct(summary.targetRoic, 0)} ROIC · ${pct(summary.targetIrr, 0)} IRR`}
          hint="The weighted ROIC less the holdco's own target. Positive means the pool is earning its keep."
        />
        <Stat
          label="Cash swept YTD"
          value={<span className="font-mono tabular-nums">{compactMoney(summary.sweptYtd + summary.dividendsYtd)}</span>}
          sub={`${compactMoney(summary.sweptYtd)} sweeps · ${compactMoney(summary.dividendsYtd)} dividends`}
          hint="Settled sweeps and dividends in the current calendar year."
        />
        <Stat
          label="Compounding score"
          value={
            <span className="flex items-baseline gap-2">
              <span className="font-mono tabular-nums text-lg">{summary.compoundingScore}</span>
              <span className="font-mono text-[10px] text-muted-foreground">/100</span>
            </span>
          }
          sub="return, sweep, powder, quality"
          hint="Four readings, each capped, so one strong year cannot carry a pool that is not compounding."
        />
        <Stat
          label="Capital allocation grade"
          value={<GradeBadge grade={summary.grade} score={summary.compoundingScore} size="lg" />}
          sub={gradeWord(summary.grade)}
          hint="S at 80 and above, A at 65, B at 48, C below."
        />
      </StatStrip>

      <Panel
        title="Grade Components"
        sub="Four readings against their caps. The score is the sum; the grade is the band it falls in."
        action={
          onEditHurdles ? (
            <button
              type="button"
              onClick={onEditHurdles}
              className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber"
            >
              Set hurdles
            </button>
          ) : null
        }
      >
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {summary.factors.map((factor) => (
            <div key={factor.label} className="border border-border bg-background/40 px-2 py-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[10px] text-muted-foreground" title={factor.label}>
                  {factor.label}
                </span>
                <span className="font-mono text-[10px] tabular-nums">
                  {factor.points}/{factor.max}
                </span>
              </div>
              <div className="mt-1">
                <Meter value={(factor.points / factor.max) * 100} tone={factor.points / factor.max >= 0.6 ? "up" : factor.points / factor.max >= 0.3 ? "warn" : "down"} />
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 grid gap-1 border-t border-border pt-2 font-mono text-[9.5px] text-muted-foreground sm:grid-cols-3">
          <span>
            Owner earnings <span className="text-foreground">{money(summary.totalOwnerEarnings)}</span>
          </span>
          <span>
            Capital employed <span className="text-foreground">{money(summary.totalCapitalEmployed)}</span>
          </span>
          <span>
            Out downstream <span className="text-foreground">{money(summary.downstreamOutstanding)}</span>
          </span>
        </div>
      </Panel>
    </div>
  )
}

function gradeWord(grade: PoolSummary["grade"]) {
  if (grade === "S") return "Compounding with discipline"
  if (grade === "A") return "Earning its capital"
  if (grade === "B") return "Working, not compounding"
  return "Capital is idle or mispriced"
}

/** The hurdle editor, shown when a reader presses "Set hurdles". */
export function HurdleEditor({
  targetRoic,
  targetIrr,
  deployableCash,
  onSave,
  onCancel,
}: {
  targetRoic: number
  targetIrr: number
  deployableCash: number
  onSave: (values: { targetRoic: number; targetIrr: number; deployableCash: number }) => void
  onCancel: () => void
}) {
  return (
    <Panel title="Hurdles and dry powder" sub="The standard every deployment is held to. Changing it changes every verdict on the desk.">
      <form
        className="grid gap-2 sm:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          onSave({
            targetRoic: Number(data.get("roic")) / 100,
            targetIrr: Number(data.get("irr")) / 100,
            deployableCash: Number(data.get("cash")),
          })
        }}
      >
        <label className="grid gap-1">
          <span className="text-[10px] tracking-wider text-amber uppercase">Target ROIC %</span>
          <input name="roic" type="number" min={0} max={100} step={0.5} defaultValue={(targetRoic * 100).toFixed(1)} className="h-7 border border-input bg-transparent px-2 font-mono text-xs" />
        </label>
        <label className="grid gap-1">
          <span className="text-[10px] tracking-wider text-amber uppercase">Target IRR %</span>
          <input name="irr" type="number" min={0} max={100} step={0.5} defaultValue={(targetIrr * 100).toFixed(1)} className="h-7 border border-input bg-transparent px-2 font-mono text-xs" />
        </label>
        <label className="grid gap-1">
          <span className="text-[10px] tracking-wider text-amber uppercase">Deployable cash</span>
          <input name="cash" type="number" min={0} step={50_000} defaultValue={deployableCash} className="h-7 border border-input bg-transparent px-2 font-mono text-xs" />
        </label>
        <div className="flex items-end gap-1">
          <button type="submit" className="h-7 border border-amber bg-amber px-2.5 font-mono text-[10px] tracking-wider text-primary-foreground uppercase">
            Save
          </button>
          <button type="button" onClick={onCancel} className="h-7 border border-border px-2.5 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-foreground">
            Cancel
          </button>
        </div>
      </form>
    </Panel>
  )
}

export { Rate }
