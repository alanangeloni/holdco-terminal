import { Panel, Tag } from "@/components/terminal/kit"
import { Cash } from "@/components/books/kit"
import type { EliminationPass } from "@/lib/books/query"

/**
 * The eliminations column on a consolidated report.
 *
 * A consolidated figure is not the sum of the company rows above it, and a reader
 * deserves to see why. This panel is that "why": one line per intercompany balance and
 * per intercompany transaction that came out, signed the way it changed the total, so
 * the arithmetic on the page adds up — sum, less eliminations, equals the consolidated
 * number.
 *
 * It renders nothing when there is nothing to eliminate, rather than an empty table
 * implying that something was hidden.
 */
export function EliminationsPanel({
  elimination,
  statement,
  sumTotal,
  consolidatedTotal,
  label,
}: {
  elimination: EliminationPass
  /** Which statement this panel sits beside. */
  statement: "balance_sheet" | "income"
  sumTotal: number
  consolidatedTotal: number
  /** What the total is called, for the footer arithmetic. */
  label: string
}) {
  const lines = elimination.lines.filter((line) => line.statement === statement)
  if (!lines.length) return null
  const eliminated = lines.reduce((total, line) => total + line.amount, 0)

  return (
    <Panel
      title="Eliminations"
      sub="Intercompany balances and transactions that face no one outside the group. Removed so the consolidated figures are the external ones."
      flush
      action={<Tag tone="warn">{lines.length} {lines.length === 1 ? "line" : "lines"} eliminated</Tag>}
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
              <th className="border-b border-border px-2 py-1 text-left font-medium">Elimination</th>
              <th className="border-b border-border px-2 py-1 text-right font-medium whitespace-nowrap">Effect</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.label} className="border-b border-border/60">
                <td className="px-2 py-1 text-left">{line.label}</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  <Cash minor={line.amount} signed />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border bg-muted/40">
              <td className="px-2 py-1 text-left font-medium">{label}: companies as reported</td>
              <td className="px-2 py-1 text-right font-mono tabular-nums">
                <Cash minor={sumTotal} />
              </td>
            </tr>
            <tr className="bg-muted/40">
              <td className="px-2 py-1 text-left font-medium">Less eliminations</td>
              <td className="px-2 py-1 text-right font-mono tabular-nums">
                <Cash minor={eliminated} signed />
              </td>
            </tr>
            <tr className="border-t border-border bg-amber/[0.08]">
              <td className="px-2 py-1 text-left font-medium">Consolidated {label.toLowerCase()}</td>
              <td className="px-2 py-1 text-right font-mono font-medium tabular-nums">
                <Cash minor={consolidatedTotal} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {elimination.unmatched ? (
        <p className="border-t border-border px-2 py-1.5 text-[11px] text-down">{elimination.unmatched.note}</p>
      ) : (
        <p className="border-t border-border px-2 py-1.5 text-[11px] text-muted-foreground">
          Each pair was removed from both sides at once, so the consolidated{" "}
          {statement === "balance_sheet" ? "balance sheet" : "profit and loss"} still ties. A matched internal charge changes no group profit.
        </p>
      )}
    </Panel>
  )
}
