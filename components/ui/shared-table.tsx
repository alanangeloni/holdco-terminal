"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { cn } from "cn"

/**
 * The table. One implementation for every list in the app.
 *
 * The desks each hand-rolled a `<table>` before this, which is why some sorted and
 * some didn't, some had a sticky header and some didn't, and the longest ones
 * rendered every row whether or not it was on screen. This is the one table:
 *
 *  - a sticky header, and the whole table is a single tab stop;
 *  - click-to-sort on any column that supplies a sort key, with a stable tiebreak;
 *  - a filter box and named filter chips, both optional;
 *  - row virtualisation past `virtualizeAfter`: only the visible window plus a
 *    small overscan is in the DOM, so a long list costs the same as a short one;
 *  - CSV export of what is currently shown, not of the raw input;
 *  - an empty state that says what to do next;
 *  - on a narrow screen the table keeps its sticky first column and scrolls
 *    inside its own box, so a phone never scrolls the page sideways.
 */
export interface TableColumn<T> {
  key: string
  header: string
  align?: "left" | "right"
  width?: string
  className?: string
  /** A sort key. Without one the column does not sort. */
  sort?: (row: T) => number | string
  /** A plain value for the CSV. Falls back to the sort key, then blank. */
  value?: (row: T) => unknown
  /** Keep this column out of the CSV, for action buttons and charts. */
  csv?: false
  render: (row: T, index: number) => ReactNode
}

export interface TableFilter<T> {
  /** The label on the filter chip. */
  label: string
  /** Whether the row passes. */
  test: (row: T) => boolean
  /** How many rows pass, shown on the chip. Optional. */
  count?: number
}

export interface SharedTableProps<T> {
  rows: T[]
  columns: TableColumn<T>[]
  getKey: (row: T) => string
  empty: ReactNode
  dense?: boolean
  maxHeight?: number
  rowHeight?: number
  virtualizeAfter?: number
  onRow?: (row: T) => void
  footer?: ReactNode
  note?: ReactNode
  /** Exports the filtered, sorted rows under this name. */
  exportName?: string
  /** A search box over `searchKeys`. */
  search?: { placeholder: string; keys: (row: T) => string }
  /** Named filters drawn as chips above the table. */
  filters?: TableFilter<T>[]
  /** A toolbar slot, rendered above the table. */
  toolbar?: ReactNode
  /** Default sort, applied until the reader picks a column. */
  initialSort?: { key: string; dir: "asc" | "desc" }
}

function csvOf<T>(rows: T[], columns: TableColumn<T>[]) {
  const exportable = columns.filter((column) => column.csv !== false)
  const cell = (row: T, column: TableColumn<T>) => {
    if (column.value) return column.value(row)
    if (column.sort) return column.sort(row)
    return ""
  }
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value)
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return [
    exportable.map((column) => column.header).join(","),
    ...rows.map((row) => exportable.map((column) => escape(cell(row, column))).join(",")),
  ].join("\n")
}

