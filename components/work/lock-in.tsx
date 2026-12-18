"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import { cue } from "@/lib/sound"
import { todayISO } from "@/lib/format"
import { EFFORT_XP, TASK_STATUS_LABEL, type Task } from "@/lib/ops/types"
import { isBlocked, shipXp, statusIndex } from "@/lib/ops/work-engine"
import { sprintReading, xpFor } from "@/lib/ops/execution"
import { operatorFor, useOperator } from "@/lib/operator"
import { useScope } from "@/lib/scope"
import { GradeBadge } from "@/components/work/execution-hud"
import { PriorityPill, StatusPill } from "@/components/work/chips"
import { useWorkspace } from "@/lib/ops/workspace-client"

/**
 * God-Mode Lock-In.
 *
 * A full-bleed focus surface over the desk: pick the three needle-movers for the
 * session, run a timer, tick subtasks, and ship cards — each ship pays its points
 * into the same operator scoreboard the rest of the terminal reads, so the streak
 * and the weekly bar move here first.
 *
 * It is a place, not a mode: leaving restores the desk you came from, and the
 * session recap is the receipt for what the session actually did.
 */

const TIMERS = [
  { id: "25", label: "25", minutes: 25 },
  { id: "50", label: "50", minutes: 50 },
  { id: "90", label: "90", minutes: 90 },
  { id: "open", label: "Open", minutes: 0 },
] as const

type TimerId = (typeof TIMERS)[number]["id"]

const MAX_PICKS = 3

