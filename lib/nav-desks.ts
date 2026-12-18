import { NAV, allNavItems, navActive, type NavDesk, type NavGroupId, type NavItem, type NavScope } from "./nav"

/**
 * The desk map behind the rail, the sub-tab strip, the breadcrumbs and the
 * launcher.
 *
 * Everything here is derived from `lib/nav.ts`, which stays the only place a desk
 * is listed. This module adds the *shape* a reader moves through — the families a
 * desk belongs to, the desks pinned at the top, which sections are open, where the
 * reader has just been — and it never adds a desk of its own.
 *
 * The two walls are carried by `navFor`, not re-implemented: an owner-only desk is
 * dropped for anyone but the owner, and a holdco-only desk is dropped for a company
 * member, in the rail, the tabs, the pinned list, the recent list and the launcher
 * alike.
 */

/**
 * The desks that are one click away before the reader has pinned anything.
 *
 * Six daily desks for every session, and the front office for the owner alone —
 * `resolvePinned` drops what the scope cannot open, so the list is the same
 * constant for every principal.
 */
export const DEFAULT_PINS: string[] = [
  "/",
  "/holdings",
  "/books",
  "/financials",
  "/bi",
  "/operations/agent-brain",
  "/front-office",
]

export interface DeskFamily {
  id: NavGroupId
  label: string
  /** Hrefs in the order the strip prints them. Every one is a desk in `NAV`. */
  tabs: string[]
}

/**
 * The lateral moves inside an area: once you are in Money, every other money desk
 * is one click away without going back to the rail. The order is the order the
 * reader thinks in, not the order the nav happens to list.
 */
export const FAMILIES: DeskFamily[] = [
  { id: "command", label: "Command", tabs: ["/", "/brief", "/alerts", "/notifications", "/week"] },
  { id: "portfolio", label: "Portfolio", tabs: ["/holdings", "/investments", "/deals", "/ideas", "/demand"] },
  {
    id: "money",
    label: "Money",
    tabs: ["/financials", "/treasury", "/books", "/capital", "/scenarios", "/owner", "/customers", "/vendors"],
  },
  { id: "operations", label: "Operations", tabs: ["/work", "/crm", "/routines", "/assets", "/audience", "/audit"] },
  {
    id: "people",
    label: "People & Agents",
    tabs: [
      "/operations/who",
      "/operations/agent-brain",
      "/people",
      "/operations/tasks",
      "/goals",
      "/scorecard",
      "/front-office",
      "/front-office/cards",
    ],
  },
  {
    id: "corporate",
    label: "Corporate",
    // The report studio and the printable pack sit beside the record they are built
    // from. `/board-pack` is holdco-only, so `familyTabs` drops it for a member while
    // keeping the studio, which a member opens for their own company.
    tabs: ["/corporate", "/meetings", "/reports", "/board-pack", "/documents", "/wiki", "/bi"],
  },
]

const GROUP_IDS = new Set<string>(NAV.map((group) => group.id))

