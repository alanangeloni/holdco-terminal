"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { Empty, Meter, PageHead, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { monthLabel, pct } from "@/lib/format"
import { useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"
import { live } from "@/lib/archive"

/**
 * Goals and key results.
 *
 * An objective belongs to a company and carries key results. The work that serves
 * it is the book's own work list, matched on the company, so a goal shows the
 * tasks actually open behind it rather than a second, parallel task system.
 */
export function GoalsDesk() {
  const book = useScopedBook()
  const updateObjective = usePortfolio((state) => state.updateObjective)
  const addObjective = usePortfolio((state) => state.addObjective)
  const deleteObjective = usePortfolio((state) => state.deleteObjective)
  const [title, setTitle] = useState("")
  const [companyId, setCompanyId] = useState(book.companies[0]?.id ?? "")
  const [quarter, setQuarter] = useState("Q4 2026")
  const [sheet, setSheet] = useState<{ record: Record<string, unknown> | null } | null>(null)

  const objectives = useMemo(
    () => [...live(book.objectives)].sort((a, b) => a.quarter.localeCompare(b.quarter) || a.title.localeCompare(b.title)),
    [book.objectives],
  )
  const average = objectives.length ? objectives.reduce((sum, row) => sum + row.progress, 0) / objectives.length : 0
  const onTrack = objectives.filter((row) => row.progress >= 0.5)

  const workBehind = (companyIdFor: string) =>
    book.work.filter((item) => item.companyId === companyIdFor && item.status !== "done")

  const submit = () => {
    if (!title.trim()) return
    addObjective({ companyId, quarter, title: title.trim(), ownerId: null, progress: 0, keyResults: [] })
    setTitle("")
  }

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="Goals"
        job="What each company is trying to do this quarter, and the work behind it."
        actions={<EditButton collection="objectives" size="sm" variant="outline" label="New goal" onClick={() => setSheet({ record: null })} />}
        lede="An objective carries its key results. The work that serves it is the terminal's own work list, so a goal shows the tasks actually open behind it."
        meta={
          <>
            <span>{objectives.length} objectives</span>
            <span>·</span>
            <span>{pct(average)} average progress</span>
            <span>·</span>
            <span>{onTrack.length} at or past halfway</span>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Objectives" value={String(objectives.length)} sub="across the portfolio" />
          <Stat label="Average progress" value={<span className="font-mono">{pct(average)}</span>} sub="every objective" />
          <Stat label="At halfway" value={String(onTrack.length)} sub="50% or better" />
          <Stat label="Behind" value={<span className={objectives.length - onTrack.length ? "font-mono text-amber" : "font-mono"}>{objectives.length - onTrack.length}</span>} sub="inside 50%" />
          <Stat label="Key results" value={String(objectives.reduce((sum, row) => sum + row.keyResults.length, 0))} sub="to close" />
          <Stat label="Open work behind them" value={String(objectives.reduce((sum, row) => sum + workBehind(row.companyId).length, 0))} sub="items not done" />
        </StatStrip>

        <Panel title="Add an objective" sub="A title, a company and a quarter.">
          <div className="flex flex-wrap items-center gap-2">
            <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What the company is trying to do" className="min-w-56 flex-1 text-xs" />
            <select value={companyId} onChange={(event) => setCompanyId(event.target.value)} className="h-8 border border-border bg-background px-2 font-mono text-xs" aria-label="Company">
              {book.companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
            <Input value={quarter} onChange={(event) => setQuarter(event.target.value)} className="h-8 w-28 font-mono text-xs" aria-label="Quarter" />
            <Button size="sm" onClick={submit}>
              Add
            </Button>
          </div>
        </Panel>

        <div className="grid gap-2 md:grid-cols-2">
          {objectives.map((objective) => {
            const tasks = workBehind(objective.companyId)
            return (
              <Panel
                key={objective.id}
                title={`${objective.quarter} · ${book.companies.find((company) => company.id === objective.companyId)?.name ?? "Company"}`}
                sub={`${book.people.find((person) => person.id === objective.ownerId)?.name ?? "Unassigned"} · ${pct(objective.progress)}`}
                action={
                  <span className="flex items-center gap-1">
                    <EditButton
                      collection="objectives"
                      companyId={objective.companyId}
                      label="Edit"
                      onClick={() => setSheet({ record: { ...objective } })}
                    />
                    <Button size="xs" variant="ghost" className="text-down" onClick={() => deleteObjective(objective.id)}>
                      Remove
                    </Button>
                  </span>
                }
              >
                <div className="text-sm">{objective.title}</div>
                <div className="mt-1.5">
                  <Meter value={objective.progress * 100} tone={objective.progress >= 0.5 ? "up" : objective.progress >= 0.25 ? "warn" : "down"} height={5} />
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase">Progress</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(objective.progress * 100)}
                    onChange={(event) => updateObjective(objective.id, { progress: Number(event.target.value) / 100 })}
                    aria-label={`Progress for ${objective.title}`}
                    className="h-1 flex-1 accent-amber"
                  />
                  <span className="w-9 text-right font-mono text-[10px] tabular-nums">{Math.round(objective.progress * 100)}%</span>
                </div>
                {objective.keyResults.length ? (
                  <ul className="mt-2 list-disc pl-4 text-xs text-muted-foreground">
                    {objective.keyResults.map((result) => (
                      <li key={result}>{result}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 font-mono text-[9.5px] text-muted-foreground">No key results recorded.</p>
                )}
                <div className="mt-2 border-t border-border pt-1.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[9px] tracking-wider text-amber uppercase">Work behind it</span>
                    <Tag tone={tasks.length ? "warn" : "up"}>{tasks.length} open</Tag>
                  </div>
                  {tasks.length === 0 ? (
                    <p className="text-[10.5px] text-muted-foreground">No open work on this company.</p>
                  ) : (
                    <ul className="grid gap-0.5">
                      {tasks.slice(0, 4).map((item) => (
                        <li key={item.id} className="flex items-baseline justify-between gap-2 text-[10.5px]">
                          <span className="min-w-0 truncate">{item.title}</span>
                          <Tag tone={item.status === "blocked" ? "down" : "neutral"}>{item.status}</Tag>
                        </li>
                      ))}
                      {tasks.length > 4 ? <li className="font-mono text-[9.5px] text-muted-foreground">and {tasks.length - 4} more</li> : null}
                    </ul>
                  )}
                </div>
              </Panel>
            )
          })}
        </div>
        {objectives.length === 0 ? <Empty>No objectives yet. Add the first one above.</Empty> : null}
        {sheet ? (
          <RecordSheet
            open
            onOpenChange={() => setSheet(null)}
            collection="objectives"
            record={sheet.record}
            companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
            singular="goal"
            description="An objective is a sentence and a quarter. Its key results are the lines underneath it; its progress is your own read of how far it has got."
            order={["title", "quarter", "ownerId", "progress", "keyResults"]}
          />
        ) : null}
      </div>
    </div>
  )
}
