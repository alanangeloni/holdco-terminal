/**
 * The one table of hotkeys.
 *
 * The sheet on `?`, the shell's own listener, and the test all read this file, so
 * a jump cannot point at a desk that was moved, and a key cannot be documented
 * without being wired. The jump map is the desk letter the shell listens for.
 */

export interface HotkeyRow {
  keys: string[]
  label: string
  note?: string
}

export interface HotkeyGroup {
  title: string
  blurb: string
  rows: HotkeyRow[]
}

/** G then a letter. The letter is what the shell matches on. */
export const DESK_JUMPS: { key: string; href: string; label: string }[] = [
  { key: "d", href: "/", label: "Executive desk" },
  { key: "b", href: "/books", label: "Books" },
  { key: "i", href: "/bi", label: "BI Analyst" },
  { key: "r", href: "/brief", label: "Daily brief" },
  { key: "t", href: "/operations/tasks", label: "Tasks" },
  { key: "c", href: "/crm", label: "CRM and agents" },
  { key: "a", href: "/capital", label: "Capital allocation" },
  { key: "m", href: "/deals", label: "M&A pipeline and new builds" },
  { key: "h", href: "/holdings", label: "Holdings" },
  { key: "n", href: "/investments", label: "Portfolio & NAV" },
  { key: "p", href: "/reports", label: "Reports studio" },
  { key: "s", href: "/styles", label: "Styles" },
]

/** The jump map the shell listens on, derived from the table above. */
export const JUMP_MAP: Record<string, string> = Object.fromEntries(DESK_JUMPS.map((row) => [row.key, row.href]))

/** How long the shell waits for the second key of a jump. */
export const JUMP_WINDOW_MS = 900

export const HOTKEY_GROUPS: HotkeyGroup[] = [
  {
    title: "Everywhere",
    blurb: "the shell's own keys",
    rows: [
      { keys: ["Ctrl", "K"], label: "Search everything", note: "command launcher" },
      { keys: ["Ctrl", "J"], label: "Command console", note: "desks, tasks, asks" },
      { keys: ["/"], label: "Filter the rail", note: "esc clears" },
      { keys: ["Ctrl", "Shift", "B"], label: "Ask the BI analyst", note: "any desk" },
      { keys: ["Shift", "L"], label: "Lock In", note: "focus mode" },
      { keys: ["?"], label: "This sheet" },
    ],
  },
  {
    title: "Desk jumps",
    blurb: "G then a letter",
    rows: DESK_JUMPS.map((row) => ({ keys: ["G", row.key.toUpperCase()], label: row.label })),
  },
  {
    title: "Operations feed",
    blurb: "on the Command desk",
    rows: [
      { keys: ["J"], label: "Step down the feed" },
      { keys: ["K"], label: "Step up the feed" },
      { keys: ["Enter"], label: "Open or acknowledge" },
    ],
  },
  {
    title: "Lock-In",
    blurb: "focused work mode",
    rows: [
      { keys: ["Shift", "L"], label: "Open or exit" },
      { keys: ["N"], label: "Quick capture a task" },
      { keys: ["Enter"], label: "Clear the active item" },
      { keys: ["Space"], label: "Start or stop the timer" },
      { keys: ["Esc"], label: "Exit to where you were" },
    ],
  },
]
