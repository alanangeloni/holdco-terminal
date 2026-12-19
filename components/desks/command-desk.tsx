"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { Spark, TermArea, TermBars, TermHeatmap, TermHBar, TermLine, TermStacked, usePalette } from "@/components/charts/charts"
import { Empty, PageHead, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { Lattice } from "@/components/desks/shared"
import { decisionStrip } from "@/lib/additions"
import { deriveAlerts } from "@/lib/alerts"
import { HEALTH_LABEL, openAsks } from "@/lib/capital"
import { derivePnl, statementAt } from "@/lib/metrics"
import { compactMoney, money, monthLabel, pct, todayISO } from "@/lib/format"
import { alertHref, useIsHoldcoWide, useScopedBook } from "@/lib/scope"
import type { Span } from "@/lib/types"
import { seriesFor, snapshotFor, sparkline } from "@/lib/view"
import { HoldingsTree } from "@/components/desks/holdings-desk"
import { SpanToggle } from "@/components/terminal/kit"
import { ActorBadge, relativeTime } from "@/components/ops/ui"
import type { Actor, Task } from "@/lib/ops/types"

export function CommandDesk() {
  const book = useScopedBook()
  const holdcoWide = useIsHoldcoWide()
  const palette = usePalette()
  const [span, setSpan] = useState<Span>("12M")
  const companies = book.companies
  const snap = snapshotFor(book, companies, "full")
  const series = seriesFor(book, companies, span, "full")
  const alerts = deriveAlerts(book, todayISO())
  const doing = book.work.filter((item) => item.status === "doing")
  const contribution = companies
    .map((company) => ({
      name: company.name,
      value: statementAt(book.statements, company.id, book.asOf)?.revenue ?? 0,
    }))
    .sort((a, b) => b.value - a.value)
  const line = series.map((point) => ({ period: point.period, Revenue: point.revenue, "Net income": point.netIncome }))
  const budget = series.map((point) => ({ period: point.period, Actual: point.revenue, Budget: point.budgetRevenue }))
  const costs = series.map((point) => ({
    period: point.period,
    COGS: point.cogs,
    Payroll: point.payroll,
    Marketing: point.marketing,
    "G&A": point.ga,
    Other: point.otherOpex,
  }))
  const currency = book.holdcos[0]?.currency ?? "USD"
  const decision = decisionStrip(book)

  /**
   * The month-over-month heatmap reads the same statement rows as the table below
   * it, so the two can never disagree.
   */
  const heat = useMemo(() => {
    const periods = [...new Set(book.statements.map((statement) => statement.period))].filter((period) => period <= book.asOf).sort().slice(-7)
    return {
      columns: periods.slice(1).map((period) => monthLabel(period).replace(" 20", " '")),
      rows: companies
        .map((company) => ({
          label: company.name,
          values: periods.slice(1).map((period, index) => {
            const current = statementAt(book.statements, company.id, period)
            const prior = statementAt(book.statements, company.id, periods[index])
            if (!current || !prior || !prior.revenue) return null
            return (current.revenue - prior.revenue) / Math.abs(prior.revenue)
          }),
        }))
        .filter((row) => row.values.some((value) => value !== null)),
    }
  }, [book, companies])

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)} · ${holdcoWide ? "uneliminated" : "your companies"}`}
        title="Command"
        job="See what changed this close and where to act."
        lede={
          holdcoWide
            ? "Consolidated picture across every operating company in the portfolio. Subsidiary figures roll up at 100%."
            : "Your companies only. The wall hides the rest of the holding company, and every figure here is drawn from your own records."
        }
        meta={
          <>
            <span>{companies.length} companies</span>
            <span>·</span>
            <span>{alerts.length} alerts</span>
            <span>·</span>
            <span>{doing.length} in progress</span>
          </>
        }
        actions={<SpanToggle value={span} onChange={setSpan} />}
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat
            label="Revenue"
            value={<span className="font-mono tabular-nums">{compactMoney(snap.revenue, currency)}</span>}
            sub={monthLabel(book.asOf)}
            delta={snap.momRevenue === null ? undefined : pct(snap.momRevenue)}
            deltaTone={snap.momRevenue === null ? "flat" : snap.momRevenue >= 0 ? "up" : "down"}
          />
          <Stat
            label="Gross margin"
            value={<span className="font-mono tabular-nums">{pct(snap.grossMargin)}</span>}
            sub={<span className="font-mono">{compactMoney(snap.grossProfit, currency)} gross profit</span>}
          />
          <Stat
            label="Net income"
            value={<span className="font-mono tabular-nums">{compactMoney(snap.netIncome, currency)}</span>}
            sub={`${pct(snap.netMargin)} net margin`}
            delta={snap.momNetIncome === null ? undefined : pct(snap.momNetIncome)}
            deltaTone={snap.momNetIncome === null ? "flat" : snap.momNetIncome >= 0 ? "up" : "down"}
          />
          <Stat
            label="Cash"
            value={<span className="font-mono tabular-nums">{compactMoney(snap.cash, currency)}</span>}
            sub={snap.runway === null ? "no burn" : `${snap.runway.toFixed(1)} mo runway`}
          />
          <Stat
            label="Receivables"
            value={<span className="font-mono tabular-nums">{compactMoney(snap.ar, currency)}</span>}
            sub={<span className="font-mono">{compactMoney(snap.ap, currency)} payable</span>}
          />
          <Stat
            label="Alerts"
            value={<span className={alerts.length ? "font-mono text-down" : "font-mono"}>{alerts.length}</span>}
            sub={`${alerts.filter((alert) => alert.severity === "high").length} high`}
          />
        </StatStrip>

        {holdcoWide ? (
          <Link href="/capital" className="flex flex-wrap items-center gap-x-4 gap-y-1 border border-border bg-card px-2.5 py-2 text-xs transition-colors hover:border-amber/50 hover:text-amber">
            <span className="text-[10px] tracking-[0.16em] text-amber uppercase">Capital</span>
            <span>Dry powder {money(book.capital.deployableCash)}</span>
            <span>#1 {book.companies.find((company) => company.id === book.capital.priorityCompanyId)?.name ?? "None"}</span>
            <span>{openAsks(book.asks).length} open</span>
          </Link>
        ) : null}
        {decision ? (
          <Link href={decision.href} className="flex flex-wrap items-center justify-between gap-2 border border-amber/40 bg-card px-2.5 py-2 text-xs transition-colors hover:border-amber hover:text-amber">
            <span>{decision.sentence}</span>
            <span className="font-mono text-[10px] tracking-wider text-amber uppercase">{decision.action}</span>
          </Link>
        ) : null}

        <OpsEssentials />

        <Lattice snap={snap} />

        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title="Revenue and net income" sub="Both lines in dollars; read the pair together.">
            <TermLine
              dual
              data={line}
              series={[
                { key: "Revenue", name: "Revenue", color: palette[0] },
                { key: "Net income", name: "Net income", color: palette[1] },
              ]}
            />
          </Panel>
          <Panel title="Cash" sub="Closing cash at each month end.">
            <TermArea data={series.map((point) => ({ period: point.period, cash: point.cash }))} dataKey="cash" name="Cash" color={palette[0]} />
          </Panel>
          <Panel title="Revenue versus budget" sub="The budget bar sits beside the actual, never on top of it.">
            <TermBars
              data={budget}
              series={[
                { key: "Actual", name: "Actual", color: palette[0] },
                { key: "Budget", name: "Budget", color: palette[2] },
              ]}
            />
          </Panel>
          <Panel title="Cost mix" sub="Every dollar of cost, stacked to total cost.">
            <TermStacked
              data={costs}
              series={[
                { key: "COGS", name: "COGS", color: palette[2] },
                { key: "Payroll", name: "Payroll", color: palette[0] },
                { key: "Marketing", name: "Marketing", color: palette[3] },
                { key: "G&A", name: "G&A", color: palette[5] },
                { key: "Other", name: "Other", color: palette[6] },
              ]}
            />
          </Panel>
          <Panel title="Revenue by company">
            <TermHBar data={contribution} />
          </Panel>
          <Panel
            title={`Alerts · ${alerts.length}`}
            action={
              <Link href="/alerts" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                Open alerts
              </Link>
            }
          >
            {alerts.length === 0 ? <Empty>No alerts on this close.</Empty> : null}
            <div className="flex flex-col">
              {alerts.slice(0, 6).map((alert) => (
                <Link
                  key={alert.id}
                  href={alertHref(alert.href, alert.companyId, holdcoWide)}
                  className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 border-b border-border/70 py-1.5 text-xs last:border-b-0 hover:bg-muted"
                >
                  <Tag tone={alert.severity === "high" ? "down" : "warn"}>{alert.severity === "high" ? "high" : "watch"}</Tag>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[9.5px] text-muted-foreground">{alert.companyName}</span>
                    {alert.title}
                  </span>
                </Link>
              ))}
            </div>
          </Panel>
        </div>

        <Panel title="Revenue growth · month over month" sub="Green is up, red is down, and the shading tracks the size of the move.">
          <TermHeatmap rows={heat.rows} columns={heat.columns} />
        </Panel>

        <div className={holdcoWide ? "grid gap-2 lg:grid-cols-[1.3fr_0.7fr]" : "grid gap-2"}>
          {holdcoWide ? (
          <Panel
            title="Holdings"
            bodyClassName="p-0"
            action={
              <Link href="/holdings" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                Open
              </Link>
            }
          >
            <HoldingsTree compact />
          </Panel>
          ) : null}
          <Panel
            title="Workload by Person & Agent"
            action={
              <Link href="/operations/who" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                Board
              </Link>
            }
          >
            {doing.length === 0 ? <Empty>Nothing is in progress.</Empty> : null}
            {doing.slice(0, 8).map((item) => {
              const person = book.people.find((worker) => worker.id === item.assigneeId)
              const company = book.companies.find((row) => row.id === item.companyId)
              return (
                <div key={item.id} className="border-b border-border/70 py-1.5 text-xs last:border-b-0">
                  <div className="truncate">{item.title}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {person?.name ?? "Unassigned"} · {person?.kind ?? "—"} · {company?.name}
                  </div>
                </div>
              )
            })}
          </Panel>
        </div>

        <Panel title="Latest Month, by Company" bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
                  {["Company", "Health", "Revenue", "Margin", "Net", "12M"].map((header, index) => (
                    <th
                      key={header}
                      className={`border-b border-border bg-card px-2 py-1.5 font-medium whitespace-nowrap ${index >= 2 && index <= 4 ? "text-right" : "text-left"}`}
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {companies.map((company, index) => {
                  const statement = statementAt(book.statements, company.id, book.asOf)
                  const pnl = statement ? derivePnl(statement) : null
                  return (
                    <tr
                      key={company.id}
                      className={`border-b border-border/60 hover:bg-muted ${index % 2 === 1 ? "bg-foreground/[0.015]" : ""}`}
                    >
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        <Link className="hover:text-amber" href={`/companies/${company.id}`}>
                          {company.name}
                        </Link>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[10px]">{HEALTH_LABEL[company.health]}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">{pnl ? money(pnl.revenue) : "—"}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">{pnl ? pct(pnl.grossMargin) : "—"}</td>
                      <td className={`px-2 py-1.5 text-right font-mono tabular-nums ${pnl && pnl.netIncome < 0 ? "text-down" : "text-up"}`}>
                        {pnl ? money(pnl.netIncome) : "—"}
                      </td>
                      <td className="px-2 py-1.5">
                        <Spark data={sparkline(book, company.id)} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  )
}

interface OpsSnapshot {
  blocked: Task[]
  stale: Actor[]
  doneToday: Task[]
  actors: Actor[]
}

/**
 * The operations board's essentials on the Command desk: what is blocked, who has
 * gone quiet, and what closed today. It reads the same server routes the boards
 * do, so a company-scoped session gets its own slice and nothing wider.
 */
export function OpsEssentials() {
  const [snapshot, setSnapshot] = useState<OpsSnapshot | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const [tasksResponse, actorsResponse] = await Promise.all([
        fetch("/api/ops/tasks?done=1", { cache: "no-store" }),
        fetch("/api/ops/actors", { cache: "no-store" }),
      ])
      if (!tasksResponse.ok || !actorsResponse.ok) return
      const tasks = (await tasksResponse.json()) as { tasks: Task[] }
      const roster = (await actorsResponse.json()) as { actors: Actor[] }
      const cutoff = Date.now() - 86_400_000
      const staleCutoff = Date.now() - 48 * 3_600_000
      if (cancelled) return
      setSnapshot({
        blocked: tasks.tasks.filter((task) => task.status === "blocked"),
        doneToday: tasks.tasks.filter((task) => task.completedAt && Date.parse(task.completedAt) > cutoff),
        stale: roster.actors.filter(
          (actor) => !actor.lastCheckinAt || Date.parse(actor.lastCheckinAt) < staleCutoff || actor.status === "offline",
        ),
        actors: roster.actors,
      })
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  if (!snapshot) return null
  const owner = (id: string | null) => snapshot.actors.find((actor) => actor.id === id) ?? null

  return (
    <div className="grid gap-2 lg:grid-cols-3">
      <Panel
        title={`Blocked · ${snapshot.blocked.length}`}
        className={snapshot.blocked.length ? "border-down/40" : ""}
        action={
          <Link href="/operations/who" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
            Board
          </Link>
        }
      >
        {snapshot.blocked.length === 0 ? (
          <Empty>Nothing blocked. Every agent has what it needs.</Empty>
        ) : (
          snapshot.blocked.slice(0, 4).map((task) => (
            <div key={task.id} className="border-b border-border/60 py-1.5 text-xs last:border-b-0">
              <div className="truncate">{task.title}</div>
              <div className="font-mono text-[9.5px] text-muted-foreground">{owner(task.assigneeActorId)?.name ?? "Unassigned"}</div>
              <p className="mt-0.5 text-[11px] text-down/90">{task.blockedReason || "No reason recorded."}</p>
            </div>
          ))
        )}
      </Panel>
      <Panel
        title={`Stale check-ins · ${snapshot.stale.length}`}
        className={snapshot.stale.length ? "border-amber/40" : ""}
        action={
          <Link href="/operations/team" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
            Roster
          </Link>
        }
      >
        {snapshot.stale.length === 0 ? (
          <Empty>Everyone has reported in inside two days.</Empty>
        ) : (
          snapshot.stale.slice(0, 4).map((actor) => (
            <div key={actor.id} className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 last:border-b-0">
              <span className="flex min-w-0 items-center gap-1.5">
                <ActorBadge actor={actor} size="xs" />
                <span className="truncate text-xs">{actor.name}</span>
              </span>
              <span className="font-mono text-[9.5px] whitespace-nowrap text-muted-foreground">{relativeTime(actor.lastCheckinAt)}</span>
            </div>
          ))
        )}
      </Panel>
      <Panel
        title={`Done today · ${snapshot.doneToday.length}`}
        action={
          <Link href="/operations/tasks" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
            Tasks
          </Link>
        }
      >
        {snapshot.doneToday.length === 0 ? (
          <Empty>Nothing has closed in the last day.</Empty>
        ) : (
          snapshot.doneToday.slice(0, 4).map((task) => (
            <div key={task.id} className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 text-xs last:border-b-0">
              <span className="min-w-0">
                <span className="block truncate text-up">{task.title}</span>
                <span className="font-mono text-[9.5px] text-muted-foreground">{owner(task.assigneeActorId)?.name ?? "Unassigned"}</span>
              </span>
              <span className="font-mono text-[9.5px] whitespace-nowrap text-muted-foreground">{relativeTime(task.completedAt)}</span>
            </div>
          ))
        )}
      </Panel>
    </div>
  )
}
