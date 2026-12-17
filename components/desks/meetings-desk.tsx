"use client"

import { useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { Empty, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { monthLabel, todayISO } from "@/lib/format"
import { useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"
import type { DecisionStatus, MeetingKind } from "@/lib/types"
import { live } from "@/lib/archive"

const KIND_LABEL: Record<MeetingKind, string> = {
  board: "Board",
  operating: "Operating",
  "one-on-one": "One on one",
  capital: "Capital",
  customer: "Customer",
}

const DECISION_TONE: Record<DecisionStatus, "up" | "down" | "warn" | "neutral"> = {
  proposed: "warn",
  decided: "up",
  reversed: "down",
}

/**
 * Meetings and decisions.
 *
 * A decision lives on the record of the meeting that made it, with an owner and a
 * follow-through date, so the brief and the notifications can point at a decision
 * rather than a paragraph. The Wiki keeps the long form; this keeps the decision.
 */
export function MeetingsDesk() {
  const book = useScopedBook()
  const params = useSearchParams()
  const addMeeting = usePortfolio((state) => state.addMeeting)
  const updateDecision = usePortfolio((state) => state.updateDecision)
  const deleteMeeting = usePortfolio((state) => state.deleteMeeting)
  const [picked, setPicked] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState("")
  const [companyId, setCompanyId] = useState(book.companies[0]?.id ?? "")
  const [kind, setKind] = useState<MeetingKind>("operating")
  const [notes, setNotes] = useState("")
  const [sheet, setSheet] = useState<{ record: Record<string, unknown> | null } | null>(null)

  const meetings = useMemo(
    () => [...live(book.meetings)].sort((a, b) => b.at.localeCompare(a.at) || a.title.localeCompare(b.title)),
    [book.meetings],
  )
  const selected = meetings.find((row) => row.id === picked) ?? meetings[0] ?? null
  const decisions = meetings.flatMap((meeting) =>
    meeting.decisions.map((decision) => ({ meeting, decision })),
  )
  const open = decisions.filter((row) => row.decision.status === "proposed")
  const overdue = decisions.filter(
    (row) => row.decision.status === "decided" && row.decision.due && row.decision.due < todayISO(),
  )
  void params

  const submit = () => {
    if (!title.trim()) return
    const id = addMeeting({ companyId, kind, title: title.trim(), at: todayISO(), attendees: [], notes })
    setTitle("")
    setNotes("")
    setAdding(false)
    setPicked(id)
  }

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="Meetings & decisions"
        job="What was decided, who owns it, and when it gets reviewed."
        lede="A decision lives on the meeting that made it, so the brief can point at a decision rather than a paragraph."
        meta={
          <>
            <span>{meetings.length} meetings</span>
            <span>·</span>
            <span>{decisions.length} decisions</span>
            <span>·</span>
            <span>{open.length} proposed</span>
          </>
        }
        actions={
          <span className="flex items-center gap-1.5">
            <EditButton
              collection="meetings"
              label="Edit this meeting"
              size="sm"
              variant="outline"
              onClick={() => selected && setSheet({ record: { ...selected } })}
            />
            <Button size="sm" onClick={() => setAdding((value) => !value)}>
              {adding ? "Cancel" : "Log a meeting"}
            </Button>
          </span>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Meetings" value={String(meetings.length)} sub="on the record" />
          <Stat label="Decisions" value={String(decisions.length)} sub="across the meetings" />
          <Stat label="Proposed" value={<span className={open.length ? "font-mono text-amber" : "font-mono"}>{open.length}</span>} sub="waiting on a call" />
          <Stat label="Overdue" value={<span className={overdue.length ? "font-mono text-down" : "font-mono"}>{overdue.length}</span>} sub="past follow-through" />
          <Stat label="Decided" value={String(decisions.filter((row) => row.decision.status === "decided").length)} sub="with an owner" />
          <Stat label="Companies" value={String(new Set(meetings.map((row) => row.companyId)).size)} sub="represented" />
        </StatStrip>

        {adding ? (
          <Panel title="Log a meeting" sub="Notes can be filled in later; the record is the point.">
            <div className="grid gap-2">
              <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What was the meeting" className="font-mono text-xs" />
              <div className="flex flex-wrap gap-2">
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
                  value={kind}
                  onChange={(event) => setKind(event.target.value as MeetingKind)}
                  className="h-8 border border-border bg-background px-2 font-mono text-xs"
                  aria-label="Kind"
                >
                  {(Object.keys(KIND_LABEL) as MeetingKind[]).map((value) => (
                    <option key={value} value={value}>
                      {KIND_LABEL[value]}
                    </option>
                  ))}
                </select>
                <Button size="sm" onClick={submit}>
                  Save meeting
                </Button>
              </div>
              <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Notes" className="min-h-16 text-xs" />
            </div>
          </Panel>
        ) : null}

        <div className="grid gap-2 lg:grid-cols-[20rem_1fr]">
          <Panel title="Meetings" sub={`${meetings.length} on the record`} bodyClassName="p-0">
            {meetings.length === 0 ? <Empty>No meetings logged yet.</Empty> : null}
            <ul>
              {meetings.map((meeting) => (
                <li key={meeting.id}>
                  <button
                    type="button"
                    onClick={() => setPicked(meeting.id)}
                    aria-current={selected?.id === meeting.id}
                    className={`block w-full border-b border-border/70 px-2 py-1.5 text-left text-xs last:border-b-0 ${
                      selected?.id === meeting.id ? "bg-amber/10 text-amber" : "hover:bg-muted"
                    }`}
                  >
                    <span className="block truncate">{meeting.title}</span>
                    <span className="block truncate font-mono text-[9.5px] text-muted-foreground">
                      {meeting.at} · {KIND_LABEL[meeting.kind]} · {book.companies.find((row) => row.id === meeting.companyId)?.name}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel
            title={selected ? selected.title : "Meeting"}
            sub={
              selected
                ? `${selected.at} · ${KIND_LABEL[selected.kind]} · ${book.companies.find((row) => row.id === selected.companyId)?.name ?? "—"}`
                : undefined
            }
            action={
              selected ? (
                <span className="flex items-center gap-1">
                  <EditButton collection="meetings" companyId={selected.companyId} label="Edit" onClick={() => setSheet({ record: { ...selected } })} />
                  <Button size="xs" variant="ghost" className="text-down" onClick={() => deleteMeeting(selected.id)}>
                    Remove
                  </Button>
                </span>
              ) : undefined
            }
          >
            {!selected ? (
              <Empty>Pick a meeting, or log one.</Empty>
            ) : (
              <div className="grid gap-2">
                {selected.attendees.length ? (
                  <div className="flex flex-wrap gap-1">
                    {selected.attendees.map((person) => (
                      <Tag key={person} tone="neutral">
                        {person}
                      </Tag>
                    ))}
                  </div>
                ) : null}
                <p className="text-xs text-muted-foreground">{selected.notes || "No notes recorded."}</p>
                <div>
                  <div className="mb-1 font-mono text-[9.5px] tracking-[0.14em] text-amber uppercase">Decisions · {selected.decisions.length}</div>
                  {selected.decisions.length === 0 ? (
                    <Empty>No decision came out of this meeting.</Empty>
                  ) : (
                    <TermTable
                      rows={selected.decisions}
                      getKey={(row) => row.id}
                      empty="No decisions."
                      dense
                      columns={[
                        { key: "title", header: "Decision", render: (row) => row.title },
                        { key: "owner", header: "Owner", render: (row) => book.people.find((person) => person.id === row.ownerId)?.name ?? "Unassigned" },
                        { key: "due", header: "Follow-through", render: (row) => <span className="font-mono">{row.due ?? "—"}</span> },
                        { key: "st", header: "Status", render: (row) => <Tag tone={DECISION_TONE[row.status]}>{row.status}</Tag> },
                        {
                          key: "act",
                          header: "",
                          align: "right",
                          render: (row) =>
                            row.status === "proposed" ? (
                              <Button size="xs" variant="ghost" onClick={() => updateDecision(selected.id, row.id, { status: "decided" })}>
                                Decide
                              </Button>
                            ) : (
                              <Button size="xs" variant="ghost" onClick={() => updateDecision(selected.id, row.id, { status: "reversed" })}>
                                Reverse
                              </Button>
                            ),
                        },
                      ]}
                    />
                  )}
                </div>
                <p className="font-mono text-[9.5px] text-muted-foreground">
                  The long form of a decision still lives in the{" "}
                  <Link href="/wiki" className="underline hover:text-amber">
                    Wiki
                  </Link>
                  . This is the decision itself, its owner and its date.
                </p>
              </div>
            )}
          </Panel>
        </div>
        {sheet ? (
          <RecordSheet
            open
            onOpenChange={() => setSheet(null)}
            collection="meetings"
            record={sheet.record}
            companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
            singular="meeting"
            description="A meeting is the record of what was decided. Its decisions keep their own owner and follow-through date."
            order={["title", "kind", "at", "attendees", "notes"]}
          />
        ) : null}
      </div>
    </div>
  )
}
