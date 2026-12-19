"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { ChartScenarioFan } from "@/components/desks/overview-charts"
import { Empty, Num, PageHead, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { runScenario, type ScenarioResult } from "@/lib/scenario"
import { compactMoney, money, monthLabel, pct } from "@/lib/format"
import { useIsHoldcoWide, useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"
import { snapshotFor } from "@/lib/view"
import { cn } from "cn"

/**
 * Scenarios.
 *
 * Every number on this desk is a scenario, and every panel says so. The base is the
 * closed month the rest of the app prints; the deltas are the question being asked.
 * Nothing here writes to the book, so no scenario can be mistaken for a forecast
 * that landed.
 */
export function ScenariosDesk() {
  const book = useScopedBook()
  const holdcoWide = useIsHoldcoWide()
  const deleteScenario = usePortfolio((state) => state.deleteScenario)
  const [picked, setPicked] = useState<string | null>(null)
  const [companyId, setCompanyId] = useState<string>("all")
  const [sheet, setSheet] = useState<{ record: Record<string, unknown> | null } | null>(null)

  const companies = companyId === "all" ? book.companies : book.companies.filter((company) => company.id === companyId)
  const snap = useMemo(() => snapshotFor(book, companies, "full"), [book, companies])
  const base = { revenue: snap.revenue, totalCosts: snap.totalCosts, netIncome: snap.netIncome, cash: snap.cash }

  const results = useMemo(
    () => book.scenarios.map((scenario) => ({ scenario, result: runScenario(scenario, base, book.asOf) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.scenarios, book.asOf, snap.revenue, snap.totalCosts, snap.netIncome, snap.cash],
  )
  const active = results.find((row) => row.scenario.id === picked) ?? results[0] ?? null

  /**
   * The months that actually happened, so the scenario can be drawn against them
   * rather than on its own. Read from the closed statements for the same scope, so
   * the solid line is the same figure every other desk prints.
   */
  const history = useMemo(() => {
    const ids = new Set(companies.map((company) => company.id))
    const periods = [...new Set(book.statements.filter((row) => ids.has(row.companyId)).map((row) => row.period))]
      .filter((period) => period <= book.asOf)
      .sort()
      .slice(-9)
    return periods.map((period) => ({
      period,
      revenue: book.statements
        .filter((row) => row.period === period && ids.has(row.companyId))
        .reduce((sum, row) => sum + row.revenue, 0),
    }))
  }, [book.asOf, book.statements, companies])

  return (
    <div>
      <PageHead
        kicker={`Scenarios · base is the ${monthLabel(book.asOf)} close`}
        title="Scenarios"
        job="What if the closed month moved, without changing the closed month."
        lede="A scenario is a question, not a forecast. Each one starts from the figures the desks already print and applies its own deltas forward; nothing here is written to the portfolio."
        meta={
          <>
            <span>{book.scenarios.length} scenarios</span>
            <span>·</span>
            <span>base revenue {compactMoney(snap.revenue)}</span>
            <span>·</span>
            <span>base cash {compactMoney(snap.cash)}</span>
          </>
        }
        actions={
          <>
          <EditButton collection="scenarios" label="New scenario" size="sm" variant="outline" onClick={() => setSheet({ record: null })} />
          <label className="flex items-center gap-1.5">
            <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Scope</span>
            <select
              value={companyId}
              onChange={(event) => setCompanyId(event.target.value)}
              className="h-7 border border-border bg-background px-2 font-mono text-[11px]"
              aria-label="Scenario scope"
            >
              <option value="all">Whole scoped book</option>
              {book.companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
          </label>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <Panel
          title="This is a scenario"
          sub="Not a forecast, and not the close."
          className="border-amber/40"
          action={<Tag tone="warn">scenario</Tag>}
        >
          <p className="text-xs text-muted-foreground">
            Everything below is arithmetic on the {monthLabel(book.asOf)} close. The records are unchanged: no statement row is added, no
            seeded figure moves, and closing this page loses nothing. The base is the same consolidated figure Statements and Owner
            Earnings read{holdcoWide ? "" : " for your companies"}.
          </p>
        </Panel>

        <StatStrip>
          <Stat label="Base revenue" value={<span className="font-mono">{compactMoney(base.revenue)}</span>} sub={monthLabel(book.asOf)} />
          <Stat label="Base cost" value={<span className="font-mono">{compactMoney(base.totalCosts)}</span>} sub="cogs, opex, interest, tax" />
          <Stat label="Base net" value={<Num value={base.netIncome} signed />} sub="the closed month" />
          <Stat label="Base cash" value={<span className="font-mono">{compactMoney(base.cash)}</span>} sub="the starting point" />
          <Stat label="Scenarios" value={String(results.length)} sub="saved" />
          <Stat
            label="Break-even risk"
            value={String(results.filter((row) => row.result.breaksAt !== null).length)}
            sub="run out of cash inside the horizon"
          />
        </StatStrip>

        <div className="grid gap-2 xl:grid-cols-[1fr_1.3fr]">
          <Panel title="Saved Scenarios" sub="Pick one to read it." bodyClassName="p-0">
            {results.length === 0 ? <Empty>No scenarios saved.</Empty> : null}
            <ul>
              {results.map(({ scenario, result }) => (
                <li key={scenario.id} className="relative">
                  <button
                    type="button"
                    onClick={() => setPicked(scenario.id)}
                    aria-current={active?.scenario.id === scenario.id}
                    className={cn(
                      "block w-full border-b border-border/70 px-2 py-1.5 text-left text-xs last:border-b-0",
                      active?.scenario.id === scenario.id ? "bg-amber/10 text-amber" : "hover:bg-muted",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate">{scenario.name}</span>
                      <span className={cn("shrink-0 font-mono text-[10px]", result.breaksAt ? "text-down" : "text-up")}>
                        {result.breaksAt ? `breaks ${result.breaksAt}` : `${scenario.horizon} mo`}
                      </span>
                    </span>
                    <span className="block truncate font-mono text-[9.5px] text-muted-foreground">
                      revenue {scenario.revenueDelta >= 0 ? "+" : ""}
                      {pct(scenario.revenueDelta, 0)} · cost {scenario.costDelta >= 0 ? "+" : ""}
                      {pct(scenario.costDelta, 0)} · {scenario.horizon} months
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>

          {active ? (
            <ScenarioRead
              scenario={active.scenario}
              result={active.result}
              history={history}
              onEdit={() => setSheet({ record: { ...active.scenario } })}
              onDelete={() => deleteScenario(active.scenario.id)}
            />
          ) : (
            <Panel title="Scenario" action={<EditButton collection="scenarios" label="New scenario" onClick={() => setSheet({ record: null })} />}>
              <Empty>No scenario selected. Add one to ask the first question.</Empty>
            </Panel>
          )}
        </div>

        {sheet ? (
          <RecordSheet
            open
            onOpenChange={() => setSheet(null)}
            collection="scenarios"
            record={sheet.record}
            singular="scenario"
            description="A scenario is a question, never a forecast. The revenue and cost changes are fractions of the closed month; the horizon is how many months to project."
            order={["name", "revenueDelta", "costDelta", "horizon", "note"]}
          />
        ) : null}

        <p className="font-mono text-[9.5px] text-muted-foreground">
          Scenario arithmetic is in <span className="text-amber">lib/scenario.ts</span>. It is deliberately simple and reproducible: the
          deltas compound 1.5% a month so a six-month horizon does not turn a small change into a cliff, and cash rolls forward from the
          closed-month figure. A scenario never becomes a number the portfolio reports.
        </p>
      </div>
    </div>
  )
}

function ScenarioRead({
  scenario,
  result,
  history,
  onEdit,
  onDelete,
}: {
  scenario: { id: string; name: string; note: string; horizon: number }
  result: ScenarioResult
  history: { period: string; revenue: number }[]
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <Panel
      title={scenario.name}
      sub={`${scenario.horizon} months from the close`}
      action={
        <span className="flex items-center gap-1">
          <EditButton collection="scenarios" label="Edit" onClick={onEdit} />
          <Button size="xs" variant="ghost" className="text-down" onClick={onDelete}>
            Remove
          </Button>
        </span>
      }
    >
      <p className="text-xs text-muted-foreground">{scenario.note}</p>
      {history.length ? (
        <div className="mt-2 border-b border-border pb-2">
          <ChartScenarioFan
            history={history}
            scenario={result.points.map((point) => ({ period: point.period, revenue: point.scenarioRevenue }))}
            join={history[history.length - 1].period}
            exportName={`scenario-${scenario.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
          />
        </div>
      ) : null}
      <div className="mt-2 grid gap-1">
        {result.points.map((point) => {
          const delta = point.scenarioNet - point.baseNet
          return (
            <div key={point.period} className="flex items-baseline justify-between gap-2 border-b border-border/50 py-0.5 text-xs last:border-b-0">
              <span className="font-mono text-[10px] text-muted-foreground">{point.period}</span>
              <span className="font-mono tabular-nums">{money(point.scenarioRevenue)}</span>
              <span className={cn("w-20 text-right font-mono text-[10px] tabular-nums", delta >= 0 ? "text-up" : "text-down")}>
                {delta >= 0 ? "+" : "−"}
                {money(Math.abs(delta))}
              </span>
              <span className={cn("w-24 text-right font-mono text-[10px] tabular-nums", point.cash < 0 ? "text-down" : "text-muted-foreground")}>
                {compactMoney(point.cash)} cash
              </span>
            </div>
          )
        })}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 border-t border-border pt-2 text-xs">
        <div>
          <div className="text-[9px] tracking-wider text-muted-foreground uppercase">Total net</div>
          <Num value={result.totalNet} signed />
        </div>
        <div>
          <div className="text-[9px] tracking-wider text-muted-foreground uppercase">Ending cash</div>
          <span className={result.endingCash < 0 ? "font-mono text-down" : "font-mono"}>
            <Num value={result.endingCash} />
          </span>
        </div>
        <div>
          <div className="text-[9px] tracking-wider text-muted-foreground uppercase">Breaks at</div>
          <span className={result.breaksAt ? "font-mono text-down" : "font-mono text-up"}>{result.breaksAt ?? "never"}</span>
        </div>
      </div>
    </Panel>
  )
}
