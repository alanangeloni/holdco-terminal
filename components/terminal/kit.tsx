"use client"

import type { ReactNode } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { grainLabel } from "@/lib/grain"
import type { Span } from "@/lib/types"
import { compactMoney, money, pct, signedPct } from "@/lib/format"

export function Panel({
  title,
  action,
  children,
  className,
  bodyClassName,
  sub,
  flush,
}: {
  title?: string
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  sub?: ReactNode
  flush?: boolean
}) {
  return (
    <section className={cn("min-w-0 border border-border bg-card", className)}>
      {title || action ? (
        <header className="flex items-center justify-between gap-3 border-b border-border px-2.5 py-1.5">
          <div className="min-w-0">
            <h2 className="text-[11px] font-medium tracking-[0.16em] text-amber uppercase">{title}</h2>
            {sub ? <div className="mt-0.5 truncate text-[10px] text-muted-foreground">{sub}</div> : null}
          </div>
          {action}
        </header>
      ) : null}
      <div className={cn(flush ? "p-0" : "p-2", bodyClassName)}>{children}</div>
    </section>
  )
}

export function PageHead({
  kicker,
  title,
  job,
  lede,
  actions,
  meta,
}: {
  kicker: string
  title: string
  job?: string
  lede?: string
  actions?: ReactNode
  meta?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-3 py-2.5">
      <div className="min-w-0">
        <div className="text-[10px] tracking-[0.18em] text-amber uppercase">{kicker}</div>
        <h1 className="truncate text-lg font-medium tracking-tight">{title}</h1>
        {job ? <p className="max-w-3xl text-xs">{job}</p> : null}
        {lede ? <p className="max-w-3xl text-xs text-muted-foreground">{lede}</p> : null}
        {meta ? <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">{meta}</div> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-2 py-6 text-sm text-muted-foreground">{children}</p>
}

export function Num({
  value,
  kind = "money",
  signed = false,
  currency = "USD",
  className,
}: {
  value: number | null | undefined
  kind?: "money" | "compact" | "pct" | "num"
  signed?: boolean
  currency?: string
  className?: string
}) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span className="font-mono tabular-nums text-muted-foreground">—</span>
  }
  const text =
    kind === "pct"
      ? signed
        ? signedPct(value)
        : pct(value)
      : kind === "compact"
        ? compactMoney(value, currency)
        : kind === "num"
          ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value)
          : money(value, currency)
  const tone = signed ? (value > 0 ? "text-up" : value < 0 ? "text-down" : "") : value < 0 && kind !== "pct" ? "text-down" : ""
  return <span className={cn("font-mono tabular-nums", tone, className)}>{text}</span>
}

export function SpanToggle({ value, onChange }: { value: Span; onChange: (span: Span) => void }) {
  const spans: Span[] = ["1M", "Q", "3M", "6M", "12M", "ALL"]
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="span-toggle flex flex-wrap border border-border">
        {spans.map((span) => (
          <button
            key={span}
            type="button"
            aria-pressed={value === span}
            onClick={() => onChange(span)}
            className={cn(
              "px-2 py-1 font-mono text-[10px] tracking-wider",
              value === span ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {span}
          </button>
        ))}
      </div>
      <span className="font-mono text-[10px] tracking-wider text-muted-foreground" title="Days and weeks are split from the closed month and add back to it.">
        {grainLabel(value)}
      </span>
    </div>
  )
}

export type Tone = "neutral" | "up" | "down" | "warn" | "info" | "accent"

const TONE_CLASS: Record<Tone, string> = {
  neutral: "border-border text-muted-foreground",
  up: "border-up/50 text-up",
  down: "border-down/50 text-down",
  warn: "border-amber/50 text-amber",
  info: "border-steel/60 text-steel",
  accent: "border-amber bg-amber/10 text-amber",
}

/** A terminal-style chip. Tones stay inside the palette so styles keep working. */
export function Tag({ children, tone = "neutral", className, title }: { children: ReactNode; tone?: Tone; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn("inline-flex items-center gap-1 border px-1.5 py-px font-mono text-[9.5px] tracking-[0.1em] uppercase", TONE_CLASS[tone], className)}
    >
      {children}
    </span>
  )
}

export function Stat({
  label,
  value,
  sub,
  delta,
  deltaTone,
  hint,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  delta?: ReactNode
  deltaTone?: "up" | "down" | "flat"
  hint?: string
}) {
  return (
    <div className="min-w-0" title={hint}>
      <div className="text-[9.5px] tracking-[0.16em] text-muted-foreground uppercase">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-1.5">
        <span className="truncate text-[15px] leading-tight">{value}</span>
        {delta ? (
          <span
            className={cn(
              "font-mono text-[10px]",
              deltaTone === "up" ? "text-up" : deltaTone === "down" ? "text-down" : "text-muted-foreground",
            )}
          >
            {delta}
          </span>
        ) : null}
      </div>
      {sub ? <div className="truncate font-mono text-[10px] text-muted-foreground">{sub}</div> : null}
    </div>
  )
}

/** The dense figure strip the reference builds use at the top of a desk. */
export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-3 xl:grid-cols-6", className)}>
      {Array.isArray(children) ? children.map((child, index) => <div key={index} className="min-w-0 bg-card px-2.5 py-2">{child}</div>) : <div className="bg-card px-2.5 py-2">{children}</div>}
    </div>
  )
}

export function Meter({ value, tone = "accent", height = 4, title }: { value: number; tone?: Tone; height?: number; title?: string }) {
  const fill = tone === "up" ? "var(--up)" : tone === "down" ? "var(--down)" : tone === "warn" ? "var(--amber)" : tone === "info" ? "var(--steel)" : "var(--amber)"
  return (
    <div className="w-full bg-border" style={{ height }} title={title}>
      <div style={{ width: `${Math.max(0, Math.min(100, value))}%`, height, background: fill }} />
    </div>
  )
}

