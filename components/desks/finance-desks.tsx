"use client"

import Link from "next/link"
import { useState, type ReactNode } from "react"
import { TermBars, TermCombo, TermHBar, TermLine, TermSmallMultiples, TermStacked, TermWaterfall, usePalette } from "@/components/charts/charts"
import { csvOfTable, deltaOf, formatValue, tableRows } from "@/lib/chart-model"
import {
  BankDialog,
  BillDialog,
  ConfirmDialog,
  CustomerDialog,
  DealDialog,
  InvoiceDialog,
  ProductDialog,
  StatementDialog,
  VendorDialog,
} from "@/components/dialogs/editors"
import { Button } from "@/components/ui/button"
import { BiAskButton } from "@/components/bi/ask-button"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { useSavedViews } from "@/lib/views-hook"
import { Empty, MiniActions, Num, PageHead, Panel, SpanToggle, StatementTable, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { projectRows } from "@/lib/grain"
import { aging, balanceTotals, budgetPnl, derivePnl, statementAt, waterfall, windowPeriods } from "@/lib/metrics"
import { compactMoney, money as formatMoney, monthLabel, pct } from "@/lib/format"
import { usePortfolio } from "@/lib/store"
import { useScopedBook } from "@/lib/scope"
import type { Span } from "@/lib/types"
import { companySeries, seriesFor } from "@/lib/view"
import { live } from "@/lib/archive"

function useSpan() {
  const [span, setSpan] = useState<Span>("12M")
  return { span, setSpan }
}

export function StatementsDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const palette = usePalette()
  const remove = usePortfolio((state) => state.deleteStatement)
  const draftMonth = usePortfolio((state) => state.draftMonth)
  const { span, setSpan } = useSpan()
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const company = book.companies.find((item) => item.id === companyId)
  const companies = company ? [company] : book.companies
  const series = seriesFor(book, companies, span, "full")
  const latest = company ? statementAt(book.statements, company.id, book.asOf) : null
  const pnl = latest ? derivePnl(latest) : null
  const budget = latest ? budgetPnl(latest) : null
  const rows = book.statements
    .filter((statement) => !companyId || statement.companyId === companyId)
    .filter((statement) => statement.period <= book.asOf)
    .sort((a, b) => b.period.localeCompare(a.period) || a.companyId.localeCompare(b.companyId))

  /**
   * A period-by-period P&L, the way the reference builds read a statement: one
   * column per closed month with a total on the right. Portfolio-only, because a
   * single company already has its own three-statement block below.
   */
  const monthly = (() => {
    const periods = windowPeriods([...new Set(book.statements.map((statement) => statement.period))], book.asOf, span).slice(-6)
    const cells = periods.map((period) => {
      const statement = companies.length === 1 ? statementAt(book.statements, companies[0].id, period) : null
      if (companies.length === 1) return statement ? derivePnl(statement) : null
      const parts = companies
        .map((entry) => statementAt(book.statements, entry.id, period))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      if (!parts.length) return null
      return derivePnl({
        revenue: parts.reduce((sum, part) => sum + part.revenue, 0),
        cogs: parts.reduce((sum, part) => sum + part.cogs, 0),
        payroll: parts.reduce((sum, part) => sum + part.payroll, 0),
        marketing: parts.reduce((sum, part) => sum + part.marketing, 0),
        ga: parts.reduce((sum, part) => sum + part.ga, 0),
        otherOpex: parts.reduce((sum, part) => sum + part.otherOpex, 0),
        interest: parts.reduce((sum, part) => sum + part.interest, 0),
        tax: parts.reduce((sum, part) => sum + part.tax, 0),
      })
    })
    return { periods, cells }
  })()

  const statementRows = (() => {
    const sumKey = (key: "revenue" | "cogs" | "grossProfit" | "payroll" | "marketing" | "ga" | "otherOpex" | "operatingIncome" | "interest" | "tax" | "netIncome") =>
      monthly.cells.reduce((total, cell) => total + (cell ? (cell[key] as number) : 0), 0)
    const money = (key: Parameters<typeof sumKey>[0]) => {
      const values: Record<string, ReactNode> = {}
      monthly.periods.forEach((period, index) => {
        const cell = monthly.cells[index]
        values[period] = cell ? <span>{formatMoney(cell[key] as number)}</span> : "—"
      })
      values.total = <span>{formatMoney(sumKey(key))}</span>
      return values
    }
    const grossProfit = sumKey("grossProfit")
    const revenue = sumKey("revenue")
    return [
      { label: "Revenue", values: money("revenue"), kind: "line" as const },
      { label: "Cost of revenue", values: money("cogs"), kind: "line" as const },
      { label: "Gross profit", values: money("grossProfit"), kind: "subtotal" as const },
      {
        label: "Gross margin",
        values: {
          ...Object.fromEntries(
            monthly.periods.map((period, index) => [period, monthly.cells[index] ? pct(monthly.cells[index]!.grossMargin) : "—"]),
          ),
          total: revenue ? pct(grossProfit / revenue) : "—",
        },
        kind: "memo" as const,
      },
      { label: "Payroll", values: money("payroll"), kind: "line" as const },
      { label: "Marketing", values: money("marketing"), kind: "line" as const },
      { label: "G&A", values: money("ga"), kind: "line" as const },
      { label: "Other opex", values: money("otherOpex"), kind: "line" as const },
      { label: "Operating income", values: money("operatingIncome"), kind: "total" as const },
      { label: "Interest", values: money("interest"), kind: "line" as const },
      { label: "Tax", values: money("tax"), kind: "line" as const },
      { label: "Net income", values: money("netIncome"), kind: "net" as const },
    ]
  })()

  const body = company ? (
    <div className="grid gap-2">
      {embedded ? (
        <div className="flex justify-end">
          <SpanToggle value={span} onChange={setSpan} />
        </div>
      ) : null}
      <div className="grid gap-2 xl:grid-cols-2">
        <Panel title="Revenue and margin" sub="Bars are revenue, the line is gross margin on the right axis.">
          {(() => {
            const rows = series.slice(-12).map((point) => ({ period: point.period, revenue: point.revenue, grossMargin: point.grossMargin }))
            const last = rows[rows.length - 1]
            const prior = rows[rows.length - 2]
            return (
              <TermCombo
                data={rows}
                frame={{
                  title: "Revenue and margin",
                  value: last ? formatValue(last.revenue, "money") : undefined,
                  delta: last && prior ? deltaOf(last.revenue, prior.revenue) : null,
                  deltaNote: "revenue vs the prior month",
                  exportName: "statements-revenue-margin",
                  table: (
                    <table className="w-full border-collapse text-[11px]">
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.period} className="border-b border-border/60 last:border-0">
                            <td className="px-1 py-0.5 font-mono">{row.period}</td>
                            <td className="px-1 py-0.5 text-right font-mono tabular-nums">{formatValue(row.revenue, "money")}</td>
                            <td className="px-1 py-0.5 text-right font-mono tabular-nums text-muted-foreground">{formatValue(row.grossMargin, "percent")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ),
                  csv: csvOfTable(tableRows(rows, [{ key: "revenue", name: "Revenue" }, { key: "grossMargin", name: "Gross margin" }], "money")),
                }}
                height="h-52"
              />
            )
          })()}
        </Panel>
        <Panel title="Revenue to net income" sub="Each step carries the running total; green adds, red takes away.">
          {pnl ? (
            <TermWaterfall
              data={waterfall(pnl)}
              height="h-52"
              frame={{
                title: "P&L bridge",
                value: formatValue(pnl.netIncome, "money"),
                exportName: "statements-bridge",
                height: "h-52",
              }}
            />
          ) : (
            <Empty>Enter a statement for {book.asOf}.</Empty>
          )}
        </Panel>
        <Panel title="Revenue versus costs">
          <TermBars
            data={series.map((point) => ({ period: point.period, Revenue: point.revenue, Costs: point.costs }))}
            series={[
              { key: "Revenue", name: "Revenue", color: palette[0] },
              { key: "Costs", name: "Costs", color: palette[4] },
            ]}
            frame={{ title: "Revenue versus costs", exportName: "statements-revenue-costs", height: "h-52" }}
            height="h-52"
          />
        </Panel>
        <Panel title="Cost mix" sub="Stacked to total cost for each month.">
          <TermStacked
            data={series.map((point) => ({ period: point.period, COGS: point.cogs, Payroll: point.payroll, Marketing: point.marketing, "G&A": point.ga, Other: point.otherOpex }))}
            series={[
              { key: "COGS", name: "COGS", color: palette[2] },
              { key: "Payroll", name: "Payroll", color: palette[0] },
              { key: "Marketing", name: "Marketing", color: palette[3] },
              { key: "G&A", name: "G&A", color: palette[5] },
              { key: "Other", name: "Other", color: palette[6] },
            ]}
            frame={{ title: "Cost mix", exportName: "statements-cost-mix", height: "h-52" }}
            height="h-52"
          />
        </Panel>
      </div>
      {latest && pnl && budget ? (
        <div className="grid gap-2 lg:grid-cols-3">
          <Panel title={`P&L · ${book.asOf}`} sub="Actual beside budget." bodyClassName="p-0">
            <StatementLines
              rows={[
                ["Revenue", pnl.revenue, budget.revenue],
                ["COGS", pnl.cogs, budget.cogs],
                ["Gross profit", pnl.grossProfit, budget.grossProfit],
                ["Opex", pnl.opex, budget.opex],
                ["Operating income", pnl.operatingIncome, budget.operatingIncome],
                ["Interest", pnl.interest, budget.interest],
                ["Tax", pnl.tax, budget.tax],
                ["Net income", pnl.netIncome, budget.netIncome],
              ]}
              budgetLabel="Budget"
            />
          </Panel>
          <Panel title="Balance sheet" sub="Assets, liabilities, equity." bodyClassName="p-0">
            <StatementLines
              rows={[
                ["Cash", latest.cash],
                ["Receivables", latest.ar],
                ["Inventory", latest.inventory],
                ["Other assets", latest.otherAssets],
                ["Fixed assets", latest.fixedAssets],
                ["Intangibles", latest.intangibles],
                ["Payables", latest.ap],
                ["Accrued", latest.accrued],
                ["Short debt", latest.shortDebt],
                ["Long debt", latest.longDebt],
                ["Equity", latest.equity],
              ]}
              note={`Balance gap ${formatMoney(balanceTotals(latest).gap)}`}
            />
          </Panel>
          <Panel title="Cash flow" bodyClassName="p-0">
            <StatementLines
              rows={[
                ["Operations", latest.cfo],
                ["Investing", latest.cfi],
                ["Financing", latest.cff],
                ["Net change", latest.cfo + latest.cfi + latest.cff],
              ]}
            />
          </Panel>
        </div>
      ) : (
        <Empty>No closed month for {book.asOf}. Add a statement to fill the books.</Empty>
      )}
    </div>
  ) : (
    <div className="grid gap-2">
      {embedded ? (
        <div className="flex justify-end">
          <SpanToggle value={span} onChange={setSpan} />
        </div>
      ) : null}
      <Panel title="Net income" sub="Portfolio net income for the selected window.">
        <TermLine
          data={series.map((point) => ({ period: point.period, "Net income": point.netIncome }))}
          series={[{ key: "Net income", name: "Portfolio net income", color: palette[1] }]}
          zeroLine
        />
      </Panel>
      <Panel title="Month by month" sub="Every closed month in the window, with a total column on the right." bodyClassName="p-0">
        <StatementTable
          columns={[
            ...monthly.periods.map((period) => ({ key: period, label: monthLabel(period) })),
            { key: "total", label: "Total", note: "Sum across the months shown." },
          ]}
          rows={statementRows}
        />
      </Panel>
      <Panel title="Net income by company" sub="Small multiples on one shared scale, so a taller line is a bigger number rather than a differently scaled one.">
        <TermSmallMultiples
          panels={book.companies.map((item) => ({
            name: item.name,
            note: compactMoney(statementAt(book.statements, item.id, book.asOf)?.revenue ?? 0),
            data: companySeries(book, item.id, span).map((point) => ({ period: point.period, NI: point.netIncome })),
          }))}
          dataKey="NI"
          label="Net income"
          color={palette[1]}
          columns={3}
          frame={{
            title: "Net income by company",
            exportName: "statements-net-income-small-multiples",
          }}
        />
      </Panel>
    </div>
  )

  const latestMonths = rows.filter((statement) => statement.period === book.asOf)
  const totalRevenue = latestMonths.reduce((sum, statement) => sum + statement.revenue, 0)
  const totalNet = latestMonths.reduce((sum, statement) => sum + derivePnl(statement).netIncome, 0)

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Books"
          title="Statements"
          job="Read the closed month against the budget."
          lede="Closed months are the source of truth. 1M is daily and quarter is weekly; both add back to the month. Budget sits beside actuals."
          actions={
            <>
              <BiAskButton question={company ? `Margin trend for ${company.name} last 12 months` : "Compare expenses YTD across the companies"} />
              <SpanToggle value={span} onChange={setSpan} />
            </>
          }
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? null : (
          <StatStrip>
            <Stat label="Revenue" value={<span className="font-mono tabular-nums">{compactMoney(totalRevenue)}</span>} sub={monthLabel(book.asOf)} />
            <Stat label="Net income" value={<span className="font-mono tabular-nums">{compactMoney(totalNet)}</span>} sub={`${pct(totalRevenue ? totalNet / totalRevenue : 0)} margin`} />
            <Stat label="Months on the books" value={String(new Set(rows.map((row) => row.period)).size)} sub={`${rows.length} company months`} />
            <Stat label="Companies" value={String(companies.length)} sub={company ? "single company" : "whole portfolio"} />
            <Stat
              label="Gross margin"
              value={<span className="font-mono tabular-nums">{pct(series.at(-1)?.grossMargin ?? 0)}</span>}
              sub="latest closed month"
            />
            <Stat label="Window" value={span} sub={`${series.length} points`} />
          </StatStrip>
        )}
        {company ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => draftMonth(company.id)}>
              Draft next month
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setEditId(null)
                setOpen(true)
              }}
            >
              Add month
            </Button>
          </div>
        ) : null}
        {body}
        <Panel
          title={company ? "Months" : "Portfolio months"}
          sub="Newest first. Edit rewrites the month in place."
          bodyClassName="p-0"
          action={
            company ? (
              <Button
                size="xs"
                onClick={() => {
                  setEditId(null)
                  setOpen(true)
                }}
              >
                Add month
              </Button>
            ) : undefined
          }
        >
          <TermTable
            rows={rows}
            empty="No statements yet."
            getKey={(row) => row.id}
            dense
            maxHeight={360}
            columns={[
              { key: "period", header: "Period", render: (row) => <span className="font-mono">{row.period}</span> },
              { key: "co", header: "Company", render: (row) => book.companies.find((item) => item.id === row.companyId)?.name ?? "—" },
              { key: "rev", header: "Revenue", align: "right", render: (row) => <Num value={row.revenue} /> },
              { key: "ni", header: "Net", align: "right", render: (row) => <Num value={derivePnl(row).netIncome} signed /> },
              { key: "gm", header: "GM", align: "right", render: (row) => pct(derivePnl(row).grossMargin) },
              {
                key: "act",
                header: "",
                align: "right",
                render: (row) =>
                  company ? (
                    <MiniActions
                      onEdit={() => {
                        setEditId(row.id)
                        setOpen(true)
                      }}
                      onDelete={() => setConfirm(row.id)}
                    />
                  ) : null,
              },
            ]}
          />
        </Panel>
      </div>
      {company && open ? (
        <StatementDialog open onOpenChange={setOpen} companyId={company.id} initial={book.statements.find((row) => row.id === editId) ?? null} />
      ) : null}
      <ConfirmDialog
        open={Boolean(confirm)}
        title="Remove this month?"
        body="The chart history for that period goes with it."
        onOpenChange={() => setConfirm(null)}
        onConfirm={() => confirm && remove(confirm)}
      />
    </div>
  )
}

