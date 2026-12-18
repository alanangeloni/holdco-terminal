import { JUMP_MAP } from "./hotkeys"
import { allNavItems, type NavDesk, type NavScope } from "./nav"
import { buildSearchIndex, scoreHit, type SearchHit } from "./unified-search"
import type { Book } from "./types"

/**
 * The launcher model.
 *
 * The palette used to be a list of records. It is now a command launcher: before
 * a key is typed it offers the desks the operator pinned, the desks they were just
 * on, and the handful of actions that are worth a keystroke; once they type, it
 * ranks desks, companies, people, agents and actions together, and every row
 * carries the keys that would have got there without the palette.
 *
 * Nothing here reaches past a wall. Desks come from `allNavItems(scope)`, and the
 * company and person rows come from `buildSearchIndex`, which is itself built from
 * the scoped book — so a member cannot find a company or a person they may not
 * open, and a non-owner is never offered a front-office desk.
 */

export type LauncherKind = "desk" | "company" | "person" | "action"

export interface LauncherAction {
  id: string
  label: string
  hint: string
  /** The keys that run it without the palette, printed as a pill. */
  keys?: string
  /**
   * What the action does. `navigate` carries an href; the rest are handled by the
   * launcher itself, because they act on the session rather than on a route.
   */
  kind: "navigate" | "lockin" | "bi" | "sound" | "shortcuts"
  href?: string
}

export interface LauncherItem {
  id: string
  kind: LauncherKind
  code: string
  label: string
  hint: string
  href: string
  keys?: string
  haystack: string
}

export interface LauncherGroup {
  group: string
  items: LauncherItem[]
}

/**
 * The keys that open a desk without the palette, from the one hotkey table.
 *
 * A desk with no jump returns `null` rather than a made-up key, so a pill is only
 * ever printed for a shortcut that actually works.
 */
export function shortcutFor(href: string): string | null {
  const key = Object.keys(JUMP_MAP).find((letter) => JUMP_MAP[letter] === href)
  return key ? `G ${key.toUpperCase()}` : null
}

/** The actions offered before anything is typed. */
export function instantActions(scope: NavScope): LauncherAction[] {
  const actions: LauncherAction[] = [
    { id: "act:lockin", label: "Enter Lock-In Mode", hint: "focused work mode", keys: "⇧L", kind: "lockin" },
    { id: "act:bi", label: "Ask BI", hint: "a private analyst over your own data", keys: "⌘⇧B", kind: "bi" },
    { id: "act:books", label: "Open Books", hint: "the double-entry ledger", keys: shortcutFor("/books") ?? undefined, kind: "navigate", href: "/books" },
    {
      id: "act:executive",
      label: "Open Executive Desk",
      hint: "the command view over the close",
      keys: shortcutFor("/") ?? undefined,
      kind: "navigate",
      href: "/",
    },
    { id: "act:sound", label: "Toggle Sound", hint: "interface cues, off by default", kind: "sound" },
    { id: "act:shortcuts", label: "Keyboard Shortcuts", hint: "every hotkey the desk answers to", keys: "?", kind: "shortcuts" },
  ]
  // The two navigation actions are only offered when the session may open the desk
  // they name; an action that navigates into a wall would be a trap.
  const openable = new Set(allNavItems(scope).map((item) => item.href))
  return actions.filter((action) => action.kind !== "navigate" || (action.href ? openable.has(action.href) : false))
}

function deskItem(item: NavDesk, keys?: string | null): LauncherItem {
  return {
    id: `desk:${item.href}`,
    kind: "desk",
    code: item.code,
    label: item.label,
    hint: item.hint ?? item.group ?? "desk",
    href: item.href,
    keys: keys ?? shortcutFor(item.href) ?? undefined,
    haystack: `${item.label} ${item.code} ${item.hint ?? ""}`.toLowerCase(),
  }
}

function actionItem(action: LauncherAction): LauncherItem {
  return {
    id: action.id,
    kind: "action",
    code: "ACT",
    label: action.label,
    hint: action.hint,
    href: action.href ?? "",
    keys: action.keys,
    haystack: `${action.label} ${action.hint}`.toLowerCase(),
  }
}

function recordItem(hit: SearchHit): LauncherItem {
  return {
    id: hit.id,
    kind: hit.kind === "company" ? "company" : "person",
    code: hit.code,
    label: hit.label,
    hint: hit.hint,
    href: hit.href,
    haystack: hit.haystack,
  }
}

/**
 * The rows shown before the operator types: what they pinned, where they just
 * were, and the actions worth a keystroke. Empty groups are dropped rather than
 * printed as a heading with nothing under it.
 */
export function idleGroups(options: {
  scope: NavScope
  pinned: NavDesk[]
  recent: NavDesk[]
}): LauncherGroup[] {
  const groups: LauncherGroup[] = []
  if (options.pinned.length) {
    groups.push({ group: "Pinned desks", items: options.pinned.map((item) => deskItem(item, shortcutFor(item.href))) })
  }
  if (options.recent.length) {
    groups.push({ group: "Recent desks", items: options.recent.map((item) => deskItem(item, shortcutFor(item.href))) })
  }
  const actions = instantActions(options.scope).map(actionItem)
  if (actions.length) groups.push({ group: "Instant actions", items: actions })
  return groups
}

const KIND_ORDER: LauncherKind[] = ["action", "desk", "company", "person"]

/**
 * The ranked rows once something is typed.
 *
 * Actions rank above desks, and desks above records, because someone who types
 * "books" usually wants to be in Books rather than to read about it. The order is
 * stable for the same query, so a keyboard user's muscle memory is worth
 * something.
 */
export function searchGroups(options: {
  scope: NavScope
  book: Book
  query: string
  limit?: number
}): LauncherGroup[] {
  const needle = options.query.trim()
  if (!needle) return []
  const limit = options.limit ?? 40

  const candidates: LauncherItem[] = [
    ...instantActions(options.scope).map(actionItem),
    ...allNavItems(options.scope).map((item) => deskItem(item)),
    ...buildSearchIndex(options.book, options.scope.holdcoWide, options.scope.owner === true)
      .filter((hit) => hit.kind === "company" || hit.kind === "person")
      .map(recordItem),
  ]

  const ranked = candidates
    .map((item) => ({ item, score: scoreHit({ ...item, kind: "desk" } as SearchHit, needle) }))
    .filter((entry) => entry.score >= 0)
    .sort(
      (a, b) =>
        a.score - b.score ||
        KIND_ORDER.indexOf(a.item.kind) - KIND_ORDER.indexOf(b.item.kind) ||
        a.item.label.localeCompare(b.item.label),
    )
    .slice(0, limit)
    .map((entry) => entry.item)

  const order: { group: string; kind: LauncherKind }[] = [
    { group: "Actions", kind: "action" },
    { group: "Desks", kind: "desk" },
    { group: "Companies", kind: "company" },
    { group: "People and agents", kind: "person" },
  ]
  return order
    .map(({ group, kind }) => ({ group, items: ranked.filter((item) => item.kind === kind) }))
    .filter((group) => group.items.length > 0)
}
