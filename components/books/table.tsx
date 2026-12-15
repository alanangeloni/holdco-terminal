import type { ReactNode } from "react"
import { cn } from "cn"

/**
 * A table for a Server Component.
 *
 * The terminal's `TermTable` is a client component, and a `render` callback cannot
 * cross the server/client boundary. Books pages are server components — the wall and
 * the figures are settled on the server — so they render through this instead. The
 * markup and the styling are the same table: hairlines, sticky header, tabular
 * figures right-aligned, zebra rows.
 */

export interface ServerColumn<T> {
  key: string
  header: string
  align?: "left" | "right"
  width?: string
  className?: string
  render: (row: T, index: number) => ReactNode
}

export function ServerTable<T>({
  rows,
  columns,
  empty,
  getKey,
  dense,
  maxHeight,
  footer,
}: {
  rows: T[]
  columns: ServerColumn<T>[]
  empty: string
  getKey: (row: T) => string
  dense?: boolean
  maxHeight?: number
  footer?: ReactNode
}) {
  if (!rows.length) return <p className="px-2 py-6 text-sm text-muted-foreground">{empty}</p>
  return (
    <div className="overflow-x-auto" style={maxHeight ? { maxHeight, overflowY: "auto" } : undefined}>
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
            {columns.map((column) => (
              <th
                key={column.key}
                style={column.width ? { width: column.width } : undefined}
                className={cn(
                  "border-b border-border bg-card px-2 font-medium whitespace-nowrap",
                  dense ? "py-1" : "py-1.5",
                  column.align === "right" ? "text-right" : "text-left",
                  column.className,
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={getKey(row)} className={cn("border-b border-border/60", index % 2 === 1 ? "bg-foreground/[0.015]" : "", "hover:bg-muted")}>
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(
                    "align-top",
                    dense ? "px-2 py-1" : "px-2 py-1.5",
                    column.align === "right" ? "text-right font-mono tabular-nums whitespace-nowrap" : "text-left",
                    column.className,
                  )}
                >
                  {column.render(row, index)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer ? <tfoot className="bg-muted/40 font-medium">{footer}</tfoot> : null}
      </table>
    </div>
  )
}
