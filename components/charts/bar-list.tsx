"use client"

import type { ReactNode } from "react"
import { cn } from "cn"
import { safeCategorical } from "@/lib/chart-colors"
import { formatValueFull, type ValueKind } from "@/lib/chart-model"
import { PALETTE } from "./theme"

/**
 * The thin track breakdown.
 *
 * One row per item: a label, the value, the share, and a three-pixel track under
 * them. It is the right shape for a liquidity ladder, an allocation split or a
 * concentration list, because at terminal density a bar chart of six rows is a lot
 * of ink for six numbers.
 *
 * The track is a track, not a chart: no axis, no grid, no library. A row that is
 * being hovered raises its own bar and dims nothing else, because a breakdown is
 * read one line at a time.
 */

export interface BarListRow {
  label: string
  value: number
  /** A short trailing note, e.g. `T+0` or `2.1x cover`. */
  note?: ReactNode
  /** A categorical override; sanitised through `safeCategorical`. */
  color?: string
  /** Show the value in a directional tone instead of the neutral ink. */
  tone?: "up" | "down" | "neutral"
}

export interface BarListProps {
  rows: BarListRow[]
  /** Format the right-hand figure. Defaults to the compact money form. */
  format?: (value: number) => string
  /** The unit the values are read in, used by the default formatter. */
  kind?: ValueKind
  currency?: string
  /** Print the share of the total beside the value. On by default. */
  share?: boolean
  /** A scale ceiling. Defaults to the largest row, so the top row fills the track. */
  max?: number
  /** A reference mark, e.g. the median or a target. */
  marker?: { value: number; label: string }
  empty?: string
  className?: string
  /** Colour the tracks by palette slot rather than one amber track. */
  categorical?: boolean
  /** A click on a row. */
  onSelect?: (row: BarListRow, index: number) => void
}

/** `43%` — whole percent for a share, because a breakdown has no room for a decimal. */
export function barShareText(value: number, total: number) {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return "—"
  const share = (Math.abs(value) / total) * 100
  if (share > 0 && share < 0.5) return "<1%"
  return `${Math.round(share)}%`
}

export function BarList({
  rows,
  format,
  kind = "money",
  currency = "USD",
  share = true,
  max,
  marker,
  empty = "Nothing to break down yet.",
  className,
  categorical = false,
  onSelect,
}: BarListProps) {
  if (!rows.length) return <p className={cn("px-1 py-4 text-xs text-muted-foreground", className)}>{empty}</p>
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0)
  const ceiling = Math.max(
    max ?? 0,
    ...rows.map((row) => Math.abs(row.value)),
    marker ? Math.abs(marker.value) : 0,
    1,
  )
  const text = format ?? ((value: number) => formatValueFull(value, kind, currency))

  return (
    <div className={cn("flex flex-col", className)}>
      {rows.map((row, index) => {
        const width = Math.max(0, Math.min(100, (Math.abs(row.value) / ceiling) * 100))
        const fill =
          row.tone === "up"
            ? "var(--up)"
            : row.tone === "down"
              ? "var(--down)"
              : categorical
                ? safeCategorical(PALETTE, index)
                : "var(--amber)"
        return (
          <div
            key={`${row.label}-${index}`}
            className={cn("group grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-2 py-1", onSelect ? "cursor-pointer" : undefined)}
            onClick={onSelect ? () => onSelect(row, index) : undefined}
            onKeyDown={
              onSelect
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault()
                      onSelect(row, index)
                    }
                  }
                : undefined
            }
            role={onSelect ? "button" : undefined}
            tabIndex={onSelect ? 0 : undefined}
            title={typeof row.note === "string" ? row.note : undefined}
          >
            <span className="truncate text-[11px]" title={row.label}>
              {row.label}
            </span>
            <span
              className={cn(
                "shrink-0 font-mono text-[11px] tabular-nums",
                row.tone === "up" ? "text-up" : row.tone === "down" ? "text-down" : undefined,
              )}
            >
              {text(row.value)}
            </span>
            <span className="w-9 shrink-0 text-right font-mono text-[9.5px] tabular-nums text-muted-foreground">
              {share ? barShareText(row.value, total) : null}
            </span>
            <span className="col-span-3 relative mt-0.5 block h-[3px] bg-border/70" aria-hidden>
              <span
                className="absolute inset-y-0 left-0 transition-[width,opacity] duration-200 group-hover:opacity-90"
                style={{ width: `${width}%`, background: fill }}
              />
              {marker ? (
                <span
                  className="absolute -top-[3px] h-[9px] w-px bg-foreground/70"
                  style={{ left: `${Math.max(0, Math.min(100, (Math.abs(marker.value) / ceiling) * 100))}%` }}
                  title={marker.label}
                />
              ) : null}
            </span>
            {row.note ? <span className="col-span-3 font-mono text-[9px] text-muted-foreground">{row.note}</span> : null}
          </div>
        )
      })}
    </div>
  )
}
