"use client"

import Link from "next/link"
import { Fragment, useState } from "react"
import { TermDonut, TermHBar, TermLine, TermSmallMultiples, usePalette } from "@/components/charts/charts"
import { TermBullet } from "@/components/charts/frame"
import { deltaOf, formatValue } from "@/lib/chart-model"
import { EventDialog, KpiDialog, RiskDialog } from "@/components/dialogs/editors"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { NavSummary } from "@/components/investments/nav-summary"
import { Button } from "@/components/ui/button"
import { Empty, FilterChip, Meter, Num, PageHead, Panel, SpanToggle, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { Lattice } from "@/components/desks/shared"
import { deriveAlerts, kpiMiss } from "@/lib/alerts"
import { money, monthLabel, pct, todayISO } from "@/lib/format"
import { projectRows } from "@/lib/grain"
import { consolidatedStatement, derivePnl, runway, statementAt, windowPeriods } from "@/lib/metrics"
import { useScopedBook } from "@/lib/scope"
import type { ConsolidationMode, Span } from "@/lib/types"
import { holdcoCompanies, seriesFor, snapshotFor } from "@/lib/view"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { live } from "@/lib/archive"

export function CorporateDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const [eventOpen, setEventOpen] = useState(false)
  const [riskOpen, setRiskOpen] = useState(false)
  const [sheet, setSheet] = useState<{ collection: "events" | "risks"; record: Record<string, unknown> } | null>(null)
  const companies = book.companies.filter((company) => !companyId || company.id === companyId)
  const ids = new Set(companies.map((company) => company.id))
  const events = live(book.events).filter((event) => ids.has(event.companyId)).sort((a, b) => a.due.localeCompare(b.due))
  const risks = live(book.risks).filter((risk) => ids.has(risk.companyId))
  const caps = book.capTable.filter((row) => ids.has(row.companyId))
  const officers = companies.flatMap((company) => company.officers.map((officer) => ({ company, officer })))
  const openRisks = risks.filter((risk) => risk.status !== "closed")
  const overdueEvents = events.filter((event) => event.status === "overdue")

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Record"
          title="Corporate"
          job="See the filings, the cap table, and the risks."
          lede="Officers, cap table, filings, and the risk matrix."
          actions={
            <>
              <Button size="sm" variant="outline" onClick={() => setEventOpen(true)}>
                Add date
              </Button>
              <Button size="sm" onClick={() => setRiskOpen(true)}>
                Add risk
              </Button>
            </>
          }
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setEventOpen(true)}>
              Add date
            </Button>
            <Button size="sm" onClick={() => setRiskOpen(true)}>
              Add risk
            </Button>
          </div>
        ) : null}
        {embedded ? null : (
          <StatStrip>
            <Stat label="Officers" value={String(officers.length)} sub={`${companies.length} companies`} />
            <Stat label="Cap rows" value={String(caps.length)} sub="holders on the table" />
            <Stat label="Dates" value={String(events.length)} sub={`${overdueEvents.length} overdue`} />
            <Stat label="Open risks" value={String(openRisks.length)} sub={`${risks.length} on the register`} />
            <Stat label="Severe" value={String(openRisks.filter((risk) => risk.severity >= 4).length)} sub="severity 4 or 5" />
            <Stat label="Mitigating" value={String(risks.filter((risk) => risk.status === "mitigating").length)} sub="with a plan" />
          </StatStrip>
        )}
        <div className="grid gap-2 xl:grid-cols-[1fr_1.4fr]">
          <Panel title="Officers" sub="Who signs for each company." bodyClassName="p-0">
            {officers.length === 0 ? <Empty>No officers listed.</Empty> : null}
            {officers.map(({ company, officer }) => (
              <div key={`${company.id}-${officer.name}`} className="flex justify-between gap-2 border-b border-border/70 px-2 py-1 text-xs last:border-b-0">
                <span>{officer.name} · {officer.title}</span>
                <span className="text-muted-foreground">{company.name}</span>
              </div>
            ))}
          </Panel>
          <Panel title="Cap table" sub="Shares and the percentage each holder carries." bodyClassName="p-0">
            <div className="border-b border-border/70 p-2">
              <TermDonut
                slices={Object.entries(
                  caps.reduce<Record<string, number>>((acc, row) => {
                    acc[row.holder] = (acc[row.holder] ?? 0) + row.shares
                    return acc
                  }, {}),
                )
                  .map(([holder, shares]) => ({ label: holder, value: shares }))
                  .sort((left, right) => right.value - left.value)}
                totalLabel="Shares"
                kind="number"
                height={140}
                emptyLabel="No cap table entries."
              />
            </div>
            <TermTable
              rows={caps}
              empty="No cap table entries."
              getKey={(row) => row.id}
              dense
              maxHeight={280}
              columns={[
                { key: "co", header: "Company", render: (row) => book.companies.find((company) => company.id === row.companyId)?.name ?? "—" },
                { key: "holder", header: "Holder", render: (row) => row.holder },
                { key: "class", header: "Class", render: (row) => <span className="text-muted-foreground">{row.shareClass}</span> },
                { key: "shares", header: "Shares", align: "right", render: (row) => row.shares.toLocaleString() },
                { key: "pct", header: "%", align: "right", render: (row) => `${row.percent}%` },
              ]}
            />
          </Panel>
        </div>
        <Panel title="Calendar" sub="Newest due date first; overdue items keep their original date." bodyClassName="p-0">
          <TermTable
            rows={events}
            empty="No corporate dates."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "due", header: "Due", render: (row) => <span className="font-mono">{row.due}</span> },
              { key: "kind", header: "Kind", render: (row) => <Tag tone="neutral">{row.kind}</Tag> },
              { key: "title", header: "Item", render: (row) => row.title },
              { key: "co", header: "Company", render: (row) => book.companies.find((company) => company.id === row.companyId)?.name ?? "—" },
              {
                key: "st",
                header: "Status",
                render: (row) => <Tag tone={row.status === "overdue" ? "down" : row.status === "done" ? "up" : "info"}>{row.status}</Tag>,
              },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                render: (row) => (
                  <EditButton collection="events" companyId={row.companyId} label="Edit" onClick={() => setSheet({ collection: "events", record: { ...row } })} />
                ),
              },
            ]}
          />
        </Panel>
        <Panel title="Risk matrix" sub="Likelihood runs up the side, severity across. A cell names every open risk that lands in it.">
          <div className="overflow-x-auto">
            <div className="grid min-w-[36rem] grid-cols-6 gap-px bg-border text-[10px]">
              <div className="bg-card p-1 text-muted-foreground"> </div>
              {[1, 2, 3, 4, 5].map((severity) => (
                <div key={severity} className="bg-card p-1 text-center text-amber">
                  SEV {severity}
                </div>
              ))}
              {[5, 4, 3, 2, 1].map((likelihood) => (
                <Fragment key={likelihood}>
                  <div className="bg-card p-1 text-amber">L {likelihood}</div>
                  {[1, 2, 3, 4, 5].map((severity) => {
                    const cell = risks.filter((risk) => risk.likelihood === likelihood && risk.severity === severity && risk.status !== "closed")
                    const heat = (likelihood * severity) / 25
                    return (
                      <div
                        key={`${likelihood}-${severity}`}
                        className="min-h-14 bg-card p-1"
                        style={{ background: cell.length ? `color-mix(in srgb, var(--down) ${8 + heat * 34}%, var(--card))` : undefined }}
                      >
                        {cell.map((risk) => (
                          <button
                            key={risk.id}
                            type="button"
                            onClick={() => setSheet({ collection: "risks", record: { ...risk } })}
                            className="mb-1 block w-full text-left text-[10px] leading-tight hover:text-amber"
                          >
                            {risk.title}
                          </button>
                        ))}
                      </div>
                    )
                  })}
                </Fragment>
              ))}
            </div>
          </div>
        </Panel>
      </div>
      {eventOpen ? <EventDialog open companyId={companyId} onOpenChange={setEventOpen} /> : null}
      {riskOpen ? <RiskDialog open companyId={companyId} onOpenChange={setRiskOpen} /> : null}
      {sheet ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection={sheet.collection}
          record={sheet.record}
          companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
          singular={sheet.collection === "risks" ? "risk" : "corporate date"}
        />
      ) : null}
    </div>
  )
}

