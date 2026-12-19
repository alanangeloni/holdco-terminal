"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { cn } from "cn"
import { openBiDesk } from "@/components/bi/open"
import { KeyCap, StatusPip } from "@/components/warroom/kit"
import { groupEntries, rankEntries, stepIndex, type ConsoleEntry } from "@/lib/console"
import { todayISO } from "@/lib/format"
import { navFor } from "@/lib/nav"
import { usePortfolio } from "@/lib/store"
import { filterBook, useScope } from "@/lib/scope"
import type { Actor, Task } from "@/lib/ops/types"
import { cue } from "@/lib/sound"

/**
 * The command console.
 *
 * The Ctrl-K palette grown into a keyboard-first control deck: every desk, every
 * company, every open task, every agent, and the allocation actions, in one list
 * that never leaves the keyboard. It reads the same book store, the same board
 * and the same roster the pages do, so a walled session gets its own slice.
 */

interface ConsoleProps {
  onClose: () => void
}

interface CommandDef {
  id: string
  label: string
  hint?: string
  keys?: string
  run: () => void
}

/**
 * Mounted only while it is open, so every visit starts from an empty query and the
 * top of the list without an effect resetting state.
 */
export function OperatorConsole({ onClose }: ConsoleProps) {
  const router = useRouter()
  const scope = useScope()
  // The console indexes the book the way the session sees it, not the raw store,
  // so a walled operator cannot surface a company or an ask they may not open.
  const full = usePortfolio()
  const book = useMemo(() => filterBook(full, scope.companyIds), [full, scope.companyIds])
  const holdcoWide = scope.companyIds === null
  const owner = scope.role === "owner"
  const [query, setQuery] = useState("")
  /** The highlighted row is kept by id, so a filter change cannot leave it stranded. */
  const [activeId, setActiveId] = useState<string | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [actors, setActors] = useState<Actor[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)

  const companies = book.companies

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 30)
    return () => window.clearTimeout(id)
  }, [])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetch("/api/ops/tasks", { cache: "no-store" }).then((response) => (response.ok ? response.json() : { tasks: [] })),
      fetch("/api/ops/actors", { cache: "no-store" }).then((response) => (response.ok ? response.json() : { actors: [] })),
    ])
      .then(([taskBody, actorBody]) => {
        if (cancelled) return
        setTasks((taskBody as { tasks: Task[] }).tasks ?? [])
        setActors((actorBody as { actors: Actor[] }).actors ?? [])
      })
      .catch(() => {
        // The console still works over the portfolio when the operations board is unreachable.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const go = useCallback(
    (href: string) => {
      onClose()
      cue("open")
      router.push(href)
    },
    [onClose, router],
  )

  const commands = useMemo<CommandDef[]>(() => {
    const list: CommandDef[] = [
      ...navFor({ holdcoWide, owner })
        .flatMap((group) => group.items)
        .map((item) => ({ id: `go:${item.href}`, label: `Go to ${item.label}`, hint: item.code, keys: item.code, run: () => go(item.href) })),
      { id: "go:who", label: "Open the unit-status board", hint: "agents and people", run: () => go("/operations/who") },
      // The analyst opens in place rather than navigating, so it works from any desk.
      { id: "bi:ask", label: "Ask the BI analyst", hint: "charts, comparisons, citations", keys: "⇧⌘B", run: () => { onClose(); openBiDesk() } },
      ...(holdcoWide ? [{ id: "go:capital", label: "Open capital allocation", hint: "capital allocation", run: () => go("/capital") }] : []),
      ...(holdcoWide ? [{ id: "go:deals", label: "Open the M&A pipeline", hint: "acquisitions and new builds", run: () => go("/deals") }] : []),
      { id: "go:switch", label: "Switch operator", hint: "demo session", run: () => go("/switch") },
      { id: "go:styles", label: "Change the look", hint: "every style", run: () => go("/styles") },
    ]
    return list
  }, [go, holdcoWide, owner, onClose])

  const entries = useMemo<(ConsoleEntry & { run: () => void })[]>(() => {
    const rows: (ConsoleEntry & { run: () => void })[] = []
    for (const command of commands) {
      rows.push({ id: command.id, group: "Console", code: "CMD", label: command.label, hint: command.hint, keys: command.keys, run: command.run })
    }
    for (const company of companies) {
      rows.push({
        id: `co:${company.id}`,
        group: "Companies",
        code: "UNIT",
        label: company.name,
        hint: company.industry,
        run: () => go(`/companies/${company.id}`),
      })
    }
    for (const task of tasks.filter((row) => row.status !== "done")) {
      const owner = actors.find((actor) => actor.id === task.assigneeActorId)
      rows.push({
        id: `task:${task.id}`,
        group: "Open tasks",
        code: "TSK",
        label: task.title,
        hint: [owner?.name ?? "Unassigned", task.status, task.dueDate ?? "no date"].join(" · "),
        run: () => go(`/operations/tasks/${task.id}`),
      })
    }
    for (const ask of holdcoWide ? book.asks.filter((row) => row.status === "open") : []) {
      rows.push({
        id: `ask:${ask.id}`,
        group: "Capital asks",
        code: "CAP",
        label: ask.title,
        hint: ask.kind === "cash" ? `cash · ${ask.recommendation}` : `attention · ${ask.recommendation}`,
        run: () => go("/capital"),
      })
    }
    for (const actor of actors.filter((row) => row.kind === "agent")) {
      rows.push({
        id: `agent:${actor.id}`,
        group: "Agents",
        code: "AGT",
        label: actor.name,
        hint: actor.status,
        run: () => go(`/operations/team/${actor.id}`),
      })
    }
    for (const actor of actors.filter((row) => row.kind === "human")) {
      rows.push({
        id: `human:${actor.id}`,
        group: "People",
        code: "PPL",
        label: actor.name,
        hint: actor.jobTitle || actor.status,
        run: () => go("/operations/team"),
      })
    }
    for (const customer of book.customers) {
      rows.push({
        id: `cu:${customer.id}`,
        group: "Customers",
        code: "CUS",
        label: customer.name,
        hint: customer.segment,
        run: () => go(`/companies/${customer.companyId}?tab=receivables`),
      })
    }
    for (const page of book.pages) {
      rows.push({ id: `doc:${page.id}`, group: "The record", code: "DOC", label: page.title, hint: page.kind, run: () => go(`/companies/${page.companyId}?tab=wiki`) })
    }
    return rows
  }, [actors, book.asks, book.customers, book.pages, commands, companies, go, holdcoWide, tasks])

  const ranked = useMemo(() => {
    const ordered = rankEntries(entries, query)
    const byId = new Map(entries.map((entry) => [entry.id, entry]))
    return ordered.flatMap((row) => {
      const full = byId.get(row.id)
      return full ? [full] : []
    })
  }, [entries, query])

  const grouped = useMemo(() => groupEntries(ranked), [ranked])
  const flat = useMemo(() => grouped.flatMap((group) => group.entries), [grouped])
  const active = useMemo(() => {
    const found = activeId ? flat.findIndex((entry) => entry.id === activeId) : -1
    return found >= 0 ? found : 0
  }, [activeId, flat])

  const move = useCallback(
    (delta: number) => {
      if (!flat.length) return
      const next = flat[stepIndex(active, delta, flat.length)]
      if (next) setActiveId(next.id)
    },
    [active, flat],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key === "ArrowDown") {
        event.preventDefault()
        move(1)
        return
      }
      if (event.key === "ArrowUp") {
        event.preventDefault()
        move(-1)
        return
      }
      if (event.key === "Enter") {
        event.preventDefault()
        const chosen = flat[active]
        if (chosen) entries.find((row) => row.id === chosen.id)?.run()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [active, entries, flat, move, onClose])

  return (
    <div className="no-print fixed inset-0 z-[110] flex items-start justify-center px-3 pt-[8vh]" role="dialog" aria-modal="true" aria-label="Command console">
      <button type="button" aria-label="Close the console" className="absolute inset-0 cursor-default bg-background/70 backdrop-blur-[2px]" onClick={onClose} />
      <div className="wr-panel wr-corners-4 relative w-full max-w-2xl overflow-hidden border-amber/30 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-2 border-b border-border/80 px-3 py-2">
          <StatusPip tone="up" live label="Console ready" />
          <span className="font-mono text-[9px] tracking-[0.24em] text-amber">OPERATOR CONSOLE</span>
          <span className="ml-auto flex items-center gap-1 font-mono text-[9px] text-muted-foreground">
            <KeyCap>↑</KeyCap>
            <KeyCap>↓</KeyCap>
            <KeyCap>↵</KeyCap>
            <KeyCap>esc</KeyCap>
          </span>
        </div>
        <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
          <span className="font-mono text-[11px] text-amber">&gt;</span>
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Company, desk, task, agent, ask, customer…"
            aria-label="Search the command console"
            className="h-6 w-full bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
          <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
            {flat.length} / {entries.length}
          </span>
        </div>
        <div className="max-h-[56vh] min-h-40 overflow-y-auto py-1">
          {flat.length === 0 ? (
            <p className="px-3 py-6 text-center font-mono text-[11px] text-muted-foreground">No match. Try a company, a desk code, or an agent name.</p>
          ) : null}
          {grouped.map((group) => (
            <div key={group.group}>
              <div className="flex items-center gap-2 px-3 pt-2 pb-1">
                <span className="font-mono text-[9px] tracking-[0.22em] text-muted-foreground uppercase">{group.group}</span>
                <span className="h-px flex-1 bg-border/60" />
              </div>
              {group.entries.map((entry) => {
                const index = flat.findIndex((row) => row.id === entry.id)
                const on = index === active
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onMouseEnter={() => setActiveId(entry.id)}
                    onClick={() => entries.find((row) => row.id === entry.id)?.run()}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs",
                      on ? "bg-amber/12 text-foreground" : "text-foreground/85 hover:bg-muted/50",
                    )}
                  >
                    <span className={cn("w-9 shrink-0 font-mono text-[9px]", on ? "text-amber" : "text-amber/60")}>{entry.code}</span>
                    <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                    {entry.hint ? <span className="hidden shrink-0 max-w-56 truncate font-mono text-[9.5px] text-muted-foreground sm:inline">{entry.hint}</span> : null}
                    {on ? <span className="shrink-0 font-mono text-[9px] text-amber">↵</span> : null}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 px-3 py-1.5 font-mono text-[9px] text-muted-foreground">
          <span>{companies.length} units</span>
          <span>·</span>
          <span>{tasks.filter((task) => task.status !== "done").length} open tasks</span>
          <span>·</span>
          <span>{actors.filter((actor) => actor.kind === "agent").length} agents</span>
          <span>·</span>
          <span>close {book.asOf}</span>
          <span className="ml-auto">{todayISO()}</span>
        </div>
      </div>
    </div>
  )
}
