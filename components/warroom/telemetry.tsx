"use client"

import Link from "next/link"
import { useMemo, useState, useSyncExternalStore } from "react"
import { cn } from "cn"
import { useHud } from "@/components/warroom/hud-state"
import { KeyCap, StatusPip } from "@/components/warroom/kit"
import { compactMoney } from "@/lib/format"
import { deltaChip } from "@/lib/hud"
import { rankFor } from "@/lib/missions"
import { todayISO } from "@/lib/format"

/**
 * The telemetry bar.
 *
 * One strip across the top of every desk carrying the readings an executive needs
 * before reading anything else: portfolio health and the factors behind it, a dual
 * clock, how many agents are live, the portfolio pulse with its deltas, the desk's
 * own progression, and the Lock-In switch.
 *
 * The scope reading is the one figure whose meaning changes with the scope, so it is
 * labelled for what it is: `NAV` is Total HoldCo NAV marked to market across every
 * sleeve, and `EQUITY` is a single company's own book equity. A company member never
 * receives the holdco total, and an unread mark prints a dash rather than a zero.
 *
 * Every figure is from `/api/ops/hud`, which is settled from the session on the
 * server. A company member's bar reads their own company, and never the holdco
 * rollup.
 */

/**
 * The clock is an external store rather than state set inside an effect: the
 * interval publishes a new instant, and the bar subscribes to it. The server and
 * the first client frame agree on the placeholder, so there is no mismatch.
 */
const clockListeners = new Set<() => void>()
let clockTimer: ReturnType<typeof setInterval> | null = null
let clockNow = 0

function subscribeClock(listener: () => void) {
  clockListeners.add(listener)
  if (!clockTimer) {
    clockNow = Date.now()
    clockTimer = setInterval(() => {
      clockNow = Date.now()
      for (const notify of clockListeners) notify()
    }, 1000)
  }
  return () => {
    clockListeners.delete(listener)
    if (clockListeners.size === 0 && clockTimer) {
      clearInterval(clockTimer)
      clockTimer = null
    }
  }
}

const readClock = () => clockNow
const serverClock = () => 0

function useClocks() {
  const now = useSyncExternalStore(subscribeClock, readClock, serverClock)
  return useMemo(() => {
    if (!now) return { utc: "--:--:--", et: "--:--:--" }
    const date = new Date(now)
    return {
      utc: date.toLocaleTimeString("en-GB", { timeZone: "UTC", hour12: false }),
      et: date.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour12: false }),
    }
  }, [now])
}

function HealthDial({ level, tone }: { level: number; tone: "up" | "warn" | "down" }) {
  const colour = tone === "up" ? "var(--up)" : tone === "warn" ? "var(--amber)" : "var(--down)"
  return (
    <span className="inline-flex items-end gap-[2px]" aria-hidden>
      {[1, 2, 3, 4, 5].map((step) => (
        <span
          key={step}
          className="w-[3px]"
          style={{
            height: `${5 + step * 2}px`,
            background: step <= 6 - level ? colour : "color-mix(in srgb, var(--foreground) 12%, transparent)",
            opacity: step <= 6 - level ? 0.95 : 1,
          }}
        />
      ))}
    </span>
  )
}

