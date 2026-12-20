"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronDown, ChevronRight, Pin, PinOff, Search, X } from "lucide-react"
import { cn } from "cn"
import { useScope } from "@/lib/scope"
import { navFor } from "@/lib/nav"
import { filterDesks, resolveOpenSections, resolvePinned, toggleOpenSection, togglePinned, type DeskFamily } from "@/lib/nav-desks"
import {
  NAV_PREFS_SERVER_SNAPSHOT,
  navPrefsSnapshot,
  parseNavPrefs,
  setOpenSections,
  setPinned,
  subscribeNavPrefs,
} from "@/lib/nav-prefs"
import type { NavGroupId } from "@/lib/nav"

/**
 * The rail.
 *
 * The terminal used to stack every desk in one column, which meant hunting and
 * scrolling to get anywhere. This is the same list, arranged so the reader's own
 * daily desks are at the top, one section is open at a time, and the whole thing
 * is searchable in place — without losing a single desk or changing the look.
 *
 * Three pieces of state are the reader's, not the book's:
 *
 *   pinned    the desks at the top; six defaults until they pin their own
 *   open      which sections the accordion has open; the one they are in, by default
 *   filter    a live query across every desk in every section
 *
 * All three read through one external store (`lib/nav-prefs`), so the rail, the
 * launcher and the recent list never disagree, and every read is total: a browser
 * with storage blocked still gets a working rail.
 */

export function Rail({
  onNavigate,
  activeFamily,
  alerts,
}: {
  onNavigate?: () => void
  /** The family the current desk belongs to, so its section header carries a mark. */
  activeFamily?: DeskFamily | null
  alerts: number
}) {
  const scope = useScope()
  const pathname = usePathname()
  const navScope = useMemo(
    () => ({ holdcoWide: scope.companyIds === null, owner: scope.role === "owner" }),
    [scope.companyIds, scope.role],
  )
  const groups = useMemo(() => navFor(navScope), [navScope])

  const prefs = useSyncExternalStore(subscribeNavPrefs, navPrefsSnapshot, () => NAV_PREFS_SERVER_SNAPSHOT)
  const { pinned: storedPins, sections: storedSections } = useMemo(() => parseNavPrefs(prefs), [prefs])
  const pinned = useMemo(() => resolvePinned(storedPins, navScope), [storedPins, navScope])

  const activeGroup = useMemo<NavGroupId | null>(() => {
    // The desk's own section, from the same list the rail draws.
    const match = groups
      .flatMap((group) => group.items.map((item) => ({ item, id: group.id })))
      .filter(({ item }) => (item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`)))
      .sort((a, b) => b.item.href.length - a.item.href.length)[0]
    return match?.id ?? null
  }, [groups, pathname])

  /**
   * A section the reader has not touched follows the desk they are on; once they
   * have opened or closed one themselves, that is respected — including a
   * deliberately collapsed rail. The effective set is derived, not stored in an
   * effect, so a route change cannot cascade an extra render.
   */
  const [draft, setDraft] = useState<NavGroupId[] | null>(null)
  const open = useMemo(() => draft ?? resolveOpenSections(storedSections, activeGroup), [draft, storedSections, activeGroup])
  const [query, setQuery] = useState("")
  const filterInput = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.getAttribute("role") === "combobox")
      if (typing) return
      // A dialog owns the keyboard while it is open, and a rail that is off screen
      // (a phone) has no filter to focus.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      const input = filterInput.current
      if (!input || input.offsetParent === null) return
      event.preventDefault()
      input.focus()
      input.select()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const toggleSection = useCallback(
    (id: NavGroupId) => {
      const next = toggleOpenSection(open, id)
      setDraft(next)
      setOpenSections(next)
    },
    [open],
  )

  const togglePin = useCallback(
    (href: string) => {
      const current = storedPins === null ? pinned.map((item) => item.href) : storedPins
      setPinned(togglePinned(current, href))
    },
    [pinned, storedPins],
  )

  const filtered = useMemo(() => (query.trim() ? filterDesks(navScope, query) : null), [navScope, query])
  const pinnedHrefs = useMemo(() => new Set(pinned.map((item) => item.href)), [pinned])

  return (
    <nav className="flex h-full min-h-0 flex-col" aria-label="Desks">
      <div className="border-b border-border/70 px-2 pt-2 pb-1.5">
        <div className="flex items-center gap-1.5 border border-border bg-background/40 px-1.5 focus-within:border-amber/60">
          <Search className="size-3 shrink-0 text-muted-foreground" aria-hidden />
          <input
            ref={filterInput}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault()
                setQuery("")
                event.currentTarget.blur()
              }
            }}
            placeholder="Filter desks"
            aria-label="Filter desks"
            aria-keyshortcuts="/"
            className="h-6 w-full min-w-0 bg-transparent font-mono text-[10.5px] tracking-wide text-foreground outline-none placeholder:text-muted-foreground/80"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear the filter"
              className="shrink-0 text-muted-foreground hover:text-amber"
            >
              <X className="size-3" />
            </button>
          ) : (
            <kbd className="shrink-0 border border-border px-1 font-mono text-[8.5px] text-muted-foreground">/</kbd>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {!filtered ? (
          <PinnedSection pinned={pinned} onNavigate={onNavigate} pathname={pathname} onTogglePin={togglePin} />
        ) : null}

        {(filtered ?? groups.map((group) => ({ group: group.group, groupId: group.id, items: group.items }))).map((group) => {
          const isOpen = filtered ? true : open.includes(group.groupId)
          const isActive = activeGroup === group.groupId || activeFamily?.id === group.groupId
          const count = group.items.length
          const badge = group.groupId === "command" && alerts > 0 ? alerts : null
          return (
            <section key={group.groupId} className="border-b border-border/40 last:border-b-0">
              <button
                type="button"
                onClick={() => (filtered ? undefined : toggleSection(group.groupId))}
                aria-expanded={isOpen}
                aria-controls={`rail-${group.groupId}`}
                className={cn(
                  "group flex w-full items-center gap-1.5 px-2 py-1.5 text-left",
                  "focus-visible:outline focus-visible:outline-1 focus-visible:outline-amber",
                  isActive ? "text-amber" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {filtered ? null : isOpen ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0" />}
                <span className="font-mono text-[10px] tracking-[0.16em] uppercase">{group.group}</span>
                {isActive ? <span className="size-1 rounded-full bg-amber" aria-hidden /> : null}
                <span className="ml-auto flex items-center gap-1">
                  {badge !== null ? (
                    <span
                      className="border border-down/60 bg-down/15 px-1 font-mono text-[8.5px] tabular-nums text-down"
                      title={`${badge} alert${badge === 1 ? "" : "s"} in the portfolio`}
                    >
                      {badge}
                    </span>
                  ) : null}
                  {!isOpen ? (
                    <>
                      {badge !== null ? <span className="text-[8px] text-border" aria-hidden>/</span> : null}
                      <span className="font-mono text-[8.5px] text-muted-foreground/70" title={`${count} desks`}>
                        {count}
                      </span>
                    </>
                  ) : null}
                </span>
              </button>
              {isOpen ? (
                <div id={`rail-${group.groupId}`} className="flex flex-col pb-1">
                  {group.items.map((item) => (
                    <RailLink
                      key={item.href}
                      href={item.href}
                      code={item.code}
                      label={item.label}
                      hint={item.hint}
                      on={pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`))}
                      pinned={pinnedHrefs.has(item.href)}
                      onTogglePin={() => togglePin(item.href)}
                      onNavigate={onNavigate}
                      alerts={item.code === "ALR" ? alerts : 0}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          )
        })}

        {filtered && filtered.length === 0 ? (
          <p className="px-3 py-6 font-mono text-[10px] text-muted-foreground">No desk matches “{query}”. Esc clears the filter.</p>
        ) : null}
      </div>
    </nav>
  )
}