function StatementLines({ rows, note, budgetLabel }: { rows: [string, number, number?][]; note?: string; budgetLabel?: string }) {
  const hasBudget = rows.some((row) => row[2] !== undefined)
  return (
    <table className="w-full border-collapse text-xs">
      {hasBudget ? (
        <thead>
          <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
            <th className="border-b border-border px-2 py-1 text-left font-medium">Line</th>
            <th className="border-b border-border px-2 py-1 text-right font-medium">Actual</th>
            <th className="border-b border-border px-2 py-1 text-right font-medium">{budgetLabel ?? "Plan"}</th>
          </tr>
        </thead>
      ) : null}
      <tbody>
        {rows.map(([label, actual, plan], index) => (
          <tr key={label} className={`border-b border-border/60 ${index % 2 === 1 ? "bg-foreground/[0.015]" : ""}`}>
            <td className="px-2 py-1 text-muted-foreground">{label}</td>
            <td className="px-2 py-1 text-right">
              <Num value={actual} signed />
            </td>
            {plan !== undefined ? (
              <td className="px-2 py-1 text-right text-muted-foreground">
                <Num value={plan} />
              </td>
            ) : hasBudget ? (
              <td className="px-2 py-1 text-right text-muted-foreground">—</td>
            ) : null}
          </tr>
        ))}
      </tbody>
      {note ? <caption className="px-2 py-1 text-left text-[10px] text-muted-foreground caption-bottom">{note}</caption> : null}
    </table>
  )
}

