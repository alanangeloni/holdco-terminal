"use client"

import { cn } from "cn"
import { Meter, Tag } from "@/components/terminal/kit"
import type { LeaderboardEntry, SprintReading } from "@/lib/ops/execution"
import { GRADE_LABEL } from "@/lib/ops/execution"

/**
 * The execution HUD.
 *
 * A single strip above the board that answers, at a glance: how fast is this
 * holding company shipping, how good is the week, how long is the streak, and
 * which company is winning. Every figure is computed from the board below it.
 *
 * Colour follows the house rule: green reads up, red reads down, amber is the
 * accent. Nothing here is blue.
 */

const GRADE_TONE: Record<string, string> = {
  S: "border-up/60 bg-up/10 text-up",
  A: "border-amber/60 bg-amber/10 text-amber",
  B: "border-border text-foreground",
  C: "border-down/50 text-down",
}

export function GradeBadge({ grade, size = "md" }: { grade: string; size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "size-9 text-lg" : size === "sm" ? "size-5 text-[10px]" : "size-7 text-sm"
  return (
    <span
      className={cn("grid shrink-0 place-items-center border font-mono font-semibold", box, GRADE_TONE[grade] ?? GRADE_TONE.B)}
      title={`Holdco momentum grade ${grade}`}
      aria-label={`Momentum grade ${grade}`}
    >
      {grade}
    </span>
  )
}

export function VelocityDial({ score, grade }: { score: number; grade: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex flex-col">
        <span className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">Execution velocity</span>
        <span className="flex items-baseline gap-1.5">
          <span className="font-mono text-2xl leading-none tabular-nums">{score}</span>
          <span className="font-mono text-[10px] text-muted-foreground">/ 100</span>
        </span>
      </div>
      <GradeBadge grade={grade} size="lg" />
    </div>
  )
}

export function StreakCounter({ streak, active }: { streak: number; active: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={cn(
          "grid size-7 place-items-center border font-mono text-sm",
          active ? "border-up/60 bg-up/10 text-up" : streak > 0 ? "border-amber/50 text-amber" : "border-border text-muted-foreground",
        )}
        aria-hidden
      >
        {streak > 0 ? streak : "—"}
      </span>
      <div className="min-w-0">
        <div className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">Lock-In streak</div>
        <div className={cn("font-mono text-[10px]", active ? "text-up" : "text-muted-foreground")}>
          {streak === 0 ? "no ships yet" : active ? `${streak} day${streak === 1 ? "" : "s"} · shipped today` : `${streak} day${streak === 1 ? "" : "s"} · ship today to hold it`}
        </div>
      </div>
    </div>
  )
}

export function WeeklyXpBar({ reading }: { reading: SprintReading }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">Weekly shipped XP</span>
        <span className="font-mono text-[10px] tabular-nums">
          <span className={reading.weeklyXp >= reading.weeklyTarget ? "text-up" : "text-foreground"}>{reading.weeklyXp}</span>
          <span className="text-muted-foreground"> / {reading.weeklyTarget}</span>
        </span>
      </div>
      <div className="mt-1">
        <Meter value={reading.weeklyProgress * 100} tone={reading.weeklyXp >= reading.weeklyTarget ? "up" : "warn"} height={5} title={`${Math.round(reading.weeklyProgress * 100)}% of the weekly target`} />
      </div>
      <div className="mt-1 font-mono text-[9px] text-muted-foreground">
        {reading.shipped} shipped of {reading.total} on the board · {Math.round(reading.completion * 100)}% complete
      </div>
    </div>
  )
}

export function ExecutionHud({
  reading,
  leaderboard,
  holdcoWide,
  onEnterLockIn,
  shipPulse,
}: {
  reading: SprintReading
  leaderboard: LeaderboardEntry[] | null
  holdcoWide: boolean
  onEnterLockIn: () => void
  /** True for a moment after a card lands in Shipped, so the strip can pulse green. */
  shipPulse: boolean
}) {
  return (
    <section
      className={cn("border border-border bg-card", shipPulse ? "wr-ship-pulse" : "")}
      aria-label="Execution readout"
    >
      <div className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-[minmax(0,auto)_minmax(0,1fr)_minmax(0,auto)_minmax(0,auto)]">
        <div className="bg-card px-3 py-2">
          <VelocityDial score={reading.velocity.score} grade={reading.velocity.grade} />
          <div className="mt-1 font-mono text-[9px] text-muted-foreground">
            {GRADE_LABEL[reading.velocity.grade]} · {reading.velocity.shipped} ship{reading.velocity.shipped === 1 ? "" : "s"} in {reading.velocity.windowDays} days
          </div>
        </div>
        <div className="flex flex-col justify-center bg-card px-3 py-2">
          <WeeklyXpBar reading={reading} />
        </div>
        <div className="bg-card px-3 py-2">
          <StreakCounter streak={reading.streak} active={reading.streakActive} />
        </div>
        <div className="flex items-center gap-2 bg-card px-3 py-2">
          <div className="flex flex-col gap-1 font-mono text-[10px]">
            <span className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">Live board</span>
            <span className="flex flex-wrap items-center gap-1">
              <Tag tone="warn">{reading.doing} doing</Tag>
              <Tag tone="neutral">{reading.review} review</Tag>
              <Tag tone={reading.blocked > 0 ? "down" : "up"}>{reading.blocked} blocked</Tag>
              <Tag tone={reading.overdue > 0 ? "down" : "neutral"}>{reading.overdue} late</Tag>
            </span>
          </div>
          <button
            type="button"
            onClick={onEnterLockIn}
            className="ml-auto border border-amber/60 bg-amber/10 px-2.5 py-1.5 font-mono text-[10px] tracking-[0.14em] text-amber uppercase hover:bg-amber/20"
            title="Enter Lock-In focus mode (Shift L)"
          >
            Enter Lock-In
          </button>
        </div>
      </div>
      {holdcoWide && leaderboard ? <LeaderboardStrip rows={leaderboard} /> : null}
    </section>
  )
}

function LeaderboardStrip({ rows }: { rows: LeaderboardEntry[] }) {
  const top = rows[0]
  return (
    <div className="border-t border-border">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <span className="text-[9px] tracking-[0.16em] text-amber uppercase">Company execution leaderboard</span>
        <span className="font-mono text-[9px] text-muted-foreground">
          {top ? `Leading: ${top.name} · ${top.score}` : "no companies in scope"} · owner view
        </span>
      </div>
      <div className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-4">
        {rows.map((row) => (
          <div key={row.companyId ?? "holdco"} className="bg-card px-3 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className={cn("font-mono text-[10px] tabular-nums", row.rank === 1 ? "text-amber" : "text-muted-foreground")}>#{row.rank}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] font-medium">{row.name}</span>
              <GradeBadge grade={row.grade} size="sm" />
            </div>
            <div className="mt-1 flex items-center gap-1">
              <Meter value={row.completion * 100} tone={row.rank === 1 ? "up" : "warn"} height={3} title={`${Math.round(row.completion * 100)}% of the board shipped`} />
              <span className="w-9 shrink-0 text-right font-mono text-[9px] tabular-nums text-muted-foreground">{Math.round(row.completion * 100)}%</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[9px] text-muted-foreground">
              <span className={row.blocked > 0 ? "text-down" : "text-up"}>{row.blocked} blocked</span>
              <span>{Math.round(row.onTime * 100)}% on time</span>
              <span>{row.velocity} vel</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
