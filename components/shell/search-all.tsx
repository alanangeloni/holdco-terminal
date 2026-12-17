"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import { cn } from "cn"
import { CornerDownLeft, Search } from "lucide-react"
import { useHudOptional } from "@/components/warroom/hud-state"
import { KeyCap } from "@/components/warroom/kit"
import { openBiDesk } from "@/components/bi/open"
import { useScope, useScopedBook } from "@/lib/scope"
import { idleGroups, searchGroups, type LauncherItem } from "@/lib/launcher"
import { resolvePinned, resolveRecent } from "@/lib/nav-desks"
import { NAV_PREFS_SERVER_SNAPSHOT, navPrefsSnapshot, parseNavPrefs, setRecent, subscribeNavPrefs } from "@/lib/nav-prefs"
import { cue, soundEnabled, writeSound } from "@/lib/sound"
import { todayISO } from "@/lib/format"

/**
 * The master command launcher (Ctrl/Cmd K).
 *
 * It used to be a search box. It is now a launcher: before a key is pressed it
 * shows the desks you pinned, the desks you were just on, and the actions worth a
 * keystroke; once you type it ranks desks, companies, people, agents and actions
 * together, with the hotkey that would have got you there printed on the right.
 *
 * It reads the scoped book, so a company member cannot find a company or a person
 * outside their wall, and the desk list comes from the same config the rail draws,
 * so a non-owner is never offered a front-office desk — not by name, not by code,
 * not by a fuzzy subsequence.
 *
 * Keyboard first: arrows and Tab move, Enter opens, Cmd/Ctrl-Enter opens in a new
 * tab, Escape closes. Mounted only while open, so every visit starts clean.
 */
export function SearchPalette({ onClose }: { onClose: () => void }) {
  const book = useScopedBook()
  const scope = useScope()
  const router = useRouter()
  const hud = useHudOptional()
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement | null>(null)

  const navScope = useMemo(
    () => ({ holdcoWide: scope.companyIds === null, owner: scope.role === "owner" }),
    [scope.companyIds, scope.role],
  )
  const prefs = useSyncExternalStore(subscribeNavPrefs, navPrefsSnapshot, () => NAV_PREFS_SERVER_SNAPSHOT)
  const { pinned: storedPins, recent } = useMemo(() => parseNavPrefs(prefs), [prefs])

  const groups = useMemo(() => {
    if (query.trim()) return searchGroups({ scope: navScope, book, query })
    return idleGroups({
      scope: navScope,
      pinned: resolvePinned(storedPins, navScope),
      recent: resolveRecent(recent, navScope),
    })
  }, [book, navScope, query, recent, storedPins])
  const flat = useMemo(() => groups.flatMap((group) => group.items), [groups])

  useEffect(() => {
    const id = window.setTimeout(() => input.current?.focus(), 20)
    return () => window.clearTimeout(id)
  }, [])

  const run = useCallback(
    (item: LauncherItem, newTab = false) => {
      if (item.kind === "action") {
        if (item.id === "act:lockin") {
          onClose()
          hud?.setLockIn(!hud.lockIn, "hotkey")
          return
        }
        if (item.id === "act:bi") {
          onClose()
          openBiDesk()
          return
        }
        if (item.id === "act:sound") {
          writeSound(!soundEnabled())
          cue("open")
          onClose()
          return
        }
        if (item.id === "act:shortcuts") {
          onClose()
          hud?.setShortcuts(true)
          return
        }
      }
      if (!item.href) return
      // Remember the desk in the recent list as the operator uses the launcher.
      setRecent(resolveRecentList(item.href))
      onClose()
      if (newTab) window.open(item.href, "_blank", "noopener")
      else router.push(item.href)
    },
    [hud, onClose, router],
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
        const item = flat[active]
        if (item) run(item, event.metaKey || event.ctrlKey)
      } else if (event.key === "Escape") {
        event.preventDefault()
        onClose()
      }
    },
    [active, flat, onClose, run],
  )

  return (
    <div className="no-print fixed inset-0 z-[120] flex items-start justify-center px-3 pt-[7vh]" role="dialog" aria-modal="true" aria-label="Command launcher">
      <button type="button" aria-label="Close the launcher" className="absolute inset-0 cursor-default bg-background/75 backdrop-blur-[2px]" onClick={onClose} />
      <div className="wr-panel wr-corners-4 relative flex w-full max-w-3xl flex-col overflow-hidden border-amber/30 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
          <Search className="size-3.5 shrink-0 text-amber" aria-hidden />
          <input
            ref={input}
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            onKeyDown={onKey}
            placeholder="Jump to a desk, a company, a person, or run an action…"
            aria-label="Search the whole terminal"
            className="h-6 w-full bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
          <span className="shrink-0 font-mono text-[9px] text-muted-foreground">{flat.length} rows</span>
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
                <span className="font-mono text-[9px] text-muted-foreground">{group.items.length}</span>
              </div>
              {group.items.map((candidate) => {
                const position = flat.findIndex((row) => row.id === candidate.id)
                const on = position === active
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    onMouseEnter={() => setActive(position)}
                    onClick={(event) => run(candidate, event.metaKey || event.ctrlKey)}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs",
                      on ? "bg-amber/12 text-foreground" : "text-foreground/85 hover:bg-muted/50",
                    )}
                  >
                    <span className={cn("w-10 shrink-0 font-mono text-[9px]", on ? "text-amber" : "text-amber/60")}>{candidate.code}</span>
                    <span className="min-w-0 flex-1 truncate">{candidate.label}</span>
                    <span className="hidden max-w-64 shrink-0 truncate font-mono text-[9.5px] text-muted-foreground sm:inline">{candidate.hint}</span>
                    {candidate.keys ? (
                      <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
                        <KeyCap>{candidate.keys}</KeyCap>
                      </span>
                    ) : null}
                    {on ? (
                      <span className="shrink-0 text-amber">
                        <CornerDownLeft className="size-2.5" />
                      </span>
                    ) : null}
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
          <span className="ml-auto">
            {book.companies.length} compan{book.companies.length === 1 ? "y" : "ies"} in scope · close {book.asOf} · {todayISO()}
          </span>
        </div>
      </div>
    </div>
  )
}

/** Write the visit into the session's recent list, then hand back the fresh list. */
function resolveRecentList(href: string) {
  const { recent } = parseNavPrefs(navPrefsSnapshot())
  const next = [href, ...recent.filter((row) => row !== href)].slice(0, 6)
  setRecent(next)
  return next
}
