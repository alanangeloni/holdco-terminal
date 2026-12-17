/**
 * Print formatting.
 *
 * An institutional page sets money to the dollar, negatives in parentheses, and
 * margins to one decimal place with an explicit sign on a delta. The studio preview
 * and the PDF both format through here, so a figure that reads `$4,812,000` in the
 * browser reads `$4,812,000` on paper.
 */

const usd = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 })

export function fmtMoney(value: number | null | undefined, options: { cents?: boolean; dash?: string } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return options.dash ?? "—"
  const rounded = options.cents ? Math.round(value * 100) / 100 : Math.round(value)
  const body = options.cents
    ? new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(rounded))
    : usd.format(Math.abs(rounded))
  return rounded < 0 ? `($${body})` : `$${body}`
}

/** A signed delta: `+$412,000`, `($88,000)`, `$0`. */
export function fmtSignedMoney(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  const rounded = Math.round(value)
  if (rounded === 0) return "$0"
  return rounded > 0 ? `+${fmtMoney(rounded)}` : fmtMoney(rounded)
}

/** A fraction as a percentage. `0.7825` → `78.3%`. */
export function fmtPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  return `${(value * 100).toFixed(digits)}%`
}

/** A signed percentage, for a delta column. */
export function fmtSignedPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  const body = `${(value * 100).toFixed(digits)}%`
  return value > 0 ? `+${body}` : body
}

/** A plain number with thousands separators. */
export function fmtNum(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)
}

/** A multiple, e.g. `6.0x`. */
export function fmtMultiple(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  return `${value.toFixed(1)}x`
}

/** Months of runway. `null` is "not burning", which is a reading, not a zero. */
export function fmtRunway(months: number | null | undefined): string {
  if (months === null || months === undefined || !Number.isFinite(months)) return "n/m"
  return `${months.toFixed(1)} mo`
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]

/** `2026-09` → `September 2026`. */
export function fmtPeriodLong(period: string): string {
  const [year, month] = period.split("-").map(Number)
  if (!year || !month) return period
  return `${MONTH_NAMES[month - 1]} ${year}`
}

/** `2026-09` → `Sep 2026`. */
export function fmtPeriodShort(period: string): string {
  const [year, month] = period.split("-").map(Number)
  if (!year || !month) return period
  return `${MONTH_NAMES[month - 1].slice(0, 3)} ${year}`
}

/** `2026-09` → `Sep '26`, for a chart axis. */
export function fmtPeriodTick(period: string): string {
  const [year, month] = period.split("-").map(Number)
  if (!year || !month) return period
  return `${MONTH_NAMES[month - 1].slice(0, 3)} '${String(year).slice(2)}`
}

/** A whole-dollar figure without the currency mark, for a dense table cell. */
export function fmtFigure(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  const rounded = Math.round(value)
  return rounded < 0 ? `(${usd.format(Math.abs(rounded))})` : usd.format(rounded)
}