function PinnedSection({
  pinned,
  pathname,
  onNavigate,
  onTogglePin,
}: {
  pinned: ReturnType<typeof resolvePinned>
  pathname: string
  onNavigate?: () => void
  onTogglePin: (href: string) => void
}) {
  if (!pinned.length) {
    return (
      <div className="border-b border-border/40 px-2 py-2 font-mono text-[9.5px] text-muted-foreground">
        Pin a desk with the star to keep it here.
      </div>
    )
  }
  return (
    <section className="border-b border-border/40" aria-label="Pinned desks">
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <span className="font-mono text-[10px] tracking-[0.16em] text-amber uppercase">Pinned</span>
        <span className="h-px flex-1 bg-border/50" />
        <span className="font-mono text-[8.5px] text-muted-foreground/70">{pinned.length}</span>
      </div>
      <div className="flex flex-col pb-1">
        {pinned.map((item) => (
          <RailLink
            key={item.href}
            href={item.href}
            code={item.code}
            label={item.label}
            hint={item.hint}
            on={pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`))}
            pinned
            onTogglePin={() => onTogglePin(item.href)}
            onNavigate={onNavigate}
            alerts={0}
          />
        ))}
      </div>
    </section>
  )
}

function RailLink({
  href,
  code,
  label,
  hint,
  on,
  pinned,
  onTogglePin,
  onNavigate,
  alerts,
}: {
  href: string
  code: string
  label: string
  hint?: string
  on: boolean
  pinned: boolean
  onTogglePin: () => void
  onNavigate?: () => void
  alerts: number
}) {
  return (
    <div className="group/rail relative flex items-center">
      <Link
        href={href}
        onClick={onNavigate}
        data-active={on ? "true" : "false"}
        aria-current={on ? "page" : undefined}
        title={hint}
        className={cn(
          "rail-link flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-xs",
          on ? "bg-amber/15 text-amber" : "text-foreground/80 hover:bg-accent",
        )}
      >
        <span className="w-8 shrink-0 font-mono text-[10px] text-amber">{code}</span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {alerts > 0 ? <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-down">{alerts}</span> : null}
      </Link>
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          onTogglePin()
        }}
        aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
        aria-pressed={pinned}
        title={pinned ? "Unpin from the top of the rail" : "Pin to the top of the rail"}
        className={cn(
          "absolute right-1 flex size-4 items-center justify-center text-muted-foreground",
          "opacity-0 transition-opacity group-hover/rail:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-1 focus-visible:outline-amber",
          // A touch screen never hovers, so the star is simply there on a narrow rail.
          "max-lg:opacity-60",
          pinned ? "text-amber opacity-70" : "hover:text-amber",
        )}
      >
        {pinned ? <PinOff className="size-2.5" /> : <Pin className="size-2.5" />}
      </button>
    </div>
  )
}
