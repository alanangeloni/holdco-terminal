"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { cn } from "cn"
import { BiChartCard } from "@/components/bi/card"
import { CitationList, ResultTableView } from "@/components/bi/citations"
import { chartsOf, useBiDesk, type DeskContext, type DeskTurn } from "@/components/bi/use-desk"
import { Classification, KeyCap, StatusPip } from "@/components/warroom/kit"
import { useScope, useScopedBook } from "@/lib/scope"
import { openBiDesk } from "@/components/bi/open"
import type { BiConversation, BiPin, ChartSpec, ResultTable } from "@/lib/bi/types"

/**
 * The BI desk.
 *
 * A chat surface over the terminal's own book. The analyst streams an answer, the
 * charts it draws arrive as validated specs, and every figure in the prose is
 * repeated under the answer with the page it came from.
 *
 * The desk never reads the book itself: every figure comes from /api/bi/chat,
 * which runs the typed tool layer against the caller's wall. That is why a
 * member's desk answers only about their own companies.
 */

/**
 * Starter questions, built from the companies the session can actually see so a
 * member is never offered a prompt the wall would refuse.
 */
function suggestionsFor(names: string[]): { label: string; prompt: string }[] {
  const three = names.slice(0, 3)
  const two = names.slice(0, 2)
  const first = names[0]
  const list: { label: string; prompt: string }[] = [
    {
      label: `Plot revenue · ${three.length || 1} compan${three.length === 1 ? "y" : "ies"}`,
      prompt: three.length ? `Plot revenue for ${joinNames(three)} last 12 months` : "Plot revenue last 12 months",
    },
    { label: "Compare expenses YTD", prompt: "Compare expenses YTD" },
    {
      label: "Margin trend",
      prompt: two.length ? `Margin trend for ${joinNames(two)}` : "Margin trend",
    },
    { label: "Cash and runway", prompt: "What is cash and runway by company" },
    { label: "What needs attention", prompt: "What are the alerts" },
    first
      ? { label: `${first} check-in`, prompt: `How is ${first} doing` }
      : { label: "Portfolio check-in", prompt: "Which companies are in scope" },
  ]
  return list
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

export function BiDesk({
  onClose,
  initialQuestion,
  inline = false,
}: {
  onClose?: () => void
  initialQuestion?: string | null
  /** The /bi route renders the desk in the page rather than over it. */
  inline?: boolean
}) {
  const pathname = usePathname()
  const scope = useScope()
  const book = useScopedBook()
  const desk = useBiDesk()
  const [draft, setDraft] = useState("")
  const [history, setHistory] = useState<BiConversation[]>([])
  const [pins, setPins] = useState<BiPin[]>([])
  const [showHistory, setShowHistory] = useState(false)
  const [boardOpen, setBoardOpen] = useState(false)
  const scroller = useRef<HTMLDivElement | null>(null)
  const input = useRef<HTMLTextAreaElement | null>(null)

  const context = useMemo<DeskContext>(() => {
    const match = /^\/companies\/([^/?]+)/.exec(pathname ?? "")
    return { path: pathname ?? undefined, companyId: match?.[1] ?? null, page: pathname ?? undefined }
  }, [pathname])

  const refreshHistory = useCallback(async () => {
    try {
      const response = await fetch("/api/bi/conversations", { cache: "no-store" })
      if (!response.ok) return
      const body = (await response.json()) as { conversations: BiConversation[] }
      setHistory(body.conversations ?? [])
    } catch {
      // History is a convenience; the desk works without it.
    }
  }, [])

  const refreshPins = useCallback(async () => {
    try {
      const response = await fetch("/api/bi/pins", { cache: "no-store" })
      if (!response.ok) return
      const body = (await response.json()) as { pins: BiPin[] }
      setPins(body.pins ?? [])
    } catch {
      // A missing board does not block an answer.
    }
  }, [])

  useEffect(() => {
    // History and pins are conveniences: fetch them a tick after mount so the
    // first paint is the input, not a spinner.
    const timer = window.setTimeout(() => {
      void refreshHistory()
      void refreshPins()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [refreshHistory, refreshPins])

  const autoAskedRef = useRef(false)
  useEffect(() => {
    if (!initialQuestion) return
    // The flag is set inside the timer, so a Strict Mode mount/unmount/mount cycle
    // still runs the first question exactly once.
    const timer = window.setTimeout(() => {
      if (autoAskedRef.current) return
      autoAskedRef.current = true
      void desk.ask(initialQuestion, context)
    }, 0)
    return () => window.clearTimeout(timer)
    // The desk answers a prefilled question once per mount; `desk` and `context`
    // are stable enough that re-running on them would ask twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion])

  useEffect(() => {
    if (!desk.turns.length) return
    const node = scroller.current
    if (node) node.scrollTop = node.scrollHeight
  }, [desk.turns])

  useEffect(() => {
    const timer = window.setTimeout(() => input.current?.focus(), 40)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!onClose) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const send = useCallback(
    (question: string) => {
      const text = question.trim()
      if (!text || desk.thinking) return
      setDraft("")
      void desk.ask(text, context).then(() => {
        void refreshHistory()
      })
    },
    [context, desk, refreshHistory],
  )

  const onPin = useCallback(
    async (chart: ChartSpec) => {
      try {
        const response = await fetch("/api/bi/pins", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chart, title: chart.title }),
        })
        if (response.ok) await refreshPins()
      } catch {
        // A failed pin leaves the chart on screen untouched.
      }
    },
    [refreshPins],
  )

  const unpin = useCallback(
    async (id: string) => {
      try {
        await fetch(`/api/bi/pins?id=${encodeURIComponent(id)}`, { method: "DELETE" })
        await refreshPins()
      } catch {
        // ignore
      }
    },
    [refreshPins],
  )

  const pinnedIds = useMemo(() => new Set(pins.map((pin) => pin.chart.id)), [pins])
  const basicMode = desk.mode === "fallback"
  // The wall the desk answers behind, stated plainly rather than guessed at. A
  // signed-out visitor gets the seeded book to look at but no answer, so the footer
  // says that instead of claiming a scope it cannot serve.
  const scopeLabel = !scope.signedIn
    ? "sign in to ask"
    : scope.companyIds === null
      ? "holdco-wide scope"
      : `${scope.companyIds.length} compan${scope.companyIds.length === 1 ? "y" : "ies"} in scope${context.companyId ? " · page context attached" : ""}`

  return (
    <div
      className={cn(
        "flex flex-col",
        inline ? "h-full min-h-0" : "fixed inset-0 z-[105] bg-background/96 backdrop-blur-[3px]",
      )}
      role={inline ? undefined : "dialog"}
      aria-modal={inline ? undefined : true}
      aria-label="BI desk"
    >
      <header className="no-print flex flex-wrap items-center gap-2 border-b border-border bg-card px-2.5 py-1.5">
        <StatusPip tone={desk.thinking ? "warn" : "up"} live label={desk.thinking ? "Working" : "Ready"} />
        <span className="font-mono text-[10px] tracking-[0.22em] text-amber">BI DESK</span>
        <Classification>private analyst</Classification>
        {basicMode ? (
          <span
            className="border border-amber/50 bg-amber/10 px-1.5 py-px font-mono text-[9px] tracking-[0.1em] text-amber uppercase"
            title="No model key is configured, so the desk answers with its built-in parser over the same data tools."
          >
            AI offline, basic mode
          </span>
        ) : desk.mode === "model" ? (
          <span className="border border-up/40 px-1.5 py-px font-mono text-[9px] tracking-[0.1em] text-up uppercase">Model online</span>
        ) : null}
        <span className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setShowHistory((open) => !open)
              void refreshHistory()
            }}
            aria-pressed={showHistory}
            className={cn(
              "border px-2 py-1 font-mono text-[9.5px] tracking-wider uppercase",
              showHistory ? "border-amber bg-amber/15 text-amber" : "border-border text-muted-foreground hover:text-amber",
            )}
          >
            History
            {history.length ? <span className="ml-1 opacity-70">{history.length}</span> : null}
          </button>
          <button
            type="button"
            onClick={() => {
              setBoardOpen((open) => !open)
              void refreshPins()
            }}
            aria-pressed={boardOpen}
            className={cn(
              "border px-2 py-1 font-mono text-[9.5px] tracking-wider uppercase",
              boardOpen ? "border-amber bg-amber/15 text-amber" : "border-border text-muted-foreground hover:text-amber",
            )}
          >
            Board
            {pins.length ? <span className="ml-1 opacity-70">{pins.length}</span> : null}
          </button>
          <button
            type="button"
            onClick={() => {
              desk.reset()
              setDraft("")
            }}
            className="border border-border px-2 py-1 font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase hover:text-amber"
          >
            New
          </button>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close the BI desk"
              className="flex items-center gap-1 border border-border px-2 py-1 font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase hover:text-amber"
            >
              Close <KeyCap>esc</KeyCap>
            </button>
          ) : null}
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        {showHistory ? (
          <aside className="hidden w-64 shrink-0 flex-col overflow-y-auto border-r border-border bg-sidebar p-2 sm:flex">
            <div className="px-1 pb-1 font-mono text-[9px] tracking-[0.2em] text-muted-foreground uppercase">Conversations</div>
            {history.length === 0 ? <p className="px-1 py-2 text-[11px] text-muted-foreground">Nothing saved yet.</p> : null}
            {history.map((conversation) => (
              <button
                key={conversation.id}
                type="button"
                onClick={() => void desk.load(conversation.id)}
                className={cn(
                  "flex flex-col gap-0.5 border-b border-border/50 px-1 py-1.5 text-left text-[11px] hover:bg-muted",
                  desk.conversationId === conversation.id ? "text-amber" : "text-foreground/85",
                )}
              >
                <span className="truncate">{conversation.title}</span>
                <span className="font-mono text-[9px] text-muted-foreground">
                  {conversation.messageCount} turns · {conversation.updatedAt.slice(0, 10)}
                </span>
              </button>
            ))}
          </aside>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-2 py-2 lg:px-3">
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
              {desk.turns.length === 0 ? (
                <EmptyDesk
                  onPick={send}
                  context={context}
                  suggestions={suggestionsFor(book.companies.map((company) => company.name))}
                />
              ) : null}
              {desk.turns.map((turn) => (
                <TurnView key={turn.id} turn={turn} onPin={onPin} pinnedIds={pinnedIds} />
              ))}
              {desk.thinking ? (
                <div className="flex items-center gap-2 px-1 font-mono text-[10px] text-muted-foreground">
                  <StatusPip tone="warn" live label="Thinking" />
                  reading the book…
                </div>
              ) : null}
              {desk.error ? (
                <div className="border border-down/40 bg-down/[0.06] px-2 py-1 font-mono text-[10px] text-down">{desk.error}</div>
              ) : null}
            </div>
          </div>

          {boardOpen ? (
            <div className="max-h-[34vh] overflow-y-auto border-t border-border bg-card/60 px-2 py-2">
              <div className="mx-auto w-full max-w-3xl">
                <div className="flex items-center gap-2 pb-1">
                  <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Pinned board</span>
                  <span className="font-mono text-[9px] text-muted-foreground">{pins.length} charts</span>
                </div>
                {pins.length === 0 ? <p className="text-[11px] text-muted-foreground">Pin a chart from an answer and it lands here.</p> : null}
                <div className="grid gap-2 lg:grid-cols-2">
                  {pins.map((pin) => (
                    <div key={pin.id} className="relative">
                      <BiChartCard chart={pin.chart} compact />
                      <button
                        type="button"
                        onClick={() => void unpin(pin.id)}
                        className="absolute right-2 bottom-2 border border-border bg-card px-1.5 py-0.5 font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:border-down/60 hover:text-down"
                      >
                        Unpin
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          <div className="border-t border-border bg-card px-2 py-1.5 lg:px-3">
            <div className="mx-auto w-full max-w-3xl">
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  send(draft)
                }}
                className="flex items-end gap-2"
              >
                <textarea
                  ref={input}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault()
                      send(draft)
                    }
                  }}
                  rows={2}
                  placeholder="Ask about revenue, margin, cash, runway, pipeline, people… (Enter to send, Shift+Enter for a new line)"
                  aria-label="Ask the analyst"
                  className="min-h-9 w-full resize-none border border-border bg-background px-2 py-1.5 font-mono text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus:border-amber"
                />
                {desk.thinking ? (
                  <button
                    type="button"
                    onClick={desk.stop}
                    className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-down"
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!draft.trim()}
                    className="border border-amber bg-amber px-2.5 py-1 font-mono text-[10px] tracking-wider text-primary-foreground uppercase disabled:opacity-40"
                  >
                    Ask
                  </button>
                )}
              </form>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[9px] text-muted-foreground">
                <span>answers only from the book</span>
                <span>·</span>
                <span>{scopeLabel}</span>
                <span className="ml-auto">read only</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function EmptyDesk({
  onPick,
  context,
  suggestions,
}: {
  onPick: (question: string) => void
  context: DeskContext
  suggestions: { label: string; prompt: string }[]
}) {
  return (
    <div className="flex flex-col gap-2 py-2">
      <div className="wr-panel wr-corners-4 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Classification level="amber">Analyst</Classification>
          <span className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground uppercase">grounded in the books</span>
        </div>
        <h2 className="mt-1 text-sm font-medium">Ask about your companies. Every figure comes back with its source.</h2>
        <p className="mt-1 max-w-2xl text-[11px] text-muted-foreground">
          Revenue, expenses, margin, cash and runway, KPIs, pipeline, people and alerts — read from the same closed months the desks show.
          Charts can be expanded, turned into a table, exported, or pinned to your board.
          {context.companyId ? " This desk already knows which company page you came from." : ""}
        </p>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {suggestions.map((suggestion) => (
          <button
            key={suggestion.label}
            type="button"
            onClick={() => onPick(suggestion.prompt)}
            className="flex flex-col items-start gap-0.5 border border-border bg-card px-2 py-1.5 text-left text-[11px] hover:border-amber/60 hover:text-amber"
          >
            <span className="font-mono text-[9px] tracking-[0.14em] text-amber uppercase">try</span>
            <span className="truncate">{suggestion.label}</span>
            <span className="truncate font-mono text-[9px] text-muted-foreground">{suggestion.prompt}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => openBiDesk("Plot revenue for every company, last 12 months")}
        className="self-start font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber"
      >
        or open the full portfolio chart →
      </button>
    </div>
  )
}

function TurnView({
  turn,
  onPin,
  pinnedIds,
}: {
  turn: DeskTurn
  onPin: (chart: ChartSpec) => void
  pinnedIds: Set<string>
}) {
  if (turn.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] border border-amber/40 bg-amber/[0.07] px-2 py-1.5 text-[12px]">
          <div className="font-mono text-[9px] tracking-[0.16em] text-amber uppercase">You</div>
          <div className="mt-0.5 whitespace-pre-wrap">{turn.body}</div>
        </div>
      </div>
    )
  }

  const charts = chartsOf(turn)
  const tables = turn.events.flatMap((event) => (event.type === "table" ? [event.table] : [])) as ResultTable[]
  const citations = turn.events.flatMap((event) => (event.type === "citations" ? event.citations : []))
  const notices = turn.events.flatMap((event) => (event.type === "notice" ? [event.message] : []))
  const toolNames = turn.events.flatMap((event) => (event.type === "tool" ? [event.name] : []))
  // A chart's own table would duplicate the one printed under it, so filter those out.
  const chartTitles = new Set(charts.map((chart) => chart.title))
  const standaloneTables = tables.filter((table) => !chartTitles.has(table.title))

  return (
    <div className="flex flex-col gap-1.5">
      <div className="border border-border bg-card px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">BI</span>
          {turn.mode === "fallback" ? (
            <span className="font-mono text-[9px] tracking-[0.08em] text-amber/80 uppercase">basic mode</span>
          ) : (
            <span className="font-mono text-[9px] tracking-[0.08em] text-up/80 uppercase">model</span>
          )}
          {toolNames.length ? (
            <span className="font-mono text-[9px] text-muted-foreground">
              {toolNames.length} tool {toolNames.length === 1 ? "call" : "calls"}
            </span>
          ) : null}
          {turn.pending ? <span className="font-mono text-[9px] text-muted-foreground">…</span> : null}
        </div>
        {turn.body ? <div className="mt-1 text-[12px] leading-relaxed whitespace-pre-wrap">{turn.body}</div> : null}
        {notices.map((notice, index) => (
          <div key={index} className="mt-1 border border-amber/40 bg-amber/[0.06] px-1.5 py-1 font-mono text-[9.5px] text-amber">
            {notice}
          </div>
        ))}
      </div>

      {charts.map((chart) => (
        <BiChartCard key={chart.id} chart={chart} onPin={onPin} pinned={pinnedIds.has(chart.id)} />
      ))}

      {standaloneTables.map((table, index) => (
        <ResultTableView key={`${table.title}-${index}`} table={table} />
      ))}

      {citations.length ? <CitationList citations={citations} /> : null}
    </div>
  )
}
