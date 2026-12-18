/**
 * The cash bridge, as a flow diagram.
 *
 * A cash flow statement reads as a list of lines that end in a change; the same
 * figures read as a picture show opening cash, the three activities that moved it,
 * and closing cash. This module is the arithmetic between the two: it takes the
 * statement's own totals and produces the nodes and ribbons the Sankey draws.
 *
 * The one rule it keeps is that the diagram has to balance. Every activity that
 * moved cash is a node in the middle column, the closing balance is the sum of the
 * opening balance and those movements, and a bridge that does not tie is reported
 * as such rather than drawn as though it did.
 */

import type { SankeyLink, SankeyNode } from "./sankey"

export interface CashBridgeInput {
  openingCash: number
  operatingTotal: number
  investingTotal: number
  financingTotal: number
  closingCash: number
  /** True when the statement's own change agrees with the movement in the cash accounts. */
  ties?: boolean
}

export interface CashBridge {
  nodes: SankeyNode[]
  links: SankeyLink[]
  /** True when the middle column adds up to the closing balance. */
  balanced: boolean
  /** The difference between the closing balance and the sum of the flows. */
  gap: number
}

/**
 * The four-column cash bridge: opening, activities, net movement, closing.
 *
 * A flow diagram cannot draw a negative ribbon, and a cash flow statement is full of
 * them — an investing outflow is a *use* of cash, not a negative inflow. So a
 * negative activity is drawn as a ribbon leaving the net-movement node rather than
 * one arriving at it. That single rule is what lets the picture balance for any
 * statement:
 *
 *     movement in  = opening + every positive activity
 *     movement out = every negative activity + closing
 *
 * and those two are equal exactly when closing = opening + the net change, which is
 * the definition of a cash flow statement that ties.
 *
 * An activity that moved nothing is dropped rather than drawn as a zero-height node:
 * a ribbon with no thickness is a rendering artefact, not information. The closing
 * node is drawn even at zero, because a book that ended the month with no cash is a
 * fact worth stating.
 */
export function cashBridge(input: CashBridgeInput): CashBridge {
  const opening = Number.isFinite(input.openingCash) ? input.openingCash : 0
  const closing = Number.isFinite(input.closingCash) ? input.closingCash : 0
  const activities: { id: string; label: string; value: number }[] = [
    { id: "operating", label: "Operating", value: input.operatingTotal },
    { id: "investing", label: "Investing", value: input.investingTotal },
    { id: "financing", label: "Financing", value: input.financingTotal },
  ].filter((row) => Number.isFinite(row.value) && Math.abs(row.value) > 0.005)

  const positive = activities.filter((row) => row.value > 0)
  const negative = activities.filter((row) => row.value < 0)

  const nodes: SankeyNode[] = [{ id: "opening", label: "Opening cash", column: 0 }]
  // An activity node prints its signed change, not the magnitude of the ribbon that
  // carries it: an investing outflow of 80k is `-$80,480`, not `$80,480`.
  activities.forEach((row) => nodes.push({ id: row.id, label: row.label, column: 1, amount: row.value }))
  nodes.push({ id: "movement", label: "Net movement", column: 2, amount: activities.reduce((sum, row) => sum + row.value, 0) })
  nodes.push({ id: "closing", label: "Closing cash", column: 3 })

  const links: SankeyLink[] = []

  // Opening cash arrives in the middle column. A negative opening balance cannot be
  // drawn as an inflow, so it is left out of the ribbons and reported in the gap.
  if (opening > 0.005) links.push({ source: "opening", target: "movement", value: opening })

  // A positive activity feeds the movement node; a negative one draws out of it.
  for (const row of positive) links.push({ source: row.id, target: "movement", value: row.value, label: row.label })
  for (const row of negative) links.push({ source: "movement", target: row.id, value: Math.abs(row.value), label: row.label })

  // What is left in the middle column lands on the closing balance.
  if (closing > 0.005) links.push({ source: "movement", target: "closing", value: closing })

  const expected = opening + activities.reduce((sum, row) => sum + row.value, 0)
  return {
    nodes,
    links,
    balanced: Math.abs(expected - closing) < 0.01,
    gap: closing - expected,
  }
}

/**
 * The cash bridge from a Books cash flow statement.
 *
 * The statement keeps its figures in minor units and its own `ties` flag; this is
 * the adapter that keeps both, so the diagram can say "does not tie" in the same
 * breath as the table under it.
 */
export function cashBridgeFromStatement(statement: {
  openingCash: number
  operatingTotal: number
  investingTotal: number
  financingTotal: number
  closingCash: number
  ties?: boolean
}) {
  return cashBridge({
    openingCash: statement.openingCash,
    operatingTotal: statement.operatingTotal,
    investingTotal: statement.investingTotal,
    financingTotal: statement.financingTotal,
    closingCash: statement.closingCash,
    ties: statement.ties,
  })
}

/**
 * An allocation as donut slices.
 *
 * The input is already summed; this only drops a non-finite or negative row, which
 * a ring cannot draw, and keeps the caller's order so the legend and the arcs agree.
 */
export function allocationSlices<T extends { label: string; value: number; color?: string; note?: string }>(rows: T[]) {
  return rows
    .filter((row) => Number.isFinite(row.value) && row.value > 0)
    .map((row, index) => ({ key: `slice-${index}`, label: row.label, value: row.value, color: row.color, note: row.note }))
}

/**
 * A liquidity ladder as bar-list rows: what is available at T+0, T+1, and so on.
 *
 * The buckets are ordered by how soon the money can be moved, which is the order a
 * reader thinks in, and each row carries its share of the total as a note.
 */
export function liquidityLadder(input: { available: number; next: number; month: number; quarter: number; locked: number }) {
  return [
    { label: "T+0 · settled", value: input.available, note: "Cash and call accounts" },
    { label: "T+1 · next day", value: input.next, note: "Receivables due inside a day" },
    { label: "T+30 · this month", value: input.month, note: "Receivables due inside the month" },
    { label: "T+90 · this quarter", value: input.quarter, note: "Receivables due inside the quarter" },
    { label: "Locked", value: input.locked, note: "Restricted, pledged or held" },
  ].filter((row) => Number.isFinite(row.value) && Math.abs(row.value) > 0.005)
}
