import { monthLabel } from "@/lib/format"
import { shiftPeriod } from "@/lib/metrics"

/**
 * Period windows.
 *
 * The analyst is only ever shown closed months at or before the book's as-of
 * month, so a prompt asking for "last year" cannot pull a future or partial month
 * into a chart. Every window is derived from the book, never from the calendar.
 */

export interface Window {
  /** Ascending `YYYY-MM` months that actually exist in the book. */
  periods: string[]
  label: string
  /** The prompt phrase this window was parsed from, for a citation. */
  phrase: string
}

export const DEFAULT_SPAN = 6

function available(context: { statements: { period: string }[]; asOf: string }) {
  return [...new Set(context.statements.map((row) => row.period))].filter((period) => period <= context.asOf).sort()
}

export function allPeriods(context: { statements: { period: string }[]; asOf: string }) {
  return available(context)
}

/**
 * Resolve a window phrase. Recognised: `ytd`, `mtd`/`this month`, `qtd`,
 * `last N months`, `N months`, `this year`, `last year`, `all`, `since <month>`,
 * and an explicit `YYYY-MM` or `YYYY-MM to YYYY-MM` range. Anything else falls
 * back to the trailing `DEFAULT_SPAN` months.
 */
export function resolveWindow(
  context: { statements: { period: string }[]; asOf: string },
  phrase: string | null | undefined,
  fallbackSpan = DEFAULT_SPAN,
): Window {
  const periods = available(context)
  const asOf = context.asOf
  const text = (phrase ?? "").toLowerCase().trim()
  const take = (list: string[], label: string, matched: string): Window => ({ periods: list, label, phrase: matched })

  if (periods.length === 0) return take([], "no closed months", text)

  const year = Number(asOf.slice(0, 4))
  const explicit = /(\d{4}-\d{2})\s*(?:to|through|until|-|–)\s*(\d{4}-\d{2})/.exec(text)
  if (explicit) {
    const list = periods.filter((period) => period >= explicit[1] && period <= explicit[2])
    return take(list, `${monthLabel(explicit[1])} – ${monthLabel(explicit[2])}`, explicit[0])
  }
  const single = /\b(\d{4}-\d{2})\b/.exec(text)
  if (single) {
    const list = periods.includes(single[1]) ? [single[1]] : []
    return take(list, monthLabel(single[1]), single[0])
  }

  if (/\ball\b|everything|full history|since inception|all time/.test(text)) {
    return take(periods, `${monthLabel(periods[0])} – ${monthLabel(periods[periods.length - 1])}`, "all months")
  }

  if (/\bytd\b|year to date|this year|fiscal year/.test(text)) {
    const list = periods.filter((period) => period.startsWith(String(year)))
    return take(list, `Year to date ${year}`, "YTD")
  }

  if (/\b(?:last|previous) year\b/.test(text)) {
    const list = periods.filter((period) => period.startsWith(String(year - 1)))
    return take(list, String(year - 1), "last year")
  }

  if (/\bqtd\b|quarter to date|this quarter/.test(text)) {
    const month = Number(asOf.slice(5, 7))
    const start = Math.floor((month - 1) / 3) * 3 + 1
    const list = periods.filter((period) => {
      const periodMonth = Number(period.slice(5, 7))
      return period.startsWith(String(year)) && periodMonth >= start && periodMonth <= month
    })
    return take(list, `Quarter to date ${asOf}`, "QTD")
  }

  if (/\bmtd\b|this month|current month|latest month|last month's close/.test(text)) {
    const list = periods.filter((period) => period === asOf)
    return take(list.length ? list : periods.slice(-1), monthLabel(asOf), "this month")
  }

  const months = /\b(?:last|past|previous|trailing)\s+(\d{1,2})\s*(?:months?|mos?)\b/.exec(text) ?? /\b(\d{1,2})\s*(?:months?|mos?)\b/.exec(text)
  if (months) {
    const count = Math.max(1, Math.min(60, Number(months[1])))
    return take(periods.slice(-count), `Last ${count} months`, months[0])
  }

  const years = /\b(?:last|past)\s+(\d{1,2})\s*years?\b/.exec(text)
  if (years) {
    const count = Math.max(1, Math.min(5, Number(years[1]))) * 12
    return take(periods.slice(-count), `Last ${years[1]} years`, years[0])
  }

  return take(periods.slice(-fallbackSpan), `Last ${fallbackSpan} months`, "")
}

/**
 * A single period for a point-in-time read. An explicit month is honoured even
 * when the book has no row for it, so the read returns `null` and the answer can
 * say "there is no closed month there" rather than silently using the latest one.
 */
export function resolvePoint(context: { statements: { period: string }[]; asOf: string }, phrase: string | null | undefined) {
  const text = (phrase ?? "").toLowerCase()
  const explicit = /\b(\d{4}-\d{2})\b/.exec(text)
  if (explicit) return explicit[1]
  const window = resolveWindow(context, phrase, 1)
  return window.periods.at(-1) ?? context.asOf
}

export function periodRangeLabel(periods: string[]) {
  if (periods.length === 0) return "no months"
  if (periods.length === 1) return monthLabel(periods[0])
  return `${monthLabel(periods[0])} – ${monthLabel(periods[periods.length - 1])}`
}

/** `2026-01..2026-09`, the machine form a citation carries for a window. */
export function periodRangeKey(periods: string[]) {
  if (periods.length === 0) return "no-period"
  if (periods.length === 1) return periods[0]
  return `${periods[0]}..${periods[periods.length - 1]}`
}

export function formatPeriodKey(key: string) {
  if (key.includes("..")) {
    const [start, end] = key.split("..")
    return `${monthLabel(start)} – ${monthLabel(end)}`
  }
  return monthLabel(key)
}

/** The window for "the same window, one year earlier", used by change figures. */
export function priorWindow(window: Window) {
  return window.periods.map((period) => shiftPeriod(period, -12))
}