export function RevenueDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const palette = usePalette()
  const { span, setSpan } = useSpan()
  const [productOpen, setProductOpen] = useState(false)
  const [dealOpen, setDealOpen] = useState(false)
  const [sheet, setSheet] = useState<Record<string, unknown> | null>(null)
  const companies = book.companies.filter((company) => !companyId || company.id === companyId)
  const ids = new Set(companies.map((company) => company.id))
  const periods = windowPeriods([...new Set(book.statements.map((statement) => statement.period))], book.asOf, span)
  // A product line is part of the revenue history rather than a list row, so it is
  // never archived: the trend has to keep reading it.
  const lines = book.productLines.filter((line) => ids.has(line.companyId))
  const stacked = projectRows(
    periods.map((period) => {
      const values: Record<string, number> = {}
      if (companyId) {
        for (const line of lines) values[line.name] = line.monthly.find((month) => month.period === period)?.revenue ?? 0
      } else {
        for (const company of companies) values[company.name] = statementAt(book.statements, company.id, period)?.revenue ?? 0
      }
      return { period, values }
    }),
    span,
    book.asOf,
  ).map((row) => ({ period: row.period, ...row.values }))
  const series = (companyId ? lines.map((line) => line.name) : companies.map((company) => company.name)).map((name, index) => ({
    key: name,
    name,
    color: palette[index % palette.length],
  }))
  const invoices = book.invoices.filter((invoice) => ids.has(invoice.companyId) && invoice.status !== "draft")
  const byCustomer = new Map<string, number>()
  for (const invoice of invoices) byCustomer.set(invoice.customerId, (byCustomer.get(invoice.customerId) ?? 0) + invoice.amount)
  const concentration = [...byCustomer.entries()]
    .map(([id, value]) => ({ name: book.customers.find((customer) => customer.id === id)?.name ?? "Customer", value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8)
  const stages = ["lead", "qualified", "proposal", "negotiation", "won", "lost"]
  const pipeline = stages.map((stage) => ({
    name: stage,
    value: book.deals.filter((deal) => ids.has(deal.companyId) && deal.stage === stage).reduce((sum, deal) => sum + deal.amount, 0),
  }))
  const latestPeriod = periods.at(-1)
  const latestRevenue = latestPeriod
    ? companies.reduce((sum, company) => sum + (statementAt(book.statements, company.id, latestPeriod)?.revenue ?? 0), 0)
    : 0
  const topShare = concentration.length && latestRevenue ? concentration[0].value / concentration[0].value : 0

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Books"
          title="Revenue"
          job="See the product mix and whether buyers came back."
          lede="Product mix, customer concentration, and the open pipeline."
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? null : (
          <StatStrip>
            <Stat label="Revenue" value={<span className="font-mono tabular-nums">{compactMoney(latestRevenue)}</span>} sub={latestPeriod ? monthLabel(latestPeriod) : "no close"} />
            <Stat label="Product lines" value={String(lines.length)} sub={companyId ? "this company" : "across the portfolio"} />
            <Stat label="Customers" value={String(byCustomer.size)} sub="with a live invoice" />
            <Stat label="Pipeline" value={<span className="font-mono tabular-nums">{compactMoney(book.deals.filter((deal) => ids.has(deal.companyId) && deal.stage !== "lost").reduce((sum, deal) => sum + deal.amount, 0))}</span>} sub={`${book.deals.filter((deal) => ids.has(deal.companyId) && deal.stage === "won").length} won`} />
            <Stat label="Largest customer" value={concentration[0]?.name ?? "—"} sub={<span className="font-mono">{compactMoney(concentration[0]?.value ?? 0)}</span>} />
            <Stat label="Top share" value={pct(topShare)} sub="of invoiced revenue" />
          </StatStrip>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <SpanToggle value={span} onChange={setSpan} />
          </div>
          <div className="flex flex-wrap gap-2">
            {companyId ? (
              <Button size="sm" variant="outline" onClick={() => setProductOpen(true)}>
                Add product line
              </Button>
            ) : null}
            <Button size="sm" onClick={() => setDealOpen(true)}>
              Add deal
            </Button>
          </div>
        </div>
        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title={companyId ? "Revenue by product" : "Revenue by company"} sub="Stacked, so the total height is total revenue.">
            {series.length === 0 ? <Empty>No product lines yet.</Empty> : <TermStacked area data={stacked} series={series} />}
          </Panel>
          <Panel title="Customer concentration" sub="Invoiced, excluding drafts.">
            <TermHBar data={concentration} color={palette[3]} />
          </Panel>
          <Panel title="Pipeline by stage" sub="Deal value sitting in each stage.">
            <TermHBar data={pipeline} color={palette[0]} />
          </Panel>
          <Panel title="Deals" bodyClassName="p-0">
            <TermTable
              rows={live(book.deals).filter((deal) => ids.has(deal.companyId))}
              getKey={(row) => row.id}
              empty="No deals yet."
              dense
              columns={[
                { key: "name", header: "Deal", render: (row) => row.name },
                { key: "co", header: "Company", render: (row) => book.companies.find((company) => company.id === row.companyId)?.name ?? "—" },
                { key: "stage", header: "Stage", render: (row) => <Tag tone={row.stage === "won" ? "up" : row.stage === "lost" ? "down" : "info"}>{row.stage}</Tag> },
                { key: "amt", header: "Amount", align: "right", render: (row) => <Num value={row.amount} /> },
                { key: "close", header: "Close", align: "right", render: (row) => row.expectedClose },
                {
                  key: "act",
                  header: "",
                  align: "right",
                  csv: false,
                  render: (row) => <EditButton collection="deals" companyId={row.companyId} label="Edit" onClick={() => setSheet({ ...row })} />,
                },
              ]}
            />
          </Panel>
        </div>
        {lines.length ? (
          <Panel title="Retention by product" sub="The bar is the retention rate; the bet sits underneath.">
            <div className="grid gap-2 md:grid-cols-2">
              {lines.map((line) => (
                <div key={line.id} className="text-xs">
                  <div className="flex justify-between gap-2">
                    <span>{line.name}</span>
                    <span className="font-mono tabular-nums text-muted-foreground">{line.retention === undefined ? "—" : `${Math.round(line.retention * 100)}%`}</span>
                  </div>
                  <div className="mt-1 h-1.5 bg-border">
                    <div className="h-full bg-amber" style={{ width: `${Math.min(100, (line.retention ?? 0) * 100)}%` }} />
                  </div>
                  {line.bet ? <p className="mt-1 text-muted-foreground">{line.bet}</p> : null}
                </div>
              ))}
            </div>
          </Panel>
        ) : null}
      </div>
      {companyId && productOpen ? <ProductDialog open companyId={companyId} onOpenChange={setProductOpen} /> : null}
      {dealOpen ? <DealDialog open companyId={companyId} onOpenChange={setDealOpen} /> : null}
      {sheet ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection="deals"
          record={sheet}
          companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
          singular="deal"
          description="A deal's stage and amount are inputs. The weighted pipeline is computed from them and is read-only."
          order={["name", "stage", "amount", "probability", "expectedClose", "customerName", "ownerId"]}
        />
      ) : null}
    </div>
  )
}

