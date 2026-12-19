"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { Empty, PageHead, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { monthLabel } from "@/lib/format"
import { useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"
import type { CandidateStage } from "@/lib/types"
import { live } from "@/lib/archive"

const STAGES: CandidateStage[] = ["sourced", "screen", "interview", "offer", "hired", "passed"]

const STAGE_TONE: Record<CandidateStage, "neutral" | "info" | "warn" | "up" | "down"> = {
  sourced: "neutral",
  screen: "info",
  interview: "warn",
  offer: "warn",
  hired: "up",
  passed: "down",
}

/**
 * Hiring.
 *
 * The book's open roles are the demand side; candidates are the pipeline against
 * each one. A role shows how much work is waiting on it, so the hire is weighed
 * against the queue it is meant to clear rather than against a headcount target.
 */
export function HiringDesk() {
  const book = useScopedBook()
  const updateCandidate = usePortfolio((state) => state.updateCandidate)
  const addCandidate = usePortfolio((state) => state.addCandidate)
  const [stage, setStage] = useState<CandidateStage | "all">("all")
  const [name, setName] = useState("")
  const [roleId, setRoleId] = useState(book.roles[0]?.id ?? "")
  const [sheet, setSheet] = useState<{ collection: "candidates" | "roles"; record: Record<string, unknown> | null } | null>(null)

  const candidates = useMemo(
    () => [...live(book.candidates)].filter((row) => stage === "all" || row.stage === stage).sort((a, b) => b.updated.localeCompare(a.updated)),
    [book.candidates, stage],
  )
  const openRoles = live(book.roles).filter((role) => role.status !== "filled")
  const inFlight = live(book.candidates).filter((row) => row.stage !== "passed" && row.stage !== "hired")

  const submit = () => {
    if (!name.trim() || !roleId) return
    addCandidate({ roleId, name: name.trim(), stage: "sourced", source: "Manual", updated: new Date().toISOString().slice(0, 10), note: "" })
    setName("")
  }

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="Hiring"
        job="Open roles, the candidates against them, and the queue each hire would clear."
        actions={
          <span className="flex items-center gap-1.5">
            <EditButton collection="roles" label="Open a role" size="sm" variant="outline" onClick={() => setSheet({ collection: "roles", record: null })} />
            <EditButton collection="candidates" label="Add a candidate" size="sm" variant="outline" onClick={() => setSheet({ collection: "candidates", record: null })} />
          </span>
        }
        lede="A role only matters against the work waiting on it, so every role is shown with the count of open items on its company."
        meta={
          <>
            <span>{openRoles.length} open roles</span>
            <span>·</span>
            <span>{inFlight.length} in flight</span>
            <span>·</span>
            <span>{book.candidates.filter((row) => row.stage === "offer").length} at offer</span>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Open roles" value={String(openRoles.length)} sub="not yet filled" />
          <Stat label="Candidates" value={String(book.candidates.length)} sub="on the pipeline" />
          <Stat label="In flight" value={String(inFlight.length)} sub="sourced to offer" />
          <Stat label="At offer" value={<span className={book.candidates.some((row) => row.stage === "offer") ? "font-mono text-amber" : "font-mono"}>{book.candidates.filter((row) => row.stage === "offer").length}</span>} sub="decision pending" />
          <Stat label="Hired" value={String(book.candidates.filter((row) => row.stage === "hired").length)} sub="closed" />
          <Stat label="Work waiting" value={String(book.work.filter((item) => item.status !== "done").length)} sub="across the portfolio" />
        </StatStrip>

        <Panel title="Add a candidate" sub="They start as sourced.">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Candidate name"
              className="h-8 min-w-48 flex-1 border border-border bg-background px-2 font-mono text-xs"
              aria-label="Candidate name"
            />
            <select value={roleId} onChange={(event) => setRoleId(event.target.value)} className="h-8 border border-border bg-background px-2 font-mono text-xs" aria-label="Role">
              {book.roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.title} · {book.companies.find((company) => company.id === role.companyId)?.name}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={submit}>
              Add
            </Button>
          </div>
        </Panel>

        <Panel title="Open roles next to the queue" sub="The open items on the role's company is what the hire would clear." bodyClassName="p-0">
          {openRoles.length === 0 ? <Empty>No open roles.</Empty> : null}
          <ul>
            {openRoles.map((role) => {
              const waiting = book.work.filter((item) => item.companyId === role.companyId && item.status !== "done").length
              const pipeline = book.candidates.filter((row) => row.roleId === role.id && row.stage !== "passed")
              return (
                <li key={role.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-2 py-1.5 text-xs last:border-b-0">
                  <span className="min-w-0">
                    <span className="block truncate">{role.title}</span>
                    <span className="block truncate font-mono text-[9.5px] text-muted-foreground">
                      {book.companies.find((company) => company.id === role.companyId)?.name} · {waiting} open items
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Tag tone={role.status === "offer" ? "warn" : role.status === "interviewing" ? "info" : "neutral"}>{role.status}</Tag>
                    <span className="font-mono text-[9.5px] text-muted-foreground">{pipeline.length} candidate{pipeline.length === 1 ? "" : "s"}</span>
                    <EditButton
                      collection="roles"
                      companyId={role.companyId}
                      label="Edit"
                      onClick={() => setSheet({ collection: "roles", record: { ...role } })}
                    />
                  </span>
                </li>
              )
            })}
          </ul>
        </Panel>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setStage("all")}
            aria-pressed={stage === "all"}
            className={`border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase ${stage === "all" ? "bg-amber text-primary-foreground" : "text-muted-foreground"}`}
          >
            All
          </button>
          {STAGES.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setStage(value)}
              aria-pressed={stage === value}
              className={`border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase ${stage === value ? "bg-amber text-primary-foreground" : "text-muted-foreground"}`}
            >
              {value}
              <span className="ml-1 opacity-70">{book.candidates.filter((row) => row.stage === value).length}</span>
            </button>
          ))}
        </div>

        <Panel title={`Candidates · ${candidates.length}`} sub="Newest first. Move a candidate with the stage buttons." bodyClassName="p-0">
          {candidates.length === 0 ? (
            <Empty>No candidates in this stage.</Empty>
          ) : (
            <ul>
              {candidates.map((candidate) => {
                const role = book.roles.find((row) => row.id === candidate.roleId)
                return (
                  <li key={candidate.id} className="border-b border-border/60 px-2 py-1.5 last:border-b-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Tag tone={STAGE_TONE[candidate.stage]}>{candidate.stage}</Tag>
                          <span className="truncate text-xs">{candidate.name}</span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[9.5px] text-muted-foreground">
                          {role ? `${role.title} · ${book.companies.find((company) => company.id === role.companyId)?.name}` : "No role"} · {candidate.source} · updated {candidate.updated}
                        </div>
                        {candidate.note ? <p className="mt-0.5 text-[10.5px] text-muted-foreground">{candidate.note}</p> : null}
                      </div>
                      <span className="flex shrink-0 items-center gap-1">
                      <EditButton
                        collection="candidates"
                        label="Edit"
                        onClick={() => setSheet({ collection: "candidates", record: { ...candidate } })}
                      />
                      <label className="shrink-0">
                        <span className="sr-only">Stage for {candidate.name}</span>
                        <select
                          value={candidate.stage}
                          onChange={(event) => updateCandidate(candidate.id, { stage: event.target.value as CandidateStage, updated: new Date().toISOString().slice(0, 10) })}
                          className="h-6 border border-border bg-background px-1 font-mono text-[10px]"
                        >
                          {STAGES.map((value) => (
                            <option key={value} value={value}>
                              {value}
                            </option>
                          ))}
                        </select>
                      </label>
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>

        {sheet?.collection === "candidates" ? (
          <RecordSheet
            open
            onOpenChange={() => setSheet(null)}
            collection="candidates"
            record={sheet.record}
            singular="candidate"
            description="A candidate against one open role. Passing on someone keeps the record rather than deleting it."
            options={{ roleId: book.roles.map((role) => ({ value: role.id, label: `${role.title} · ${book.companies.find((company) => company.id === role.companyId)?.name ?? ""}` })) }}
            order={["name", "roleId", "stage", "source", "note"]}
          />
        ) : null}
        {sheet?.collection === "roles" ? (
          <RecordSheet
            open
            onOpenChange={() => setSheet(null)}
            collection="roles"
            record={sheet.record}
            companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
            singular="role"
            order={["title", "status"]}
          />
        ) : null}
      </div>
    </div>
  )
}
