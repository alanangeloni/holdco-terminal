"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Empty, FilterChip, PageHead, Panel, Stat, StatStrip } from "@/components/terminal/kit"
import { OpsLink } from "@/components/warroom/kit"
import { alertsFor } from "@/lib/derived"
import { buildNotifications, unreadNotifications, type NotificationKind } from "@/lib/daily-brief"
import { monthLabel, todayISO } from "@/lib/format"
import { useIsHoldcoWide, useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"

const KINDS: { value: NotificationKind | "all"; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "alert", label: "Alerts" },
  { value: "decision", label: "Decisions" },
  { value: "routine", label: "Routines" },
  { value: "task", label: "Work" },
  { value: "filing", label: "Filings" },
]

const TONE: Record<string, string> = { down: "border-l-down/70", warn: "border-l-amber/70", up: "border-l-up/70", neutral: "border-l-border" }

/**
 * Notifications.
 *
 * The list is derived from the book, so it cannot go stale against the thing it
 * points at. Only the read state is stored, keyed by notification id.
 */
export function NotificationsDesk() {
  const book = useScopedBook()
  const holdcoWide = useIsHoldcoWide()
  const markRead = usePortfolio((state) => state.markNotificationsRead)
  const [kind, setKind] = useState<NotificationKind | "all">("all")
  const [showRead, setShowRead] = useState(false)

  const readIds = useMemo(() => new Set(book.notificationReads.map((row) => row.id)), [book.notificationReads])
  const rows = useMemo(() => buildNotifications(book, alertsFor(book), todayISO(), holdcoWide), [book, holdcoWide])
  const unread = useMemo(() => unreadNotifications(rows, readIds), [rows, readIds])
  const shown = (showRead ? rows : unread).filter((row) => kind === "all" || row.kind === kind)

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="Notifications"
        job="Every signal the records are raising, in one list."
        lede="Derived from alerts, meetings, routines, work and filings. Marking one read hides it here; it comes back unread if the signal returns."
        meta={
          <>
            <span>{unread.length} unread</span>
            <span>·</span>
            <span>{rows.length} total</span>
            <span>·</span>
            <span>{rows.filter((row) => row.tone === "down").length} elevated</span>
          </>
        }
        actions={
          unread.length ? (
            <Button size="sm" onClick={() => markRead(unread.map((row) => row.id))}>
              Mark all read
            </Button>
          ) : (
            <OpsLink href="/brief">Daily brief</OpsLink>
          )
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Unread" value={<span className={unread.length ? "font-mono text-amber" : "font-mono"}>{unread.length}</span>} sub={`${rows.length} in total`} />
          <Stat label="Elevated" value={<span className="font-mono text-down">{rows.filter((row) => row.tone === "down").length}</span>} sub="red on the list" />
          <Stat label="Decisions" value={String(rows.filter((row) => row.kind === "decision").length)} sub="waiting on a call" />
          <Stat label="Routines" value={String(rows.filter((row) => row.kind === "routine").length)} sub="past their slot" />
          <Stat label="Work" value={String(rows.filter((row) => row.kind === "task").length)} sub="overdue" />
          <Stat label="Filings" value={String(rows.filter((row) => row.kind === "filing").length)} sub="on the calendar" />
        </StatStrip>

        <div className="flex flex-wrap items-center gap-1">
          {KINDS.map((item) => (
            <FilterChip key={item.value} on={kind === item.value} onClick={() => setKind(item.value)} label={item.label} />
          ))}
          <span className="mx-1 h-4 w-px bg-border" />
          <FilterChip on={showRead} onClick={() => setShowRead((value) => !value)} label={showRead ? "Unread only" : "Show read"} />
        </div>

        <Panel title={showRead ? `All signals · ${shown.length}` : `Unread · ${shown.length}`} bodyClassName="p-0">
          {shown.length === 0 ? (
            <Empty>
              {rows.length === 0
                ? "Nothing is raising a signal on this close."
                : showRead
                  ? "Nothing in this filter."
                  : "Everything is read. Turn on “Show read” to see the list."}
            </Empty>
          ) : (
            <ul className="flex flex-col">
              {shown.map((row) => {
                const read = readIds.has(row.id)
                return (
                  <li key={row.id} className="border-b border-border/60 last:border-b-0">
                    <div className={cn("flex items-start gap-2 border-l-2 px-2 py-1.5 text-xs", TONE[row.tone], read ? "opacity-55" : "")}>
                      <Link href={row.href} className="min-w-0 flex-1 hover:text-amber">
                        <span className="block">
                          <span className="mr-1.5 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">{row.kind}</span>
                          {row.title}
                        </span>
                        <span className="block truncate font-mono text-[10px] text-muted-foreground">{row.detail}</span>
                      </Link>
                      {read ? (
                        <span className="shrink-0 font-mono text-[9px] text-muted-foreground uppercase">read</span>
                      ) : (
                        <button
                          type="button"
                          className="shrink-0 font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber"
                          onClick={() => markRead([row.id])}
                        >
                          read
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>
        <p className="font-mono text-[9.5px] text-muted-foreground">
          Read state is kept in this browser only, under the terminal&rsquo;s own storage key. Nothing about the records changes when you read a signal.
        </p>
      </div>
    </div>
  )
}
