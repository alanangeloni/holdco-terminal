import type { Alert } from "./alerts"
import { retargetHref } from "./retarget"
import type { Book } from "./types"

/**
 * The daily brief.
 *
 * One read of the morning: what changed on the close, what is stuck, which
 * decisions are waiting on a person, and what falls due. Every line is derived
 * from a collection the book already keeps, and every line carries the href where
 * the underlying fact lives, so the brief is a way in rather than a new home for
 * the same numbers.
 *
 * Pure, so it is testable without a browser, and used by exactly one page.
 */

const DAY = 86_400_000

export function daysApart(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)
}

export interface BriefItem {
  id: string
  label: string
  title: string
  detail: string
  href: string
  tone: "up" | "down" | "warn" | "neutral"
}

export interface BriefSection {
  id: "changed" | "needs-you" | "decisions" | "due"
  title: string
  blurb: string
  items: BriefItem[]
  empty: string
}

export interface Brief {
  sections: BriefSection[]
  counts: { changed: number; needsYou: number; decisions: number; due: number }
  asOf: string
  headline: string
  since: string
}

export interface BriefInput {
  asOf: string
  today: string
  /** The last day the operator opened the brief, or null on a first visit. */
  since: string | null
  /** False for a company member: every link is retargeted off the holdco rollups. */
  holdcoWide?: boolean
}

/**
 * Build the brief from the book.
 *
 * "What changed" compares the closed month against the prior closed month, and
 * says plainly how long it has been since the operator last looked, so the window
 * is never implied.
 */
