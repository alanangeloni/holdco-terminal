"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { cn } from "cn"

/**
 * The desk kit.
 *
 * Every piece is built from the same design tokens the rest of the terminal uses
 * (`--amber`, `--up`, `--down`, `--border`, `--card`), so these surfaces keep
 * working in every style on /styles. The tactical garnish — corner brackets,
 * scanlines, the glow — is scoped to `[data-style="warroom"]` in globals.css and
 * degrades to a plain hairline panel everywhere else.
 */

export type PipTone = "up" | "down" | "warn" | "idle" | "neutral"

export function StatusPip({ tone = "neutral", live = false, label }: { tone?: PipTone; live?: boolean; label?: string }) {
  return <span className="wr-pip" data-tone={tone} data-live={live ? "true" : "false"} role={label ? "img" : undefined} aria-label={label} />
}

export function Classification({ children, level, className }: { children: ReactNode; level?: "amber" | "down" | "up"; className?: string }) {
  return (
    <span className={cn("wr-class", className)} data-level={level}>
      {children}
    </span>
  )
}

/** A hairline panel with tactical corner brackets and an optional power-on reveal. */
export function OpsPanel({
  title,
  code,
  sub,
  action,
  children,
  className,
  bodyClassName,
  flush,
  tone = "neutral",
  power,
}: {
  title?: ReactNode
  code?: string
  sub?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  flush?: boolean
  tone?: "neutral" | "hot" | "critical"
  power?: boolean
}) {
  return (
    <section
      className={cn(
        "wr-panel wr-corners-4 relative min-w-0",
        tone === "hot" ? "wr-hot border-amber/40" : tone === "critical" ? "wr-critical border-down/40" : "",
        power ? "wr-power" : "",
        className,
      )}
    >
      {title || action ? (
        <header className="flex items-center justify-between gap-3 border-b border-border/80 px-2.5 py-1.5">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              {code ? <span className="font-mono text-[9px] tracking-[0.18em] text-amber/80">{code}</span> : null}
              <h2 className="truncate text-[11px] font-medium tracking-[0.16em] uppercase">{title}</h2>
            </div>
            {sub ? <div className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{sub}</div> : null}
          </div>
          {action}
        </header>
      ) : null}
      <div className={cn(flush ? "p-0" : "p-2.5", bodyClassName)}>{children}</div>
    </section>
  )
}

/** A readout: label above, one large mono figure, one quiet sub-line. */
export function Readout({
  label,
  code,
  value,
  sub,
  tone = "neutral",
  delta,
  hint,
  glow,
  accent,
}: {
  label: string
  code?: string
  value: ReactNode
  sub?: ReactNode
  tone?: "neutral" | "up" | "down" | "warn"
  delta?: ReactNode
  hint?: string
  glow?: boolean
  /**
   * The two-pixel rule down the left edge. Defaults to the readout's own tone, so a
   * negative figure carries a red rule without the caller saying so; it turns amber
   * on hover, which is what makes a strip of eight read as one instrument.
   */
  accent?: "amber" | "up" | "down" | "muted"
}) {
  const toneClass = tone === "down" ? "text-down" : tone === "up" ? "text-up" : tone === "warn" ? "text-amber" : "text-foreground"
  const rule = accent ?? (tone === "down" ? "down" : tone === "up" ? "up" : tone === "warn" ? "amber" : "muted")
  const ruleColor = rule === "up" ? "var(--up)" : rule === "down" ? "var(--down)" : rule === "amber" ? "var(--amber)" : "var(--border)"
  return (
    <div
      className={cn(
        "group relative min-w-0 px-2.5 py-2 pl-3",
        glow && tone === "down" ? "bg-down/[0.06]" : glow && tone === "warn" ? "bg-amber/[0.05]" : "",
      )}
      title={hint}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[2px] transition-colors duration-150 group-hover:bg-amber"
        style={{ background: ruleColor }}
      />
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[9px] tracking-[0.18em] text-muted-foreground uppercase">{label}</span>
        {code ? <span className="font-mono text-[9px] text-amber/70">{code}</span> : null}
      </div>
      <div className={cn("mt-0.5 flex items-baseline gap-1.5", toneClass)}>
        <span className="truncate font-mono text-[15px] leading-tight tabular-nums">{value}</span>
        {delta ? <span className="font-mono text-[10px] opacity-80">{delta}</span> : null}
      </div>
      {sub ? <div className="truncate font-mono text-[10px] text-muted-foreground">{sub}</div> : <div className="h-3" />}
    </div>
  )
}

