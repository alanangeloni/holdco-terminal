"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { cn } from "cn"
import {
  TermBarList,
  HeroChartPanel,
  Spark,
  TermArea,
  TermBars,
  TermDonut,
  TermHBar,
  TermHeatmap,
  TermLine,
  TermSankey,
  TermStacked,
  usePalette,
} from "@/components/charts/charts"
import { deltaOf, formatValue } from "@/lib/chart-model"
import { cashBridge, liquidityLadder, allocationSlices } from "@/lib/flow"
import { HoldingsTree } from "@/components/desks/holdings-desk"
import { OpsEssentials } from "@/components/desks/command-desk"
import { Lattice } from "@/components/desks/shared"
import {
  Classification,
  OpsLink,
  OpsPanel,
  Readout,
  ReadoutStrip,
  SettlingNumber,
  StatusPip,
} from "@/components/warroom/kit"
import { AllocationDesk } from "@/components/warroom/allocation"
import { PortfolioRadar } from "@/components/warroom/radar"
import { OpsFeed, PriorityQueue } from "@/components/warroom/feed"
import { useHud } from "@/components/warroom/hud-state"
import { AgentOps, Deployment, PortfolioGrid, RiskBoard, Ticker, useDeskTicker } from "@/components/warroom/theatre"
import { allocationOptions } from "@/lib/alloc"
import { decisionStrip } from "@/lib/additions"
import { HEALTH_LABEL, openAsks } from "@/lib/capital"
import { compactMoney, money, monthLabel, pct, todayISO } from "@/lib/format"
import { derivePnl, statementAt, aging, consolidatedStatement, shiftPeriod } from "@/lib/metrics"
import { alertHref, useIsHoldcoWide, useScopedBook } from "@/lib/scope"
import type { Span } from "@/lib/types"
import { rankedUnits, riskBoard, unitsFor } from "@/lib/warroom"
import { seriesFor, snapshotFor, sparkline } from "@/lib/view"

/**
 * The Command desk.
 *
 * An executive-desk layout over the same figures the old Command desk showed: the
 * tape, the alert board, the portfolio grid, capital deployment, agent ops, and
 * the full statement tables. Every number here is one the book already had — the
 * layout only changes what the eye reaches first.
 */
