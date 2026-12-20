"use client"

import Link from "next/link"
import { useState } from "react"
import { AskDialog } from "@/components/dialogs/editors"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { TermGauge } from "@/components/charts/frame"
import { Empty, MiniActions, Panel, Stat, StatStrip, TermTable } from "@/components/terminal/kit"
import { AllocationDesk } from "@/components/warroom/allocation"
import { OpsLink } from "@/components/warroom/kit"
import { CONFIDENCE_LABEL, RECOMMENDATION_LABEL, killAndParkLog, latestDecided, openAsks, stealsPriority } from "@/lib/capital"
import { allocationOptions } from "@/lib/alloc"
import { compactMoney, dayLabel, money, pct } from "@/lib/format"
import { usePortfolio } from "@/lib/store"
import { useScopedBook } from "@/lib/scope"
import type { CapitalAsk, Company, Idea, Recommendation } from "@/lib/types"

/**
 * The allocation cockpit.
 *
 * The desk that was already on `/capital`: every open request side by side, the
 * current allocation decision, and the log of declined and deferred requests. It is
 * kept here, under the pool HUD and simulator, because a request is the thing the
 * pool is actually deciding — a deployment decision arrives on this desk as a request
 * for a specific amount of capital, and the cockpit is where it is decided.
 *
 * The figures are the existing ones: dry powder from the capital settings, the asks
 * from the book, and the owner-earnings math from `lib/alloc`. Nothing here invents a
 * number; the console divides one real figure by another.
 */

function subjectName(ask: CapitalAsk, companies: Company[], ideas: Idea[]) {
  if (ask.companyId) return companies.find((company) => company.id === ask.companyId)?.name ?? "Former company"
  if (ask.ideaId) return ideas.find((idea) => idea.id === ask.ideaId)?.name ?? "Former idea"
  return "Unassigned"
}

function Subject({ ask, companies, ideas }: { ask: CapitalAsk; companies: Company[]; ideas: Idea[] }) {
  const name = subjectName(ask, companies, ideas)
  return (
    <>
      <div>
        {ask.companyId ? (
          <Link className="hover:text-amber" href={`/companies/${ask.companyId}`}>
            {name}
          </Link>
        ) : ask.ideaId ? (
          <Link className="hover:text-amber" href="/ideas">
            {name}
          </Link>
        ) : (
          name
        )}
      </div>
      <div className="text-muted-foreground">{ask.title}</div>
    </>
  )
}

function recClass(recommendation: Recommendation) {
  if (recommendation === "do") return "text-up"
  if (recommendation === "dont") return "text-down"
  return "text-amber"
}

function askAmount(ask: CapitalAsk) {
  if (ask.kind === "attention") return "Attention"
  return money(ask.cashAmount ?? 0)
}