export function ReadoutStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("wr-panel grid grid-cols-2 gap-px bg-border/70 sm:grid-cols-3 xl:grid-cols-6", className)}>
      {Array.isArray(children) ? children.map((child, index) => <div key={index} className="min-w-0 bg-card">{child}</div>) : <div className="bg-card">{children}</div>}
    </div>
  )
}

/**
 * A number that settles on a new value instead of snapping. Keying the span on the
 * value replays one short CSS transition and needs no state at all, so it costs
 * nothing on a re-render that does not change the figure.
 */
export function SettlingNumber({ children, value }: { children: ReactNode; value: string }) {
  return (
    <span key={value} className="wr-tick inline-block">
      {children}
    </span>
  )
}

/**
 * The conviction reading. It is a bar, not a needle, so a long value cannot clip
 * against the panel edge at any width.
 */
export function ConvictionMeter({ value, label = "Conviction" }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(100, value))
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">{label}</span>
        <span className="font-mono text-[11px] tabular-nums">{clamped}</span>
      </div>
      <div className="relative mt-1 h-[5px] overflow-hidden border border-border/70 bg-border/40" role="meter" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="wr-meter absolute inset-y-0 left-0" style={{ width: `${clamped}%` }} />
      </div>
    </div>
  )
}

/** A labelled horizontal track used for health, momentum, and ownership bars. */
export function Track({ value, tone = "warn", label }: { value: number; tone?: "up" | "down" | "warn" | "idle"; label?: string }) {
  const clamped = Math.max(0, Math.min(100, value))
  const fill = tone === "up" ? "var(--up)" : tone === "down" ? "var(--down)" : tone === "idle" ? "var(--steel)" : "var(--amber)"
  return (
    <div className="h-1 w-full bg-border/60" title={label} role="presentation">
      <div style={{ width: `${clamped}%`, height: "100%", background: fill }} />
    </div>
  )
}

/** A small key/value row in the ops language: mono label, mono value. */
export function DataRow({ label, value, tone, hint }: { label: ReactNode; value: ReactNode; tone?: "up" | "down" | "warn"; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-border/50 py-1 last:border-b-0" title={hint}>
      <span className="min-w-0 truncate text-[11px] text-muted-foreground">{label}</span>
      <span className={cn("shrink-0 font-mono text-[11px] tabular-nums", tone === "down" ? "text-down" : tone === "up" ? "text-up" : tone === "warn" ? "text-amber" : "")}>
        {value}
      </span>
    </div>
  )
}

/** A quiet in-panel section heading for the situation grid. */
export function SectionRule({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-1">
      <span className="font-mono text-[9px] tracking-[0.22em] text-muted-foreground uppercase">{children}</span>
      <span className="h-px min-w-0 flex-1 bg-border/70" />
      {right}
    </div>
  )
}

/** A command key cap, used in the command console and the shortcut hints. */
export function KeyCap({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-4 min-w-4 items-center justify-center border border-border bg-muted/60 px-1 font-mono text-[9px] text-muted-foreground">
      {children}
    </kbd>
  )
}

/**
 * A keyboard-first command row. `href` navigates, `onRun` runs an action; a row
 * with both navigates on Enter and offers the action with the second glyph.
 */
export function CommandRow({
  code,
  label,
  hint,
  keys,
  accent,
  onSelect,
}: {
  code?: string
  label: ReactNode
  hint?: ReactNode
  keys?: string
  accent?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "group flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs outline-none",
        "hover:bg-amber/10 focus-visible:bg-amber/15 focus-visible:outline focus-visible:outline-1 focus-visible:outline-amber",
        accent ? "text-amber" : "text-foreground",
      )}
    >
      {code ? <span className="w-9 shrink-0 font-mono text-[9px] text-amber/70">{code}</span> : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint ? <span className="hidden shrink-0 font-mono text-[9.5px] text-muted-foreground sm:inline">{hint}</span> : null}
      {keys ? <KeyCap>{keys}</KeyCap> : null}
    </button>
  )
}

/** A go-anywhere link styled as an ops chip. */
export function OpsLink({ href, children, tone = "neutral" }: { href: string; children: ReactNode; tone?: "neutral" | "amber" | "down" }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1 border px-2 py-1 font-mono text-[10px] tracking-wider uppercase transition-colors",
        tone === "amber"
          ? "border-amber/50 text-amber hover:border-amber hover:bg-amber/10"
          : tone === "down"
            ? "border-down/50 text-down hover:border-down hover:bg-down/10"
            : "border-border text-muted-foreground hover:border-amber/50 hover:text-amber",
      )}
    >
      {children}
    </Link>
  )
}
