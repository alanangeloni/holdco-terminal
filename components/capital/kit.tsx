"use client"

import type { ReactNode } from "react"
import { cn } from "cn"
import { PALETTE } from "@/components/charts/charts"
import { Tag, type Tone } from "@/components/terminal/kit"
import { pct } from "@/lib/format"
import type { Grade } from "@/lib/capital/types"

/**
 * The shared pieces of the capital and deals desks.
 *
 * Two rules hold here and are visible in the code rather than the copy:
 *
 *   - Green is for up and red is for down, and nothing else. A grade is not a
 *     direction, so a grade is drawn from the categorical palette instead.
 *   - Nothing on these desks is blue. The palette is the app's own eight slots —
 *     amber, violet, teal, pink, slate, lime, orange, white — so a badge and a chart
 *     series can never disagree about what colour a category is.
 */

/** The colour a grade takes. All four are palette slots, never up or down. */
export const GRADE_COLOR: Record<Grade, string> = {
  S: PALETTE[0],
  A: PALETTE[5],
  B: PALETTE[2],
  C: PALETTE[6],
}

export function gradeColor(grade: Grade) {
  return GRADE_COLOR[grade] ?? PALETTE[4]
}

/** A grade badge: a square, the letter, and the score beside it. */
export function GradeBadge({ grade, score, size = "md" }: { grade: Grade; score?: number; size?: "sm" | "md" | "lg" }) {
  const color = gradeColor(grade)
  const box = size === "lg" ? "h-9 w-9 text-lg" : size === "sm" ? "h-5 w-5 text-[11px]" : "h-7 w-7 text-sm"
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={cn("grid shrink-0 place-items-center border font-mono font-semibold tabular-nums", box)}
        style={{ borderColor: color, color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}
        aria-label={`Grade ${grade}`}
      >
        {grade}
      </span>
      {score === undefined ? null : <span className="font-mono text-xs tabular-nums text-muted-foreground">{score}</span>}
    </span>
  )
}

/** A verdict chip: green when the case beats the hurdle, red when it does not. */
export function Verdict({ beats, children }: { beats: boolean; children?: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] tracking-[0.12em] uppercase",
        beats ? "border-up/50 bg-up/10 text-up" : "border-down/50 bg-down/10 text-down",
      )}
    >
      <span aria-hidden>{beats ? "▲" : "▼"}</span>
      {children ?? (beats ? "Beats hurdle" : "Below hurdle")}
    </span>
  )
}

/** A rate printed as a percentage with an explicit sign, coloured by direction. */
export function Rate({ value, digits = 1, signed = true }: { value: number | null; digits?: number; signed?: boolean }) {
  if (value === null || !Number.isFinite(value)) return <span className="font-mono tabular-nums text-muted-foreground">—</span>
  const body = pct(value, digits)
  const text = signed && value > 0 ? `+${body}` : body
  const tone = value > 0 ? "text-up" : value < 0 ? "text-down" : "text-muted-foreground"
  return <span className={cn("font-mono tabular-nums", tone)}>{text}</span>
}

/** A burn gauge: amber past 75%, red past 95%, and honest past 100%. */
export function BurnGauge({ ratio, tone, height = 6 }: { ratio: number; tone: "ok" | "watch" | "critical" | "breached"; height?: number }) {
  const fill = tone === "breached" || tone === "critical" ? "var(--down)" : tone === "watch" ? "var(--amber)" : "var(--up)"
  return (
    <div className="relative w-full bg-border" style={{ height }} role="img" aria-label={`Burn ${Math.round(ratio * 100)}% of the cap`}>
      <div
        className="h-full"
        style={{ width: `${Math.max(0, Math.min(100, ratio * 100))}%`, background: fill, transition: "width 240ms ease-out" }}
      />
      <span className="absolute inset-y-0 w-px bg-foreground/40" style={{ left: "75%" }} aria-hidden />
      <span className="absolute inset-y-0 w-px bg-foreground/40" style={{ left: "95%" }} aria-hidden />
    </div>
  )
}

/** A stage chip for a kanban column header, with a count. */
export function StageChip({ label, count, tone = "neutral" }: { label: string; count: number; tone?: Tone }) {
  return (
    <Tag tone={tone} className="justify-between gap-2 px-2 py-1">
      <span>{label}</span>
      <span className="tabular-nums opacity-80">{count}</span>
    </Tag>
  )
}

/** A labelled field for the drawers and inline forms. */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="grid gap-1">
      <span className="text-[10px] tracking-wider text-amber uppercase">{label}</span>
      {children}
      {hint ? <span className="font-mono text-[9.5px] text-muted-foreground">{hint}</span> : null}
    </label>
  )
}
