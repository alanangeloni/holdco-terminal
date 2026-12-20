"use client"

import type { ReactNode } from "react"
import { Num } from "@/components/terminal/kit"
import { pct } from "@/lib/format"
import type { Snapshot } from "@/lib/view"

interface Cell {
  label: string
  value: ReactNode
  sub?: ReactNode
  hint?: string
}

/**
 * The headline figure grid. Every cell keeps its own label and sub-figure; the
 * layout only changes grouping so the eye reads profit, then cash, then book.
 */
export function Lattice({ snap }: { snap: Snapshot }) {
  const profit: Cell[] = [
    { label: "REV", value: <Num value={snap.revenue} />, sub: <Num value={snap.momRevenue} kind="pct" signed />, hint: "Revenue this close, with the month-over-month change." },
    { label: "GP", value: <Num value={snap.grossProfit} />, hint: "Revenue less cost of revenue." },
    { label: "GM%", value: <Num value={snap.grossMargin} kind="pct" />, hint: "Gross profit divided by revenue." },
    { label: "OI", value: <Num value={snap.operatingIncome} signed />, hint: "Gross profit less operating expense." },
    { label: "NI", value: <Num value={snap.netIncome} signed />, sub: <Num value={snap.momNetIncome} kind="pct" signed />, hint: "Net income after interest and tax." },
    { label: "OE", value: <Num value={snap.ownerEarnings} signed />, hint: "Net income plus depreciation less maintenance capex." },
    { label: "ROC", value: <Num value={snap.returnOnCapital} kind="pct" />, hint: "Owner earnings annualised over capital employed." },
    { label: "NM%", value: <Num value={snap.netMargin} kind="pct" />, hint: "Net income divided by revenue." },
  ]
  const cash: Cell[] = [
    { label: "CASH", value: <Num value={snap.cash} />, hint: "Closing cash from the balance sheet." },
    { label: "RUNWAY", value: <span className="font-mono tabular-nums">{snap.runway === null ? "n/m" : `${snap.runway.toFixed(1)} mo`}</span>, hint: "Cash divided by the trailing three-month burn." },
    { label: "AR", value: <Num value={snap.ar} />, hint: "Accounts receivable at the close." },
    { label: "AP", value: <Num value={snap.ap} />, hint: "Accounts payable at the close." },
  ]
  const book: Cell[] = [
    { label: "SESS", value: <Num value={snap.sessions} kind="num" />, hint: "Site sessions across the portfolio." },
    { label: "CONV", value: <span className="font-mono tabular-nums">{pct(snap.convRate)}</span>, hint: "Goal conversions divided by sessions." },
    { label: "FOLLOWERS", value: <Num value={snap.followers} kind="num" />, hint: "Followers counted across every platform." },
    { label: "BOOK", value: <Num value={snap.book} />, hint: "Book value of the assets on the register." },
    { label: "HEADCOUNT", value: <span className="font-mono tabular-nums">{snap.headcount}</span>, hint: "Active people and agents allocated to these companies." },
  ]

  const groups: { label: string; cells: Cell[]; columns: string }[] = [
    { label: "Profit", cells: profit, columns: "grid-cols-2 sm:grid-cols-4" },
    { label: "Cash", cells: cash, columns: "grid-cols-2 sm:grid-cols-4" },
    { label: "Book", cells: book, columns: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-5" },
  ]

  return (
    <div className="lattice grid gap-px border border-border bg-border xl:grid-cols-[1.6fr_0.8fr_1fr]">
      {groups.map((group) => (
        <div key={group.label} className="bg-card">
          <div className="border-b border-border/70 px-2.5 py-1 text-[9px] tracking-[0.18em] text-muted-foreground uppercase">{group.label}</div>
          <div className={`grid gap-px bg-border ${group.columns}`}>
            {group.cells.map((cell) => (
              <div key={cell.label} className="bg-card px-2.5 py-1.5" title={cell.hint}>
                <div className="text-[9.5px] tracking-[0.14em] text-amber uppercase">{cell.label}</div>
                <div className="mt-0.5 text-sm leading-tight">{cell.value}</div>
                {cell.sub ? <div className="text-[10px] text-muted-foreground">{cell.sub}</div> : <div className="h-3" />}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
