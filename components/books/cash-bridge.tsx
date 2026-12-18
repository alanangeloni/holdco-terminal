"use client"

import { useMemo } from "react"
import { TermSankey } from "@/components/charts/charts"
import { cashBridgeFromStatement } from "@/lib/flow"
import { money } from "@/lib/format"

/**
 * The cash flow statement as a flow diagram.
 *
 * The statement keeps its figures in minor units and the diagram reads in major
 * ones, so the conversion happens here, once, at the edge. Everything else is the
 * shared bridge: opening balance, the three activities, the net movement, closing.
 *
 * A bridge that does not tie says so in words under the picture. That is the one
 * thing a diagram must not do quietly — a pretty picture of a statement that is out
 * of balance is exactly the sort of thing a reader would trust.
 */
export function CashBridgePanel({
  flow,
  height = 240,
}: {
  flow: {
    openingCash: number
    operatingTotal: number
    investingTotal: number
    financingTotal: number
    closingCash: number
    netChange: number
    ties: boolean
  }
  height?: number
}) {
  const bridge = useMemo(
    () =>
      cashBridgeFromStatement({
        openingCash: flow.openingCash / 100,
        operatingTotal: flow.operatingTotal / 100,
        investingTotal: flow.investingTotal / 100,
        financingTotal: flow.financingTotal / 100,
        closingCash: flow.closingCash / 100,
        ties: flow.ties,
      }),
    [flow],
  )

  if (!bridge.nodes.length || bridge.links.length === 0) {
    return <p className="px-1 py-6 text-xs text-muted-foreground">No cash movement in this month to bridge.</p>
  }

  return (
    <div>
      <TermSankey
        nodes={bridge.nodes}
        links={bridge.links}
        height={height}
        currency="USD"
        columnLabels={["Opening", "Activities", "Movement", "Closing"]}
      />
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 pt-1 font-mono text-[9.5px] text-muted-foreground">
        <span>opening {money(flow.openingCash / 100)}</span>
        <span>·</span>
        <span>closing {money(flow.closingCash / 100)}</span>
        <span>·</span>
        <span className={flow.ties ? "text-up" : "text-down"}>{flow.ties ? "bridge ties" : `does not tie · ${money(bridge.gap)}`}</span>
      </div>
    </div>
  )
}