export function ScorecardDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const [open, setOpen] = useState(false)
  const kpis = live(book.kpis).filter((kpi) => !companyId || kpi.companyId === companyId)
  const objectives = live(book.objectives).filter((objective) => !companyId || objective.companyId === companyId)
  const missed = kpis.filter((kpi) => kpiMiss(kpi.direction, kpi.actual, kpi.target))
  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Record"
          title="Scorecard"
          job="See which inputs the team controls and which outputs follow."
          lede="Red means the KPI is off the side that matters."
          actions={
            <Button size="sm" onClick={() => setOpen(true)}>
              Add KPI
            </Button>
          }
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? (
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setOpen(true)}>
              Add KPI
            </Button>
          </div>
        ) : null}
        {embedded ? null : (
          <StatStrip>
            <Stat label="KPIs" value={String(kpis.length)} sub={`${kpis.filter((kpi) => (kpi.kind ?? "output") === "input").length} inputs`} />
            <Stat label="Off target" value={String(missed.length)} sub="on the wrong side" />
            <Stat label="On target" value={String(kpis.length - missed.length)} sub="at or better than plan" />
            <Stat label="Objectives" value={String(objectives.length)} sub="for the quarter" />
            <Stat
              label="Progress"
              value={<span className="font-mono tabular-nums">{pct(objectives.length ? objectives.reduce((sum, objective) => sum + objective.progress, 0) / objectives.length : 0)}</span>}
              sub="average across objectives"
            />
            <Stat label="Key results" value={String(objectives.reduce((sum, objective) => sum + objective.keyResults.length, 0))} sub="to close" />
          </StatStrip>
        )}
        <Panel
          title="KPIs against target"
          sub="Each bar is the reading, the marker is the target, and the colour says whether the reading is on the good side. A bar never runs off its own scale."
        >
          {kpis.length === 0 ? (
            <Empty>No KPIs yet. Add the first one to give the close something to judge.</Empty>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {kpis.map((kpi) => (
                <TermBullet
                  key={kpi.id}
                  label={`${kpi.name} · ${book.companies.find((company) => company.id === kpi.companyId)?.name ?? ""}`}
                  actual={kpi.actual}
                  target={kpi.target}
                  unit={` ${kpi.unit}`}
                  direction={kpi.direction}
                  format={(value) => `${value}${kpi.unit}`}
                />
              ))}
            </div>
          )}
        </Panel>

        <Panel title="KPIs" sub="Better up means a higher number is good; better down means the reverse." bodyClassName="p-0">
          <TermTable
            rows={kpis}
            empty="No KPIs yet."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "co", header: "Company", render: (row) => book.companies.find((company) => company.id === row.companyId)?.name ?? "—" },
              { key: "name", header: "KPI", render: (row) => row.name },
              { key: "kind", header: "Kind", render: (row) => <Tag tone={(row.kind ?? "output") === "input" ? "info" : "neutral"}>{(row.kind ?? "output") === "input" ? "Input" : "Output"}</Tag> },
              {
                key: "actual",
                header: "Actual",
                align: "right",
                render: (row) => (
                  <span className={kpiMiss(row.direction, row.actual, row.target) ? "font-mono text-down" : "font-mono text-up"}>
                    {row.actual} {row.unit}
                  </span>
                ),
              },
              { key: "target", header: "Target", align: "right", render: (row) => <span className="font-mono text-muted-foreground">{row.target} {row.unit}</span> },
              { key: "dir", header: "Better", align: "right", render: (row) => <span className="text-muted-foreground">{row.direction === "up" ? "Higher" : "Lower"}</span> },
              {
                key: "gap",
                header: "Gap",
                align: "right",
                render: (row) => (
                  <span className={kpiMiss(row.direction, row.actual, row.target) ? "text-down" : "text-up"}>
                    {row.actual === row.target ? "on plan" : `${row.direction === "up" ? (row.actual >= row.target ? "+" : "") : row.actual <= row.target ? "" : "+"}${(row.actual - row.target).toFixed(1)} ${row.unit}`}
                  </span>
                ),
              },
            ]}
          />
        </Panel>
        <div className="grid gap-2 md:grid-cols-2">
          {objectives.map((objective) => (
            <Panel key={objective.id} title={`${objective.quarter} · ${book.companies.find((company) => company.id === objective.companyId)?.name ?? ""}`}>
              <div className="text-sm">{objective.title}</div>
              <div className="mt-1 font-mono text-[10px] text-muted-foreground">
                {book.people.find((person) => person.id === objective.ownerId)?.name ?? "Unassigned"} · {pct(objective.progress)}
              </div>
              <div className="mt-2">
                <Meter value={objective.progress * 100} tone={objective.progress >= 0.5 ? "up" : objective.progress >= 0.25 ? "warn" : "down"} height={5} />
              </div>
              <ul className="mt-2 list-disc pl-4 text-xs text-muted-foreground">
                {objective.keyResults.map((result) => <li key={result}>{result}</li>)}
              </ul>
            </Panel>
          ))}
        </div>
      </div>
      {open ? <KpiDialog open companyId={companyId} onOpenChange={setOpen} /> : null}
    </div>
  )
}