export function ReceivablesDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const palette = usePalette()
  const removeInvoice = usePortfolio((state) => state.deleteInvoice)
  const removeCustomer = usePortfolio((state) => state.deleteCustomer)
  const [invoiceOpen, setInvoiceOpen] = useState(false)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [confirm, setConfirm] = useState<{ title: string; body: string; run: () => void } | null>(null)
  const [sheet, setSheet] = useState<{ collection: "customers" | "invoices"; record: Record<string, unknown> } | null>(null)
  const views = useSavedViews("/customers")
  const invoices = book.invoices.filter((invoice) => !companyId || invoice.companyId === companyId)
  const buckets = aging(invoices, book.asOf)
  const data = [
    { name: "Current", value: buckets.current },
    { name: "1–30", value: buckets.d30 },
    { name: "31–60", value: buckets.d60 },
    { name: "61+", value: buckets.d61 },
  ]
  const overdue = invoices.filter((invoice) => invoice.status === "overdue")

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Books"
          title="Customers"
          job="See who owes the companies."
          lede="Aging is measured against the as-of month end. Paid and draft invoices stay off the chart."
          actions={
            <>
              <Button size="sm" variant="outline" onClick={() => setCustomerOpen(true)}>
                Add customer
              </Button>
              <Button size="sm" onClick={() => setInvoiceOpen(true)}>
                Add invoice
              </Button>
            </>
          }
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setCustomerOpen(true)}>
              Add customer
            </Button>
            <Button size="sm" onClick={() => setInvoiceOpen(true)}>
              Add invoice
            </Button>
          </div>
        ) : null}
        {embedded ? null : (
          <StatStrip>
            <Stat label="Open" value={<span className="font-mono tabular-nums">{formatMoney(buckets.total)}</span>} sub={`${invoices.length} invoices`} />
            <Stat label="Past due" value={<span className="font-mono tabular-nums text-down">{formatMoney(buckets.pastDue)}</span>} sub={`${overdue.length} marked overdue`} />
            <Stat label="Current" value={<span className="font-mono tabular-nums">{formatMoney(buckets.current)}</span>} sub="not yet due" />
            <Stat label="61+ days" value={<span className="font-mono tabular-nums">{formatMoney(buckets.d61)}</span>} sub="the oldest bucket" />
            <Stat label="Customers" value={String(book.customers.filter((customer) => !companyId || customer.companyId === companyId).length)} sub="on the register" />
            <Stat label="As of" value={monthLabel(book.asOf)} sub="aging cut-off" />
          </StatStrip>
        )}
        <Panel title={`Aging · ${formatMoney(buckets.total)} open`} sub="Current sits first; the buckets to the right are progressively later.">
          <TermHBar data={data} color={palette[4]} />
        </Panel>
        <Panel title="Invoices" sub="Drafts and paid rows stay in the register even when they are off the aging chart." bodyClassName="p-0">
          <TermTable
            rows={live(invoices)}
            empty="No invoices yet. Add a customer, then an invoice."
            getKey={(row) => row.id}
            dense
            maxHeight={360}
            columns={[
              { key: "num", header: "Invoice", render: (row) => <span className="font-mono">{row.number}</span> },
              { key: "co", header: "Company", render: (row) => book.companies.find((item) => item.id === row.companyId)?.name ?? "—" },
              { key: "cu", header: "Customer", render: (row) => book.customers.find((item) => item.id === row.customerId)?.name ?? "—" },
              { key: "due", header: "Due", render: (row) => <span className="font-mono">{row.due}</span> },
              { key: "amt", header: "Amount", align: "right", render: (row) => <Num value={row.amount} /> },
              {
                key: "st",
                header: "Status",
                render: (row) => <Tag tone={row.status === "overdue" ? "down" : row.status === "paid" ? "up" : "neutral"}>{row.status}</Tag>,
              },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                render: (row) => (
                  <span className="flex items-center justify-end gap-1">
                    <EditButton collection="invoices" companyId={row.companyId} label="Edit" onClick={() => setSheet({ collection: "invoices", record: { ...row } })} />
                    <Button size="xs" variant="ghost" className="text-down" onClick={() => setConfirm({ title: "Remove invoice?", body: row.number, run: () => removeInvoice(row.id) })}>
                      Del
                    </Button>
                  </span>
                ),
              },
            ]}
            views={views}
          />
        </Panel>
        <Panel title="Customers" bodyClassName="p-0">
          <TermTable
            rows={live(book.customers).filter((customer) => !companyId || customer.companyId === companyId)}
            empty="No customers yet."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "name", header: "Customer", render: (row) => row.name },
              { key: "seg", header: "Segment", render: (row) => row.segment },
              { key: "since", header: "Since", render: (row) => <span className="font-mono">{row.since}</span> },
              {
                key: "co",
                header: "Company",
                render: (row) => (
                  <Link className="hover:text-amber" href={`/companies/${row.companyId}?tab=receivables`}>
                    {book.companies.find((item) => item.id === row.companyId)?.name}
                  </Link>
                ),
              },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                render: (row) => (
                  <span className="flex items-center justify-end gap-1">
                    <EditButton collection="customers" companyId={row.companyId} label="Edit" onClick={() => setSheet({ collection: "customers", record: { ...row } })} />
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-down"
                      onClick={() => setConfirm({ title: "Remove customer?", body: "Their invoices are removed too.", run: () => removeCustomer(row.id) })}
                    >
                      Del
                    </Button>
                  </span>
                ),
              },
            ]}
          />
        </Panel>
      </div>
      {invoiceOpen ? <InvoiceDialog open companyId={companyId} onOpenChange={setInvoiceOpen} /> : null}
      {customerOpen ? <CustomerDialog open companyId={companyId} onOpenChange={setCustomerOpen} /> : null}
      {sheet ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection={sheet.collection}
          record={sheet.record}
          companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
          singular={sheet.collection === "customers" ? "customer" : "invoice"}
        />
      ) : null}
      <ConfirmDialog open={Boolean(confirm)} title={confirm?.title ?? ""} body={confirm?.body ?? ""} onOpenChange={() => setConfirm(null)} onConfirm={() => confirm?.run()} />
    </div>
  )
}

