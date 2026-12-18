"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { cn } from "cn"
import { Panel, Tag, TermTable, StatStrip, Stat, Num, type Column, type Tone } from "@/components/terminal/kit"
import { money, compactMoney, pct } from "@/lib/format"

/**
 * The Books kit. It is built from the same primitives the rest of the terminal
 * uses — Panel, TermTable, StatStrip, Tag — so a Books screen is a new surface, not
 * a second design language. Nothing here restyles a shared component.
 */

export { Panel, Tag, TermTable, StatStrip, Stat, Num }
export type { Column, Tone }

/** Money in minor units, rendered by the terminal's own formatter. */
export function Cash({ minor, signed = false, className }: { minor: number | null | undefined; signed?: boolean; className?: string }) {
  if (minor === null || minor === undefined || Number.isNaN(minor)) {
    return <span className="font-mono tabular-nums text-muted-foreground">—</span>
  }
  const tone = signed ? (minor > 0 ? "text-up" : minor < 0 ? "text-down" : "") : minor < 0 ? "text-down" : ""
  return <span className={cn("font-mono tabular-nums", tone, className)}>{money(minor / 100)}</span>
}

export function Compact({ minor }: { minor: number }) {
  return <span className="font-mono tabular-nums">{compactMoney(minor / 100)}</span>
}

export function Qty({ milli }: { milli: number }) {
  const whole = Math.trunc(milli / 1000)
  const frac = Math.abs(milli % 1000)
  return (
    <span className="font-mono tabular-nums">
      {whole}
      {frac ? `.${String(frac).padStart(3, "0").replace(/0+$/, "")}` : ""}
    </span>
  )
}

/** A period as the terminal writes months: Sep 2026. */
export function Period({ period }: { period: string }) {
  const [year, month] = period.split("-")
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  const name = names[Number(month) - 1]
  return (
    <span className="font-mono text-[11px] tracking-wide">
      {name} {year}
    </span>
  )
}

export const DOC_TONE: Record<string, Tone> = {
  draft: "neutral",
  open: "info",
  partial: "warn",
  paid: "up",
  void: "down",
  sent: "info",
  accepted: "up",
  declined: "down",
  converted: "up",
  imported: "warn",
  matched: "up",
  categorized: "info",
  excluded: "neutral",
  completed: "up",
  closed: "neutral",
}

export function Status({ status }: { status: string }) {
  return <Tag tone={DOC_TONE[status] ?? "neutral"}>{status}</Tag>
}

/**
 * A signed variance. Green when it is what the reader wants, red when it is not.
 * For a revenue line, more is better; for a cost line, less is better. Callers say
 * which, so the colour never lies about the direction.
 */
export function Variance({ value, goodWhenPositive = true }: { value: number; goodWhenPositive?: boolean }) {
  const good = goodWhenPositive ? value >= 0 : value <= 0
  return <span className={cn("font-mono tabular-nums", value === 0 ? "text-muted-foreground" : good ? "text-up" : "text-down")}>{money(value / 100)}</span>
}

/** The bar a report row carries: magnitude only, in the palette's up, down, or accent tone. */
export function Bar({ value, max, tone = "accent" }: { value: number; max: number; tone?: "accent" | "up" | "down" }) {
  const width = max > 0 ? Math.min(100, (Math.abs(value) / max) * 100) : 0
  // Green for up, red for down, otherwise the accent. Never blue: nothing
  // directional in this terminal is allowed to read as blue.
  const fill = tone === "down" ? "var(--down)" : tone === "up" ? "var(--up)" : "var(--amber)"
  return (
    <span className="relative block h-1 w-full bg-border">
      <span className="absolute inset-y-0 left-0" style={{ width: `${width}%`, background: fill }} />
    </span>
  )
}

export interface KpiItem {
  label: string
  value: ReactNode
  sub?: ReactNode
  hint?: string
  delta?: ReactNode
  deltaTone?: "up" | "down" | "flat"
  /**
   * The colour of the two-pixel rule down the tile's left edge. It turns amber on
   * hover regardless, which is what makes a strip of six read as one instrument.
   */
  accent?: "amber" | "up" | "down" | "muted"
}