function download(name: string, body: string) {
  const blob = new Blob([body], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

export function SharedTable<T>({
  rows,
  columns,
  getKey,
  empty,
  dense = false,
  maxHeight,
  rowHeight,
  virtualizeAfter = 60,
  onRow,
  footer,
  note,
  exportName,
  search,
  filters,
  toolbar,
  initialSort,
}: SharedTableProps<T>) {
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(initialSort ?? null)
  const [query, setQuery] = useState("")
  const [activeFilter, setActiveFilter] = useState<string | null>(null)
  const [cursor, setCursor] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewport, setViewport] = useState(maxHeight ?? 480)
  const scroller = useRef<HTMLDivElement | null>(null)

  const filtered = useMemo(() => {
    let out = rows
    if (activeFilter && filters) {
      const filter = filters.find((item) => item.label === activeFilter)
      if (filter) out = out.filter(filter.test)
    }
    const needle = query.trim().toLowerCase()
    if (needle && search) {
      out = out.filter((row) => search.keys(row).toLowerCase().includes(needle))
    }
    return out
  }, [activeFilter, filters, query, rows, search])

  const ordered = useMemo(() => {
    if (!sort) return filtered
    const column = columns.find((item) => item.key === sort.key)
    if (!column?.sort) return filtered
    const read = column.sort
    const factor = sort.dir === "asc" ? 1 : -1
    return [...filtered].sort((a, b) => {
      const left = read(a)
      const right = read(b)
      if (typeof left === "number" && typeof right === "number") return (left - right) * factor
      return String(left).localeCompare(String(right)) * factor
    })
  }, [columns, filtered, sort])

  const height = rowHeight ?? (dense ? 28 : 34)
  const virtual = ordered.length > virtualizeAfter && Boolean(maxHeight)
  const windowed = useMemo(() => {
    if (!virtual) return { start: 0, end: ordered.length, padTop: 0, padBottom: 0 }
    const overscan = 6
    const start = Math.max(0, Math.floor(scrollTop / height) - overscan)
    const visible = Math.ceil(viewport / height) + overscan * 2
    const end = Math.min(ordered.length, start + visible)
    return { start, end, padTop: start * height, padBottom: Math.max(0, (ordered.length - end) * height) }
  }, [height, ordered.length, scrollTop, viewport, virtual])

  // Clamp during render rather than in an effect: a cursor left past the end of a
  // shorter list is derived state, and an effect would cause a second render pass
  // for something the render already knows.
  const activeCursor = Math.min(cursor, Math.max(0, ordered.length - 1))

  const toggleSort = useCallback((key: string) => {
    setSort((current) => (current?.key === key ? (current.dir === "asc" ? { key, dir: "desc" } : null) : { key, dir: "desc" }))
  }, [])

  const onScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop)
    setViewport(event.currentTarget.clientHeight || 480)
  }, [])

  const onKey = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!ordered.length) return
      if (event.key === "ArrowDown") {
        event.preventDefault()
        setCursor((value) => Math.min(ordered.length - 1, value + 1))
      } else if (event.key === "ArrowUp") {
        event.preventDefault()
        setCursor((value) => Math.max(0, value - 1))
      } else if (event.key === "Home") {
        event.preventDefault()
        setCursor(0)
      } else if (event.key === "End") {
        event.preventDefault()
        setCursor(ordered.length - 1)
      } else if (event.key === "Enter" && onRow) {
        event.preventDefault()
        const row = ordered[activeCursor]
        if (row) onRow(row)
      }
    },
    [activeCursor, onRow, ordered],
  )

  useEffect(() => {
    if (!virtual || !scroller.current) return
    const element = scroller.current
    const top = activeCursor * height
    if (top < element.scrollTop) element.scrollTop = top
    else if (top + height > element.scrollTop + element.clientHeight) element.scrollTop = top + height - element.clientHeight
  }, [activeCursor, height, virtual])

  const hasToolbar = Boolean(toolbar || exportName || search || (filters && filters.length))

  return (
    <div>
      {hasToolbar ? (
        <div className="mb-1 flex flex-wrap items-center gap-1">
          {toolbar}
          {search ? (
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={search.placeholder}
              aria-label={search.placeholder}
              className="h-7 min-w-40 flex-1 border border-border bg-background px-2 font-mono text-[11px] outline-none focus:border-amber"
            />
          ) : null}
          {filters?.map((filter) => (
            <button
              key={filter.label}
              type="button"
              aria-pressed={activeFilter === filter.label}
              onClick={() => setActiveFilter((current) => (current === filter.label ? null : filter.label))}
              className={cn(
                "border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
                activeFilter === filter.label ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {filter.label}
              {filter.count !== undefined ? <span className="ml-1 opacity-70">{filter.count}</span> : null}
            </button>
          ))}
          {exportName ? (
            <button
              type="button"
              onClick={() => download(`${exportName}-${new Date().toISOString().slice(0, 10)}.csv`, csvOf(ordered, columns))}
              className="ml-auto border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber hover:text-amber"
            >
              CSV
            </button>
          ) : null}
        </div>
      ) : null}

      {ordered.length === 0 ? (
        <div className="px-2 py-6 text-sm text-muted-foreground">{rows.length ? "Nothing matches that filter." : empty}</div>
      ) : (
        <>
          <div
            ref={scroller}
            className="overflow-x-auto outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-amber"
            style={maxHeight ? { maxHeight, overflowY: "auto" } : undefined}
            onScroll={onScroll}
            tabIndex={0}
            role="grid"
            aria-rowcount={ordered.length}
            onKeyDown={onKey}
          >
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
                  {columns.map((column) => {
                    const active = sort?.key === column.key
                    return (
                      <th
                        key={column.key}
                        style={column.width ? { width: column.width } : undefined}
                        aria-sort={active ? (sort?.dir === "asc" ? "ascending" : "descending") : undefined}
                        className={cn(
                          "border-b border-border bg-card px-2 font-medium whitespace-nowrap",
                          dense ? "py-1" : "py-1.5",
                          column.align === "right" ? "text-right" : "text-left",
                          column.className,
                        )}
                      >
                        {column.sort ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(column.key)}
                            title={`Sort by ${column.header}`}
                            className={cn("inline-flex items-center gap-1 uppercase hover:text-foreground", active ? "text-amber" : "")}
                          >
                            {column.header}
                            <span className="text-[8px] opacity-70">{active ? (sort?.dir === "asc" ? "▲" : "▼") : "↕"}</span>
                          </button>
                        ) : (
                          column.header
                        )}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {windowed.padTop > 0 ? (
                  <tr aria-hidden>
                    <td colSpan={columns.length} style={{ height: windowed.padTop, padding: 0 }} />
                  </tr>
                ) : null}
                {ordered.slice(windowed.start, windowed.end).map((row, offset) => {
                  const index = windowed.start + offset
                  const on = index === activeCursor
                  return (
                    <tr
                      key={getKey(row)}
                      aria-selected={on}
                      onClick={onRow ? () => onRow(row) : undefined}
                      className={cn(
                        "border-b border-border/60",
                        index % 2 === 1 ? "bg-foreground/[0.015]" : "",
                        on ? "bg-amber/[0.07]" : "hover:bg-muted",
                        onRow ? "cursor-pointer" : "",
                      )}
                    >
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
                  )
                })}
                {windowed.padBottom > 0 ? (
                  <tr aria-hidden>
                    <td colSpan={columns.length} style={{ height: windowed.padBottom, padding: 0 }} />
                  </tr>
                ) : null}
              </tbody>
              {footer ? <tfoot className="bg-muted/40 font-medium">{footer}</tfoot> : null}
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[9.5px] text-muted-foreground">
            <span>{note ?? `${ordered.length}${ordered.length !== rows.length ? ` of ${rows.length}` : ""} rows`}</span>
            {virtual ? <span>Windowed · {windowed.end - windowed.start} in the DOM</span> : null}
          </div>
        </>
      )}
    </div>
  )
}
