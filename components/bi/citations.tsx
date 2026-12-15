"use client"

import Link from "next/link"
import { formatChartValue } from "@/lib/bi/chart-spec"
import { monthLabel } from "@/lib/format"
import type { Citation, ResultTable } from "@/lib/bi/types"

/**
 * Citations and result tables.
 *
 * Every figure the analyst states carries a citation: company, metric, period and
 * a link to the page that holds it. Rendering them under the answer is what makes
 * the analysis checkable rather than plausible.
 */
export function CitationList({ citations }: { citations: Citation[] }) {
  if (citations.length === 0) return null
  const rows = dedupe(citations)
  return (
    <div className="border border-border/80 bg-card/60">
      <div className="flex items-center gap-2 border-b border-border/70 px-2 py-1">
        <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Sources</span>
        <span className="font-mono text-[9px] text-muted-foreground">
          {rows.length} {rows.length === 1 ? "figure" : "figures"}
        </span>
      </div>
      <ul className="divide-y divide-border/60">
        {rows.map((citation, index) => (
          <li key={`${citation.companyId}-${citation.metric}-${citation.period}-${index}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-2 py-1 text-[11px]">
            <span className="font-mono text-[10px] text-amber">{citation.companyName}</span>
            <span className="text-muted-foreground">{citation.metricLabel}</span>
            <span className="font-mono text-[10px] text-muted-foreground">{periodOf(citation.period)}</span>
            <span className="font-mono tabular-nums">{citation.display || formatChartValue(citation.unit, citation.value)}</span>
            <Link href={citation.href} className="ml-auto font-mono text-[9.5px] text-muted-foreground underline-offset-2 hover:text-amber hover:underline">
              {citation.href}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ResultTableView({ table }: { table: ResultTable }) {
  if (table.rows.length === 0) return null
  return (
    <div className="border border-border">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-card px-2 py-1">
        <span className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">{table.title}</span>
        <span className="font-mono text-[9px] text-muted-foreground">
          {table.rows.length} {table.rows.length === 1 ? "row" : "rows"}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="bg-card text-[9.5px] tracking-[0.1em] text-amber uppercase">
              {table.columns.map((column) => (
                <th
                  key={column.key}
                  className={`border-b border-border px-2 py-1 font-medium whitespace-nowrap ${column.align === "right" ? "text-right" : "text-left"}`}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className="border-b border-border/60 last:border-b-0 hover:bg-muted/50">
                {table.columns.map((column) => {
                  const value = row[column.key]
                  return (
                    <td
                      key={column.key}
                      className={`px-2 py-1 ${column.align === "right" ? "text-right font-mono tabular-nums whitespace-nowrap" : "text-left"}`}
                    >
                      {value === null || value === undefined ? "—" : formatCell(column.key, value)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.note ? <div className="border-t border-border/60 px-2 py-1 font-mono text-[9.5px] text-muted-foreground">{table.note}</div> : null}
    </div>
  )
}

function formatCell(key: string, value: string | number) {
  if (typeof value === "number") {
    if (/runway/i.test(key)) return value.toFixed(1)
    if (Number.isInteger(value)) return new Intl.NumberFormat("en-US").format(value)
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value)
  }
  return value
}

function dedupe(citations: Citation[]) {
  const seen = new Set<string>()
  return citations.filter((citation) => {
    const key = `${citation.companyId}:${citation.metric}:${citation.period}:${citation.value}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function periodOf(period: string) {
  if (period.includes("..")) {
    const [start, end] = period.split("..")
    return `${monthLabel(start)} – ${monthLabel(end)}`
  }
  return /^\d{4}-\d{2}$/.test(period) ? monthLabel(period) : period
}
