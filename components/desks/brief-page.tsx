"use client"

import { useEffect, useMemo, useSyncExternalStore } from "react"
import Link from "next/link"
import { cn } from "cn"
import { Empty, PageHead, Panel, Stat, StatStrip } from "@/components/terminal/kit"
import { OpsLink } from "@/components/warroom/kit"
import { alertsFor } from "@/lib/derived"
import { buildBrief, type BriefItem } from "@/lib/daily-brief"
import { monthLabel, todayISO } from "@/lib/format"
import { useScopedBook, useIsHoldcoWide } from "@/lib/scope"

/**
 * Where the operator last looked. Browser-local on purpose: it is a reading
 * position, not a fact about the book, so it must never travel with the data.
 *
 * Read through an external store so the server render and the first client render
 * agree and the saved day lands without a hydration mismatch — the same pattern
 * the style picker uses.
 */
const SEEN_KEY = "holdco-brief-seen"

function readSeen(): string | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(SEEN_KEY)
  } catch {
    return null
  }
}

function subscribeSeen(onChange: () => void) {
  window.addEventListener("holdco-brief-seen", onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener("holdco-brief-seen", onChange)
    window.removeEventListener("storage", onChange)
  }
}

function writeSeen(day: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, day)
    window.dispatchEvent(new Event("holdco-brief-seen"))
  } catch {
    // Private mode blocks storage. The brief still renders, it just cannot say
    // how long it has been.
  }
}

const TONE_BORDER: Record<BriefItem["tone"], string> = {
  down: "border-l-down/70",
  warn: "border-l-amber/70",
  up: "border-l-up/70",
  neutral: "border-l-border",
}

const TONE_TEXT: Record<BriefItem["tone"], string> = {
  down: "text-down",
  warn: "text-amber",
  up: "text-up",
  neutral: "text-muted-foreground",
}

export function BriefPage() {
  const book = useScopedBook()
  const holdcoWide = useIsHoldcoWide()
  const since = useSyncExternalStore(subscribeSeen, readSeen, () => null)

  // Record this visit once the page is up. A reading position, never a write.
  useEffect(() => {
    writeSeen(todayISO())
  }, [])

  const alerts = useMemo(() => alertsFor(book), [book])
  const brief = useMemo(
    () => buildBrief(book, { asOf: book.asOf, today: todayISO(), since, holdcoWide }, alerts),
    [alerts, book, holdcoWide, since],
  )
  const total = brief.counts.changed + brief.counts.needsYou + brief.counts.decisions + brief.counts.due

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="Daily brief"
        job="What changed, what needs you, which decisions are due, and what falls due."
        lede="Every line is drawn from a desk that already owns the fact. Open one and you are on the page that can act on it."
        meta={
          <>
            <span>{brief.since}</span>
            <span>·</span>
            <span>{total} items</span>
            <span>·</span>
            <span>{brief.counts.needsYou} needing you</span>
          </>
        }
        actions={
          <>
            <OpsLink href="/alerts">Alerts</OpsLink>
            <OpsLink href="/work">Work</OpsLink>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <Panel
          title="The read"
          sub={brief.since}
          className="border-amber/30"
          action={<span className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">as of {book.asOf}</span>}
        >
          <p className="text-sm">{brief.headline}</p>
        </Panel>

        <StatStrip>
          <Stat label="Changed" value={String(brief.counts.changed)} sub="moves and tier shifts" />
          <Stat
            label="Needs you"
            value={<span className={brief.counts.needsYou ? "font-mono text-down" : "font-mono"}>{brief.counts.needsYou}</span>}
            sub="elevated, blocked, open checks"
          />
          <Stat label="Decisions" value={String(brief.counts.decisions)} sub="waiting or overdue" />
          <Stat label="Due" value={String(brief.counts.due)} sub="routines, work, filings" />
          <Stat label="High alerts" value={String(alerts.filter((row) => row.severity === "high").length)} sub={`${alerts.length} firing in total`} />
          <Stat label="Since" value={brief.since.split(" ")[0]} sub={brief.since} />
        </StatStrip>

        <div className="grid gap-2 xl:grid-cols-2">
          {brief.sections.map((section) => (
            <Panel
              key={section.id}
              title={`${section.title} · ${section.items.length}`}
              sub={section.blurb}
              className={section.id === "needs-you" && section.items.length ? "border-down/30" : ""}
              bodyClassName="p-0"
            >
              {section.items.length === 0 ? (
                <Empty>{section.empty}</Empty>
              ) : (
                <ul className="flex flex-col">
                  {section.items.map((item) => (
                    <li key={item.id} className="border-b border-border/60 last:border-b-0">
                      <Link
                        href={item.href}
                        className={cn(
                          "flex items-start gap-2 border-l-2 px-2 py-1.5 text-xs transition-colors hover:bg-muted",
                          TONE_BORDER[item.tone],
                        )}
                      >
                        <span className={cn("shrink-0 font-mono text-[9px] tracking-[0.1em] uppercase", TONE_TEXT[item.tone])}>{item.label}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{item.title}</span>
                          <span className="block truncate font-mono text-[10px] text-muted-foreground">{item.detail}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ))}
        </div>

        <Panel title="Where to go next" sub="The desks behind the brief.">
          <div className="flex flex-wrap gap-1.5">
            <OpsLink href="/">Executive desk</OpsLink>
            <OpsLink href="/financials">Statements</OpsLink>
            <OpsLink href="/notifications">Notifications</OpsLink>
            <OpsLink href="/meetings">Meetings &amp; decisions</OpsLink>
            <OpsLink href="/routines">Routines</OpsLink>
            <OpsLink href="/audit">Audit log</OpsLink>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            The brief is a reading, not a record: it stores nothing about the records. Its only memory is the day you last opened it, which
            stays in this browser.
          </p>
        </Panel>
      </div>
    </div>
  )
}
