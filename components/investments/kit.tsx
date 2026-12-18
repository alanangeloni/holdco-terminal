"use client"

import type { ReactNode } from "react"
import { cn } from "cn"
import { money, pct } from "@/lib/format"
import type { MarkBasis } from "@/lib/investments/types"

/**
 * The portfolio desk's own kit.
 *
 * Built from the same primitives the rest of the terminal uses — Panel, TermTable,
 * Tag, Num — so the portfolio is a new surface rather than a second design language.
 * Nothing here restyles a shared component, and nothing in this folder edits
 * `components/charts/*`, so the parallel chart pass can merge cleanly.
 */

/** Cents to a whole-dollar string. The portfolio never prints cents on a total. */
export function dollars(cents: number | null | undefined) {
  return money((cents ?? 0) / 100)
}

/** Cents to a compact string, for a KPI card where a full figure will not fit. */
export function compactDollars(cents: number | null | undefined) {
  const value = (cents ?? 0) / 100
  const abs = Math.abs(value)
  const sign = value < 0 ? "-" : ""
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(3)}B`
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`
  return `${sign}$${abs.toFixed(0)}`
}

/** Basis points to a percentage string. */
export function bpsPercent(bps: number | null | undefined, digits = 2) {
  if (bps === null || bps === undefined) return "—"
  return `${(bps / 100).toFixed(digits)}%`
}

/** Basis points of a multiple to a `1.85×` string. */
export function multiple(bps: number | null | undefined) {
  if (bps === null || bps === undefined) return "—"
  return `${(bps / 10_000).toFixed(2)}×`
}

/** Green for up, red for down, muted for flat. Never used as a category colour. */
export function toneClass(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return "text-muted-foreground"
  return value > 0 ? "text-up" : "text-down"
}

export function signedPercent(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  const body = pct(value, digits)
  return value > 0 ? `+${body}` : body
}

const BASIS_LABEL: Record<MarkBasis, string> = {
  market: "Market",
  formula: "Formula",
  round: "Round",
  manual: "Manual",
}

/**
 * The mark-basis badge.
 *
 * A reader should be able to tell at a glance whether a figure came from a live
 * market, a formula over the close, a priced round, or someone's judgement. The badge
 * is deliberately not coloured by direction — a manual mark is not worse than a
 * market one — so it uses the neutral and accent tones rather than up/down.
 */
export function MarkBadge({ basis, at, title }: { basis: MarkBasis; at?: string; title?: string }) {
  const tone =
    basis === "market"
      ? "border-up/40 text-up"
      : basis === "formula"
        ? "border-amber/45 text-amber"
        : basis === "round"
          ? "border-foreground/25 text-foreground"
          : "border-border text-muted-foreground"
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span
        className={cn("inline-flex items-center border px-1 py-px font-mono text-[9px] tracking-[0.1em] uppercase", tone)}
        title={title ?? `${BASIS_LABEL[basis]} mark`}
      >
        {BASIS_LABEL[basis]}
      </span>
      {at ? <span className="font-mono text-[9px] text-muted-foreground">{at}</span> : null}
    </span>
  )
}

/**
 * A KPI card.
 *
 * The 2px left accent is the only decoration; it turns amber on hover, which is the
 * one cue that the card is a link into the sleeve it summarises. The value is the
 * headline and the sub is where the second reading lives, so a card never has to
 * choose between a total and the detail behind it.
 */
export function KpiCard({
  label,
  value,
  sub,
  delta,
  deltaTone = "muted",
  onClick,
  active,
  hint,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  delta?: ReactNode
  deltaTone?: "up" | "down" | "muted"
  onClick?: () => void
  active?: boolean
  hint?: string
}) {
  const body = (
    <>
      <div className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-1.5">
        <span className="truncate font-mono text-[17px] leading-none tabular-nums">{value}</span>
        {delta ? (
          <span
            className={cn(
              "shrink-0 font-mono text-[10px] tabular-nums",
              deltaTone === "up" ? "text-up" : deltaTone === "down" ? "text-down" : "text-muted-foreground",
            )}
          >
            {delta}
          </span>
        ) : null}
      </div>
      {sub ? <div className="mt-0.5 truncate font-mono text-[9.5px] text-muted-foreground">{sub}</div> : null}
    </>
  )
  const shell = cn(
    "group relative min-w-0 bg-card px-2.5 py-2 text-left transition-colors",
    active ? "bg-amber/[0.06]" : "",
    onClick ? "cursor-pointer hover:bg-muted" : "",
  )
  return (
    <div className={shell} title={hint} onClick={onClick} role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault()
                onClick()
              }
            }
          : undefined
      }
    >
      <span
        aria-hidden
        className={cn("absolute inset-y-0 left-0 w-[2px] transition-colors", active ? "bg-amber" : "bg-amber/45 group-hover:bg-amber")}
      />
      {body}
    </div>
  )
}

/** The KPI strip: six cards on one hairline grid, the reference's own layout. */
export function KpiStrip({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-3 xl:grid-cols-6">
      {Array.isArray(children) ? children.map((child, index) => <div key={index} className="min-w-0 bg-card">{child}</div>) : <div className="bg-card">{children}</div>}
    </div>
  )
}

/** A small labelled reading, for the panels that print a handful of figures. */
export function Reading({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: "up" | "down" | "muted"; hint?: string }) {
  return (
    <div className="min-w-0" title={hint}>
      <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">{label}</div>
      <div
        className={cn(
          "mt-0.5 font-mono text-[12px] tabular-nums",
          tone === "up" ? "text-up" : tone === "down" ? "text-down" : "",
        )}
      >
        {value}
      </div>
    </div>
  )
}

/** The panel header the desk uses when a Panel needs a right-hand action row. */
export function PanelAction({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1">{children}</div>
}