/** The desk a path belongs to, or `null` for a path no desk owns. */
export function deskForPath(pathname: string, scope: NavScope = { holdcoWide: true, owner: true }): NavDesk | null {
  const match = allNavItems(scope)
    .filter((item) => navActive(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0]
  return match ?? null
}

/** The section a path sits in, which is what the accordion opens by default. */
export function activeGroupId(pathname: string, scope: NavScope = { holdcoWide: true, owner: true }): NavGroupId | null {
  return deskForPath(pathname, scope)?.groupId ?? null
}

/** The family a path belongs to, or `null` for the few desks outside every family. */
export function familyForPath(pathname: string): DeskFamily | null {
  // Structure only: the desk is resolved with the widest scope so an owner-only
  // path still lands in its family, then the tabs are filtered per session.
  const desk = deskForPath(pathname, { holdcoWide: true, owner: true })
  if (!desk) return null
  return FAMILIES.find((family) => family.id === desk.groupId) ?? null
}

/**
 * The family's tabs, in strip order, filtered to what this session may open.
 *
 * A non-owner never receives the front-office tabs; a company member never
 * receives the holdco-only ones. The filter is `allNavItems`, so the wall is the
 * same one the rail and the search index use.
 */
export function familyTabs(family: DeskFamily, scope: NavScope): NavDesk[] {
  const visible = new Map(allNavItems(scope).map((item) => [item.href, item]))
  return family.tabs.flatMap((href) => {
    const item = visible.get(href)
    return item ? [item] : []
  })
}

/**
 * The pinned desks for a session.
 *
 * `stored === null` means "nothing has been pinned yet", so the defaults apply.
 * An empty array is a real choice — the reader unpinned everything — and stays
 * empty. Unknown or walled hrefs are dropped rather than rendered, which is what
 * keeps a pin saved by an owner from following a member in.
 */
export function resolvePinned(stored: string[] | null, scope: NavScope): NavDesk[] {
  const visible = new Map(allNavItems(scope).map((item) => [item.href, item]))
  const wanted = stored === null ? DEFAULT_PINS : stored
  const out: NavDesk[] = []
  for (const href of wanted) {
    const item = visible.get(href)
    if (item && !out.some((row) => row.href === href)) out.push(item)
  }
  return out
}

/** Pin or unpin one desk, keeping the operator's own order. */
export function togglePinned(current: string[], href: string): string[] {
  return current.includes(href) ? current.filter((row) => row !== href) : [...current, href]
}

/**
 * Which sections the accordion has open.
 *
 * Nothing stored yet means the reader has just arrived: open the section they are
 * standing in and nothing else, so the whole rail fits on one screen. A stored
 * empty array is "everything collapsed" and is respected. Stored ids that no
 * longer name a section are dropped; if that leaves nothing from a non-empty
 * store, the active section is opened rather than leaving a blank rail.
 */
export function resolveOpenSections(stored: string[] | null, active: NavGroupId | null): NavGroupId[] {
  if (stored === null) return active ? [active] : []
  const valid = stored.filter((id): id is NavGroupId => GROUP_IDS.has(id))
  const deduped = [...new Set(valid)]
  if (stored.length > 0 && deduped.length === 0 && active) return [active]
  return deduped
}

/** Open or close one section, without disturbing the others. */
export function toggleOpenSection(current: NavGroupId[], id: NavGroupId): NavGroupId[] {
  return current.includes(id) ? current.filter((row) => row !== id) : [...current, id]
}

/**
 * The desks to offer as "recent": last visited first, current desk dropped (you
 * are already there), walled desks dropped, and at most four.
 */
export function resolveRecent(recent: string[], scope: NavScope, current: string | null = null, limit = 4): NavDesk[] {
  const visible = new Map(allNavItems(scope).map((item) => [item.href, item]))
  const out: NavDesk[] = []
  for (const href of recent) {
    if (href === current) continue
    const item = visible.get(href)
    if (item && !out.some((row) => row.href === href)) out.push(item)
    if (out.length >= limit) break
  }
  return out
}

/** Record a visit, most recent first, keeping a little history beyond the four shown. */
export function pushRecentDesk(current: string[], href: string, cap = 6): string[] {
  return [href, ...current.filter((row) => row !== href)].slice(0, cap)
}

export interface TrailCrumb {
  label: string
  /** Absent on the crumb for where you already are. */
  href?: string
}

/**
 * `HoldCo › Money › Books`, from the same desk map the rail uses.
 *
 * Detail pages keep their parent desk in the trail, so a company or a book page
 * reads as a place inside Money rather than as a loose URL.
 */
export function trailFor(pathname: string, options: { detailLabel?: string } = {}): TrailCrumb[] {
  const root: TrailCrumb = { label: "HoldCo", href: "/" }
  const desk = deskForPath(pathname, { holdcoWide: true, owner: true })
  if (!desk) {
    const leaf = pathname.replace(/^\//, "").replace(/-/g, " ") || "Desk"
    return [root, { label: leaf }]
  }
  const family = familyForPath(pathname)
  const trail: TrailCrumb[] = [root]
  if (family) trail.push({ label: family.label, href: family.tabs[0] })
  else trail.push({ label: desk.group })

  if (pathname.startsWith("/books/c/")) {
    trail.push({ label: "Books", href: "/books" }, { label: options.detailLabel ?? "Company books" })
  } else if (pathname.startsWith("/companies/")) {
    trail.push({ label: "Holdings", href: "/holdings" }, { label: options.detailLabel ?? "Company" })
  } else if (pathname.startsWith("/holdings/")) {
    trail.push({ label: "Holdings", href: "/holdings" }, { label: options.detailLabel ?? "Rollup" })
  } else if (pathname.startsWith("/operations/team/")) {
    trail.push({ label: "Team board", href: "/operations/who" }, { label: options.detailLabel ?? "Profile" })
  } else if (pathname.startsWith("/operations/tasks/")) {
    trail.push({ label: "Tasks", href: "/operations/tasks" }, { label: options.detailLabel ?? "Task" })
  } else if (pathname.startsWith("/front-office/") && pathname !== "/front-office/cards") {
    trail.push({ label: "Front office", href: "/front-office" }, { label: options.detailLabel ?? "Card" })
  } else {
    trail.push({ label: desk.label })
  }
  return trail
}

function isSubsequence(haystack: string, needle: string) {
  if (!needle.length) return true
  let cursor = 0
  for (const char of haystack) {
    if (char === needle[cursor]) cursor += 1
    if (cursor === needle.length) return true
  }
  return false
}

/** The live filter's test: label, code, hint and section, then a fuzzy subsequence. */
export function deskMatches(item: Pick<NavItem, "label" | "code" | "hint"> & { group?: string }, query: string) {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  const haystack = `${item.label} ${item.code} ${item.hint ?? ""} ${item.group ?? ""}`.toLowerCase()
  return haystack.includes(needle) || isSubsequence(item.label.toLowerCase(), needle)
}

/** Every desk a session can see, filtered live by the quick filter. */
export function filterDesks(scope: NavScope, query: string): { group: string; groupId: NavGroupId; items: NavDesk[] }[] {
  return allNavItems(scope).reduce<{ group: string; groupId: NavGroupId; items: NavDesk[] }[]>((groups, item) => {
    if (!deskMatches(item, query)) return groups
    const last = groups.find((group) => group.groupId === item.groupId)
    if (last) last.items.push(item)
    else groups.push({ group: item.group, groupId: item.groupId, items: [item] })
    return groups
  }, [])
}