export interface Column<T> {
  key: string
  header: string
  /** `right` renders as tabular money/number, which is the terminal default. */
  align?: "left" | "right"
  width?: string
  className?: string
  render: (row: T, index: number) => ReactNode
}

export function TermTable<T>({
  rows,
  columns,
  empty,
  getKey,
  dense,
  maxHeight,
  onRow,
  footer,
}: {
  rows: T[]
  columns: Column<T>[]
  empty: string
  getKey: (row: T) => string
  dense?: boolean
  maxHeight?: number
  onRow?: (row: T) => void
  footer?: ReactNode
}) {
  if (!rows.length) return <Empty>{empty}</Empty>
  return (
    <div className="overflow-x-auto" style={maxHeight ? { maxHeight, overflowY: "auto" } : undefined}>
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
            {columns.map((column) => (
              <th
                key={column.key}
                style={column.width ? { width: column.width } : undefined}
                className={cn(
                  "border-b border-border bg-card px-2 font-medium whitespace-nowrap",
                  dense ? "py-1" : "py-1.5",
                  column.align === "right" ? "text-right" : "text-left",
                  column.className,
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={getKey(row)}
              onClick={onRow ? () => onRow(row) : undefined}
              className={cn(
                "border-b border-border/60",
                index % 2 === 1 ? "bg-foreground/[0.015]" : "",
                onRow ? "cursor-pointer" : "",
                "hover:bg-muted focus-within:bg-muted",
              )}
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(
                    "align-top",
                    dense ? "px-2 py-1" : "px-2 py-1.5",
                    column.align === "right" ? "text-right font-mono tabular-nums whitespace-nowrap" : "text-left",
                    column.className,
                  )}
                >
                  {column.render(row, index)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer ? <tfoot className="bg-muted/40 font-medium">{footer}</tfoot> : null}
      </table>
    </div>
  )
}

export function MiniActions({ onEdit, onDelete }: { onEdit?: () => void; onDelete?: () => void }) {
  return (
    <div className="flex justify-end gap-1">
      {onEdit ? (
        <Button type="button" size="xs" variant="ghost" onClick={onEdit}>
          Edit
        </Button>
      ) : null}
      {onDelete ? (
        <Button type="button" size="xs" variant="ghost" className="text-down" onClick={onDelete}>
          Del
        </Button>
      ) : null}
    </div>
  )
}

/** A horizontal bar list. Cheaper than a chart and reads better at terminal density. */
export function BarList({
  rows,
  format = (value) => compactMoney(value),
  empty = "Nothing to show.",
  marker,
}: {
  rows: { label: string; value: number; tone?: Tone; note?: string }[]
  format?: (value: number) => string
  empty?: string
  marker?: { value: number; label: string }
}) {
  if (!rows.length) return <Empty>{empty}</Empty>
  const max = Math.max(...rows.map((row) => Math.abs(row.value)), marker ? Math.abs(marker.value) : 0, 1)
  return (
    <div className="flex flex-col">
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 py-1">
          <span className="truncate text-xs" title={row.label}>
            {row.label}
          </span>
          <span className="font-mono text-[11px] tabular-nums">{format(row.value)}</span>
          <span className="col-span-2 relative h-1 bg-border">
            <span
              className="absolute inset-y-0 left-0"
              style={{
                width: `${(Math.abs(row.value) / max) * 100}%`,
                background:
                  row.tone === "down"
                    ? "var(--down)"
                    : row.tone === "up"
                      ? "var(--up)"
                      : row.tone === "info"
                        ? "var(--steel)"
                        : row.tone === "warn"
                          ? "var(--amber)"
                          : "var(--amber)",
              }}
            />
            {marker ? (
              <span
                className="absolute -top-1 h-3 w-px bg-foreground/70"
                style={{ left: `${(Math.abs(marker.value) / max) * 100}%` }}
                title={marker.label}
              />
            ) : null}
          </span>
          {row.note ? <span className="col-span-2 font-mono text-[9.5px] text-muted-foreground">{row.note}</span> : null}
        </div>
      ))}
    </div>
  )
}

/**
 * A statement table with period columns, subtotals, and tabular figures — the
 * pattern the reference builds use for a P&L over several months.
 */
export function StatementTable({
  columns,
  rows,
  total,
  empty,
}: {
  columns: { key: string; label: string; note?: string }[]
  rows: { label: string; kind?: "line" | "subtotal" | "total" | "net" | "memo"; values: Record<string, ReactNode>; last?: ReactNode }[]
  total?: { label: string; values: Record<string, ReactNode> }
  empty?: string
}) {
  if (!rows.length) return <Empty>{empty ?? "No months in this window."}</Empty>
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
            <th className="sticky left-0 z-10 border-b border-border bg-card px-2 py-1.5 text-left text-[9.5px] tracking-[0.1em] text-amber uppercase">
              Line item
            </th>
            {columns.map((column) => (
              <th
                key={column.key}
                className="border-b border-border bg-card px-2 py-1.5 text-right text-[9.5px] tracking-[0.1em] whitespace-nowrap text-amber uppercase"
                title={column.note}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className={cn("border-b border-border/50 hover:bg-muted", row.kind ? kindClass[row.kind] : "")}>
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

/** Tabs styled for the terminal, used where the shadcn tabs would be too tall. */
export function SegTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; count?: number }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-wrap border border-border">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
            value === option.value ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
          {option.count !== undefined ? <span className="ml-1 opacity-70">{option.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function FilterChip({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
        on ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  )
}
