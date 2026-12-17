"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { cn } from "cn"
import { useIsHoldcoWide, useScope, useScopedBook } from "@/lib/scope"
import { askHitFor, buildSearchIndex, searchAll, type SearchHit } from "@/lib/unified-search"

/**
 * Global search.
 *
 * One box over every desk, company, person, agent, customer, invoice, vendor, deal,
 * work item, decision and document. It reads the scoped book, so a member can only
 * ever find their own companies.
 *
 * Keyboard first: arrows and Tab move, Enter opens, Cmd/Ctrl-Enter opens in a new
 * tab, Escape closes. Mounted only while open, so every visit starts from an empty
 * query and the top of the list without an effect resetting state.
 *
 * Whatever is typed is also offered to the analyst as "Ask BI: <query>", ranked
 * first, so a question can be asked rather than only filed. It is a destination
 * like any other and needs no special handling in the keyboard code.
 */
export function SearchPalette({ onClose }: { onClose: () => void }) {
  const book = useScopedBook()
  const holdcoWide = useIsHoldcoWide()
  const scope = useScope()
  const owner = scope.role === "owner"
  const router = useRouter()
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement | null>(null)

  const index = useMemo(() => buildSearchIndex(book, holdcoWide, owner), [book, holdcoWide, owner])
  const ask = useMemo(() => askHitFor(query), [query])
  const groups = useMemo(() => searchAll(index, query, 60, ask ? [ask] : []), [index, query, ask])
  const flat = useMemo(() => groups.flatMap((group) => group.hits), [groups])

  useEffect(() => {
    const id = window.setTimeout(() => input.current?.focus(), 20)
    return () => window.clearTimeout(id)
  }, [])

  const go = useCallback(
    (hit: SearchHit, newTab = false) => {
      onClose()
      if (newTab) window.open(hit.href, "_blank", "noopener")
      else router.push(hit.href)
    },
    [onClose, router],
  )

  const onKey = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "ArrowDown" || event.key === "Tab") {
        event.preventDefault()
        setActive((value) => (flat.length ? (value + 1) % flat.length : 0))
      } else if (event.key === "ArrowUp") {
        event.preventDefault()
        setActive((value) => (flat.length ? (value - 1 + flat.length) % flat.length : 0))
      } else if (event.key === "Enter") {
        event.preventDefault()
        const hit = flat[active]
        if (hit) go(hit, event.metaKey || event.ctrlKey)
      } else if (event.key === "Escape") {
        event.preventDefault()
        onClose()
      }
    },
    [active, flat, go, onClose],
  )

  return (
    <div className="no-print fixed inset-0 z-[120] flex items-start justify-center px-3 pt-[7vh]" role="dialog" aria-modal="true" aria-label="Search everything">
      <button type="button" aria-label="Close search" className="absolute inset-0 cursor-default bg-background/75 backdrop-blur-[2px]" onClick={onClose} />
      <div className="wr-panel wr-corners-4 relative flex w-full max-w-3xl flex-col overflow-hidden border-amber/30 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
          <span className="font-mono text-[11px] text-amber">&gt;</span>
          <input
            ref={input}
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            onKeyDown={onKey}
            placeholder="Company, person, invoice, deal, decision, desk… or ask a question"
            aria-label="Search the whole terminal"
            className="h-6 w-full bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
          <span className="shrink-0 font-mono text-[9px] text-muted-foreground">{flat.length} hits</span>
        </div>
        <div className="max-h-[62vh] min-h-40 overflow-y-auto py-1">
          {flat.length === 0 ? (
            <p className="px-3 py-8 text-center font-mono text-[11px] text-muted-foreground">
              Nothing matches. Try a company, an invoice number, a decision, or a desk like Statements.
            </p>
          ) : null}
          {groups.map((group) => (
            <div key={group.group}>
              <div className="flex items-center gap-2 px-3 pt-2 pb-1">
                <span className="font-mono text-[9px] tracking-[0.22em] text-muted-foreground uppercase">{group.group}</span>
                <span className="h-px flex-1 bg-border/60" />
                <span className="font-mono text-[9px] text-muted-foreground">{group.hits.length}</span>
              </div>
              {group.hits.map((candidate) => {
                const position = flat.findIndex((row) => row.id === candidate.id)
                const on = position === active
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    onMouseEnter={() => setActive(position)}
                    onClick={(event) => go(candidate, event.metaKey || event.ctrlKey)}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs",
                      on ? "bg-amber/12 text-foreground" : "text-foreground/85 hover:bg-muted/50",
                    )}
                  >
                    <span className={cn("w-10 shrink-0 font-mono text-[9px]", on ? "text-amber" : "text-amber/60")}>{candidate.code}</span>
                    <span className="min-w-0 flex-1 truncate">{candidate.label}</span>
                    <span className="hidden max-w-64 shrink-0 truncate font-mono text-[9.5px] text-muted-foreground sm:inline">{candidate.hint}</span>
                    {on ? <span className="shrink-0 font-mono text-[9px] text-amber">↵</span> : null}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 border-t border-border/70 px-3 py-1.5 font-mono text-[9px] text-muted-foreground">
          <span>↑ ↓ move</span>
          <span>↵ open</span>
          <span>⌘↵ new tab</span>
          <span>esc close</span>
          <span className="ml-auto">{book.companies.length} companies in scope</span>
        </div>
      </div>
    </div>
  )
}
