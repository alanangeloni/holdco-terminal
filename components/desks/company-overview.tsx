"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { cn } from "cn"
import { BiAskButton } from "@/components/bi/ask-button"
import { ChartBullet, ChartLine, ChartWaterfall } from "@/components/desks/overview-charts"
import { RecordSheet } from "@/components/editing/record-sheet"
import { EditButton } from "@/components/editing/record-sheet"
import { Spark } from "@/components/charts/charts"
import { Empty, Meter, Num, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { derivePnl, statementAt, waterfall } from "@/lib/metrics"
import { compactMoney, monthLabel, pct } from "@/lib/format"
import { claimRate, featuredFill, listingDensity } from "@/lib/capital"
import { sparkline } from "@/lib/view"
import type { CompanyOverview } from "@/lib/company-overview"
import { alertHref, useIsHoldcoWide, useScopedBook } from "@/lib/scope"

/**
 * The company overview.
 *
 * The single best page about one company: what it earns, what it owes, who is on
 * it, what is being decided, and where to go next. It is a hub, not a second
 * ledger — every figure is the one its own desk prints, every section links to the
 * desk that owns it, and no section re-renders a full table that lives elsewhere.
 *
 * A member landing on their own company sees this as their home. A member asking
 * for another company never gets here: the page is behind `CompanyGate` on the
 * server, which answers the same "not yours" screen as an unknown id.
 */

type SheetTarget =
  | { kind: "work"; record: Record<string, unknown> | null }
  | { kind: "kpis"; record: Record<string, unknown> | null }
  | { kind: "meetings"; record: Record<string, unknown> | null }
  | { kind: "companies"; record: Record<string, unknown> | null }
  | null

export function CompanyOverviewPage({ overview }: { overview: CompanyOverview }) {
  const book = useScopedBook()
  const holdcoWide = useIsHoldcoWide()
  const { company, numbers, trend, markers, alerts, goals, kpis, work, meetings, concentration, team, documents, activity, capital, links } = overview
  const [sheet, setSheet] = useState<SheetTarget>(null)
  const statement = statementAt(book.statements, company.id, book.asOf)
  const pnl = statement ? derivePnl(statement) : null
  const holdco = book.holdcos.find((item) => item.id === company.holdcoId)

  const decisions = useMemo(() => meetings.flatMap((meeting) => meeting.decisions).slice(0, 5), [meetings])
  const high = alerts.filter((alert) => alert.severity === "high")

  return (
    <div className="grid gap-2">
      {/* ---- header -------------------------------------------------- */}
      <section className="border border-border bg-card">
        <div className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <h2 className="text-lg font-medium tracking-tight">{company.name}</h2>
              <Tag tone={company.health === "grow" ? "up" : company.health === "stop" ? "down" : company.health === "fix" ? "warn" : "neutral"}>
                {company.health}
              </Tag>
              <Tag tone="neutral">{company.status}</Tag>
              <Tag tone="info">{company.businessModel}</Tag>
            </div>
            <p className="mt-1 max-w-2xl text-xs text-muted-foreground">{company.description || "No description recorded."}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
              <span>
                Owner <span className="text-foreground">{holdco?.name ?? "Standalone"}</span>
              </span>
              <span>·</span>
              <span>
                Ownership <span className="text-foreground tabular-nums">{company.ownershipPct}%</span>
              </span>
              <span>·</span>
              <span>
                Last close <span className="text-foreground">{monthLabel(book.asOf)}</span>
              </span>
              <span>·</span>
              <span>
                {high.length ? <span className="text-down">{high.length} high alerts</span> : <span className="text-up">No high alerts</span>}
              </span>
              {company.productLead ? (
                <>
                  <span>·</span>
                  <span>Lead {company.productLead}</span>
                </>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <BiAskButton question={`How is ${company.name} doing this close?`} />
            <Link
              href={`/reports?scope=${company.id}&template=equity-research`}
              className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber/50 hover:text-amber"
              title="Open the report studio for this company"
            >
              Export PDF
            </Link>
            <EditButton collection="work" companyId={company.id} size="sm" variant="outline" label="Add task" onClick={() => setSheet({ kind: "work", record: null })} />
            <EditButton collection="meetings" companyId={company.id} size="sm" variant="outline" label="Log decision" onClick={() => setSheet({ kind: "meetings", record: null })} />
            <EditButton collection="kpis" companyId={company.id} size="sm" variant="outline" label="Add KPI" onClick={() => setSheet({ kind: "kpis", record: null })} />
            {/* The profile is a holdco write, so the control does not exist for a
                member: the wall is enforced on the server and reflected here. */}
            <EditButton
              collection="companies"
              size="sm"
              variant="default"
              label="Edit profile"
              onClick={() => setSheet({ kind: "companies", record: { ...company } })}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-1.5 font-mono text-[10px]">
          <Link href={holdco ? `/holdings/${holdco.id}` : "/holdings"} className="text-muted-foreground uppercase tracking-wider hover:text-amber">
            {holdco ? "Holdco rollup" : "Holdings"}
          </Link>
          <span className="text-border">/</span>
          <Link href={links.statements} className="text-muted-foreground uppercase tracking-wider hover:text-amber">
            Full statements
          </Link>
          <span className="text-border">/</span>
          <Link href={links.books} className="text-muted-foreground uppercase tracking-wider hover:text-amber">
            Books
          </Link>
          <span className="ml-auto text-muted-foreground">
            Read at the {monthLabel(book.asOf)} close, against {monthLabel(numbers.prior)}
          </span>
        </div>
      </section>

      {/* ---- key numbers --------------------------------------------- */}
      <StatStrip className="xl:grid-cols-4">
        {numbers.readouts.map((readout) => (
          <Link key={readout.key} href={readout.href} className="group block min-w-0" title={`${readout.label} — ${readout.source}`}>
            <Stat
              label={readout.label}
              value={<span className="font-mono tabular-nums group-hover:text-amber">{readout.text}</span>}
              delta={
                readout.delta === null
                  ? undefined
                  : `${readout.delta > 0 ? "+" : readout.delta < 0 ? "−" : ""}${pct(Math.abs(readout.delta))}`
              }
              deltaTone={readout.tone === "flat" ? undefined : readout.tone}
              sub={<span className="truncate">{readout.source}</span>}
            />
          </Link>
        ))}
      </StatStrip>

      {/* ---- trends -------------------------------------------------- */}
      <div className="grid gap-2 xl:grid-cols-3">
        <ChartLine
          title="Revenue"
          code="REV"
          series={[{ key: "revenue", name: "Revenue" }]}
          data={trend}
          kind="money"
          exportName={`${company.id}-revenue`}
          emptyLabel="No closed months on this company yet."
          annotations={markers}
        />
        <ChartLine
          title="Gross margin"
          code="GM"
          series={[{ key: "grossMargin", name: "Gross margin" }]}
          data={trend}
          kind="percent"
          betterWhen="up"
          exportName={`${company.id}-margin`}
          emptyLabel="No closed months on this company yet."
        />
        <ChartLine
          title="Cash"
          code="CASH"
          series={[{ key: "cash", name: "Cash" }]}
          data={trend}
          kind="money"
          exportName={`${company.id}-cash`}
          emptyLabel="No closed months on this company yet."
        />
      </div>

      <div className="grid gap-2 xl:grid-cols-2">
        <Panel
          title="P&L bridge"
          sub="Revenue to net income for the closed month. Green adds, red takes away; a total is a position, not a movement."
          action={
            <Link href={links.statements} className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Statements
            </Link>
          }
        >
          {pnl ? (
            <ChartWaterfall data={waterfall(pnl)} exportName={`${company.id}-bridge`} />
          ) : (
            <Empty>
              No statement for {monthLabel(book.asOf)}.{" "}
              <Link href={links.statements} className="underline hover:text-amber">
                Enter the month
              </Link>
              .
            </Empty>
          )}
        </Panel>

        <Panel
          title={`KPIs against target · ${kpis.length}`}
          sub="The reading against the bar it is judged by. Off-target rows come first."
          action={
            <span className="flex items-center gap-1.5">
              <EditButton collection="kpis" companyId={company.id} label="Add" onClick={() => setSheet({ kind: "kpis", record: null })} />
              <Link href={links.kpis} className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                Scorecard
              </Link>
            </span>
          }
        >
          {kpis.length === 0 ? (
            <Empty>
              No KPIs on this company.{" "}
              <Link href={links.kpis} className="underline hover:text-amber">
                Add the first one
              </Link>
              .
            </Empty>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {kpis.slice(0, 6).map((kpi) => (
                <button
                  key={kpi.id}
                  type="button"
                  className="text-left"
                  onClick={() => setSheet({ kind: "kpis", record: { ...book.kpis.find((row) => row.id === kpi.id) } })}
                >
                  <ChartBullet label={kpi.name} actual={kpi.actual} target={kpi.target} unit={kpi.unit} direction={kpi.direction} />
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-2 xl:grid-cols-3">
        {/* ---- goals --------------------------------------------- */}
        <Panel
          title={`Goals · ${goals.length}`}
          action={
            <Link href={links.goals} className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Goals
            </Link>
          }
        >
          {goals.length === 0 ? (
            <Empty>
              No goals for this company.{" "}
              <Link href={links.goals} className="underline hover:text-amber">
                Set one
              </Link>
              .
            </Empty>
          ) : (
            <div className="grid gap-1.5">
              {goals.slice(0, 4).map((goal) => (
                <div key={goal.id} className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs" title={goal.title}>
                      {goal.title}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums">{pct(goal.progress)}</span>
                  </div>
                  <div className="mt-0.5">
                    <Meter value={goal.progress * 100} tone={goal.progress >= 0.5 ? "up" : goal.progress >= 0.25 ? "warn" : "down"} height={3} />
                  </div>
                  <div className="font-mono text-[9px] text-muted-foreground">
                    {goal.quarter} · {goal.keyResults} key results · {goal.owner ?? "unowned"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* ---- attention ------------------------------------------ */}
        <Panel
          title={`Needs attention · ${alerts.length}`}
          className={high.length ? "border-down/40" : ""}
          action={
            <Link href={links.alerts} className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Alerts
            </Link>
          }
        >
          {alerts.length === 0 ? (
            <Empty>Nothing is firing on this close.</Empty>
          ) : (
            <ul className="grid gap-0.5">
              {alerts.slice(0, 5).map((alert) => (
                <li key={alert.id}>
                  <Link
                    href={alertHref(alert.href, alert.companyId, holdcoWide)}
                    className="block border-b border-border/60 py-1 text-xs last:border-0 hover:bg-muted"
                  >
                    <span className={cn("block truncate", alert.severity === "high" ? "text-down" : "text-amber")}>{alert.title}</span>
                    <span className="block truncate text-[10px] text-muted-foreground">{alert.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* ---- work ----------------------------------------------- */}
        <Panel
          title={`Workload by Person & Agent · ${work.length}`}
          action={
            <span className="flex items-center gap-1.5">
              <EditButton collection="work" companyId={company.id} label="Add" onClick={() => setSheet({ kind: "work", record: null })} />
              <Link href={links.work} className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                Work
              </Link>
            </span>
          }
        >
          {work.length === 0 ? (
            <Empty>
              Nothing in flight.{" "}
              <Link href={links.work} className="underline hover:text-amber">
                Open a task
              </Link>
              .
            </Empty>
          ) : (
            <ul className="grid gap-0.5">
              {work.slice(0, 5).map((item) => (
                <li key={item.id} className="flex items-baseline justify-between gap-2 border-b border-border/60 py-1 text-xs last:border-0">
                  <span className="min-w-0 truncate" title={item.title}>
                    {item.title}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 font-mono text-[9px] text-muted-foreground">
                    <span className={item.status === "blocked" ? "text-down" : item.status === "doing" ? "text-amber" : ""}>{item.status}</span>
                    <span>·</span>
                    <span className="max-w-24 truncate">{item.assignee ?? "unassigned"}</span>
                    {item.assigneeKind === "agent" ? <Tag tone="info">agent</Tag> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-2 xl:grid-cols-3">
        {/* ---- decisions ------------------------------------------ */}
        <Panel
          title={`Decisions & meetings · ${meetings.length}`}
          action={
            <Link href={links.meetings} className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Meetings
            </Link>
          }
        >
          {decisions.length === 0 && meetings.length === 0 ? (
            <Empty>
              No meeting has been logged.{" "}
              <Link href={links.meetings} className="underline hover:text-amber">
                Log the first one
              </Link>
              .
            </Empty>
          ) : (
            <ul className="grid gap-0.5">
              {meetings.slice(0, 3).map((meeting) => (
                <li key={meeting.id} className="border-b border-border/60 py-1 text-xs last:border-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate">{meeting.title}</span>
                    <span className="shrink-0 font-mono text-[9px] text-muted-foreground">{meeting.at}</span>
                  </div>
                  {meeting.decisions.length ? (
                    <ul className="mt-0.5 grid gap-0.5">
                      {meeting.decisions.slice(0, 2).map((decision) => (
                        <li key={decision.id} className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 truncate text-[10.5px] text-muted-foreground">{decision.title}</span>
                          <Tag tone={decision.status === "decided" ? "up" : decision.status === "reversed" ? "down" : "warn"}>{decision.status}</Tag>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="font-mono text-[9px] text-muted-foreground">No decision recorded.</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* ---- customers ------------------------------------------ */}
        <Panel
          title="Key customers"
          sub="Invoiced revenue, largest first. Concentration is read in full on the customers desk."
          action={
            <Link href="/customers" className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Customers
            </Link>
          }
        >
          {concentration.rows.length === 0 ? (
            <Empty>No invoice has been raised on this company.</Empty>
          ) : (
            <div className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Largest customer</span>
                <span className="font-mono tabular-nums">
                  {concentration.topName} · {pct(concentration.topShare)}
                </span>
              </div>
              {concentration.rows.map((row) => (
                <div key={row.name} className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[11px]" title={row.name}>
                      {row.name}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums">{compactMoney(row.amount)}</span>
                  </div>
                  <Meter value={row.share * 100} tone={row.share > 0.4 ? "down" : "accent"} height={2} />
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* ---- team ----------------------------------------------- */}
        <Panel
          title={`Team and agents · ${team.lines.length}`}
          sub={`${team.people} people, ${team.agents} agents · ${compactMoney(team.totalCost)} a year allocated here`}
          action={
            <Link href="/operations/who" className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Unit board
            </Link>
          }
        >
          {team.lines.length === 0 ? (
            <Empty>Nobody is allocated to this company.</Empty>
          ) : (
            <ul className="grid gap-0.5">
              {team.lines.slice(0, 6).map((line) => (
                <li key={line.id} className="flex items-baseline justify-between gap-2 border-b border-border/60 py-0.5 text-xs last:border-0">
                  <span className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate">{line.name}</span>
                    {line.kind === "agent" ? <Tag tone="info">agent</Tag> : null}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                    {line.percent}% · {compactMoney(line.cost)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-2 xl:grid-cols-3">
        {/* ---- documents ------------------------------------------ */}
        <Panel
          title={`Data room · ${documents.length}`}
          sub="A reference to where each file lives, not the file."
          action={
            <Link href={links.documents} className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Documents
            </Link>
          }
        >
          {documents.length === 0 ? (
            <Empty>
              Nothing filed.{" "}
              <Link href={links.documents} className="underline hover:text-amber">
                File the first document
              </Link>
              .
            </Empty>
          ) : (
            <ul className="grid gap-0.5">
              {documents.slice(0, 5).map((doc) => (
                <li key={doc.id} className="flex items-baseline justify-between gap-2 border-b border-border/60 py-0.5 text-xs last:border-0">
                  <span className="min-w-0 truncate" title={doc.location}>
                    {doc.name}
                  </span>
                  <Tag tone="neutral">{doc.kind}</Tag>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* ---- activity ------------------------------------------- */}
        <Panel title="Recent activity" action={<span className="font-mono text-[9px] text-muted-foreground">{book.activity.length} recorded</span>}>
          {activity.length === 0 ? (
            <Empty>No activity names this company yet.</Empty>
          ) : (
            <ul className="grid gap-0.5">
              {activity.map((event) => (
                <li key={event.id} className="border-b border-border/60 py-0.5 text-[11px] last:border-0">
                  <span className="font-mono text-[9px] text-muted-foreground">{event.at.slice(0, 10)}</span> {event.message}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* ---- capital -------------------------------------------- */}
        <Panel
          title="Capital & Returns"
          sub="Owner earnings and the return this company earns on the capital employed in it."
          action={
            <Link href="/owner" className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Owner Earnings
            </Link>
          }
        >
          <div className="grid gap-1 text-xs">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">Owner earnings</span>
              <Num value={capital.ownerEarnings} signed />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">Return on capital</span>
              <span className={cn("font-mono tabular-nums", (capital.returnOnCapital ?? 0) < 0.1 ? "text-down" : "text-up")}>
                {capital.returnOnCapital === null ? "—" : pct(capital.returnOnCapital)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">HoldCo ownership</span>
              <span className="font-mono tabular-nums">{company.ownershipPct}%</span>
            </div>
            <p className="mt-1 border-t border-border pt-1 font-mono text-[9px] text-muted-foreground">
              Owner earnings are this company&rsquo;s own, computed not entered: net income plus depreciation less maintenance capex.
              HoldCo&rsquo;s share of them is {company.ownershipPct}%.
            </p>
          </div>
        </Panel>
      </div>

      <div className="grid gap-2 xl:grid-cols-3">
        {/* The sparkline panel is kept as it was: the reader uses it as a shape, not
            a number, and its behaviour is deliberately unchanged. */}
        <Panel title="Revenue, twelve months" sub="A shape, not a reading: the sparkline runs through the as-of month and is not redrawn by a span.">
          <div className="flex items-center justify-between gap-2">
            <Spark data={sparkline(book, company.id)} />
            <span className="font-mono text-[9px] text-muted-foreground">through {monthLabel(book.asOf)}</span>
          </div>
        </Panel>

        {company.marketplace ? (
          <Panel title="Marketplace" sub="Inventory counted apart from revenue: a live listing is not a sale.">
            <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3">
              <Cell label="Live" value={String(company.marketplace.liveListings)} sub={`goal ${company.marketplace.listingGoal}`} />
              <Cell
                label="Density"
                value={listingDensity(company.marketplace) === null ? "—" : pct(listingDensity(company.marketplace) as number)}
                sub={`${company.marketplace.liveListings} / ${company.marketplace.listingGoal}`}
              />
              <Cell label="Paid" value={String(company.marketplace.paidListings)} sub={compactMoney(company.marketplace.paidListingCash)} />
              <Cell
                label="Featured"
                value={`${company.marketplace.featuredFilled}/${company.marketplace.featuredSlots}`}
                sub={featuredFill(company.marketplace) === null ? "—" : pct(featuredFill(company.marketplace) as number)}
              />
              <Cell
                label="Claims"
                value={claimRate(company.marketplace) === null ? "—" : pct(claimRate(company.marketplace) as number)}
                sub={
                  company.marketplace.claimsEligible === null || company.marketplace.claimsOwned === null
                    ? "No claims"
                    : `${company.marketplace.claimsOwned} / ${company.marketplace.claimsEligible}`
                }
              />
            </div>
          </Panel>
        ) : (
          <Panel title="Marketplace" sub="Only a marketplace company carries listing counts.">
            <Empty>No listing numbers. Statement revenue is not inventory.</Empty>
          </Panel>
        )}

        <Panel title="Officers" sub="Who signs for this company." action={<EditButton collection="companies" label="Edit" onClick={() => setSheet({ kind: "companies", record: { ...company } })} />}>
          {company.officers.length === 0 ? (
            <Empty>No officer is recorded on the profile. Add one from Edit profile.</Empty>
          ) : (
            <ul className="grid gap-0.5">
              {company.officers.map((officer) => (
                <li key={`${officer.name}-${officer.title}`} className="flex items-baseline justify-between gap-2 border-b border-border/60 py-0.5 text-xs last:border-0">
                  <span className="truncate">{officer.name}</span>
                  <span className="shrink-0 text-muted-foreground">{officer.title}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* ---- the sheets ------------------------------------------- */}
      {sheet?.kind === "work" ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection="work"
          record={sheet.record}
          companyId={company.id}
          singular="task"
          options={{ assigneeId: book.people.filter((person) => person.status === "active").map((person) => ({ value: person.id, label: `${person.name} · ${person.kind}` })) }}
        />
      ) : null}
      {sheet?.kind === "kpis" ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection="kpis"
          record={sheet.record}
          companyId={company.id}
          singular="KPI"
          description="A KPI's actual and target are inputs. The gap to target is computed and shown read-only on every desk."
        />
      ) : null}
      {sheet?.kind === "meetings" ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection="meetings"
          record={sheet.record}
          companyId={company.id}
          singular="meeting"
        />
      ) : null}
      {sheet?.kind === "companies" ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection="companies"
          record={sheet.record}
          singular="company profile"
          description="The profile is the company's identity. A computed field is read-only and is never typed by hand here."
        />
      ) : null}
    </div>
  )
}


/** One cell of the marketplace strip. */
function Cell({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-card px-2 py-1.5">
      <div className="text-[9px] tracking-[0.14em] text-amber uppercase">{label}</div>
      <div className="font-mono text-sm tabular-nums">{value}</div>
      {sub ? <div className="font-mono text-[9.5px] text-muted-foreground">{sub}</div> : null}
    </div>
  )
}
