/**
 * The print palette.
 *
 * A report is printed on white paper with charcoal ink, a warm amber rule accent,
 * emerald for a positive delta and crimson for a negative one. There is no blue
 * anywhere, and no colour here is a decorative third series: amber carries
 * structure, ink carries type, and the up/down pair is reserved for direction.
 *
 * `lib/reports/palette.test.ts` runs every value through the same `isBlue` guard the
 * BI charts use, so a future edit cannot slip a blue into a printed page.
 */
export const REPORT_COLORS = {
  /** Body type and table figures. */
  ink: "#1b1b1b",
  /** Secondary type: notes, units, sources. */
  inkSoft: "#55524c",
  /** Faint type: footnotes and page furniture. */
  inkFaint: "#7d7a73",
  /** Hairline rules. */
  rule: "#d9d3c6",
  /** A stronger rule under a table head. */
  ruleStrong: "#b9b2a2",
  /** The warm amber accent: masthead rule, section ticks, chart bars. */
  amber: "#a2661a",
  /** A wash of the accent, for callout boxes. */
  amberWash: "#f7efe1",
  /** Positive deltas only. */
  up: "#166b45",
  /** Negative deltas only. */
  down: "#9c2727",
  /** Paper. */
  paper: "#ffffff",
  /** A shaded subtotal row. */
  shade: "#f4f1e9",
  /** A panel fill for KPI callouts. */
  panel: "#faf8f2",
  /** Table zebra. */
  zebra: "#fbfaf6",
} as const

export type ReportColor = (typeof REPORT_COLORS)[keyof typeof REPORT_COLORS]
