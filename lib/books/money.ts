/**
 * Money, rate, quantity, and date arithmetic for Books.
 *
 * Everything is integer math. Amounts are minor units (cents), rates are scaled
 * by `RATE_SCALE`, and quantities are thousandths, so a report recomputes to the
 * same figure every time and no total drifts by a rounding cent.
 */

export const RATE_SCALE = 100_000_000
export const QTY_SCALE = 1000
export const BPS_SCALE = 10_000

/** Round half away from zero, which is what an accountant expects on a half-cent. */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0
  return value < 0 ? -Math.round(-value) : Math.round(value)
}

/** A decimal string or number of major units to minor units. "1,234.56" -> 123456. */
export function toMinor(value: string | number | null | undefined, decimals = 2): number {
  if (value === null || value === undefined) return 0
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0
    return roundHalfUp(value * 10 ** decimals)
  }
  const cleaned = value.replace(/[^0-9.\-]/g, "")
  if (!cleaned || cleaned === "-" || cleaned === ".") return 0
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed)) return 0
  return roundHalfUp(parsed * 10 ** decimals)
}

/** Minor units to a plain decimal string with two places, unsigned. */
export function fromMinor(minor: number): string {
  const sign = minor < 0 ? "-" : ""
  const abs = Math.abs(Math.trunc(minor))
  const whole = Math.floor(abs / 100)
  const cents = abs % 100
  return `${sign}${whole}.${String(cents).padStart(2, "0")}`
}

/** Minor units to a number of major units, for a chart. */
export function toUnits(minor: number): number {
  return minor / 100
}

/** Quantity as thousandths from a decimal string. "2.5" -> 2500. */
export function toQty(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  if (typeof value === "number") return Number.isFinite(value) ? roundHalfUp(value * QTY_SCALE) : 0
  const parsed = Number(value.replace(/[^0-9.\-]/g, ""))
  return Number.isFinite(parsed) ? roundHalfUp(parsed * QTY_SCALE) : 0
}

export function fromQty(milli: number): string {
  const sign = milli < 0 ? "-" : ""
  const abs = Math.abs(Math.trunc(milli))
  const whole = Math.floor(abs / QTY_SCALE)
  const frac = abs % QTY_SCALE
  if (frac === 0) return `${sign}${whole}`
  return `${sign}${whole}.${String(frac).padStart(3, "0").replace(/0+$/, "")}`
}

/** A rate as a decimal string to the shared scale. "1.0875" -> 108750000. */
export function toRate(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  const parsed = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.\-]/g, ""))
  if (!Number.isFinite(parsed)) return 0
  return roundHalfUp(parsed * RATE_SCALE)
}

export function fromRate(rateE8: number): string {
  return (rateE8 / RATE_SCALE).toFixed(8).replace(/0+$/, "").replace(/\.$/, "")
}

/** Line amount from quantity and unit price, in minor units. */
export function lineAmount(qtyMilli: number, unitPriceMinor: number): number {
  return roundHalfUp((qtyMilli * unitPriceMinor) / QTY_SCALE)
}

/** Tax on a base amount at a basis-point rate. */
export function taxOn(baseMinor: number, bps: number): number {
  return roundHalfUp((baseMinor * bps) / BPS_SCALE)
}

/** Convert document currency to base currency at a stored rate. */
export function toBase(docMinor: number, rateE8: number): number {
  if (!rateE8) return docMinor
  return roundHalfUp((docMinor * rateE8) / RATE_SCALE)
}

/** Convert base currency back into the document currency. */
export function fromBase(baseMinor: number, rateE8: number): number {
  if (!rateE8) return baseMinor
  return roundHalfUp((baseMinor * RATE_SCALE) / rateE8)
}

export function bpsToPct(bps: number): number {
  return bps / 100
}

export function pctToBps(pct: number): number {
  return roundHalfUp(pct * 100)
}

/**
 * Normalise a computed figure so a netted account prints `0` rather than `-0`.
 * JavaScript keeps the sign of a zero produced by negating, which would leak into
 * a report as `-$0` and read like a bug to anyone looking at the books.
 */
export function zero(n: number): number {
  return n === 0 ? 0 : n
}

/* ------------------------------------------------------------------ */
/* Dates and periods                                                   */
/* ------------------------------------------------------------------ */

export function periodOf(date: string): string {
  return date.slice(0, 7)
}

export function todayISO(date = new Date()): string {
  return date.toISOString().slice(0, 10)
}

export function addDays(date: string, days: number): string {
  const stamp = Date.parse(`${date}T00:00:00Z`)
  if (Number.isNaN(stamp)) return date
  return new Date(stamp + days * 86_400_000).toISOString().slice(0, 10)
}

export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number)
  if (!year || !month) return date
  const target = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day || 1, lastDay))
  return target.toISOString().slice(0, 10)
}

export function shiftPeriod(period: string, delta: number): string {
  const [year, month] = period.split("-").map(Number)
  if (!year || !month) return period
  const date = new Date(Date.UTC(year, month - 1 + delta, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
}

export function periodStart(period: string): string {
  return `${period}-01`
}

export function periodEnd(period: string): string {
  const [year, month] = period.split("-").map(Number)
  if (!year || !month) return `${period}-01`
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${period}-${String(last).padStart(2, "0")}`
}

export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  if (Number.isNaN(a) || Number.isNaN(b)) return 0
  return Math.round((b - a) / 86_400_000)
}

export function periodsBetween(from: string, to: string): string[] {
  if (!from || !to || from > to) return []
  const out: string[] = []
  let cursor = periodOf(from)
  const last = periodOf(to)
  let guard = 0
  while (cursor <= last && guard < 600) {
    out.push(cursor)
    cursor = shiftPeriod(cursor, 1)
    guard += 1
  }
  return out
}

export function periodRange(periods: string[]): { from: string; to: string } {
  const sorted = [...periods].sort()
  if (!sorted.length) return { from: "", to: "" }
  return { from: periodStart(sorted[0]), to: periodEnd(sorted[sorted.length - 1]) }
}

/** Which fiscal year a period belongs to, given an MM-DD year end. */
export function fiscalYearOf(period: string, fiscalYearEnd = "12-31"): number {
  const [year, month] = period.split("-").map(Number)
  const endMonth = Number(fiscalYearEnd.split("-")[0])
  if (!year || !month) return year
  return month > endMonth ? year + 1 : year
}