export function buildBrief(book: Book, input: BriefInput, alerts: Alert[]): Brief {
  const nameOf = (id: string) => book.companies.find((company) => company.id === id)?.name ?? "A company"
  const holdcoWide = input.holdcoWide ?? true
  /** Every href goes through the wall rule, so a member is never linked at a rollup. */
  const link = (href: string, companyId: string | null) => retargetHref(href, companyId, holdcoWide)
  const gap = input.since ? Math.max(0, daysApart(input.since.slice(0, 10), input.today)) : null
  const since = gap === null ? "First visit" : gap === 0 ? "Earlier today" : `${gap} day${gap === 1 ? "" : "s"} since your last visit`

  const changed: BriefItem[] = []
  let biggest: { name: string; change: number } | null = null
  for (const company of book.companies) {
    const mine = book.statements
      .filter((row) => row.companyId === company.id && row.period <= input.asOf)
      .sort((a, b) => a.period.localeCompare(b.period))
    const current = mine.find((row) => row.period === input.asOf)
    const prior = mine.at(-2)
    if (!current || !prior || !prior.revenue) continue
    const change = (current.revenue - prior.revenue) / Math.abs(prior.revenue)
    if (!biggest || Math.abs(change) > Math.abs(biggest.change)) biggest = { name: company.name, change }
    if (Math.abs(change) < 0.05) continue
    changed.push({
      id: `brief:move:${company.id}`,
      label: change >= 0 ? "Revenue up" : "Revenue down",
      title: `${company.name} revenue ${change >= 0 ? "rose" : "fell"} ${(Math.abs(change) * 100).toFixed(1)}%`,
      detail: "Against the prior closed month.",
      href: link(`/companies/${company.id}?tab=statements`, company.id),
      tone: change >= 0 ? "up" : "down",
    })
  }
  for (const company of book.companies) {
    if (company.health !== "fix" && company.health !== "stop") continue
    changed.push({
      id: `brief:health:${company.id}`,
      label: company.health === "stop" ? "Stop" : "Fix",
      title: `${company.name} sits on the ${company.health} tier`,
      detail: "The health tier is the judgement made at the last review.",
      href: link(`/companies/${company.id}`, company.id),
      tone: company.health === "stop" ? "down" : "warn",
    })
  }

  const needsYou: BriefItem[] = []
  for (const alert of alerts.filter((row) => row.severity === "high").slice(0, 6)) {
    needsYou.push({ id: `brief:alert:${alert.id}`, label: "Elevated", title: alert.title, detail: alert.companyName, href: link(alert.href, alert.companyId), tone: "down" })
  }
  for (const item of book.work.filter((row) => row.status === "blocked").slice(0, 6)) {
    needsYou.push({ id: `brief:blocked:${item.id}`, label: "Blocked", title: item.title, detail: nameOf(item.companyId), href: link("/work?status=blocked", item.companyId), tone: "warn" })
  }
  for (const check of book.checks.filter((row) => row.period === input.asOf && !row.done)) {
    needsYou.push({ id: `brief:check:${check.id}`, label: "Open check", title: check.label, detail: "On the close checklist and not yet ticked.", href: link("/owner", null), tone: "warn" })
  }

  const decisions: BriefItem[] = []
  for (const meeting of book.meetings) {
    for (const decision of meeting.decisions) {
      if (decision.status === "proposed") {
        decisions.push({
          id: `brief:decision:${decision.id}`,
          label: "Proposed",
          title: decision.title,
          detail: `${meeting.title} · ${nameOf(meeting.companyId)}`,
          href: link(`/meetings/${meeting.id}`, meeting.companyId),
          tone: "warn",
        })
      } else if (decision.status === "decided" && decision.due && decision.due < input.today) {
        decisions.push({
          id: `brief:decision:${decision.id}`,
          label: "Follow-through",
          title: decision.title,
          detail: `The follow-through date (${decision.due}) has passed.`,
          href: link(`/meetings/${meeting.id}`, meeting.companyId),
          tone: "warn",
        })
      }
    }
  }

  const due: BriefItem[] = []
  for (const routine of book.routines) {
    const late = daysApart(routine.nextDue, input.today)
    if (late >= 0) continue
    due.push({
      id: `brief:routine:${routine.id}`,
      label: "Routine late",
      title: routine.title,
      detail: `${nameOf(routine.companyId)} · ${Math.abs(late)} days past its ${routine.cadence} slot`,
      href: link("/routines", routine.companyId),
      tone: "down",
    })
  }
  for (const item of book.work) {
    if (item.status === "done" || !item.due || item.due > input.today) continue
    if (due.length >= 14) break
    const late = item.due < input.today
    due.push({ id: `brief:work:${item.id}`, label: late ? "Overdue work" : "Due today", title: item.title, detail: nameOf(item.companyId), href: link("/work", item.companyId), tone: late ? "down" : "warn" })
  }
  for (const event of book.events) {
    if (event.status === "done") continue
    const until = daysApart(input.today, event.due)
    if (until > 31 && event.status !== "overdue") continue
    const past = until < 0 || event.status === "overdue"
    due.push({
      id: `brief:event:${event.id}`,
      label: past ? "Past due" : "Due soon",
      title: event.title,
      detail: `${nameOf(event.companyId)} · due ${event.due}`,
      href: link("/corporate", event.companyId),
      tone: past ? "down" : "warn",
    })
  }

  const sections: BriefSection[] = [
    { id: "changed", title: "What changed", blurb: since, items: changed, empty: "Nothing moved more than five percent on this close." },
    { id: "needs-you", title: "What needs you", blurb: "Elevated alerts, blocked work, and close checks still open.", items: needsYou, empty: "Nothing elevated, nothing blocked, and the checklist is clear." },
    { id: "decisions", title: "Decisions due", blurb: "Proposals awaiting a call, and decisions past their follow-through date.", items: decisions, empty: "No decision is waiting on you." },
    { id: "due", title: "What is due", blurb: "Late routines, work due today or sooner, and filings inside a month.", items: due, empty: "Nothing falls due in the next month." },
  ]

  return {
    sections,
    counts: { changed: changed.length, needsYou: needsYou.length, decisions: decisions.length, due: due.length },
    asOf: input.asOf,
    headline: biggest
      ? `The largest move on the ${input.asOf} close is ${biggest.name}, ${biggest.change >= 0 ? "up" : "down"} ${(Math.abs(biggest.change) * 100).toFixed(1)}%.`
      : "This close has no month-over-month comparison to read.",
    since,
  }
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

export type NotificationKind = "alert" | "decision" | "routine" | "task" | "filing"

export interface AppNotification {
  id: string
  kind: NotificationKind
  title: string
  detail: string
  href: string
  at: string
  tone: "up" | "down" | "warn" | "neutral"
  companyId: string | null
}

/**
 * Notifications are derived, not stored.
 *
 * Only the read state is persisted, keyed by notification id, so a signal that
 * resolves and later returns shows up unread again instead of staying silently
 * dismissed. Derived-not-stored also means a notification can never point at a
 * fact that has since changed.
 */
export function buildNotifications(book: Book, alerts: Alert[], today: string, holdcoWide = true): AppNotification[] {
  const nameOf = (id: string) => book.companies.find((company) => company.id === id)?.name ?? "A company"
  /** Every href goes through the wall rule, so a member is never linked at a rollup. */
  const link = (href: string, companyId: string | null) => retargetHref(href, companyId, holdcoWide)
  const rows: AppNotification[] = []

  for (const alert of alerts) {
    rows.push({
      id: `ntf:alert:${alert.id}`,
      kind: "alert",
      title: alert.title,
      detail: alert.detail,
      href: link(alert.href, alert.companyId),
      at: `${book.asOf}-01`,
      tone: alert.severity === "high" ? "down" : "warn",
      companyId: alert.companyId,
    })
  }
  for (const meeting of book.meetings) {
    for (const decision of meeting.decisions) {
      if (decision.status !== "proposed") continue
      rows.push({
        id: `ntf:decision:${decision.id}`,
        kind: "decision",
        title: `Decision open: ${decision.title}`,
        detail: `${meeting.title} · ${nameOf(meeting.companyId)}`,
        href: link(`/meetings/${meeting.id}`, meeting.companyId),
        at: meeting.at,
        tone: "warn",
        companyId: meeting.companyId,
      })
    }
  }
  for (const routine of book.routines) {
    if (routine.nextDue >= today) continue
    rows.push({
      id: `ntf:routine:${routine.id}`,
      kind: "routine",
      title: `Routine due: ${routine.title}`,
      detail: `${nameOf(routine.companyId)} · ${routine.cadence} · was due ${routine.nextDue}`,
      href: link("/routines", routine.companyId),
      at: routine.nextDue,
      tone: "down",
      companyId: routine.companyId,
    })
  }
  for (const item of book.work) {
    if (item.status === "done" || !item.due || item.due >= today) continue
    rows.push({
      id: `ntf:work:${item.id}`,
      kind: "task",
      title: `Work overdue: ${item.title}`,
      detail: `${nameOf(item.companyId)} · was due ${item.due}`,
      href: link("/work", item.companyId),
      at: item.due,
      tone: "warn",
      companyId: item.companyId,
    })
  }
  for (const event of book.events) {
    if (event.status === "done") continue
    rows.push({
      id: `ntf:filing:${event.id}`,
      kind: "filing",
      title: event.title,
      detail: `${nameOf(event.companyId)} · ${event.status} · due ${event.due}`,
      href: link("/corporate", event.companyId),
      at: event.due,
      tone: event.status === "overdue" ? "down" : "warn",
      companyId: event.companyId,
    })
  }

  const rank = { down: 0, warn: 1, up: 2, neutral: 3 }
  return rows.sort((a, b) => rank[a.tone] - rank[b.tone] || b.at.localeCompare(a.at))
}

/** Unread is every notification whose id is not in the persisted read set. */
export function unreadNotifications(rows: AppNotification[], readIds: Set<string>) {
  return rows.filter((row) => !readIds.has(row.id))
}

/* ------------------------------------------------------------------ */
/* Routines                                                            */
/* ------------------------------------------------------------------ */

/** late = past its slot; due = inside the next week; clear = nothing to do yet. */
export function routineStatus(nextDue: string, today: string): "late" | "due" | "clear" {
  const gap = daysApart(nextDue, today)
  if (gap > 0) return "late"
  if (gap >= -7) return "due"
  return "clear"
}
