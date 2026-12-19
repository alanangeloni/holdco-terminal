"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import { useHud } from "@/components/warroom/hud-state"
import { StatusPip } from "@/components/warroom/kit"
import { cue } from "@/lib/sound"
import { compactMoney, todayISO } from "@/lib/format"
import { deltaChip, type PortfolioNode } from "@/lib/hud"
import { nextPriority, priorityContext, rankFor } from "@/lib/missions"
import { useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"
import { useOperator } from "@/lib/operator"

/**
 * Lock-In.
 *
 * A full-bleed focus mode: the next priority item at centre stage with its real
 * context and a one-click action, a focus timer beside it, the queue on the
 * right, and the portfolio pulse along the bottom. `Escape` or `Shift+L`
 * leaves it, and a navigation leaves it too — it is a place you go, not a mode
 * that hides the desk you asked for.
 *
 * The timer is wall-clock, not a counter: it stores the instant it started, so a
 * backgrounded tab still reads true. On stop it writes the minutes to the
 * desk's own scoreboard, never to the records.
 */

const PRESETS = [
  { id: "25", label: "25", minutes: 25 },
  { id: "50", label: "50", minutes: 50 },
  { id: "90", label: "90", minutes: 90 },
  { id: "open", label: "Stopwatch", minutes: 0 },
] as const

type PresetId = (typeof PRESETS)[number]["id"]

export function LockIn() {
  const hud = useHud()
  const book = useScopedBook()
  const addWork = usePortfolio((state) => state.addWork)
  const focusLog = useOperator((state) => state.focus)
  const operator = hud.operator
  const today = todayISO()

  const cleared = useMemo(() => new Set(Object.keys(hud.cleared)), [hud.cleared])
  const queue = hud.payload?.priorities
  const item = queue ? nextPriority(queue, cleared) : null
  const openCount = (queue?.items ?? []).filter((row) => !cleared.has(row.id)).length
  const rank = rankFor(operator.xp)

  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [captureText, setCaptureText] = useState("")
  const captureRef = useRef<HTMLInputElement | null>(null)

  const [preset, setPreset] = useState<PresetId>("25")
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [sessions, setSessions] = useState(0)
  const [done, setDone] = useState(false)

  const presetMinutes = PRESETS.find((row) => row.id === preset)?.minutes ?? 25
  const totalSeconds = presetMinutes * 60

  useEffect(() => {
    if (startedAt === null) return
    const tick = () => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000)
      setElapsed(seconds)
      if (totalSeconds > 0 && seconds >= totalSeconds) {
        setStartedAt(null)
        setDone(true)
        setSessions((value) => value + 1)
        // A finished preset logs exactly its own length, not a rounded wall clock.
        focusLog(null, presetMinutes, today)
        cue("clear")
      }
    }
    tick()
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
  }, [focusLog, presetMinutes, startedAt, today, totalSeconds])

  const start = useCallback(() => {
    setDone(false)
    setElapsed(0)
    setStartedAt(Date.now())
    cue("lockin")
  }, [])

  const stop = useCallback(() => {
    if (startedAt !== null) {
      const minutes = Math.max(1, Math.round((Date.now() - startedAt) / 60_000))
      focusLog(null, minutes, today)
      setSessions((value) => value + 1)
    }
    setStartedAt(null)
    setDone(false)
    cue("release")
  }, [focusLog, startedAt, today])

  const reset = useCallback(() => {
    setStartedAt(null)
    setElapsed(0)
    setDone(false)
  }, [])

  const run = useCallback(async () => {
    if (!item || busy) return
    setBusy(true)
    try {
      const result = await hud.complete(item)
      if (!result.already) {
        setFlash(true)
        window.setTimeout(() => setFlash(false), 700)
      }
    } finally {
      setBusy(false)
    }
  }, [busy, hud, item])

  const close = useCallback(() => hud.setLockIn(false), [hud])

  const submitCapture = useCallback(() => {
    const text = captureText.trim()
    if (!text) {
      setCapturing(false)
      return
    }
    const companyId = item?.companyId ?? book.companies[0]?.id ?? ""
    if (companyId) {
      addWork({ companyId, assigneeId: null, status: "backlog", title: text, notes: "Captured from Lock-In.", due: null })
    }
    setCaptureText("")
    setCapturing(false)
    cue("commit")
  }, [addWork, book.companies, captureText, item])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable))
      if (event.key === "Escape") {
        event.preventDefault()
        if (capturing) {
          setCapturing(false)
          return
        }
        close()
        return
      }
      if (event.shiftKey && event.key.toLowerCase() === "l") {
        event.preventDefault()
        close()
        return
      }
      if (typing) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === "n") {
        event.preventDefault()
        setCapturing(true)
        window.setTimeout(() => captureRef.current?.focus(), 20)
      } else if (event.key === "Enter") {
        if (target?.tagName === "BUTTON") return
        event.preventDefault()
        void run()
      } else if (key === "j" || key === "k") {
        event.preventDefault()
        cue("tick")
      } else if (key === " ") {
        event.preventDefault()
        if (startedAt === null) start()
        else stop()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [capturing, close, run, start, startedAt, stop])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  const remaining = totalSeconds > 0 ? Math.max(0, totalSeconds - elapsed) : elapsed
  const mm = String(Math.floor(remaining / 60)).padStart(2, "0")
  const ss = String(remaining % 60).padStart(2, "0")
  const timerProgress = totalSeconds > 0 ? Math.min(1, elapsed / totalSeconds) : 0

  const context = item ? priorityContext(item, book, undefined) : []
  const pulse = hud.payload?.pulse
  const nodes = hud.payload?.nodes ?? []

  return (
    <div className="no-print fixed inset-0 z-[115] flex flex-col bg-background/98 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-label="Lock-In focus mode">
      <div className="pointer-events-none absolute inset-0 wr-lockin-grid opacity-60" aria-hidden />

      <header className="relative flex items-center gap-3 border-b border-border px-3 py-2">
        <StatusPip tone="up" live label="Locked in" />
        <span className="font-mono text-[10px] tracking-[0.26em] text-amber uppercase">Lock-in</span>
        <span className="font-mono text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
          {rank.name} · {operator.xp} PTS · {openCount} open
        </span>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCapturing(true)
              window.setTimeout(() => captureRef.current?.focus(), 20)
            }}
            className="border border-border px-2 py-1 font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase hover:border-amber hover:text-amber"
          >
            capture <span className="text-amber">N</span>
          </button>
          <button
            type="button"
            onClick={close}
            className="border border-amber/50 px-2 py-1 font-mono text-[9px] tracking-[0.14em] text-amber uppercase hover:bg-amber/10"
          >
            exit <span className="text-amber">esc</span>
          </button>
        </div>
      </header>

      <div className="relative grid min-h-0 flex-1 gap-2 overflow-y-auto p-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:overflow-hidden">
        {/* Stage: the active item. */}
        <section className="wr-panel wr-corners-4 flex min-h-0 flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-border/80 px-3 py-1.5">
            <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Active item</span>
            <span className="font-mono text-[9px] text-muted-foreground">
              {item ? `${item.code} · ${item.xp} PTS` : "queue clear"}
            </span>
          </div>
          {item ? (
            <div className={cn("flex min-h-0 flex-1 flex-col p-3", flash ? "wr-flash" : "")}>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "border px-1.5 py-px font-mono text-[9px] tracking-[0.14em] uppercase",
                    item.tone === "down" ? "border-down/60 text-down" : item.tone === "warn" ? "border-amber/60 text-amber" : "border-up/60 text-up",
                  )}
                >
                  {item.kind}
                </span>
                {item.companyName ? <span className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">{item.companyName}</span> : null}
              </div>
              <h2 className="mt-2 text-xl leading-tight font-medium tracking-tight">{item.title}</h2>
              <p className="mt-1.5 max-w-2xl text-[12px] text-muted-foreground">{item.detail}</p>
              {context.length ? (
                <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-foreground/80">
                  {context.map((line) => (
                    <li key={line} className="border-l border-amber/40 pl-2">
                      {line}
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void run()}
                  disabled={busy}
                  className="border border-up/60 bg-up/10 px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-up uppercase hover:bg-up/20 disabled:opacity-50"
                >
                  {busy ? "clearing…" : item.action === "complete" ? "mark done" : item.action === "ack" ? "acknowledge" : "clear item"}
                </button>
                <Link
                  href={item.href}
                  onClick={close}
                  className="border border-border px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase hover:border-amber hover:text-amber"
                >
                  open source
                </Link>
                {item.companyId ? (
                  <Link
                    href={`/bi?q=${encodeURIComponent(`What should I do about: ${item.title}?`)}`}
                    onClick={close}
                    className="border border-border px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase hover:border-amber hover:text-amber"
                  >
                    ask bi
                  </Link>
                ) : null}
                <Link
                  href="/operations/tasks"
                  onClick={close}
                  className="border border-border px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase hover:border-amber hover:text-amber"
                >
                  delegate
                </Link>
              </div>

              <div className="mt-auto grid gap-1 pt-4">
                <div className="flex items-center justify-between font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
                  <span>Queue</span>
                  <span>
                    {openCount} open · {Object.values(hud.cleared).filter((day) => day === today).length} cleared today
                  </span>
                </div>
                <div className="relative h-1 bg-border/60">
                  <div className="absolute inset-y-0 left-0 bg-up" style={{ width: `${queue ? Math.min(100, ((queue.items.length - openCount) / Math.max(1, queue.items.length)) * 100) : 100}%` }} />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <StatusPip tone="up" live label="Clear" />
              <p className="font-mono text-[11px] tracking-[0.2em] text-up uppercase">Priority queue clear</p>
              <p className="max-w-sm text-[12px] text-muted-foreground">
                Every item on today’s queue is cleared. The close is quiet — keep the timer running or exit to the desk.
              </p>
            </div>
          )}
        </section>

        {/* Timer and queue. */}
        <div className="flex min-h-0 flex-col gap-2">
          <section className="wr-panel wr-corners-4 shrink-0">
            <div className="flex items-center justify-between border-b border-border/80 px-2.5 py-1.5">
              <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Focus timer</span>
              <span className="font-mono text-[9px] text-muted-foreground">{sessions} sessions</span>
            </div>
            <div className="p-2.5">
              <div className="flex items-baseline justify-between">
                <span className={cn("font-mono text-4xl leading-none tabular-nums", done ? "text-up" : startedAt !== null ? "text-amber" : "text-foreground")}>
                  {mm}:{ss}
                </span>
                <span className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
                  {done ? "complete" : startedAt !== null ? "running" : "ready"}
                </span>
              </div>
              <div className="relative mt-2 h-1 bg-border/60">
                <div className="absolute inset-y-0 left-0 bg-amber transition-[width] duration-300" style={{ width: `${timerProgress * 100}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {PRESETS.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    aria-pressed={preset === row.id}
                    onClick={() => {
                      setPreset(row.id)
                      reset()
                    }}
                    className={cn(
                      "border px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase",
                      preset === row.id ? "border-amber bg-amber/15 text-amber" : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {row.label}
                  </button>
                ))}
                <span className="ml-auto flex gap-1">
                  {startedAt === null ? (
                    <button type="button" onClick={start} className="border border-amber/60 px-2 py-0.5 font-mono text-[9px] tracking-[0.14em] text-amber uppercase hover:bg-amber/10">
                      start
                    </button>
                  ) : (
                    <button type="button" onClick={stop} className="border border-down/50 px-2 py-0.5 font-mono text-[9px] tracking-[0.14em] text-down uppercase hover:bg-down/10">
                      stop
                    </button>
                  )}
                  <button type="button" onClick={reset} className="border border-border px-2 py-0.5 font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase hover:text-foreground">
                    reset
                  </button>
                </span>
              </div>
            </div>
          </section>

          <section className="wr-panel wr-corners-4 flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between border-b border-border/80 px-2.5 py-1.5">
              <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Queue</span>
              <span className="font-mono text-[9px] text-muted-foreground">{openCount} open</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {(queue?.items ?? [])
                .filter((row) => !cleared.has(row.id))
                .slice(0, 14)
                .map((row) => (
                  <div key={row.id} className="flex items-start gap-1.5 border-b border-border/40 px-2 py-1 last:border-b-0">
                    <span
                      className={cn(
                        "mt-0.5 shrink-0 border px-1 font-mono text-[8px] uppercase",
                        row.tone === "down" ? "border-down/50 text-down" : row.tone === "warn" ? "border-amber/50 text-amber" : "border-up/50 text-up",
                      )}
                    >
                      {row.code}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[10.5px]">{row.title}</span>
                    <span className="shrink-0 font-mono text-[8px] text-muted-foreground">{row.xp}</span>
                  </div>
                ))}
              {openCount === 0 ? <p className="px-2 py-3 text-[11px] text-muted-foreground">Queue clear.</p> : null}
            </div>
          </section>
        </div>
      </div>

      {/* The pulse: awareness without leaving focus mode. */}
      <footer className="relative flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-3 py-1.5 font-mono text-[9.5px]">
        <span className="tracking-[0.2em] text-amber uppercase">Portfolio Pulse</span>
        <span className="flex items-baseline gap-1">
          <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">{hud.payload?.holdcoWide ? "NAV" : "EQUITY"}</span>
          <span className="tabular-nums">
            {(() => {
              const value = hud.payload?.holdcoWide ? pulse?.holdcoNav ?? null : pulse?.bookEquity ?? null
              return value === null ? "—" : compactMoney(value)
            })()}
          </span>
          <Chip tone={deltaChip(hud.payload?.holdcoWide ? pulse?.holdcoNavDelta ?? null : pulse?.bookEquityDelta ?? null).tone}>
            {deltaChip(hud.payload?.holdcoWide ? pulse?.holdcoNavDelta ?? null : pulse?.bookEquityDelta ?? null).text}
          </Chip>
        </span>
        <span className="flex items-baseline gap-1">
          <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Cash</span>
          <span className="tabular-nums">{compactMoney(pulse?.cash ?? 0)}</span>
        </span>
        <span className="flex items-baseline gap-1">
          <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">NI</span>
          <span className={cn("tabular-nums", (pulse?.netIncome ?? 0) < 0 ? "text-down" : "")}>{compactMoney(pulse?.netIncome ?? 0)}</span>
        </span>
        <span className="flex items-center gap-1">
          <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Elevated</span>
          <span className={cn("tabular-nums", (hud.payload?.health.elevated ?? 0) > 0 ? "text-down" : "text-up")}>{hud.payload?.health.elevated ?? 0}</span>
        </span>
        <span className="hidden items-center gap-1 md:flex">
          {nodes.slice(0, 8).map((node) => (
            <span key={node.id} className="inline-flex items-center gap-0.5" title={`${node.name} · ${node.revenueLabel}`}>
              <span className={cn("inline-block size-1.5 rounded-full", node.runwayThreat ? "bg-down" : node.tone === "up" ? "bg-up" : node.tone === "down" ? "bg-down" : "bg-amber")} />
              <span className="text-[8px] text-muted-foreground">{node.id.replace(/^c_/, "").slice(0, 3).toUpperCase()}</span>
            </span>
          ))}
        </span>
        <span className="ml-auto text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">space start/stop · n capture · esc exit</span>
      </footer>

      {capturing ? (
        <div className="absolute inset-0 z-10 grid place-items-start bg-background/70 px-4 pt-[18vh] backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Capture a new item">
          <form
            className="mx-auto w-full max-w-lg border border-amber/40 bg-card p-3"
            onSubmit={(event) => {
              event.preventDefault()
              submitCapture()
            }}
          >
            <div className="flex items-center gap-2">
              <StatusPip tone="warn" label="Capture" />
              <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Quick capture</span>
            </div>
            <input
              ref={captureRef}
              value={captureText}
              onChange={(event) => setCaptureText(event.target.value)}
              placeholder="Fire off a task or a note without breaking flow…"
              aria-label="Capture a task"
              className="mt-2 h-9 w-full border border-border bg-background px-2 font-mono text-xs outline-none focus:border-amber"
            />
            <div className="mt-2 flex items-center gap-2">
              <button type="submit" className="border border-amber bg-amber px-2.5 py-1 font-mono text-[10px] tracking-[0.14em] text-primary-foreground uppercase">
                file it
              </button>
              <button
                type="button"
                onClick={() => {
                  setCapturing(false)
                  setCaptureText("")
                }}
                className="border border-border px-2.5 py-1 font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase hover:text-foreground"
              >
                cancel
              </button>
              <span className="ml-auto font-mono text-[9px] text-muted-foreground">files to {item?.companyName ?? book.companies[0]?.name ?? "the register"}</span>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}

function Chip({ tone, children }: { tone: "up" | "down" | "neutral"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "border px-0.5 text-[8px] tabular-nums",
        tone === "up" ? "border-up/40 text-up" : tone === "down" ? "border-down/40 text-down" : "border-border text-muted-foreground",
      )}
    >
      {children}
    </span>
  )
}

/** Exposed for the header button's aria description. */
export function lockInHint(nodes: PortfolioNode[]) {
  return `${nodes.length} units on the radar`
}