/** The figure strip at the top of a Books desk. */
export function Kpis({ items }: { items: KpiItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-3 xl:grid-cols-6">
      {items.map((item) => {
        const accent = item.accent ?? (item.deltaTone === "up" ? "up" : item.deltaTone === "down" ? "down" : "muted")
        const rule = accent === "up" ? "var(--up)" : accent === "down" ? "var(--down)" : accent === "amber" ? "var(--amber)" : "var(--border)"
        return (
          <div key={item.label} className="group relative min-w-0 bg-card px-2.5 py-2 pl-3">
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 w-[2px] transition-colors duration-150 group-hover:bg-amber"
              style={{ background: rule }}
            />
            <Stat label={item.label} value={item.value} sub={item.sub} hint={item.hint} delta={item.delta} deltaTone={item.deltaTone} />
          </div>
        )
      })}
    </div>
  )
}

/** A compact sub-navigation for the Books sections. */
export function BooksTabs({ tabs, active }: { tabs: { href: string; label: string; count?: number }[]; active: string }) {
  return (
    <div className="no-print flex flex-wrap gap-px border border-border bg-border">
      {tabs.map((tab) => {
        const on = tab.href === active
        return (
          <Link
            key={tab.href}
            href={tab.href}
            data-active={on ? "true" : "false"}
            className={cn(
              "px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
              on ? "bg-amber text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.count !== undefined ? <span className="ml-1 opacity-70">{tab.count}</span> : null}
          </Link>
        )
      })}
    </div>
  )
}

/** A labelled figure used inside a detail card. */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0" title={hint}>
      <div className="text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">{label}</div>
      <div className="mt-0.5 truncate text-xs">{children}</div>
    </div>
  )
}

/** A "coming soon" panel. It carries no numbers, because there is nothing behind it. */
export function ComingSoon({ title, what, why, children }: { title: string; what: string; why: string; children?: ReactNode }) {
  return (
    <div className="border border-dashed border-border bg-card/60 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Tag tone="warn">Coming soon</Tag>
        <span className="text-xs font-medium">{title}</span>
      </div>
      <p className="mt-1 max-w-2xl text-xs text-muted-foreground">{what}</p>
      <p className="mt-1 max-w-2xl text-[11px] text-muted-foreground">{why}</p>
      {children}
    </div>
  )
}

export function Money({ minor }: { minor: number }) {
  return <span className="font-mono tabular-nums">{money(minor / 100)}</span>
}

export function Pct({ value, digits = 1 }: { value: number; digits?: number }) {
  return <span className="font-mono tabular-nums">{pct(value, digits)}</span>
}

/** A statement-style row set rendered through the terminal's own table. */
export function StatementRows({
  rows,
  columns,
  total,
}: {
  rows: { label: string; kind?: "line" | "subtotal" | "total" | "net" | "memo"; values: Record<string, ReactNode> }[]
  columns: { key: string; label: string }[]
  total?: { label: string; values: Record<string, ReactNode> }
}) {
  const kindClass: Record<string, string> = {
    subtotal: "bg-foreground/[0.03] font-medium",
    total: "bg-amber/[0.06] font-medium",
    net: "bg-amber/[0.1] font-semibold text-amber",
    memo: "text-muted-foreground",
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 border-b border-border bg-card px-2 py-1.5 text-left text-[9.5px] tracking-[0.1em] text-amber uppercase">Line</th>
            {columns.map((column) => (
              <th key={column.key} className="border-b border-border bg-card px-2 py-1.5 text-right text-[9.5px] tracking-[0.1em] whitespace-nowrap text-amber uppercase">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            // A statement can legitimately repeat a line label across sections — two
            // accounts called "Accounts Payable" is normal in a cash flow — so the key
            // carries the position as well as the label.
            <tr key={`${row.label}-${index}`} className={cn("border-b border-border/50 hover:bg-muted", row.kind ? kindClass[row.kind] : "")}>
              <td className="sticky left-0 z-[1] bg-card px-2 py-1 text-left whitespace-nowrap">{row.label}</td>
              {columns.map((column) => (
                <td key={column.key} className="px-2 py-1 text-right font-mono tabular-nums whitespace-nowrap">
                  {row.values[column.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {total ? (
          <tfoot>
            <tr className="border-t border-border bg-amber/[0.08]">
              <td className="sticky left-0 z-[1] bg-card px-2 py-1 text-left font-medium">{total.label}</td>
              {columns.map((column) => (
                <td key={column.key} className="px-2 py-1 text-right font-mono font-medium tabular-nums whitespace-nowrap">
                  {total.values[column.key] ?? "—"}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  )
}