export function AskCockpit() {
  const book = useScopedBook()
  const updateCapital = usePortfolio((state) => state.updateCapital)
  const deleteAsk = usePortfolio((state) => state.deleteAsk)
  const capital = book.capital
  const [cash, setCash] = useState(String(capital.deployableCash))
  const [priorityId, setPriorityId] = useState(capital.priorityCompanyId ?? "none")
  const [callNote, setCallNote] = useState(capital.callNote)
  const [callDate, setCallDate] = useState(capital.callDate)
  const [seen, setSeen] = useState(capital)
  const [askOpen, setAskOpen] = useState(false)
  const [editing, setEditing] = useState<CapitalAsk | null>(null)
  if (capital !== seen) {
    setSeen(capital)
    setCash(String(capital.deployableCash))
    setPriorityId(capital.priorityCompanyId ?? "none")
    setCallNote(capital.callNote)
    setCallDate(capital.callDate)
  }
  const priority = book.companies.find((company) => company.id === capital.priorityCompanyId)
  const openRows = openAsks(book.asks)
  const log = killAndParkLog(book.asks)
  const latest = latestDecided(book.asks)
  const saveCall = () => {
    const amount = Number(String(cash).replace(/,/g, ""))
    updateCapital({
      deployableCash: Number.isFinite(amount) ? Math.max(0, amount) : 0,
      priorityCompanyId: priorityId === "none" ? null : priorityId,
      callNote: callNote.trim(),
      callDate,
    })
  }

  return (
    <div className="grid gap-2">
      <Panel
        title="Open asks"
        sub={`${openRows.length} open · ${log.length} declined or deferred · decision dated ${capital.callDate || "—"}`}
        action={
          <Button
            size="sm"
            onClick={() => {
              setEditing(null)
              setAskOpen(true)
            }}
          >
            New ask
          </Button>
        }
      >
        <StatStrip>
          <Stat label="Dry powder" value={<span className="font-mono tabular-nums">{money(capital.deployableCash)}</span>} sub="available to deploy" />
          <Stat label="Open asks" value={String(openRows.length)} sub={`${openRows.filter((row) => row.kind === "cash").length} for cash`} />
          <Stat
            label="Recommended"
            value={String(openRows.filter((row) => row.recommendation === "do").length)}
            sub={`${openRows.filter((row) => row.recommendation === "dont").length} to decline`}
          />
          <Stat label="Competing with Top Priority" value={String(openRows.filter((row) => stealsPriority(row)).length)} sub="would displace #1" />
          <Stat label="Declined or Deferred" value={String(log.length)} sub="kept on the record" />
          <Stat label="#1 priority" value={priority?.name ?? "None"} sub="next dollar lands here" />
        </StatStrip>
      </Panel>

      <Panel title="Deployable Capital vs. Open Requests" sub="Deployable capital against the open requests that want cash. A gauge reads at a glance; the table below is the detail.">
        {(() => {
          const wanted = openRows.filter((row) => row.kind === "cash" && row.cashAmount).reduce((sum, row) => sum + (row.cashAmount ?? 0), 0)
          const funded = capital.deployableCash
          if (!wanted) return <Empty>No open ask has named a cash amount. The dry powder is uncommitted.</Empty>
          return (
            <div className="flex flex-wrap items-center gap-6">
              <TermGauge label="Dry powder against the cash asks" actual={funded} target={wanted} direction="up" format={(value) => compactMoney(value)} />
              <div className="grid gap-1 text-xs">
                <div className="flex items-baseline justify-between gap-6">
                  <span className="text-muted-foreground">Dry powder</span>
                  <span className="font-mono tabular-nums">{compactMoney(funded)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-6">
                  <span className="text-muted-foreground">Cash the open asks want</span>
                  <span className="font-mono tabular-nums">{compactMoney(wanted)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-6">
                  <span className="text-muted-foreground">Covered</span>
                  <span className={funded >= wanted ? "font-mono tabular-nums text-up" : "font-mono tabular-nums text-down"}>{pct(funded / wanted)}</span>
                </div>
                <p className="mt-1 max-w-sm font-mono text-[9px] text-muted-foreground">
                  Both figures are computed: dry powder is set on this desk, and the asks come from the open ask rows.
                </p>
              </div>
            </div>
          )
        })()}
      </Panel>

      <AllocationDesk
        book={book}
        currency={book.holdcos[0]?.currency ?? "USD"}
        holdcoWide
        options={allocationOptions(book)}
        title="Capital Requests"
        limit={6}
        sub="Every open request side by side, with the owner-earnings math and the underwriting summary."
      />

      <div className="flex flex-wrap items-center gap-2">
        <OpsLink href="/">Executive desk</OpsLink>
        <span className="font-mono text-[9.5px] text-muted-foreground">
          Decline, defer, and double down write to the same request record the tables below show.
        </span>
      </div>

      <Panel title="Current Allocation Decision" sub="Deployable capital, the #1 priority, and the decision the desk is working to.">
        <section className="grid gap-3 md:grid-cols-[180px_240px_1fr_auto] md:items-end">
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Dry powder</span>
            <Input value={cash} type="number" min={0} onChange={(event) => setCash(event.target.value)} className="h-8 font-mono text-xs" />
          </label>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">#1 priority</span>
            <Select value={priorityId} onValueChange={setPriorityId}>
              <SelectTrigger className="w-full font-mono text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {book.companies.map((company) => (
                  <SelectItem key={company.id} value={company.id}>
                    {company.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <p className="text-[11px] text-muted-foreground">Available to buy or fund things. Operating cash stays on the treasury desk.</p>
          <Button size="sm" variant="outline" onClick={saveCall}>
            Save decision
          </Button>
        </section>
      </Panel>

      <Panel title="Last Allocation Decision" sub="The decision note records the current allocation stance.">
        <div className="grid gap-2">
          <label className="grid max-w-xs gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Decision date</span>
            <Input value={callDate} type="date" onChange={(event) => setCallDate(event.target.value)} className="h-8 font-mono text-xs" />
          </label>
          <Textarea value={callNote} onChange={(event) => setCallNote(event.target.value)} className="min-h-16 text-xs" />
          {latest ? (
            <div className="border-t border-border pt-2 text-xs">
              <div className={`font-mono text-[10px] tracking-wider uppercase ${recClass(latest.recommendation)}`}>
                {latest.decidedAt ? dayLabel(latest.decidedAt) : "Decided"} · {RECOMMENDATION_LABEL[latest.recommendation]}
              </div>
              <div className="mt-1">
                {subjectName(latest, book.companies, book.ideas)} · {latest.title}
              </div>
              <div className="text-muted-foreground">{latest.why}</div>
            </div>
          ) : (
            <Empty>No decided ask yet.</Empty>
          )}
        </div>
      </Panel>

      <Panel title={`Open asks · ${openRows.length}`} sub="Every open request, with the recommendation, the rationale, and the cheaper alternative." bodyClassName="p-0">
        <TermTable
          rows={openRows}
          empty="No open asks."
          getKey={(row) => row.id}
          dense
          columns={[
            { key: "for", header: "For", render: (row) => <Subject ask={row} companies={book.companies} ideas={book.ideas} /> },
            { key: "ask", header: "Ask", align: "right", render: (row) => <span className="font-mono tabular-nums">{askAmount(row)}</span> },
            {
              key: "call",
              header: "Call",
              render: (row) => (
                <div>
                  <div className={recClass(row.recommendation)}>{RECOMMENDATION_LABEL[row.recommendation]}</div>
                  {row.recommendation === "soft_yes" && row.conditions ? <div className="text-muted-foreground">{row.conditions}</div> : null}
                </div>
              ),
            },
            { key: "why", header: "Why", render: (row) => row.why },
            { key: "instead", header: "Instead", render: (row) => row.alternatives },
            { key: "confidence", header: "Confidence", align: "right", render: (row) => <span className="font-mono text-[10px] uppercase">{CONFIDENCE_LABEL[row.confidence]}</span> },
            {
              key: "focus",
              header: "Focus",
              render: (row) =>
                stealsPriority(row) ? (
                  <div>
                    <div className="font-mono text-[10px] text-down">DISPLACES #1</div>
                    {row.focusNote ? <div className="text-muted-foreground">{row.focusNote}</div> : null}
                  </div>
                ) : (
                  <span className="text-muted-foreground">—</span>
                ),
            },
            {
              key: "act",
              header: "",
              align: "right",
              render: (row) => (
                <MiniActions
                  onEdit={() => {
                    setEditing(row)
                    setAskOpen(true)
                  }}
                  onDelete={() => deleteAsk(row.id)}
                />
              ),
            },
          ]}
        />
      </Panel>

      <Panel title="Declined & Deferred Requests" sub="Declined and deferred requests stay here so the same case is not re-opened without new information." bodyClassName="p-0">
        <TermTable
          rows={log}
          empty="No declined or deferred requests yet."
          getKey={(row) => row.id}
          dense
          columns={[
            { key: "date", header: "Date", render: (row) => <span className="font-mono">{row.decidedAt ? dayLabel(row.decidedAt) : "—"}</span> },
            { key: "for", header: "For", render: (row) => <Subject ask={row} companies={book.companies} ideas={book.ideas} /> },
            {
              key: "call",
              header: "Call",
              render: (row) => <span className={recClass(row.recommendation)}>{row.status === "parked" ? "Park it" : "Don't"}</span>,
            },
            { key: "why", header: "Why", render: (row) => row.why },
            { key: "instead", header: "Instead", render: (row) => row.alternatives },
            {
              key: "act",
              header: "",
              align: "right",
              render: (row) => (
                <MiniActions
                  onEdit={() => {
                    setEditing(row)
                    setAskOpen(true)
                  }}
                />
              ),
            },
          ]}
        />
      </Panel>

      <AskDialog open={askOpen} onOpenChange={setAskOpen} initial={editing} />
    </div>
  )
}
