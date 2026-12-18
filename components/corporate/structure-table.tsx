"use client"

import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { money } from "@/lib/format"
import { ENTITY_TYPE_LABEL, ENTITY_TYPE_SHORT, METHOD_BAND, METHOD_LABEL } from "@/lib/hierarchy"
import { healthOf, HEALTH_CLASS, HEALTH_LABEL, readingFor, TYPE_COLOR, type Basis, type TableRow } from "@/lib/corporate/view"

/**
 * The roll-up table.
 *
 * The same tree as the diagram, in the shape a reader can scan and export: one
 * indented row per entity, with tier, direct and effective ownership, the method,
 * both bases side by side, and the minority interest between them.
 *
 * Both bases are printed in every row rather than only the selected one. The
 * difference between them is the point of the screen, and a reader who has to
 * toggle to compare two numbers will not compare them.
 */
export function StructureTable({
  rows,
  basis,
  selected,
  onSelect,
  companyName,
  canEdit,
  onEdit,
}: {
  rows: TableRow[]
  basis: Basis
  selected: string | null
  onSelect: (id: string) => void
  companyName: (companyId: string | null) => string | null
  canEdit: boolean
  onEdit: (entityId: string) => void
}) {
  if (!rows.length) {
    return <p className="px-2 py-6 text-sm text-muted-foreground">No entity is on the record for this session.</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="text-[9.5px] tracking-[0.08em] text-amber uppercase">
            <th className="border-b border-border bg-card px-2 py-1.5 text-left font-medium whitespace-nowrap">Tier</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-left font-medium whitespace-nowrap">Entity</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-left font-medium whitespace-nowrap">Type</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-right font-medium whitespace-nowrap">Direct %</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-right font-medium whitespace-nowrap">Effective %</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-left font-medium whitespace-nowrap">Method</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-right font-medium whitespace-nowrap">Revenue</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-right font-medium whitespace-nowrap">Net income</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-right font-medium whitespace-nowrap">Cash</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-right font-medium whitespace-nowrap">Minority interest</th>
            <th className="border-b border-border bg-card px-2 py-1.5 text-right font-medium whitespace-nowrap">Owner&apos;s share</th>
            {canEdit ? <th className="border-b border-border bg-card px-2 py-1.5 text-right font-medium whitespace-nowrap" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ node, depth }) => {
            const reading = readingFor(node, basis)
            const on = selected === node.id
            const health = healthOf(node)
            const company = companyName(node.companyId)
            return (
              <tr
                key={node.id}
                aria-selected={on}
                onClick={() => onSelect(node.id)}
                className={cn(
                  "cursor-pointer border-b border-border/60",
                  on ? "bg-amber/[0.07]" : "hover:bg-muted",
                )}
              >
                <td className="px-2 py-1 font-mono text-[10px] text-muted-foreground tabular-nums">{node.tier}</td>
                <td className="px-2 py-1">
                  <span className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 14 }}>
                    {depth > 0 ? <span className="font-mono text-[10px] text-border">└</span> : null}
                    <span className={cn("size-1.5 shrink-0 rounded-full", HEALTH_CLASS[health])} title={HEALTH_LABEL[health]} />
                    <span className="truncate">{node.name}</span>
                    <span className="font-mono text-[9.5px] text-muted-foreground">{node.code}</span>
                    {company ? <span className="font-mono text-[9px] text-amber">· linked</span> : null}
                  </span>
                </td>
                <td className="px-2 py-1">
                  <span className="flex items-center gap-1 font-mono text-[9.5px] text-muted-foreground">
                    <span className="size-1.5" style={{ background: TYPE_COLOR[node.entityType] }} />
                    {ENTITY_TYPE_SHORT[node.entityType]}
                    <span className="sr-only">{ENTITY_TYPE_LABEL[node.entityType]}</span>
                  </span>
                </td>
                <td className="px-2 py-1 text-right font-mono text-[10.5px] tabular-nums">{node.directPct === null ? "—" : formatPct(node.directPct)}</td>
                <td className="px-2 py-1 text-right font-mono text-[10.5px] tabular-nums">
                  {node.effectiveKnown ? formatPct(node.effectivePct) : <span className="text-muted-foreground">outside</span>}
                </td>
                <td className="px-2 py-1 font-mono text-[9.5px]">
                  {node.method ? (
                    <span className={node.method === "FULL" ? "text-foreground" : node.method === "EQUITY_METHOD" ? "text-amber" : "text-muted-foreground"} title={METHOD_BAND[node.method]}>
                      {METHOD_LABEL[node.method]}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-2 py-1 text-right font-mono text-[10.5px] tabular-nums">{money(reading.revenue)}</td>
                <td className={cn("px-2 py-1 text-right font-mono text-[10.5px] tabular-nums", reading.netIncome < 0 ? "text-down" : "text-up")}>
                  {money(reading.netIncome)}
                </td>
                <td className="px-2 py-1 text-right font-mono text-[10.5px] tabular-nums">{money(reading.cash)}</td>
                <td className={cn("px-2 py-1 text-right font-mono text-[10.5px] tabular-nums", node.nci !== 0 ? "text-amber" : "text-muted-foreground")}>
                  {node.nci === 0 ? "—" : money(node.nci)}
                </td>
                <td className={cn("px-2 py-1 text-right font-mono text-[10.5px] tabular-nums", node.owner.netIncome < 0 ? "text-down" : "")}>
                  {money(node.owner.netIncome)}
                </td>
                {canEdit ? (
                  <td className="px-2 py-1 text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={(event) => {
                        event.stopPropagation()
                        onEdit(node.id)
                      }}
                      aria-label={`Edit ${node.name}`}
                    >
                      Edit
                    </Button>
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function formatPct(value: number) {
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(2)}%`
}