export function PayablesDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const palette = usePalette()
  const removeBill = usePortfolio((state) => state.deleteBill)
  const removeVendor = usePortfolio((state) => state.deleteVendor)
  const [billOpen, setBillOpen] = useState(false)
  const [vendorOpen, setVendorOpen] = useState(false)
  const [confirm, setConfirm] = useState<{ title: string; body: string; run: () => void } | null>(null)
  const [sheet, setSheet] = useState<{ collection: "vendors" | "bills"; record: Record<string, unknown> } | null>(null)
  const views = useSavedViews("/vendors")
  const bills = book.bills.filter((bill) => !companyId || bill.companyId === companyId)
  const buckets = aging(bills, book.asOf)
  const byCategory = (() => {
    const map = new Map<string, number>()
    for (const bill of bills) {
      if (bill.status === "draft") continue
      map.set(bill.category, (map.get(bill.category) ?? 0) + bill.amount)
    }
    return [...map.entries()].map(([name, value]) => ({ name, value }))
  })()

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Books"
          title="Vendors"
          job="See who the companies owe."
          lede="Bills and the categories they land in."
          actions={
            <>
              <Button size="sm" variant="outline" onClick={() => setVendorOpen(true)}>
                Add vendor
              </Button>
              <Button size="sm" onClick={() => setBillOpen(true)}>
                Add bill
              </Button>
            </>
          }
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setVendorOpen(true)}>
              Add vendor
            </Button>
            <Button size="sm" onClick={() => setBillOpen(true)}>
              Add bill
            </Button>
          </div>
        ) : null}
        {embedded ? null : (
          <StatStrip>
            <Stat label="Open" value={<span className="font-mono tabular-nums">{formatMoney(buckets.total)}</span>} sub={`${bills.length} bills`} />
            <Stat label="Past due" value={<span className="font-mono tabular-nums text-down">{formatMoney(buckets.pastDue)}</span>} sub="needs paying" />
            <Stat label="Current" value={<span className="font-mono tabular-nums">{formatMoney(buckets.current)}</span>} sub="not yet due" />
            <Stat label="Vendors" value={String(book.vendors.filter((vendor) => !companyId || vendor.companyId === companyId).length)} sub="on the register" />
            <Stat label="Categories" value={String(byCategory.length)} sub="in the cost mix" />
            <Stat label="As of" value={monthLabel(book.asOf)} sub="aging cut-off" />
          </StatStrip>
        )}
        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title="Bill aging">
            <TermHBar data={[{ name: "Current", value: buckets.current }, { name: "1–30", value: buckets.d30 }, { name: "31–60", value: buckets.d60 }, { name: "61+", value: buckets.d61 }]} color={palette[2]} />
          </Panel>
          <Panel title="Cost by category">
            <TermHBar data={byCategory} />
          </Panel>
        </div>
        <Panel title="Bills" bodyClassName="p-0">
          <TermTable
            rows={live(bills)}
            empty="No bills yet."
            getKey={(row) => row.id}
            dense
            maxHeight={320}
            columns={[
              { key: "num", header: "Bill", render: (row) => <span className="font-mono">{row.number}</span> },
              { key: "ve", header: "Vendor", render: (row) => book.vendors.find((vendor) => vendor.id === row.vendorId)?.name ?? "—" },
              { key: "cat", header: "Category", render: (row) => row.category },
              { key: "due", header: "Due", render: (row) => <span className="font-mono">{row.due}</span> },
              { key: "amt", header: "Amount", align: "right", render: (row) => <Num value={row.amount} /> },
              {
                key: "st",
                header: "Status",
                render: (row) => <Tag tone={row.status === "overdue" ? "down" : row.status === "paid" ? "up" : "neutral"}>{row.status}</Tag>,
              },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                render: (row) => (
                  <span className="flex items-center justify-end gap-1">
                    <EditButton collection="bills" companyId={row.companyId} label="Edit" onClick={() => setSheet({ collection: "bills", record: { ...row } })} />
                    <Button size="xs" variant="ghost" className="text-down" onClick={() => setConfirm({ title: "Remove bill?", body: row.number, run: () => removeBill(row.id) })}>
                      Del
                    </Button>
                  </span>
                ),
              },
            ]}
            views={views}
          />
        </Panel>
        <Panel title="Vendors" bodyClassName="p-0">
          <TermTable
            rows={live(book.vendors).filter((vendor) => !companyId || vendor.companyId === companyId)}
            empty="No vendors yet."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "name", header: "Vendor", render: (row) => row.name },
              { key: "cat", header: "Category", render: (row) => row.category },
              { key: "co", header: "Company", render: (row) => book.companies.find((item) => item.id === row.companyId)?.name ?? "—" },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                render: (row) => (
                  <span className="flex items-center justify-end gap-1">
                    <EditButton collection="vendors" companyId={row.companyId} label="Edit" onClick={() => setSheet({ collection: "vendors", record: { ...row } })} />
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-down"
                      onClick={() => setConfirm({ title: "Remove vendor?", body: "Their bills are removed too.", run: () => removeVendor(row.id) })}
                    >
                      Del
                    </Button>
                  </span>
                ),
              },
            ]}
          />
        </Panel>
      </div>
      {billOpen ? <BillDialog open companyId={companyId} onOpenChange={setBillOpen} /> : null}
      {vendorOpen ? <VendorDialog open companyId={companyId} onOpenChange={setVendorOpen} /> : null}
      {sheet ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection={sheet.collection}
          record={sheet.record}
          companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
          singular={sheet.collection === "vendors" ? "vendor" : "bill"}
        />
      ) : null}
      <ConfirmDialog open={Boolean(confirm)} title={confirm?.title ?? ""} body={confirm?.body ?? ""} onOpenChange={() => setConfirm(null)} onConfirm={() => confirm?.run()} />
    </div>
  )
}

