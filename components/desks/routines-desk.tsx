"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { Empty, PageHead, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { OpsLink } from "@/components/warroom/kit"
import { daysApart, routineStatus } from "@/lib/daily-brief"
import { monthLabel, todayISO } from "@/lib/format"
import { useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"
import type { Cadence } from "@/lib/types"
import { live } from "@/lib/archive"

const CADENCES: Cadence[] = ["daily", "weekly", "monthly", "quarterly"]

const STATUS_TONE = { late: "down", due: "warn", clear: "up" } as const

/**
 * Routines.
 *
 * The recurring work the book depends on: the close checks, the cash weekly, the
 * collections sweep. Running one advances its own next-due date by its cadence and
 * ticks the close check it keeps, so the checklist on Owner Earnings stays true.
 */
export function RoutinesDesk() {
  const book = useScopedBook()
  const complete = usePortfolio((state) => state.completeRoutine)
  const addRoutine = usePortfolio((state) => state.addRoutine)
  const deleteRoutine = usePortfolio((state) => state.deleteRoutine)
  const [title, setTitle] = useState("")
  const [companyId, setCompanyId] = useState(book.companies[0]?.id ?? "")
  const [cadence, setCadence] = useState<Cadence>("weekly")
  const [sheet, setSheet] = useState<{ record: Record<string, unknown> | null } | null>(null)
  const today = todayISO()

  const rows = useMemo(
    () =>
      [...live(book.routines)]
        .map((routine) => ({ routine, status: routineStatus(routine.nextDue, today), gap: daysApart(routine.nextDue, today) }))
        .sort((a, b) => b.gap - a.gap),
    [book.routines, today],
  )
  const late = rows.filter((row) => row.status === "late")

  const submit = () => {
    if (!title.trim()) return
    addRoutine({
      companyId,
      title: title.trim(),
      cadence,
      ownerId: null,
      nextDue: today,
      lastDone: null,
      steps: [],
      checkId: null,
    })
    setTitle("")
  }

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="Routines"
        job="The recurring work the close depends on, and when each one next falls due."
        lede="Running a routine advances its own next due date by its cadence, and ticks the close check it keeps."
        meta={
          <>
            <span>{rows.length} routines</span>
            <span>·</span>
            <span className={late.length ? "text-down" : ""}>{late.length} late</span>
            <span>·</span>
            <span>{rows.filter((row) => row.status === "due").length} due this week</span>
          </>
        }
        actions={
          <span className="flex items-center gap-1.5">
            <EditButton collection="routines" label="New routine" size="sm" variant="outline" onClick={() => setSheet({ record: null })} />
            <OpsLink href="/owner">Close checklist</OpsLink>
          </span>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Routines" value={String(rows.length)} sub="across the portfolio" />
          <Stat label="Late" value={<span className={late.length ? "font-mono text-down" : "font-mono"}>{late.length}</span>} sub="past their slot" />
          <Stat label="Due" value={String(rows.filter((row) => row.status === "due").length)} sub="inside a week" />
          <Stat label="Clear" value={String(rows.filter((row) => row.status === "clear").length)} sub="nothing to do yet" />
          <Stat label="With a check" value={String(rows.filter((row) => row.routine.checkId).length)} sub="keeps the close list" />
          <Stat label="Companies" value={String(new Set(rows.map((row) => row.routine.companyId)).size)} sub="covered" />
        </StatStrip>

        <Panel title="Add a routine" sub="A routine is a title, a cadence and an owner.">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="What happens on the schedule"
              className="h-8 min-w-56 flex-1 border border-border bg-background px-2 font-mono text-xs"
              aria-label="Routine title"
            />
            <select
              value={companyId}
              onChange={(event) => setCompanyId(event.target.value)}
              className="h-8 border border-border bg-background px-2 font-mono text-xs"
              aria-label="Company"
            >
              {book.companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
            <select
              value={cadence}
              onChange={(event) => setCadence(event.target.value as Cadence)}
              className="h-8 border border-border bg-background px-2 font-mono text-xs"
              aria-label="Cadence"
            >
              {CADENCES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={submit}>
              Add
            </Button>
          </div>
        </Panel>

        <Panel title={`Routines · ${rows.length}`} sub="Most overdue first." bodyClassName="p-0">
          {rows.length === 0 ? <Empty>No routines yet. Add the first one above.</Empty> : null}
          <ul>
            {rows.map(({ routine, status, gap }) => (
              <li key={routine.id} className="border-b border-border/60 px-2 py-1.5 last:border-b-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Tag tone={STATUS_TONE[status]}>{status}</Tag>
                      <span className="text-xs">{routine.title}</span>
                      <Tag tone="neutral">{routine.cadence}</Tag>
                    </div>
                    <div className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">
                      {book.companies.find((row) => row.id === routine.companyId)?.name} ·{" "}
                      {book.people.find((row) => row.id === routine.ownerId)?.name ?? "Unassigned"} · next {routine.nextDue}
                      {gap > 0 ? ` · ${gap} days late` : gap === 0 ? " · due today" : ""}
                      {routine.lastDone ? ` · last run ${routine.lastDone}` : " · never run"}
                    </div>
                    {routine.steps.length ? (
                      <ul className="mt-1 list-disc pl-4 text-[10.5px] text-muted-foreground">
                        {routine.steps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <EditButton collection="routines" companyId={routine.companyId} label="Edit" onClick={() => setSheet({ record: { ...routine } })} />
                    <Button size="xs" onClick={() => complete(routine.id)}>
                      Run it
                    </Button>
                    <Button size="xs" variant="ghost" className="text-down" onClick={() => deleteRoutine(routine.id)}>
                      Remove
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        {sheet ? (
          <RecordSheet
            open
            onOpenChange={() => setSheet(null)}
            collection="routines"
            record={sheet.record}
            companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
            singular="routine"
            description="A routine is the recurring work the close depends on. Running it advances its own next due date by its cadence."
            order={["title", "cadence", "ownerId", "nextDue", "steps"]}
          />
        ) : null}
      </div>
    </div>
  )
}