export function AlertsDesk() {
  const book = useScopedBook()
  const alerts = deriveAlerts(book, todayISO())
  const [severity, setSeverity] = useState<"all" | "high" | "watch">("all")
  const groups = [...new Set(alerts.map((alert) => alert.companyId))]
  const shown = alerts.filter((alert) => severity === "all" || alert.severity === severity)
  const high = alerts.filter((alert) => alert.severity === "high")
  return (
    <div>
      <PageHead
        kicker={`As of ${monthLabel(book.asOf)}`}
        title="Alerts"
        job="See what crossed a line this close."
        lede="Derived from the close: runway, margin, revenue, receivables, filings, KPIs, covenants, and loss limits."
        meta={
          <>
            <span>{alerts.length} firing</span>
            <span>·</span>
            <span>{high.length} high</span>
            <span>·</span>
            <span>{groups.length} companies</span>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Firing" value={String(alerts.length)} sub="on this close" />
          <Stat label="High" value={<span className={high.length ? "font-mono text-down" : "font-mono"}>{high.length}</span>} sub="act now" />
          <Stat label="Watch" value={String(alerts.length - high.length)} sub="keep an eye" />
          <Stat label="Companies" value={String(groups.length)} sub="with at least one" />
          <Stat label="Quiet" value={String(book.companies.length - groups.length)} sub="nothing firing" />
          <Stat label="As of" value={monthLabel(book.asOf)} sub="close month" />
        </StatStrip>
        <div className="flex flex-wrap items-center gap-1">
          <FilterChip on={severity === "all"} onClick={() => setSeverity("all")} label="Everything" />
          <FilterChip on={severity === "high"} onClick={() => setSeverity("high")} label="High" />
          <FilterChip on={severity === "watch"} onClick={() => setSeverity("watch")} label="Watch" />
        </div>
        {alerts.length === 0 ? (
          <Panel title="Clear">
            <Empty>Nothing is firing on this close.</Empty>
          </Panel>
        ) : null}
        {shown.length === 0 && alerts.length > 0 ? (
          <Panel title="Nothing in this filter">
            <Empty>No alerts at this severity.</Empty>
          </Panel>
        ) : null}
        {groups.map((companyId) => {
          const rows = shown.filter((alert) => alert.companyId === companyId)
          if (!rows.length) return null
          return (
            <Panel
              key={companyId}
              title={book.companies.find((company) => company.id === companyId)?.name ?? "Company"}
              sub={`${rows.length} firing · ${rows.filter((alert) => alert.severity === "high").length} high`}
              className={rows.some((alert) => alert.severity === "high") ? "border-down/40" : ""}
              bodyClassName="p-0"
            >
              {rows.map((alert) => (
                <Link key={alert.id} href={alert.href} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 border-b border-border/70 px-2 py-2 text-xs last:border-b-0 hover:bg-muted">
                  <Tag tone={alert.severity === "high" ? "down" : "warn"}>{alert.severity === "high" ? "high" : "watch"}</Tag>
                  <span className="min-w-0">
                    <span className="block">{alert.title}</span>
                    <span className="block text-muted-foreground">{alert.detail}</span>
                  </span>
                </Link>
              ))}
            </Panel>
          )
        })}
      </div>
    </div>
  )
}

export function ReportsDesk() {
  const book = useScopedBook()
  const [holdcoId, setHoldcoId] = useState(book.holdcos[0]?.id ?? "")
  const [month, setMonth] = useState(book.asOf)
  const holdco = book.holdcos.find((item) => item.id === holdcoId) ?? book.holdcos[0]
  const companies = holdco ? holdcoCompanies(book, holdco.id) : []
  const view = { ...book, asOf: month }
  const snap = snapshotFor(view, companies, "full")
  const statement = consolidatedStatement(book.statements, companies, month, "full")
  const pnl = statement ? derivePnl(statement) : null
  const budget = statement ? derivePnl({
    revenue: statement.budgetRevenue,
    cogs: statement.budgetCogs,
    payroll: statement.budgetPayroll,
    marketing: statement.budgetMarketing,
    ga: statement.budgetGa,
    otherOpex: statement.budgetOtherOpex,
    interest: statement.budgetInterest,
    tax: statement.budgetTax,
  }) : null
  const alerts = deriveAlerts(view, todayISO()).filter((alert) => companies.some((company) => company.id === alert.companyId))
  const decisions = book.pages.filter((page) => page.kind === "decision" && companies.some((company) => company.id === page.companyId))
  const doing = book.work.filter((item) => item.status === "doing" && companies.some((company) => company.id === item.companyId))
  const periods = [...new Set(book.statements.map((row) => row.period))].sort().reverse()
  return (
    <div>
      <PageHead
        kicker="Record"
        title="Board pack"
        job="Read the month, including the written memo."
        lede="One holdco, one month. Print this page for the pack."
        actions={
          <>
            <Select value={holdco?.id ?? "none"} onValueChange={setHoldcoId}>
              <SelectTrigger className="font-mono" aria-label="Holding company">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {book.holdcos.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={month} onValueChange={setMonth}>
              <SelectTrigger className="font-mono" aria-label="Pack month">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {periods.map((period) => (
                  <SelectItem key={period} value={period}>
                    {monthLabel(period)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button size="sm" className="no-print" onClick={() => window.print()}>
              Print
            </Button>
          </>
        }
      />
      <div className="print-pack grid gap-2 p-2 lg:p-3">
        {!holdco ? <Empty>Open a holding company before building a pack.</Empty> : null}
        {holdco ? (
          <>
            <div>
              <div className="text-[10px] tracking-[0.18em] text-amber uppercase">{holdco.legalName}</div>
              <h2 className="text-xl">{monthLabel(month)} operating pack</h2>
              <p className="text-xs text-muted-foreground">
                Uneliminated full consolidation of {companies.length} companies. {holdco.description}
              </p>
            </div>
            <Lattice snap={snap} />
            {/* The portfolio roll-up is holdco-only, and `/reports` is a holdco page, so a
                member never reaches this. The panel reads the walled endpoint anyway. */}
            <NavSummary compact />
            <Panel title="Close memo">
              {(() => {
                const memo = book.memos.find((item) => item.period === month)
                if (!memo) return <Empty>No memo for this month. Write one on the customer math desk.</Empty>
                return (
                  <div className="grid gap-2 text-xs">
                    <p>
                      <span className="text-amber">Changed. </span>
                      {memo.changed}
                    </p>
                    <p>
                      <span className="text-amber">Doing. </span>
                      {memo.doing}
                    </p>
                    <p>
                      <span className="text-amber">Not doing. </span>
                      {memo.notDoing}
                    </p>
                    <p className="text-muted-foreground">{memo.signedBy ? `Signed by ${memo.signedBy}` : "Unsigned"}</p>
                  </div>
                )
              })()}
            </Panel>
            <Panel title="P&L versus budget" bodyClassName="p-0">
              {pnl && budget ? (
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
                      {["Line", "Actual", "Budget", "Variance"].map((header, index) => (
                        <th key={header} className={`border-b border-border px-2 py-1 font-medium ${index ? "text-right" : "text-left"}`}>
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {([
                      ["Revenue", pnl.revenue, budget.revenue],
                      ["Gross profit", pnl.grossProfit, budget.grossProfit],
                      ["Operating income", pnl.operatingIncome, budget.operatingIncome],
                      ["Net income", pnl.netIncome, budget.netIncome],
                    ] as [string, number, number][]).map(([label, actual, plan], index) => (
                      <tr key={label} className={`border-b border-border/70 ${index % 2 === 1 ? "bg-foreground/[0.015]" : ""}`}>
                        <td className="px-2 py-1">{label}</td>
                        <td className="px-2 py-1 text-right">
                          <Num value={actual} signed />
                        </td>
                        <td className="px-2 py-1 text-right text-muted-foreground">
                          <Num value={plan} />
                        </td>
                        <td className={`px-2 py-1 text-right font-mono tabular-nums ${actual - plan >= 0 ? "text-up" : "text-down"}`}>{money(actual - plan)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Empty>No consolidated month for {month}.</Empty>
              )}
            </Panel>
            <Panel title="Cash and runway" bodyClassName="p-0">
              <TermTable
                rows={companies}
                empty="No companies."
                getKey={(row) => row.id}
                dense
                columns={[
                  { key: "name", header: "Company", render: (row) => row.name },
                  { key: "cash", header: "Cash", align: "right", render: (row) => <Num value={statementAt(book.statements, row.id, month)?.cash ?? 0} /> },
                  {
                    key: "run",
                    header: "Runway",
                    align: "right",
                    render: (row) => {
                      const months = runway(book.statements, row.id, month)
                      return months === null ? "n/m" : `${months.toFixed(1)} mo`
                    },
                  },
                  { key: "sess", header: "Sessions", align: "right", render: (row) => <Num value={statementAt(book.statements, row.id, month)?.sessions ?? 0} kind="num" /> },
                ]}
              />
            </Panel>
            <div className="grid gap-2 lg:grid-cols-2">
              <Panel title={`Alerts · ${alerts.length}`} className={alerts.some((alert) => alert.severity === "high") ? "border-down/40" : ""}>
                {alerts.length === 0 ? (
                  <Empty>No alerts.</Empty>
                ) : (
                  alerts.map((alert) => (
                    <div key={alert.id} className="border-b border-border/70 py-1 text-xs last:border-0">
                      <span className={alert.severity === "high" ? "text-down" : "text-amber"}>{alert.title}</span>
                      <div className="text-muted-foreground">{alert.detail}</div>
                    </div>
                  ))
                )}
              </Panel>
              <Panel title="Decisions" sub="Each decision keeps its review date and whether it can be undone.">
                {decisions.length === 0 ? (
                  <Empty>No decision notes.</Empty>
                ) : (
                  decisions.map((page) => (
                    <div key={page.id} className="border-b border-border/70 py-1 text-xs last:border-0">
                      <div>{page.title}</div>
                      <p className="text-muted-foreground">{page.body}</p>
                    </div>
                  ))
                )}
              </Panel>
            </div>
            <Panel title="In progress">
              {doing.length === 0 ? (
                <Empty>Nothing in progress.</Empty>
              ) : (
                doing.map((item) => (
                  <div key={item.id} className="border-b border-border/70 py-1 text-xs last:border-0">
                    {item.title}
                    <span className="text-muted-foreground"> · {book.people.find((person) => person.id === item.assigneeId)?.name ?? "Unassigned"}</span>
                  </div>
                ))
              )}
            </Panel>
          </>
        ) : null}
      </div>
    </div>
  )
}

export function HoldcoDesk({ id }: { id: string }) {
  const book = useScopedBook()
  const palette = usePalette()
  const [mode, setMode] = useState<ConsolidationMode>("full")
  const [span, setSpan] = useState<Span>("12M")
  const holdco = book.holdcos.find((item) => item.id === id)
  const companies = holdco ? holdcoCompanies(book, holdco.id) : []
  const snap = snapshotFor(book, companies, mode)
  const series = seriesFor(book, companies, span, mode)
  const periods = windowPeriods([...new Set(book.statements.map((statement) => statement.period))], book.asOf, span)
  const lines = projectRows(
    periods.map((period) => {
      const values: Record<string, number> = {}
      for (const company of companies) {
        const statement = statementAt(book.statements, company.id, period)
        values[company.name] = statement ? derivePnl(statement).netIncome * (mode === "weighted" ? company.ownershipPct / 100 : 1) : 0
      }
      return { period, values }
    }),
    span,
    book.asOf,
  ).map((row) => ({ period: row.period, ...row.values }) as Record<string, string | number>)
  if (!holdco) {
    return <div className="p-6 text-sm text-muted-foreground">That holding company is not on the register.</div>
  }
  const assetBook = Object.entries(
    book.assets
      .filter((asset) => companies.some((company) => company.id === asset.companyId))
      .reduce<Record<string, number>>((acc, asset) => {
        acc[asset.category] = (acc[asset.category] ?? 0) + asset.bookValue
        return acc
      }, {}),
  ).map(([name, value]) => ({ name: name.replace("_", " "), value }))
  const loans = book.loans.filter((loan) => companies.some((company) => company.id === loan.lenderCompanyId || company.id === loan.borrowerCompanyId))
  const stakes = book.capTable.filter((row) => companies.some((company) => company.id === row.companyId))

  return (
    <div>
      <PageHead
        kicker={`${holdco.jurisdiction} · ${holdco.entityType} · FYE ${holdco.fiscalYearEnd}`}
        title={holdco.name}
        job="See the rollup, with owner earnings beside net income."
        lede={`${holdco.description} Rollup is uneliminated.`}
        meta={
          <>
            <span>{companies.length} companies</span>
            <span>·</span>
            <span>{holdco.legalName}</span>
            <span>·</span>
            <span>{mode === "full" ? "100% rollup" : "ownership weighted"}</span>
          </>
        }
        actions={
          <>
            <SpanToggle value={span} onChange={setSpan} />
            <div className="flex border border-border">
              {(["full", "weighted"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setMode(value)}
                  aria-pressed={mode === value}
                  className={`px-2 py-1 font-mono text-[10px] tracking-wider uppercase ${mode === value ? "bg-amber text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {value === "full" ? "Full" : "Ownership weighted"}
                </button>
              ))}
            </div>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <Lattice snap={snap} />
        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title="Consolidated revenue and net income" sub="Revenue on the left axis, net income on the right.">
            {(() => {
              const rows = series.map((point) => ({ period: point.period, Revenue: point.revenue, "Net income": point.netIncome }))
              const last = series[series.length - 1]
              const prior = series[series.length - 2]
              return (
                <TermLine
                  dual
                  data={rows}
                  series={[
                    { key: "Revenue", name: "Revenue", color: palette[0] },
                    { key: "Net income", name: "Net income", color: palette[1] },
                  ]}
                  frame={{
                    title: "Consolidated",
                    value: last ? formatValue(last.revenue, "money") : undefined,
                    delta: last && prior ? deltaOf(last.revenue, prior.revenue) : null,
                    deltaNote: "revenue vs the prior month",
                    exportName: "holdco-consolidated",
                    height: "h-52",
                  }}
                  height="h-52"
                />
              )
            })()}
          </Panel>
          <Panel title="Net income by company" sub="Small multiples on one shared scale, so the panels are comparable.">
            <TermSmallMultiples
              panels={companies.map((company) => {
                const values = lines.map((row) => ({ period: String(row.period), NI: Number(row[company.name] ?? 0) }))
                return { name: company.name, data: values }
              })}
              dataKey="NI"
              label="Net income"
              color={palette[1]}
              columns={2}
              frame={{ title: "Net income by company", exportName: "holdco-net-income-small-multiples" }}
            />
          </Panel>
          <Panel title="Revenue contribution" sub={mode === "weighted" ? "Scaled by ownership." : "At 100% of each subsidiary."}>
            <TermHBar
              data={companies.map((company) => ({ name: company.name, value: (statementAt(book.statements, company.id, book.asOf)?.revenue ?? 0) * (mode === "weighted" ? company.ownershipPct / 100 : 1) }))}
              frame={{ title: "Revenue contribution", exportName: "holdco-revenue-contribution", height: "h-52" }}
              height="h-52"
            />
          </Panel>
          <Panel title="Asset book" sub="Book value by category across the subsidiaries.">
            <TermHBar
              data={assetBook}
              color={palette[2]}
              frame={{ title: "Asset book", exportName: "holdco-asset-book", height: "h-52" }}
              height="h-52"
            />
          </Panel>
        </div>
        <Panel title="Ownership" bodyClassName="p-0">
          <TermTable
            rows={companies}
            empty="No subsidiaries."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "name", header: "Company", render: (row) => <Link className="hover:text-amber" href={`/companies/${row.id}`}>{row.name}</Link> },
              { key: "own", header: "Owned", align: "right", render: (row) => `${row.ownershipPct}%` },
              { key: "parent", header: "Parent", render: (row) => book.companies.find((company) => company.id === row.parentCompanyId)?.name ?? holdco.name },
              { key: "model", header: "Model", render: (row) => <span className="text-muted-foreground">{row.businessModel}</span> },
              { key: "health", header: "Health", render: (row) => row.health },
            ]}
          />
        </Panel>
        <Panel title="Stakes on the cap table" bodyClassName="p-0">
          <TermTable
            rows={stakes}
            empty="No cap table rows."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "co", header: "Company", render: (row) => book.companies.find((company) => company.id === row.companyId)?.name ?? "—" },
              { key: "holder", header: "Holder", render: (row) => row.holder },
              { key: "pct", header: "%", align: "right", render: (row) => `${row.percent}%` },
              { key: "class", header: "Class", render: (row) => <span className="text-muted-foreground">{row.shareClass}</span> },
            ]}
          />
        </Panel>
        <Panel title="Intercompany" sub="Loans inside the holdco, kept separate from the rollup." bodyClassName="p-0">
          <TermTable
            rows={loans}
            empty="No intercompany loans inside this holdco."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "from", header: "Lender", render: (row) => book.companies.find((company) => company.id === row.lenderCompanyId)?.name ?? "—" },
              { key: "to", header: "Borrower", render: (row) => book.companies.find((company) => company.id === row.borrowerCompanyId)?.name ?? "—" },
              { key: "bal", header: "Balance", align: "right", render: (row) => <Num value={row.balance} /> },
            ]}
          />
        </Panel>
      </div>
    </div>
  )
}