export function WarRoom() {
  const book = useScopedBook()
  const holdcoWide = useIsHoldcoWide()
  const palette = usePalette()
  const [span, setSpan] = useState<Span>("12M")
  const companies = book.companies
  const snap = snapshotFor(book, companies, "full")
  const series = seriesFor(book, companies, span, "full")
  const currency = book.holdcos[0]?.currency ?? "USD"
  const ticker = useDeskTicker(book, currency, holdcoWide)
  const units = useMemo(() => rankedUnits(unitsFor(book, todayISO(), { includeCapital: holdcoWide })), [book, holdcoWide])
  const highAlerts = units.reduce((sum, unit) => sum + unit.highAlerts, 0)
  const doing = book.work.filter((item) => item.status === "doing")
  const decision = decisionStrip(book)
  // Dry powder, the #1 priority and the ask book are one holdco-level record, so a
  // company-scoped session never sees any of it — the wall hides, it never halves.
  const options = useMemo(() => (holdcoWide ? allocationOptions(book) : []), [book, holdcoWide])
  const risks = useMemo(() => riskBoard(book, todayISO()), [book])

  /**
   * The cash bridge, from the same consolidated statement the strip above reads.
   *
   * Opening cash is the prior month's closing balance, so the bridge is anchored to
   * two figures the book already holds rather than to a plug. The three activities
   * are the statement's own `cfo`, `cfi` and `cff`.
   */
  const cashFlow = useMemo(() => {
    const current = consolidatedStatement(book.statements, companies, book.asOf, "full")
    const priorPeriod = shiftPeriod(book.asOf, -1)
    const prior = consolidatedStatement(book.statements, companies, priorPeriod, "full")
    if (!current) return null
    return cashBridge({
      openingCash: prior?.cash ?? current.cash - (current.cfo + current.cfi + current.cff),
      operatingTotal: current.cfo,
      investingTotal: current.cfi,
      financingTotal: current.cff,
      closingCash: current.cash,
    })
  }, [book, companies])

  /** What can be turned into cash, soonest first. Read from the close, never estimated. */
  const ladder = useMemo(() => {
    const buckets = aging(
      book.invoices.filter((invoice) => companies.some((company) => company.id === invoice.companyId)),
      book.asOf,
    )
    return liquidityLadder({
      available: snap.cash,
      next: buckets.current,
      month: buckets.d30,
      quarter: buckets.d60,
      locked: buckets.d61,
    })
  }, [book, companies, snap.cash])

  /**
   * Total HoldCo NAV, month by month, from the portfolio's own mark series.
   *
   * In HoldCo scope this is the daily/weekly mark-to-market series the portfolio
   * desk records, reduced to its last point in each month — the real Total HoldCo
   * NAV, not consolidated operating-company book equity. In a single-company scope
   * the panel falls back to that company's own shareholders' equity from the close,
   * and says so in its title.
   */
  const [navSeries, setNavSeries] = useState<{ period: string; nav: number }[] | null>(null)
  useEffect(() => {
    // Only a holdco-wide session reads the marked series. The reading is selected
    // by scope at render, so nothing has to be cleared here.
    if (!holdcoWide) return
    let cancelled = false
    fetch("/api/investments/snapshots?timeframe=ALL", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`NAV series failed (${response.status})`)
        return (await response.json()) as { series: { date: string; navCents: number }[] }
      })
      .then((body) => {
        if (cancelled) return
        const byMonth = new Map<string, { period: string; nav: number }>()
        for (const point of body.series) {
          byMonth.set(point.date.slice(0, 7), { period: point.date.slice(0, 7), nav: point.navCents / 100 })
        }
        setNavSeries([...byMonth.values()].sort((a, b) => a.period.localeCompare(b.period)))
      })
      .catch(() => {
        if (!cancelled) setNavSeries([])
      })
    return () => {
      cancelled = true
    }
  }, [holdcoWide])

  /** Shareholders' equity, month by month: the equity line of the consolidated statement. */
  const bookEquity = useMemo(() => {
    const periods = [...new Set(book.statements.map((statement) => statement.period))]
      .filter((period) => period <= book.asOf)
      .sort()
    return periods.flatMap((period) => {
      const statement = consolidatedStatement(book.statements, companies, period, "full")
      return statement ? [{ period, equity: statement.equity }] : []
    })
  }, [book, companies])

  /** The hero series for the scope: marked NAV for HoldCo, book equity for one company. */
  const equitySeries = holdcoWide ? navSeries ?? [] : bookEquity
  const equityKey = holdcoWide ? "nav" : "equity"

  /** The balance-sheet split the allocation ring draws: what the assets are made of. */
  const balance = useMemo(() => {
    const statement = consolidatedStatement(book.statements, companies, book.asOf, "full")
    return {
      cash: statement?.cash ?? 0,
      ar: statement?.ar ?? 0,
      inventory: statement?.inventory ?? 0,
      fixedAssets: statement?.fixedAssets ?? 0,
      intangibles: statement?.intangibles ?? 0,
      otherAssets: statement?.otherAssets ?? 0,
    }
  }, [book, companies])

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

  /** Month-over-month revenue heat: the same statement rows the table below reads. */
  const heat = useMemo(() => {
    const periods = [...new Set(book.statements.map((statement) => statement.period))]
      .filter((period) => period <= book.asOf)
      .sort()
      .slice(-7)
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
    <div className="pb-6">
      <div className="border-b border-border/80 bg-card/40">
        <div className="flex flex-wrap items-end justify-between gap-3 px-3 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <StatusPip tone={highAlerts ? "down" : "up"} live label={highAlerts ? "Elevated" : "Nominal"} />
              <Classification level="amber">Executive desk</Classification>
              <Classification>close {monthLabel(book.asOf)}</Classification>
            </div>
            <h1 className="mt-0.5 font-mono text-lg font-medium tracking-[0.08em] uppercase">Command</h1>
            <p className="max-w-3xl text-xs text-muted-foreground">
              {holdcoWide
                ? "Consolidated picture across every operating company in the portfolio. Subsidiary figures roll up at 100%."
                : "Your companies only. The wall hides the rest of the holding company, and every figure here is drawn from your own records."}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
              <span>{companies.length} companies</span>
              <span className="text-border">/</span>
              <span className={highAlerts ? "text-down" : ""}>{highAlerts} elevated</span>
              <span className="text-border">/</span>
              <span>{doing.length} in flight</span>
              {holdcoWide ? (
                <>
                  <span className="text-border">/</span>
                  <span>{openAsks(book.asks).length} open asks</span>
                </>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap border border-border">
              {(["1M", "Q", "3M", "6M", "12M", "ALL"] as Span[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={span === option}
                  onClick={() => setSpan(option)}
                  className={cn(
                    "px-2 py-1 font-mono text-[10px] tracking-wider",
                    span === option ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
            <Link
              href="/reports?template=equity-research"
              className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber/50 hover:text-amber"
              title="Open the report studio"
            >
              Export PDF
            </Link>
            <LockInButton />
            <OpsLink href="/operations/who">Team board</OpsLink>
          </div>
        </div>
        <Ticker items={ticker} />
      </div>

      <div className="grid gap-2 p-2 lg:p-3">
        <ReadoutStrip className="xl:grid-cols-8">
          <Readout label="Revenue" code="REV"
            value={<SettlingNumber value={compactMoney(snap.revenue, currency)}>{compactMoney(snap.revenue, currency)}</SettlingNumber>}
            sub={monthLabel(book.asOf)}
            delta={snap.momRevenue === null ? undefined : pct(snap.momRevenue)}
            tone={snap.momRevenue === null ? "neutral" : snap.momRevenue >= 0 ? "up" : "down"}
            accent={snap.momRevenue === null ? "muted" : snap.momRevenue >= 0 ? "up" : "down"}
          />
          <Readout label="Gross margin" code="GM" value={pct(snap.grossMargin)} sub={`${compactMoney(snap.grossProfit, currency)} gross profit`} />
          <Readout
            label="Net income"
            code="NI"
            value={compactMoney(snap.netIncome, currency)}
            sub={`${pct(snap.netMargin)} net margin`}
            delta={snap.momNetIncome === null ? undefined : pct(snap.momNetIncome)}
            tone={snap.netIncome < 0 ? "down" : snap.momNetIncome !== null && snap.momNetIncome >= 0 ? "up" : "neutral"}
            accent={snap.netIncome < 0 ? "down" : "up"}
          />
          <Readout label="Cash" code="CSH" value={compactMoney(snap.cash, currency)} sub={snap.runway === null ? "no burn" : `${snap.runway.toFixed(1)} mo runway`} accent="amber" />
          <Readout
            label="Receivables"
            code="AR"
            value={compactMoney(snap.ar, currency)}
            sub={`${compactMoney(snap.ap, currency)} payable`}
          />
          <Readout
            label="Owner earnings"
            code="OE"
            value={compactMoney(snap.ownerEarnings, currency)}
            sub={snap.returnOnCapital === null ? "no capital base" : `${pct(snap.returnOnCapital)} on capital`}
            tone={snap.ownerEarnings < 0 ? "down" : "neutral"}
          />
          <Readout
            label="Elevated"
            code="ALR"
            value={String(highAlerts)}
            sub={`${units.reduce((sum, unit) => sum + unit.alerts.length, 0)} alerts total`}
            tone={highAlerts ? "down" : "up"}
            accent={highAlerts ? "down" : "up"}
            glow
          />
          {holdcoWide ? (
            <Readout label="Open asks" code="ASK" value={String(options.length)} sub={`${money(book.capital.deployableCash, currency)} dry powder`} />
          ) : (
            <Readout label="In flight" code="OPS" value={String(doing.length)} sub="work items in progress" />
          )}
        </ReadoutStrip>

        {decision ? (
          <Link
            href={decision.href}
            className="wr-corners relative flex flex-wrap items-center justify-between gap-2 border border-amber/40 bg-card px-2.5 py-2 text-xs transition-colors hover:border-amber hover:text-amber"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Classification level="amber">Readout</Classification>
              <span className="truncate">{decision.sentence}</span>
            </span>
            <span className="shrink-0 font-mono text-[10px] tracking-wider text-amber uppercase">{decision.action}</span>
          </Link>
        ) : null}

        {holdcoWide ? (
          <Link
            href="/capital"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 border border-border bg-card/60 px-2.5 py-2 text-xs transition-colors hover:border-amber/50 hover:text-amber"
          >
            <Classification level="amber">Capital</Classification>
            <span>Dry powder {money(book.capital.deployableCash)}</span>
            <span>#1 {book.companies.find((company) => company.id === book.capital.priorityCompanyId)?.name ?? "None"}</span>
            <span>{openAsks(book.asks).length} open</span>
          </Link>
        ) : null}

        <PortfolioRadar book={book} />

        <div className="grid gap-2 xl:grid-cols-[1.15fr_1fr]">
          <PriorityQueue />
          <OpsFeed />
        </div>

        <div className="grid gap-2 xl:grid-cols-[1.55fr_1fr]">
          <PortfolioGrid book={book} currency={currency} holdcoWide={holdcoWide} />
          <div className="grid gap-2">
            <RiskBoard book={book} holdcoWide={holdcoWide} />
            {holdcoWide ? <Deployment book={book} currency={currency} holdcoWide={holdcoWide} /> : null}
          </div>
        </div>

        <div className={holdcoWide ? "grid gap-2 xl:grid-cols-[1.55fr_1fr]" : "grid gap-2"}>
          {holdcoWide ? <AllocationDesk book={book} currency={currency} holdcoWide={holdcoWide} options={options} /> : null}
          <AgentOps compact />
        </div>

        <OpsEssentials />

        <Lattice snap={snap} />

        <div className="grid gap-2 xl:grid-cols-[1.35fr_1fr]">
          <OpsPanel
            code="NAV"
            title={holdcoWide ? "Total HoldCo NAV · mark-to-market" : "Shareholders' Equity"}
            sub={
              holdcoWide
                ? "Every sleeve at the holdco's own share, marked to market, month by month. The window is yours to pick."
                : "This company's own shareholders' equity from the close, month by month. The window is yours to pick."
            }
            power
          >
            <HeroChartPanel
              data={equitySeries}
              dataKey={equityKey}
              name={holdcoWide ? "Total HoldCo NAV" : "Shareholders' Equity"}
              series={[{ key: equityKey, name: holdcoWide ? "Total HoldCo NAV" : "Shareholders' Equity", color: palette[0] }]}
              title={holdcoWide ? "Total HoldCo NAV" : "Shareholders' Equity"}
              code="NAV"
              asOf={book.asOf}
              initialTimeframe="1Y"
              exportName="holdco-nav"
              emptyLabel={holdcoWide ? "No recorded mark to value yet." : "No closed month to value yet."}
              sub={undefined}
            >
              {(points) => (
                <TermArea
                  data={points}
                  dataKey={equityKey}
                  name={holdcoWide ? "Total HoldCo NAV" : "Shareholders' Equity"}
                  height="h-44"
                  autoDirectionColor
                  endLabels={false}
                />
              )}
            </HeroChartPanel>
          </OpsPanel>

          <OpsPanel
            code="ALLOC"
            title={holdcoWide ? "Consolidated Asset Composition" : "Asset Composition"}
            sub={
              holdcoWide
                ? "What the consolidated balance sheet is made of at this close. Not the portfolio sleeve allocation."
                : "What this company's balance sheet is made of at this close."
            }
          >
            <TermDonut
              slices={allocationSlices([
                { label: "Cash", value: Math.max(0, balance.cash) },
                { label: "Receivables", value: Math.max(0, balance.ar) },
                { label: "Inventory", value: Math.max(0, balance.inventory) },
                { label: "Fixed assets", value: Math.max(0, balance.fixedAssets) },
                { label: "Intangibles", value: Math.max(0, balance.intangibles) },
                { label: "Other assets", value: Math.max(0, balance.otherAssets) },
              ])}
              totalLabel="Total assets"
              currency={currency}
              height={150}
            />
          </OpsPanel>
        </div>

        <div className="grid gap-2 xl:grid-cols-[1.35fr_1fr]">
          <OpsPanel code="CF" title="Cash Flow · Closed Month" sub="Opening cash, the three activities, and where the balance landed.">
            {cashFlow ? (
              <>
                <TermSankey
                  nodes={cashFlow.nodes}
                  links={cashFlow.links}
                  height={230}
                  currency={currency}
                  columnLabels={["Opening", "Activities", "Movement", "Closing"]}
                />
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 pt-1 font-mono text-[9.5px] text-muted-foreground">
                  <span>opening {formatValue(snap.cash - (cashFlow.gap || 0), "money", currency)}</span>
                  <span>·</span>
                  <span>closing {formatValue(snap.cash, "money", currency)}</span>
                  <span>·</span>
                  <span className={cashFlow.balanced ? "text-up" : "text-down"}>
                    {cashFlow.balanced ? "bridge ties" : `gap ${formatValue(cashFlow.gap, "money", currency)}`}
                  </span>
                </div>
              </>
            ) : (
              <p className="px-1 py-4 text-[11px] text-muted-foreground">No closed month to bridge yet.</p>
            )}
          </OpsPanel>

          <OpsPanel code="LIQ" title="Liquidity ladder" sub="What can be turned into cash, soonest first.">
            <TermBarList rows={ladder} kind="money" currency={currency} empty="Nothing liquid on this close." />
          </OpsPanel>
        </div>

        <div className="grid gap-2 xl:grid-cols-2">
          <OpsPanel code="P&L" title="Revenue and net income" sub="Both lines in dollars; read the pair together." power>
            {(() => {
              const last = series[series.length - 1]
              const prior = series[series.length - 2]
              return (
                <TermLine
                  dual
                  data={line}
                  series={[
                    { key: "Revenue", name: "Revenue", color: palette[0] },
                    { key: "Net income", name: "Net income", color: palette[1] },
                  ]}
                  frame={{
                    value: last ? formatValue(last.revenue, "money") : undefined,
                    delta: last && prior ? deltaOf(last.revenue, prior.revenue) : null,
                    deltaNote: "revenue vs the prior month",
                    exportName: "command-revenue-net-income",
                  }}
                />
              )
            })()}
          </OpsPanel>
          <OpsPanel code="CSH" title="Cash" sub="Closing cash at each month end.">
            {(() => {
              const last = series[series.length - 1]
              const prior = series[series.length - 2]
              return (
                <TermArea
                  data={series.map((point) => ({ period: point.period, cash: point.cash }))}
                  dataKey="cash"
                  name="Cash"
                  color={palette[0]}
                  autoDirectionColor
                  frame={{
                    value: last ? formatValue(last.cash, "money") : undefined,
                    delta: last && prior ? deltaOf(last.cash, prior.cash) : null,
                    deltaNote: "cash vs the prior month",
                    exportName: "command-cash",
                  }}
                />
              )
            })()}
          </OpsPanel>
          <OpsPanel code="BUD" title="Revenue versus budget" sub="The budget bar sits beside the actual, never on top of it.">
            <TermBars
              data={budget}
              series={[
                { key: "Actual", name: "Actual", color: palette[0] },
                { key: "Budget", name: "Budget", color: palette[2] },
              ]}
              frame={{ exportName: "command-revenue-versus-budget", delta: null }}
            />
          </OpsPanel>
          <OpsPanel code="COST" title="Cost mix" sub="Every dollar of cost, stacked to total cost.">
            <TermStacked
              data={costs}
              series={[
                { key: "COGS", name: "COGS", color: palette[2] },
                { key: "Payroll", name: "Payroll", color: palette[0] },
                { key: "Marketing", name: "Marketing", color: palette[3] },
                { key: "G&A", name: "G&A", color: palette[5] },
                { key: "Other", name: "Other", color: palette[6] },
              ]}
              frame={{ exportName: "command-cost-mix" }}
            />
          </OpsPanel>
          <OpsPanel code="MIX" title="Revenue by company">
            <TermHBar data={contribution} frame={{ exportName: "command-revenue-by-company" }} />
          </OpsPanel>
          <OpsPanel
            code="ALR"
            title={`Alerts · ${risks.length}`}
            action={<OpsLink href="/alerts">Open alerts</OpsLink>}
          >
            {risks.length === 0 ? <p className="px-1 py-3 text-[11px] text-muted-foreground">No alerts on this close.</p> : null}
            <div className="flex flex-col">
              {risks.slice(0, 6).map((alert) => (
                <Link
                  key={alert.id}
                  href={alertHref(alert.href, alert.companyId, holdcoWide)}
                  className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 border-b border-border/70 py-1.5 text-xs last:border-b-0 hover:bg-muted"
                >
                  <span
                    className={cn(
                      "border px-1 font-mono text-[9px] tracking-[0.1em] uppercase",
                      alert.severity === "high" ? "border-down/50 text-down" : "border-amber/50 text-amber",
                    )}
                  >
                    {alert.severity === "high" ? "high" : "watch"}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[9.5px] text-muted-foreground">{alert.companyName}</span>
                    {alert.title}
                  </span>
                </Link>
              ))}
            </div>
          </OpsPanel>
        </div>

        <OpsPanel code="MOM" title="Revenue growth · month over month" sub="Green is up, red is down, and the shading tracks the size of the move.">
          <TermHeatmap rows={heat.rows} columns={heat.columns} />
        </OpsPanel>

        <div className={holdcoWide ? "grid gap-2 lg:grid-cols-[1.3fr_0.7fr]" : "grid gap-2"}>
          {holdcoWide ? (
            <OpsPanel
              code="HLD"
              title="Holdings"
              bodyClassName="p-0"
              action={<OpsLink href="/holdings">Open</OpsLink>}
            >
              <HoldingsTree compact />
            </OpsPanel>
          ) : null}
          <OpsPanel
            code="WRK"
            title="Workload by Person & Agent"
            action={<OpsLink href="/operations/who">Board</OpsLink>}
          >
            {doing.length === 0 ? <p className="px-1 py-3 text-[11px] text-muted-foreground">Nothing is in progress.</p> : null}
            {doing.slice(0, 8).map((item) => {
              const person = book.people.find((worker) => worker.id === item.assigneeId)
              const company = book.companies.find((row) => row.id === item.companyId)
              return (
                <div key={item.id} className="border-b border-border/60 py-1.5 text-xs last:border-b-0">
                  <div className="truncate">{item.title}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {person?.name ?? "Unassigned"} · {person?.kind ?? "—"} · {company?.name}
                  </div>
                </div>
              )
            })}
          </OpsPanel>
        </div>

        <OpsPanel code="CLOSE" title="Latest Month, by Company" bodyClassName="p-0" power>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
                  {["Company", "Status", "Revenue", "Margin", "Net", "Return", "12M"].map((header, index) => (
                    <th
                      key={header}
                      className={`border-b border-border bg-card px-2 py-1.5 font-medium whitespace-nowrap ${index >= 2 && index <= 5 ? "text-right" : "text-left"}`}
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {units.map((unit, index) => {
                  const statement = statementAt(book.statements, unit.company.id, book.asOf)
                  const pnl = statement ? derivePnl(statement) : null
                  return (
                    <tr
                      key={unit.company.id}
                      className={`border-b border-border/60 hover:bg-muted ${index % 2 === 1 ? "bg-foreground/[0.015]" : ""} ${unit.highAlerts ? "border-l-2 border-l-down" : ""}`}
                    >
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        <Link className="hover:text-amber" href={`/companies/${unit.company.id}`}>
                          {unit.company.name}
                        </Link>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[10px]">{HEALTH_LABEL[unit.company.health]}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">{pnl ? money(pnl.revenue) : "—"}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">{pnl ? pct(pnl.grossMargin) : "—"}</td>
                      <td className={`px-2 py-1.5 text-right font-mono tabular-nums ${pnl && pnl.netIncome < 0 ? "text-down" : "text-up"}`}>
                        {pnl ? money(pnl.netIncome) : "—"}
                      </td>
                      <td className={`px-2 py-1.5 text-right font-mono tabular-nums ${unit.clearsHurdle === false ? "text-down" : unit.clearsHurdle ? "text-up" : "text-muted-foreground"}`}>
                        {unit.returnOnCapital === null ? "—" : pct(unit.returnOnCapital)}
                      </td>
                      <td className="px-2 py-1.5">
                        <Spark data={sparkline(book, unit.company.id)} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </OpsPanel>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border border-border/70 bg-card/40 px-2.5 py-1.5 font-mono text-[9px] text-muted-foreground">
          <span className="tracking-[0.2em] text-amber uppercase">Sources</span>
          <span>close {book.asOf}</span>
          <span>·</span>
          <span>{book.statements.length} statement months</span>
          <span>·</span>
          <span>{book.companies.length} companies</span>
          <span>·</span>
          <span>alerts derived from the close</span>
          <span className="ml-auto">{todayISO()}</span>
        </div>
      </div>
    </div>
  )
}

/**
 * The Lock-In switch on the Command page. The header carries the same control;
 * this one is where the reader already is, so engaging focus does not require
 * reaching for the chrome.
 */
function LockInButton() {
  const hud = useHud()
  const open = hud.payload?.priorities.items.length ?? 0
  return (
    <button
      type="button"
      onClick={() => hud.setLockIn(true, "header")}
      aria-keyshortcuts="Shift+L"
      title="Lock In — focused work mode (Shift L)"
      className="flex items-center gap-1.5 border border-amber/50 px-2 py-1 font-mono text-[10px] tracking-[0.14em] text-amber uppercase hover:bg-amber/10"
    >
      <span className="size-1.5 rounded-full bg-amber" aria-hidden />
      Lock in
      {open ? <span className="tabular-nums text-amber/80">{open}</span> : null}
      <span className="hidden text-[8.5px] text-muted-foreground sm:inline">⇧L</span>
    </button>
  )
}