export function TelemetryBar({ onOpenShortcuts }: { onOpenShortcuts: () => void }) {
  const hud = useHud()
  const { utc, et } = useClocks()
  const [open, setOpen] = useState(false)
  const payload = hud.payload
  const currency = "USD"

  const pulse = payload?.pulse
  // HoldCo scope reads Total HoldCo NAV (mark-to-market); a company scope reads that
  // company's own book equity. The two are never mixed: an unread mark prints a dash.
  const scopeLabel = payload?.holdcoWide ? "NAV" : "EQUITY"
  const scopeValue = payload?.holdcoWide ? pulse?.holdcoNav ?? null : pulse ? pulse.bookEquity : null
  const scopeDelta = deltaChip(payload?.holdcoWide ? pulse?.holdcoNavDelta ?? null : pulse?.bookEquityDelta ?? null)
  const scopeTitle = payload?.holdcoWide
    ? "Total HoldCo NAV: every sleeve marked to market at the holdco's own share, less HoldCo debt. Change is against the prior recorded mark."
    : "Shareholders' equity on the books of the companies in this scope, and its month-over-month change. This is book equity, not a mark-to-market total."
  const cash = deltaChip(pulse?.cashDelta ?? null)
  const netIncome = deltaChip(pulse?.netIncomeDelta ?? null)
  const rank = rankFor(hud.operator.xp)
  const clearedToday = Object.values(hud.operator.cleared).filter((day) => day === todayISO()).length

  if (!payload) {
    return (
      <div className="no-print flex h-8 items-center gap-2 border-b border-border/80 bg-card/60 px-2 font-mono text-[10px] text-muted-foreground">
        <StatusPip tone="warn" live label="Linking" />
        <span className="tracking-[0.2em] uppercase">Telemetry</span>
        <span className="text-border">/</span>
        <span>{hud.error ? "desk unreachable" : "reading the close"}</span>
      </div>
    )
  }

  const health = payload.health
  const toneClass = health.tone === "up" ? "text-up" : health.tone === "warn" ? "text-amber" : "text-down"
  const borderClass = health.tone === "up" ? "border-up/50" : health.tone === "warn" ? "border-amber/50" : "border-down/60"

  return (
    <div className="no-print relative border-b border-border/80 bg-card/70">
      <div className="flex flex-wrap items-stretch gap-x-3 gap-y-1 px-2 py-1 font-mono text-[10px]">
        {/* Portfolio health: the one number the whole bar is built around. */}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="health-detail"
          className={cn(
            "group flex shrink-0 items-center gap-1.5 border px-1.5 py-0.5 transition-colors",
            borderClass,
            "hover:bg-amber/10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-amber",
          )}
          title="Portfolio health is computed from real records. Open for the exact factors."
        >
          <span className="text-[8.5px] tracking-[0.2em] text-muted-foreground uppercase">Health</span>
          <HealthDial level={health.level} tone={health.tone} />
          <span className={cn("text-[11px] font-medium tabular-nums", toneClass)}>{health.level}/5</span>
          <span className={cn("hidden text-[8.5px] tracking-[0.16em] uppercase sm:inline", toneClass)}>{health.label}</span>
          <span className="text-[8px] text-muted-foreground">{open ? "▲" : "▼"}</span>
        </button>

        <span className="hidden h-4 w-px self-center bg-border sm:block" />

        {/* Dual clock. UTC first, then the New York desk clock. */}
        <span className="flex shrink-0 items-center gap-1.5" title="Coordinated Universal Time, then the New York desk clock.">
          <span className="text-[8.5px] tracking-[0.18em] text-muted-foreground uppercase">UTC</span>
          <span className="tabular-nums text-foreground/90">{utc}</span>
          <span className="text-[8.5px] tracking-[0.18em] text-amber/80 uppercase">ET</span>
          <span className="tabular-nums text-foreground/90">{et}</span>
        </span>

        <span className="hidden h-4 w-px self-center bg-border sm:block" />

        <Link href="/operations/who" className="flex shrink-0 items-center gap-1.5 hover:text-amber" title="Agents reporting active on the roster.">
          <StatusPip tone="up" live label="Agents live" />
          <span className="tabular-nums text-up">{payload.agentsOnline}</span>
          <span className="text-[8.5px] tracking-[0.18em] text-muted-foreground uppercase">
            {payload.agentsOnline === 1 ? "agent live" : "agents live"}
          </span>
          <span className="text-border">/</span>
          <span className="tabular-nums text-foreground/80">{payload.humansOnline}</span>
          <span className="text-[8.5px] tracking-[0.18em] text-muted-foreground uppercase">
            {payload.humansOnline === 1 ? "person" : "people"}
          </span>
        </Link>

        <span className="hidden h-4 w-px self-center bg-border lg:block" />

        {/* The pulse. Scope reading, cash, monthly net income, each with its own delta. */}
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-baseline gap-1" title={scopeTitle}>
            <span className="text-[8.5px] tracking-[0.18em] text-muted-foreground uppercase">{scopeLabel}</span>
            <span className="tabular-nums text-foreground">{scopeValue === null ? "—" : compactMoney(scopeValue, currency)}</span>
            <Delta tone={scopeDelta.tone}>{scopeDelta.text}</Delta>
          </span>
          <span className="flex items-baseline gap-1" title="Closing cash across the companies in scope, and its month-over-month change.">
            <span className="text-[8.5px] tracking-[0.18em] text-muted-foreground uppercase">Cash</span>
            <span className="tabular-nums text-foreground">{compactMoney(pulse?.cash ?? 0, currency)}</span>
            <Delta tone={cash.tone}>{cash.text}</Delta>
          </span>
          <span className="flex items-baseline gap-1" title="Net income this close across the companies in scope, and its month-over-month change.">
            <span className="text-[8.5px] tracking-[0.18em] text-muted-foreground uppercase">NI/mo</span>
            <span className={cn("tabular-nums", (pulse?.netIncome ?? 0) < 0 ? "text-down" : "text-foreground")}>{compactMoney(pulse?.netIncome ?? 0, currency)}</span>
            <Delta tone={netIncome.tone}>{netIncome.text}</Delta>
          </span>
        </span>

        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <Link
            href="/alerts"
            className={cn(
              "flex items-center gap-1 border px-1.5 py-0.5",
              health.elevated ? "border-down/60 text-down hover:bg-down/10" : "border-border text-muted-foreground hover:text-up",
            )}
            title={`${health.elevated} elevated alert${health.elevated === 1 ? "" : "s"} this close`}
          >
            <span className="tabular-nums">{health.elevated}</span>
            <span className="text-[8.5px] tracking-[0.18em] uppercase">elevated</span>
          </Link>
          <span className="hidden items-center gap-1 border border-border px-1.5 py-0.5 sm:flex" title={`${rank.name} · ${hud.operator.xp} points · ${clearedToday} cleared today`}>
            <span className="text-[8.5px] tracking-[0.18em] text-muted-foreground uppercase">{rank.name}</span>
            <span className="tabular-nums text-amber">{hud.operator.xp}</span>
            <span className="text-[8.5px] text-muted-foreground">PTS</span>
          </span>
          <button
            type="button"
            onClick={() => hud.setLockIn(!hud.lockIn, "header")}
            aria-pressed={hud.lockIn}
            aria-keyshortcuts="Shift+L"
            className={cn(
              "flex items-center gap-1 border px-1.5 py-0.5 tracking-[0.16em] uppercase transition-colors",
              hud.lockIn ? "border-amber bg-amber text-primary-foreground" : "border-amber/50 text-amber hover:bg-amber/10",
            )}
            title="Lock In — focused work mode (Shift L)"
          >
            <span className="size-1.5 rounded-full bg-current" aria-hidden />
            {hud.lockIn ? "Locked in" : "Lock in"}
            <KeyCap>⇧L</KeyCap>
          </button>
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="hidden border border-border px-1.5 py-0.5 text-muted-foreground hover:border-amber/60 hover:text-amber md:flex"
            title="Keyboard shortcuts (?)"
            aria-keyshortcuts="?"
          >
            <KeyCap>?</KeyCap>
          </button>
        </span>
      </div>

      {open ? (
        <div id="health-detail" className="border-t border-border/70 bg-background/60 px-2 py-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pb-1 font-mono text-[9px] text-muted-foreground">
            <span className="tracking-[0.2em] text-amber uppercase">Portfolio health {health.reading}</span>
            <span>score {health.score} / 100</span>
            <span className="text-border">/</span>
            <span>{health.partial ? "board not linked, two factors unread" : "board linked"}</span>
            <span className="ml-auto">{health.factors.reduce((sum, row) => sum + row.demerit, 0)} points off</span>
          </div>
          <ul className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2 xl:grid-cols-3">
            {health.factors.map((factor) => (
              <li key={factor.id} className="flex items-baseline gap-2 border-b border-border/40 py-0.5 font-mono text-[10px] last:border-b-0">
                <span className={cn("w-6 shrink-0 tabular-nums", factor.count ? "text-down" : "text-up")}>{factor.count}</span>
                <span className="min-w-0 flex-1 truncate text-foreground/85" title={factor.detail}>
                  {factor.label}
                </span>
                <span className={cn("shrink-0 tabular-nums", factor.demerit ? "text-down/80" : "text-muted-foreground")}>−{factor.demerit}</span>
                <Link href={factor.href} className="shrink-0 text-amber/70 hover:text-amber">
                  open
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-1 font-mono text-[9px] text-muted-foreground">
            Portfolio health is computed from the records on the close and the board. Nothing on this bar is a sample: every count
            opens the record it came from.
          </p>
        </div>
      ) : null}
    </div>
  )
}

function Delta({ tone, children }: { tone: "up" | "down" | "neutral"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "border px-0.5 text-[8.5px] tabular-nums",
        tone === "up" ? "border-up/40 text-up" : tone === "down" ? "border-down/40 text-down" : "border-border text-muted-foreground",
      )}
    >
      {children}
    </span>
  )
}
