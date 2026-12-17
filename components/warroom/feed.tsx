"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { cn } from "cn"
import { StatusPip } from "@/components/warroom/kit"
import { useHud } from "@/components/warroom/hud-state"
import { cue } from "@/lib/sound"
import { relativeTime } from "@/components/ops/ui"
import type { FeedLine } from "@/lib/hud"
import type { Mission } from "@/lib/missions"

/**
 * The operations feed and the mission queue.
 *
 * The feed is a terminal log of real records: alerts raised by this close, agent
 * check-ins and handoffs, blocked work, and close checks still open. It is fully
 * keyboard driven — `j`/`k` step the selection, `Enter` opens or acknowledges,
 * `x` clears the selected mission — so the operator never has to reach for a
 * mouse to work the queue.
 *
 * The mission queue is the same idea applied to the day's work: one row per real
 * item, with its own primary action. Clearing a row writes to the record it names
 * and pays its XP.
 */

export function OpsFeed() {
  const hud = useHud()
  const router = useRouter()
  /**
   * An alert the operator acknowledged leaves the feed immediately, without waiting
   * for a refetch: the acknowledgement is already on the scoreboard, and a log that
   * kept offering a cleared row would read as a lie.
   */
  const lines = useMemo(() => {
    const cleared = hud.cleared
    return (hud.payload?.feed ?? []).filter((line) => !cleared[line.id])
  }, [hud.cleared, hud.payload])
  const [active, setActive] = useState(0)
  const [flash, setFlash] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const clamped = Math.min(active, Math.max(0, lines.length - 1))
  const selected = lines[clamped] ?? null

  const act = useCallback(
    (line: FeedLine | null) => {
      if (!line) return
      if (line.action === "ack") {
        hud.ack(line.id.replace(/^alert:/, ""))
        setFlash(line.id)
        window.setTimeout(() => setFlash(null), 420)
        return
      }
      cue("open")
      router.push(line.href)
    },
    [hud, router],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === "j") {
        event.preventDefault()
        setActive((value) => Math.min(lines.length - 1, value + 1))
        cue("tick")
      } else if (key === "k") {
        event.preventDefault()
        setActive((value) => Math.max(0, value - 1))
        cue("tick")
      } else if (event.key === "Enter") {
        const node = target
        // A focused button already handles its own Enter.
        if (node && node.tagName === "BUTTON") return
        event.preventDefault()
        act(selected)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [act, lines.length, selected])

  return (
    <section className="wr-panel wr-corners-4 flex min-w-0 flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-border/80 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-[9px] tracking-[0.18em] text-amber/80">OPS</span>
          <h2 className="truncate text-[11px] font-medium tracking-[0.16em] uppercase">Operations feed</h2>
          <StatusPip tone="up" live label="Feed live" />
          <span className="font-mono text-[9px] text-muted-foreground">{lines.length}</span>
        </div>
        <span className="flex shrink-0 items-center gap-1 font-mono text-[8.5px] tracking-[0.12em] text-muted-foreground uppercase">
          <Kbd>j</Kbd>
          <Kbd>k</Kbd>
          <span>step</span>
          <Kbd>↵</Kbd>
          <span>act</span>
        </span>
      </header>
      <div ref={listRef} className="max-h-[232px] min-h-[160px] overflow-y-auto" role="listbox" aria-label="Operations feed">
        {lines.length === 0 ? (
          <p className="px-2.5 py-4 text-[11px] text-muted-foreground">Nothing on the feed. Every record is quiet.</p>
        ) : null}
        {lines.map((line, index) => (
          <button
            key={line.id}
            type="button"
            role="option"
            aria-selected={index === clamped}
            onClick={() => {
              setActive(index)
              act(line)
            }}
            className={cn(
              "grid w-full grid-cols-[46px_34px_minmax(0,1fr)] items-baseline gap-1.5 border-b border-border/40 px-2 py-1 text-left font-mono text-[10px] last:border-b-0",
              index === clamped ? "bg-amber/[0.08]" : "hover:bg-muted/40",
              flash === line.id ? "wr-flash" : "",
            )}
          >
            <span className="truncate text-[8.5px] tracking-[0.06em] text-muted-foreground">{relativeTime(line.at)}</span>
            <span
              className={cn(
                "border px-0.5 text-center text-[8px] tracking-[0.1em]",
                line.tone === "down" ? "border-down/50 text-down" : line.tone === "up" ? "border-up/50 text-up" : line.tone === "warn" ? "border-amber/50 text-amber" : "border-border text-muted-foreground",
              )}
            >
              {line.code}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-foreground/90">{line.message}</span>
              <span className="block truncate text-[8.5px] tracking-[0.08em] text-muted-foreground uppercase">
                {line.actor}
                {line.companyName ? ` · ${line.companyName}` : ""}
                {line.action === "ack" ? " · enter to acknowledge" : ""}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Mission queue                                                      */
/* ------------------------------------------------------------------ */

const KIND_LABEL: Record<Mission["kind"], string> = {
  alert: "alert",
  blocked: "blocked",
  overdue: "overdue",
  decision: "decision",
  check: "close",
  kpi: "kpi",
  stale: "stale",
  routine: "routine",
}

export function MissionQueue({ compact = false }: { compact?: boolean }) {
  const hud = useHud()
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [gained, setGained] = useState<{ id: string; xp: number } | null>(null)
  const queue = hud.payload?.missions
  const clearedSet = useMemo(() => new Set(Object.keys(hud.cleared)), [hud.cleared])
  const open = useMemo(() => (queue?.missions ?? []).filter((mission) => !clearedSet.has(mission.id)), [clearedSet, queue])
  const rows = compact ? open.slice(0, 5) : open
  const doneToday = Object.values(hud.cleared).filter((day) => day === hud.payload?.today).length
  const totalToday = (queue?.missions.length ?? 0) + doneToday
  const progress = totalToday ? doneToday / totalToday : 1

  const run = useCallback(
    async (mission: Mission) => {
      setBusy(mission.id)
      try {
        const result = await hud.complete(mission)
        if (!result.already) {
          setFlash(mission.id)
          setGained({ id: mission.id, xp: result.gained })
          window.setTimeout(() => {
            setFlash(null)
            setGained(null)
          }, 900)
        }
        if (mission.action === "open" || mission.action === "check") {
          // A row that is a way in still navigates after it is paid for.
          if (mission.kind === "check" || mission.kind === "routine") return
          router.push(mission.href)
        }
      } finally {
        setBusy(null)
      }
    },
    [hud, router],
  )

  return (
    <section className="wr-panel wr-corners-4 flex min-w-0 flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-border/80 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-[9px] tracking-[0.18em] text-amber/80">MSN</span>
          <h2 className="truncate text-[11px] font-medium tracking-[0.16em] uppercase">Mission queue</h2>
          <span className="font-mono text-[9px] text-muted-foreground">
            {open.length} open · {doneToday} cleared today
          </span>
        </div>
        <Link href="/brief" className="shrink-0 font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase hover:text-amber">
          Brief
        </Link>
      </header>
      <div className="flex items-center gap-2 border-b border-border/50 px-2.5 py-1">
        <div className="relative h-1 flex-1 bg-border/60" role="meter" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Missions cleared today">
          <div className="absolute inset-y-0 left-0 bg-up transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
        </div>
        <span className="shrink-0 font-mono text-[8.5px] tabular-nums text-muted-foreground">
          {doneToday}/{totalToday}
        </span>
      </div>
      <div className="max-h-[232px] min-h-[120px] overflow-y-auto">
        {rows.length === 0 ? (
          <p className="px-2.5 py-4 text-[11px] text-muted-foreground">
            {open.length === 0 && (queue?.missions.length ?? 0) > 0 ? "Every mission is cleared. The queue is empty." : "No mission is waiting. The close is quiet."}
          </p>
        ) : null}
        {rows.map((mission) => (
          <div
            key={mission.id}
            className={cn(
              "group flex items-start gap-1.5 border-b border-border/40 px-2 py-1.5 last:border-b-0",
              flash === mission.id ? "wr-flash" : "",
            )}
          >
            <span
              className={cn(
                "mt-0.5 shrink-0 border px-1 text-center font-mono text-[8px] tracking-[0.1em] uppercase",
                mission.tone === "down" ? "border-down/50 text-down" : mission.tone === "warn" ? "border-amber/50 text-amber" : "border-up/50 text-up",
              )}
            >
              {mission.code}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px]">{mission.title}</div>
              <div className="truncate font-mono text-[8.5px] tracking-[0.06em] text-muted-foreground uppercase">
                {KIND_LABEL[mission.kind]}
                {mission.detail ? ` · ${mission.detail}` : ""}
              </div>
            </div>
            <span className="relative flex shrink-0 items-center gap-1">
              {gained?.id === mission.id ? (
                <span className="wr-xp absolute -top-3 right-0 font-mono text-[9px] text-up">+{gained.xp}</span>
              ) : null}
              <button
                type="button"
                onClick={() => void run(mission)}
                disabled={busy === mission.id}
                className="border border-border px-1.5 py-0.5 font-mono text-[8.5px] tracking-[0.1em] text-muted-foreground uppercase hover:border-amber hover:text-amber disabled:opacity-40"
                title={mission.action === "complete" ? "Mark done and clear" : mission.action === "ack" ? "Acknowledge and clear" : "Clear and open"}
              >
                {busy === mission.id ? "…" : mission.action === "complete" ? "done" : mission.action === "ack" ? "ack" : "clear"}
              </button>
            </span>
          </div>
        ))}
      </div>
      {compact && open.length > rows.length ? (
        <div className="border-t border-border/50 px-2.5 py-1 font-mono text-[8.5px] text-muted-foreground">
          {open.length - rows.length} more in Lock-In
        </div>
      ) : null}
    </section>
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-flex h-3.5 min-w-3.5 items-center justify-center border border-border bg-muted/60 px-0.5 font-mono text-[8px] text-muted-foreground">{children}</kbd>
}
