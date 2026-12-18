"use client"

import { useEffect, useMemo, useSyncExternalStore } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronRight, Clock3 } from "lucide-react"
import { cn } from "cn"
import { navActive } from "@/lib/nav"
import { familyForPath, familyTabs, pushRecentDesk, resolveRecent, trailFor } from "@/lib/nav-desks"
import { NAV_PREFS_SERVER_SNAPSHOT, navPrefsSnapshot, parseNavPrefs, setRecent, subscribeNavPrefs } from "@/lib/nav-prefs"
import { useScope } from "@/lib/scope"

/**
 * The workspace bar.
 *
 * Two thin rows above every desk, inside the workspace rather than in the rail:
 *
 *   tabs      every other desk in the same family, one click away
 *   trail     where you are (HoldCo › Money › Books) and where you just were
 *
 * The strip is derived from the same desk map the rail draws, so it can never
 * offer a desk the rail would hide — a company member's Money strip simply has no
 * Treasury, Capital or Scenarios in it, and no non-owner ever sees a front-office
 * tab.
 */
export function WorkspaceBar() {
  const pathname = usePathname()
  const scope = useScope()
  const navScope = useMemo(
    () => ({ holdcoWide: scope.companyIds === null, owner: scope.role === "owner" }),
    [scope.companyIds, scope.role],
  )

  const family = useMemo(() => familyForPath(pathname), [pathname])
  const tabs = useMemo(() => (family ? familyTabs(family, navScope) : []), [family, navScope])
  const trail = useMemo(() => trailFor(pathname), [pathname])

  const prefs = useSyncExternalStore(subscribeNavPrefs, navPrefsSnapshot, () => NAV_PREFS_SERVER_SNAPSHOT)
  const { recent } = useMemo(() => parseNavPrefs(prefs), [prefs])
  const recentDesks = useMemo(() => resolveRecent(recent, navScope, pathname), [recent, navScope, pathname])

  /**
   * Record the visit once the route has settled. The store is written through its
   * own helper so every surface sees the change without a reload.
   */
  useEffect(() => {
    if (!family) return
    const { recent: stored } = parseNavPrefs(navPrefsSnapshot())
    const next = pushRecentDesk(stored, pathname)
    if (next.join("|") !== stored.join("|")) setRecent(next)
  }, [pathname, family])

  if (!family || tabs.length === 0) return null

  return (
    <div className="no-print sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-[1px]">
      <div className="flex items-center gap-1 overflow-x-auto px-2 py-1">
        <span className="mr-1 shrink-0 font-mono text-[9px] tracking-[0.18em] text-amber/80 uppercase">{family.label}</span>
        <span className="mr-1 h-3 w-px shrink-0 bg-border" aria-hidden />
        {tabs.map((tab) => {
          const on = navActive(pathname, tab.href)
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={on ? "page" : undefined}
              title={tab.hint}
              className={cn(
                "shrink-0 border px-1.5 py-0.5 font-mono text-[10px] tracking-wide whitespace-nowrap",
                on
                  ? "border-amber/70 bg-amber/15 text-amber"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border/40 px-2 py-0.5">
        <nav aria-label="Breadcrumb" className="flex shrink-0 items-center gap-1 font-mono text-[9.5px] text-muted-foreground">
          {trail.map((crumb, index) => {
            const last = index === trail.length - 1
            return (
              <span key={`${crumb.label}-${index}`} className="flex shrink-0 items-center gap-1">
                {index > 0 ? <ChevronRight className="size-2.5 shrink-0 text-border" aria-hidden /> : null}
                {crumb.href && !last ? (
                  <Link href={crumb.href} className="whitespace-nowrap hover:text-amber">
                    {crumb.label}
                  </Link>
                ) : (
                  <span className={cn("max-w-52 truncate", last ? "text-foreground/90" : "")}>{crumb.label}</span>
                )}
              </span>
            )
          })}
        </nav>
        {recentDesks.length ? (
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <Clock3 className="size-2.5 shrink-0 text-muted-foreground/70" aria-hidden />
            <span className="shrink-0 font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground/70 uppercase">Recent</span>
            {recentDesks.map((desk) => (
              <Link
                key={desk.href}
                href={desk.href}
                title={desk.hint}
                className="shrink-0 border border-border/70 px-1 py-px font-mono text-[9px] whitespace-nowrap text-muted-foreground hover:border-amber/60 hover:text-amber"
              >
                {desk.label}
              </Link>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}
