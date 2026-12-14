/**
 * Operator console search.
 *
 * Kept pure so the ranking is testable without a browser: the console itself
 * only feeds it the rows the rest of the terminal already has.
 */

export interface ConsoleEntry {
  id: string
  group: string
  /** Short mono tag printed in the left gutter. */
  code?: string
  label: string
  /** Secondary line, matched but ranked lower than the label. */
  hint?: string
  keys?: string
}

/**
 * A small, predictable score. Exact prefix on the label beats a word prefix,
 * which beats a substring, which beats a match that only lands in the hint.
 * Ties keep their incoming order, so a stable list stays stable.
 */
export function scoreEntry(entry: ConsoleEntry, query: string) {
  const needle = query.trim().toLowerCase()
  if (!needle) return 1
  const label = entry.label.toLowerCase()
  const hint = (entry.hint ?? "").toLowerCase()
  if (label === needle) return 100
  if (label.startsWith(needle)) return 80
  if (label.split(/\s+/).some((word) => word.startsWith(needle))) return 65
  if (label.includes(needle)) return 45
  if (hint.includes(needle)) return 25
  if ((entry.code ?? "").toLowerCase() === needle) return 70
  return 0
}

export function rankEntries(entries: ConsoleEntry[], query: string) {
  if (!query.trim()) return entries
  const scored: { entry: ConsoleEntry; score: number; index: number }[] = []
  entries.forEach((entry, index) => {
    const score = scoreEntry(entry, query)
    if (score > 0) scored.push({ entry, score, index })
  })
  return scored.sort((left, right) => right.score - left.score || left.index - right.index).map((row) => row.entry)
}

/** Group in the order the entries arrived, so the console reads like the rail. */
export function groupEntries(entries: ConsoleEntry[]) {
  const groups: { group: string; entries: ConsoleEntry[] }[] = []
  for (const entry of entries) {
    const existing = groups.find((row) => row.group === entry.group)
    if (existing) existing.entries.push(entry)
    else groups.push({ group: entry.group, entries: [entry] })
  }
  return groups
}

/** Wrapping arrow-key movement, used by the console's own list rather than the DOM. */
export function stepIndex(current: number, delta: number, length: number) {
  if (length <= 0) return 0
  return (current + delta + length) % length
}