export function LockInOverlay({ onExit }: { onExit: () => void }) {
  const workspace = useWorkspace()
  const scope = useScope()
  const today = todayISO()
  const operator = useOperator((state) => operatorFor(state, scope.actorId))
  const logFocus = useOperator((state) => state.focus)

  const tasks = workspace.tasks
  const live = useMemo(() => tasks.filter((task) => task.status !== "done"), [tasks])
  const reading = useMemo(() => sprintReading(tasks, today), [tasks, today])

  const [timer, setTimer] = useState<TimerId>("25")
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [sessions, setSessions] = useState(0)
  const [recap, setRecap] = useState(false)
  const [shipped, setShipped] = useState<string[]>([])
  const [flashed, setFlashed] = useState<string | null>(null)
  const [capture, setCapture] = useState("")
  const captureRef = useRef<HTMLInputElement | null>(null)

  // The default picks are the three that cost the most to leave alone. They are
  // derived rather than written by an effect: until the operator picks by hand,
  // the suggestion is whatever the board says right now.
  const [manualPicks, setManualPicks] = useState<string[] | null>(null)
  const suggested = useMemo(() => {
    const ranked = [...live].sort((left, right) => {
      const weight = (task: Task) => (task.priority === "urgent" ? 0 : task.priority === "high" ? 1 : 2) * 10 + (isBlocked(task) ? 0 : 5) - statusIndex(task.status)
      return weight(left) - weight(right)
    })
    return ranked.slice(0, MAX_PICKS).map((task) => task.id)
  }, [live])
  const picks = manualPicks ?? suggested
  const setPicks = setManualPicks

  const minutes = TIMERS.find((entry) => entry.id === timer)?.minutes ?? 25
  const totalSeconds = minutes * 60

  useEffect(() => {
    if (startedAt === null) return
    const tick = () => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000)
      setElapsed(seconds)
      if (totalSeconds > 0 && seconds >= totalSeconds) {
        setStartedAt(null)
        setSessions((value) => value + 1)
        logFocus(scope.actorId, minutes, today)
        cue("clear")
      }
    }
    tick()
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
  }, [logFocus, minutes, scope.actorId, startedAt, today, totalSeconds])

  const start = useCallback(() => {
    setStartedAt(Date.now())
    setElapsed(0)
    cue("lockin")
  }, [])

  const stop = useCallback(() => {
    if (startedAt !== null) {
      const spent = Math.max(1, Math.round((Date.now() - startedAt) / 60_000))
      logFocus(scope.actorId, spent, today)
      setSessions((value) => value + 1)
    }
    setStartedAt(null)
    cue("release")
  }, [logFocus, scope.actorId, startedAt, today])

  const ship = useCallback(
    async (task: Task) => {
      const before = task.status
      const next = await workspace.update(task.id, { status: before === "done" ? "doing" : "done" })
      if (!next) return
      if (before !== "done") {
        setShipped((current) => [...new Set([...current, task.id])])
        setFlashed(task.id)
        window.setTimeout(() => setFlashed(null), 800)
        cue("clear")
      }
    },
    [workspace],
  )

  const togglePick = useCallback(
    (id: string) => {
      const current = picks
      const next = current.includes(id) ? current.filter((entry) => entry !== id) : current.length >= MAX_PICKS ? [...current.slice(1), id] : [...current, id]
      setPicks(next)
      cue("tick")
    },
    [picks, setPicks],
  )

  const leave = useCallback(() => {
    if (startedAt !== null) stop()
    setRecap(true)
  }, [startedAt, stop])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable))
      if (event.key === "Escape") {
        event.preventDefault()
        if (recap) onExit()
        else leave()
        return
      }
      if (typing) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === " ") {
        event.preventDefault()
        if (startedAt === null) start()
        else stop()
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault()
        window.setTimeout(() => captureRef.current?.focus(), 20)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [leave, onExit, recap, start, startedAt, stop])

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
  const progress = totalSeconds > 0 ? Math.min(1, elapsed / totalSeconds) : 0

  const picked = picks.map((id) => tasks.find((task) => task.id === id)).filter((task): task is Task => Boolean(task))
  const sessionXp = xpFor(tasks.filter((task) => shipped.includes(task.id)), today)
  const streak = operator.streak

  if (recap) {
    return (
      <div className="no-print fixed inset-0 z-[118] flex flex-col bg-background/98 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-label="Lock-In session recap">
        <div className="pointer-events-none absolute inset-0 wr-lockin-grid opacity-50" aria-hidden />
        <div className="relative m-auto w-full max-w-2xl border border-amber/40 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] tracking-[0.26em] text-amber uppercase">Session recap</span>
            <GradeBadge grade={reading.velocity.grade} />
          </div>
          <div className="mt-3 grid gap-px bg-border sm:grid-cols-4">
            <Recap label="Shipped" value={String(shipped.length)} tone="up" />
            <Recap label="Points" value={`+${sessionXp}`} tone="up" />
            <Recap label="Focus" value={`${sessions * (minutes || 0)}m`} tone="warn" />
            <Recap label="Streak" value={`${streak}d`} tone="warn" />
          </div>
          <ul className="mt-3 grid gap-1">
            {shipped.length === 0 ? <li className="font-mono text-[10.5px] text-muted-foreground">Nothing shipped this session. The picks are still there when you come back.</li> : null}
            {shipped.map((id) => {
              const task = tasks.find((entry) => entry.id === id)
              if (!task) return null
              return (
                <li key={id} className="flex items-center gap-2 border-b border-border/50 pb-1 font-mono text-[10.5px]">
                  <span className="text-up">✓</span>
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  <span className="shrink-0 text-amber">+{shipXp(task, today)}</span>
                </li>
              )
            })}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={onExit} className="border border-amber bg-amber px-2.5 py-1.5 font-mono text-[10px] tracking-[0.14em] text-primary-foreground uppercase">
              back to the desk
            </button>
            <button
              type="button"
              onClick={() => {
                setRecap(false)
                setShipped([])
              }}
              className="border border-border px-2.5 py-1.5 font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase hover:border-amber hover:text-amber"
            >
              another session
            </button>
            <span className="ml-auto font-mono text-[9px] text-muted-foreground">esc leaves</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="no-print fixed inset-0 z-[118] flex flex-col bg-background/98 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-label="Lock-In focus mode">
      <div className="pointer-events-none absolute inset-0 wr-lockin-grid opacity-50" aria-hidden />

      <header className="relative flex flex-wrap items-center gap-3 border-b border-border px-3 py-2">
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-1.5 rounded-full bg-up" aria-hidden />
          <span className="font-mono text-[9px] tracking-[0.2em] text-up uppercase">Locked in</span>
        </span>
        <span className="font-mono text-[10px] tracking-[0.26em] text-amber uppercase">God-mode focus</span>
        <span className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
          velocity {reading.velocity.score} · {streak} day streak · {reading.weeklyXp}/{reading.weeklyTarget} weekly
        </span>
        <div className="ml-auto flex items-center gap-2">
          <span className="font-mono text-[9px] text-muted-foreground">
            {picks.length}/{MAX_PICKS} picks
          </span>
          <button type="button" onClick={leave} className="border border-amber/60 px-2 py-1 font-mono text-[9px] tracking-[0.14em] text-amber uppercase hover:bg-amber/10">
            finish · esc
          </button>
        </div>
      </header>

      <div className="relative grid min-h-0 flex-1 gap-2 overflow-y-auto p-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:overflow-hidden">
        <section className="flex min-h-0 flex-col border border-border bg-card">
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
            <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Top three needle-movers</span>
            <span className="font-mono text-[9px] text-muted-foreground">{sessionXp} pts this session</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {picked.length === 0 ? <p className="p-3 text-[12px] text-muted-foreground">Pick up to three cards from the right.</p> : null}
            {picked.map((task) => (
              <article key={task.id} className={cn("border-b border-border/60 p-2.5", flashed === task.id ? "wr-flash" : "")}>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="min-w-0 flex-1 text-[15px] leading-snug font-medium">{task.title}</h2>
                  <PriorityPill priority={task.priority} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <StatusPill status={task.status} />
                  <span className="font-mono text-[9px] text-muted-foreground">{task.effort} · pays {EFFORT_XP[task.effort]}</span>
                  {task.dueDate ? <span className="font-mono text-[9px] text-muted-foreground">due {task.dueDate}</span> : null}
                </div>
                {task.subtasks.length > 0 ? (
                  <ul className="mt-1.5 grid gap-0.5">
                    {task.subtasks.map((item) => (
                      <li key={item.id} className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void workspace.toggleSubtask(task.id, item.id, !item.done)}
                          aria-label={item.done ? `Reopen ${item.title}` : `Complete ${item.title}`}
                          className={cn("grid size-3.5 shrink-0 place-items-center border text-[8px]", item.done ? "border-up/60 bg-up/15 text-up" : "border-border text-transparent hover:border-amber hover:text-amber")}
                        >
                          ✓
                        </button>
                        <span className={cn("text-[11px]", item.done ? "text-muted-foreground line-through" : "")}>{item.title}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void ship(task)}
                    className={cn(
                      "border px-2.5 py-1 font-mono text-[10px] tracking-[0.12em] uppercase",
                      task.status === "done" ? "border-border text-muted-foreground hover:border-amber hover:text-amber" : "border-up/60 bg-up/10 text-up hover:bg-up/20",
                    )}
                  >
                    {task.status === "done" ? "reopen" : `ship · +${shipXp(task, today)}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => void workspace.update(task.id, { status: task.status === "blocked" ? "doing" : "blocked" })}
                    className={cn("border px-2 py-1 font-mono text-[10px] tracking-[0.12em] uppercase", task.status === "blocked" ? "border-up/60 text-up" : "border-down/50 text-down hover:bg-down/10")}
                  >
                    {task.status === "blocked" ? "unblock" : "block"}
                  </button>
                  <button type="button" onClick={() => togglePick(task.id)} className="ml-auto border border-border px-2 py-1 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase hover:text-foreground">
                    unpick
                  </button>
                </div>
              </article>
            ))}
          </div>
          <form
            className="flex items-center gap-1 border-t border-border px-2 py-1.5"
            onSubmit={(event) => {
              event.preventDefault()
              if (!capture.trim()) return
              void workspace.create({ title: capture.trim(), status: "backlog", companyId: picked[0]?.companyId ?? null, priority: "normal", effort: "M" })
              setCapture("")
              cue("commit")
            }}
          >
            <span className="font-mono text-[9px] tracking-[0.14em] text-amber uppercase">capture n</span>
            <input
              ref={captureRef}
              value={capture}
              onChange={(event) => setCapture(event.target.value)}
              placeholder="File a task without leaving focus"
              aria-label="Capture a task"
              className="h-7 min-w-0 flex-1 border border-border bg-background px-2 font-mono text-[11px] outline-none focus:border-amber"
            />
            <button type="submit" className="border border-amber bg-amber px-2 py-1 font-mono text-[9px] tracking-[0.12em] text-primary-foreground uppercase">
              file
            </button>
          </form>
        </section>

        <div className="flex min-h-0 flex-col gap-2">
          <section className="shrink-0 border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-2.5 py-1.5">
              <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Focus timer</span>
              <span className="font-mono text-[9px] text-muted-foreground">{sessions} sessions</span>
            </div>
            <div className="p-2.5">
              <div className="flex items-baseline justify-between">
                <span className={cn("font-mono text-4xl leading-none tabular-nums", startedAt !== null ? "text-amber" : "text-foreground")}>
                  {mm}:{ss}
                </span>
                <span className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">{startedAt !== null ? "running" : "ready"}</span>
              </div>
              <div className="relative mt-2 h-1 bg-border">
                <div className="absolute inset-y-0 left-0 bg-amber transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {TIMERS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    aria-pressed={timer === entry.id}
                    onClick={() => {
                      setTimer(entry.id)
                      setStartedAt(null)
                      setElapsed(0)
                    }}
                    className={cn("border px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase", timer === entry.id ? "border-amber bg-amber/15 text-amber" : "border-border text-muted-foreground hover:text-foreground")}
                  >
                    {entry.label}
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
                </span>
              </div>
            </div>
          </section>

          <section className="flex min-h-0 flex-1 flex-col border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-2.5 py-1.5">
              <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Pick your needle-movers</span>
              <span className="font-mono text-[9px] text-muted-foreground">{live.length} open</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {live
                .filter((task) => !picks.includes(task.id))
                .slice(0, 40)
                .map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => togglePick(task.id)}
                    className="flex w-full items-center gap-1.5 border-b border-border/40 px-2 py-1 text-left last:border-b-0 hover:bg-muted"
                  >
                    <span className="shrink-0 font-mono text-[8px] text-amber/70">+</span>
                    <span className="min-w-0 flex-1 truncate text-[10.5px]">{task.title}</span>
                    <span className="shrink-0 font-mono text-[8px] text-muted-foreground">{TASK_STATUS_LABEL[task.status]}</span>
                    <span className="shrink-0 font-mono text-[8px] text-amber">{EFFORT_XP[task.effort]}</span>
                  </button>
                ))}
              {live.length === 0 ? <p className="px-2 py-3 text-[11px] text-muted-foreground">Every card is shipped. Nothing left to pick.</p> : null}
            </div>
          </section>
        </div>
      </div>

      <footer className="relative flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-3 py-1.5 font-mono text-[9.5px]">
        <span className="tracking-[0.2em] text-amber uppercase">Session</span>
        <span className="flex items-baseline gap-1">
          <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Streak</span>
          <span className={cn("tabular-nums", streak > 0 ? "text-up" : "text-muted-foreground")}>{streak}d</span>
        </span>
        <span className="flex items-baseline gap-1">
          <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Weekly</span>
          <span className="tabular-nums">{reading.weeklyXp}/{reading.weeklyTarget}</span>
        </span>
        <span className="flex items-baseline gap-1">
          <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Blocked</span>
          <span className={cn("tabular-nums", reading.blocked > 0 ? "text-down" : "text-up")}>{reading.blocked}</span>
        </span>
        <span className="flex items-baseline gap-1">
          <span className="text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Shipped</span>
          <span className="tabular-nums text-up">{shipped.length}</span>
        </span>
        <span className="ml-auto text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">space start/stop · n capture · esc recap</span>
      </footer>
    </div>
  )
}

function Recap({ label, value, tone }: { label: string; value: string; tone: "up" | "down" | "warn" }) {
  return (
    <div className="bg-card px-2.5 py-2">
      <div className="text-[8.5px] tracking-[0.16em] text-muted-foreground uppercase">{label}</div>
      <div className={cn("font-mono text-xl tabular-nums", tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-amber")}>{value}</div>
    </div>
  )
}