export function TreasuryDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const palette = usePalette()
  const [open, setOpen] = useState(false)
  const companies = book.companies.filter((company) => !companyId || company.id === companyId)
  const ids = new Set(companies.map((company) => company.id))
  const accounts = book.bankAccounts.filter((account) => ids.has(account.companyId))
  const byCompany = companies.map((company) => ({
    name: company.name,
    value: accounts.filter((account) => account.companyId === company.id).reduce((sum, account) => sum + account.balance, 0),
  }))
  const runwayBars = companies
    .map((company) => {
      const months = windowPeriods(
        book.statements.filter((statement) => statement.companyId === company.id).map((statement) => statement.period),
        book.asOf,
        "3M",
      )
      const burn = months.length
        ? -months.reduce((sum, period) => {
            const statement = statementAt(book.statements, company.id, period)
            return sum + (statement ? derivePnl(statement).netIncome : 0)
          }, 0) / months.length
        : 0
      const cash = statementAt(book.statements, company.id, book.asOf)?.cash ?? 0
      return { name: company.name, value: burn > 0 ? cash / burn : 0, burn }
    })
    .filter((row) => row.burn > 0)
    .map(({ name, value }) => ({ name, value }))
  const loans = book.loans.filter((loan) => !companyId || loan.lenderCompanyId === companyId || loan.borrowerCompanyId === companyId)
  const name = (id: string) => book.companies.find((company) => company.id === id)?.name ?? "—"
  const bankTotal = accounts.reduce((sum, account) => sum + account.balance, 0)
  const debtTotal = book.debt.filter((facility) => ids.has(facility.companyId)).reduce((sum, facility) => sum + facility.outstanding, 0)
  const loanTotal = loans.reduce((sum, loan) => sum + loan.balance, 0)

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Books"
          title="Treasury"
          job="See cash, debt, and loans beside the eliminated view."
          lede="Bank cash, debt, intercompany loans, and runway. Consolidation is uneliminated. Owner Earnings & Look-Through Returns shows the eliminated figures."
          actions={
            <Button size="sm" onClick={() => setOpen(true)}>
              Add account
            </Button>
          }
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? (
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setOpen(true)}>
              Add account
            </Button>
          </div>
        ) : null}
        <StatStrip>
          <Stat label="Bank cash" value={<span className="font-mono tabular-nums">{compactMoney(bankTotal)}</span>} sub={`${accounts.length} accounts`} />
          <Stat label="Debt" value={<span className="font-mono tabular-nums">{compactMoney(debtTotal)}</span>} sub={`${book.debt.filter((facility) => ids.has(facility.companyId)).length} facilities`} />
          <Stat label="Intercompany" value={<span className="font-mono tabular-nums">{compactMoney(loanTotal)}</span>} sub={`${loans.length} loans, uneliminated`} />
          <Stat label="Net cash" value={<span className="font-mono tabular-nums">{compactMoney(bankTotal - debtTotal)}</span>} sub="bank cash less debt" />
          <Stat label="Companies" value={String(companies.length)} sub="in this view" />
          <Stat label="Institutions" value={String(new Set(accounts.map((account) => account.institution)).size)} sub="counterparties" />
        </StatStrip>
        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title="Cash by company">
            <TermHBar
              data={byCompany}
              color={palette[3]}
              frame={{ title: "Cash by company", value: formatValue(bankTotal, "money"), exportName: "treasury-cash-by-company", height: "h-48" }}
              height="h-48"
            />
          </Panel>
          <Panel title="Runway where there is burn" sub="Months of cash at the trailing three-month burn. A profitable company has no bar.">
            <TermHBar
              data={runwayBars}
              moneyAxis={false}
              color={palette[4]}
              frame={{ title: "Runway", exportName: "treasury-runway", height: "h-48" }}
              height="h-48"
            />
          </Panel>
        </div>
        <Panel title="Accounts" bodyClassName="p-0">
          <TermTable
            rows={accounts}
            empty="No bank accounts yet."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "co", header: "Company", render: (row) => name(row.companyId) },
              { key: "in", header: "Institution", render: (row) => row.institution },
              { key: "mask", header: "Mask", render: (row) => <span className="font-mono">····{row.mask}</span> },
              { key: "ccy", header: "Currency", align: "right", render: (row) => row.currency },
              { key: "bal", header: "Balance", align: "right", render: (row) => <Num value={row.balance} /> },
            ]}
          />
        </Panel>
        <Panel title="Debt" bodyClassName="p-0">
          <TermTable
            rows={book.debt.filter((facility) => ids.has(facility.companyId))}
            empty="No debt facilities."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "co", header: "Company", render: (row) => name(row.companyId) },
              { key: "lender", header: "Lender", render: (row) => row.lender },
              { key: "rate", header: "Rate", align: "right", render: (row) => pct(row.rate) },
              { key: "mat", header: "Maturity", render: (row) => <span className="font-mono">{row.maturity}</span> },
              { key: "prin", header: "Principal", align: "right", render: (row) => <Num value={row.principal} /> },
              { key: "out", header: "Outstanding", align: "right", render: (row) => <Num value={row.outstanding} /> },
            ]}
          />
        </Panel>
        <Panel title="Intercompany loans · uneliminated" bodyClassName="p-0">
          <TermTable
            rows={loans}
            empty="No intercompany loans."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "from", header: "Lender", render: (row) => name(row.lenderCompanyId) },
              { key: "to", header: "Borrower", render: (row) => name(row.borrowerCompanyId) },
              { key: "rate", header: "Rate", align: "right", render: (row) => pct(row.rate) },
              { key: "bal", header: "Balance", align: "right", render: (row) => <Num value={row.balance} /> },
            ]}
          />
        </Panel>
      </div>
      {open ? <BankDialog open companyId={companyId} onOpenChange={setOpen} /> : null}
    </div>
  )
}
