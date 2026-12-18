"use client"

import type { ReactNode } from "react"
import { cn } from "cn"

/**
 * The KPI tile.
 *
 * A label in tight uppercase, a figure in tabular mono, and a two-pixel rule down
 * the left edge that turns amber when the pointer arrives. That rule is the whole
 * trick: it costs two pixels and a hover state, and it is what makes a strip of six
 * tiles read as one instrument rather than six boxes.
 *
 * The tile is deliberately not a chart. A desk can carry twenty of them and pay for
 * twenty divs.
 */

export type KpiAccent = "amber" | "up" | "down" | "muted"

export interface TerminalKpiTileProps {
  label: ReactNode
  value: ReactNode
  /** A short line under the figure: the comparison, the count, the caveat. */
  sub?: ReactNode
  /** A three-letter code in the corner, e.g. `NAV`. */
  code?: string
  /** The colour the left rule starts in. It turns amber on hover regardless. */
  accent?: KpiAccent
  /** A delta chip drawn beside the figure. */
  delta?: ReactNode
  /** The tone of the delta, so it reads green or red. */
  deltaTone?: "up" | "down" | "flat"
  /** A hover title explaining where the figure came from. */
  hint?: string
  className?: string
  /** A click on the tile. */
  onClick?: () => void
}

const ACCENT: Record<KpiAccent, string> = {
  amber: "var(--amber)",
  up: "var(--up)",
  down: "var(--down)",
  muted: "var(--border)",
}

export function TerminalKpiTile({
  label,
  value,
  sub,
  code,
  accent = "muted",
  delta,
  deltaTone,
  hint,
  className,
  onClick,
}: TerminalKpiTileProps) {
  const inner = (
    <>
      {/* The two-pixel rule: the tile's only decoration, amber on hover. */}
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[2px] transition-colors duration-150 group-hover:bg-amber"
        style={{ background: ACCENT[accent] }}
      />
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[9px] tracking-[0.18em] text-muted-foreground uppercase">{label}</span>
        {code ? <span className="shrink-0 font-mono text-[8.5px] tracking-[0.14em] text-amber/70">{code}</span> : null}
      </div>
      <div className="mt-0.5 flex items-baseline gap-1.5">
        <span className="truncate font-mono text-[15px] leading-tight tabular-nums">{value}</span>
        {delta ? (
          <span
            className={cn(
              "shrink-0 font-mono text-[9.5px] tabular-nums",
              deltaTone === "up" ? "text-up" : deltaTone === "down" ? "text-down" : "text-muted-foreground",
            )}
          >
            {delta}
          </span>
        ) : null}
      </div>
      {sub ? <div className="truncate font-mono text-[9.5px] text-muted-foreground">{sub}</div> : <div className="h-3" />}
    </>
  )
  const shell = "group relative min-w-0 bg-card px-2.5 py-2 pl-3 text-left"
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={hint}
        className={cn(shell, "hover:bg-muted/40 focus-visible:outline focus-visible:outline-1 focus-visible:outline-amber", className)}
      >
        {inner}
      </button>
    )
  }
  return (
    <div title={hint} className={cn(shell, className)}>
      {inner}
    </div>
  )
}

/**
 * A strip of KPI tiles sharing one hairline grid.
 *
 * The gap is the border showing through, which is why the wrapper owns the border
 * and the tiles sit on the card colour. Six tiles on a wide desk, two on a phone.
 */
export function TerminalKpiStrip({
  children,
  columns = 6,
  className,
}: {
  children: ReactNode
  columns?: 2 | 3 | 4 | 5 | 6 | 8
  className?: string
}) {
  const width: Record<number, string> = {
    2: "sm:grid-cols-2",
    3: "sm:grid-cols-3",
    4: "sm:grid-cols-2 xl:grid-cols-4",
    5: "sm:grid-cols-3 xl:grid-cols-5",
    6: "sm:grid-cols-3 xl:grid-cols-6",
    8: "sm:grid-cols-4 xl:grid-cols-8",
  }
  return (
    <div className={cn("grid grid-cols-2 gap-px border border-border bg-border", width[columns], className)}>
      {Array.isArray(children) ? children.map((child, index) => <div key={index} className="min-w-0 bg-card">{child}</div>) : <div className="min-w-0 bg-card">{children}</div>}
    </div>
  )
}
