"use client"

import { useMemo, useState } from "react"
import { Empty, FilterChip, PageHead, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { monthLabel } from "@/lib/format"
import { useScopedBook } from "@/lib/scope"
import type { AuditKind } from "@/lib/types"

const KINDS: { value: AuditKind | "all"; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "create", label: "Added" },
  { value: "update", label: "Updated" },
  { value: "delete", label: "Removed" },
  { value: "import", label: "Imported" },
  { value: "reset", label: "Reset" },
  { value: "undo", label: "Undone" },
]

const TONE: Record<AuditKind, "up" | "down" | "warn" | "neutral" | "info"> = {
  create: "up",
  update: "neutral",
  delete: "down",
  reset: "warn",
  import: "info",
  undo: "warn",
}

/**
 * The audit log.
 *
 * Every write to the book is wrapped by the store, so this list is complete by
 * construction rather than by convention: an action that changes a persisted
 * collection cannot avoid leaving a line. It records the action, the row when one
 * is named, and a sentence a person can read.
 */
export function AuditDesk() {
  const book = useScopedBook()
  const [kind, setKind] = useState<AuditKind | "all">("all")
  const [query, setQuery] = useState("")

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return book.auditLog
      .filter((row) => kind === "all" || row.kind === kind)
      .filter((row) => !needle || row.summary.toLowerCase().includes(needle) || row.action.toLowerCase().includes(needle) || row.actor.toLowerCase().includes(needle))
      .sort((a, b) => b.at.localeCompare(a.at))
  }, [book.auditLog, kind, query])

  const counts = useMemo(() => {
    const bag: Record<string, number> = {}
    for (const row of book.auditLog) bag[row.kind] = (bag[row.kind] ?? 0) + 1
    return bag
  }, [book.auditLog])

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="Audit log"
        job="Every write the ledger recorded, newest first."
        lede="The store wraps each action, so a write that changes the record cannot avoid leaving a line here. Nothing on this desk can edit the log."
        meta={
          <>
            <span>{book.auditLog.length} entries</span>
            <span>·</span>
            <span>{counts.delete ?? 0} removals</span>
            <span>·</span>
            <span>{counts.import ?? 0} imports</span>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Entries" value={String(book.auditLog.length)} sub="kept in this browser" />
          <Stat label="Added" value={String(counts.create ?? 0)} sub="new rows" />
          <Stat label="Updated" value={String(counts.update ?? 0)} sub="changed rows" />
          <Stat label="Removed" value={<span className={(counts.delete ?? 0) ? "font-mono text-down" : "font-mono"}>{counts.delete ?? 0}</span>} sub="deletions" />
          <Stat label="Imported" value={String(counts.import ?? 0)} sub="from CSV" />
          <Stat label="Undone" value={String(counts.undo ?? 0)} sub="put back" />
        </StatStrip>

        <div className="flex flex-wrap items-center gap-1">
          {KINDS.map((item) => (
            <FilterChip key={item.value} on={kind === item.value} onClick={() => setKind(item.value)} label={item.label} />
          ))}
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by row, action or person"
            className="ml-auto h-7 min-w-48 border border-border bg-background px-2 font-mono text-[11px]"
            aria-label="Filter the audit log"
          />
        </div>

        <Panel title={`Entries · ${rows.length}`} bodyClassName="p-0">
          {rows.length === 0 ? (
            <Empty>{book.auditLog.length === 0 ? "No writes recorded yet." : "Nothing matches that filter."}</Empty>
          ) : (
            <ul>
              {rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-baseline gap-2 border-b border-border/60 px-2 py-1.5 text-xs last:border-b-0">
                  <span className="font-mono text-[9.5px] whitespace-nowrap text-muted-foreground">{row.at.replace("T", " ").slice(0, 19)}</span>
                  <Tag tone={TONE[row.kind]}>{row.kind}</Tag>
                  <span className="min-w-0 flex-1">{row.summary}</span>
                  <span className="font-mono text-[9.5px] text-muted-foreground">{row.actor}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <p className="font-mono text-[9.5px] text-muted-foreground">
          The log is capped at the most recent entries and lives in this browser with the ledger. It is a record of what changed, not a backup: the undo button in the footer is the way back from a deletion.
        </p>
      </div>
    </div>
  )
}
