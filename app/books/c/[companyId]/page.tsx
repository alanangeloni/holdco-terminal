import Link from "next/link"
import { Panel, Tag, Empty } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, Kpis, Bar, Status } from "@/components/books/kit"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { loadBooksContext } from "@/lib/books/page-data"
import { arAging, apAging, profitAndLoss, pnlSeries, trialBalance } from "@/lib/books/query"
import { listJournals } from "@/lib/books/ledger"
import { periodEnd, shiftPeriod } from "@/lib/books/money"
import { money, monthLabel } from "@/lib/format"

export default async function CompanyBooksPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const consolidated = companyId === "consolidated"
  const context = await loadBooksContext(consolidated ? { consolidated: true } : { companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} companyName={consolidated ? undefined : companyId} />
  if (!context.period) {
    return <Empty>These books have no posted journal yet.</Empty>
  }
  const period = context.period
  const asOf = periodEnd(period)
  const scope = consolidated ? { consolidated: true as const } : { companyId: context.companyId! }
  const pnl = await profitAndLoss(context.principal, { ...scope, from: `${period}-01`, to: asOf, compare: "prior_period" })
  const series = await pnlSeries(context.principal, { ...scope, from: shiftPeriod(period, -5) + "-01", to: asOf })
  const sheet = await trialBalance(context.principal, { ...scope, asOf })
  const aging = await arAging(context.principal, { ...scope, asOf })
  const payable = await apAging(context.principal, { ...scope, asOf })
  const journals = context.companyId
    ? await listJournals(context.principal, context.companyId, { limit: 8 })
    : []
  const overview = context.overview
  const maxRevenue = Math.max(...series.map((row) => row.revenue), 1)

  const balanceRows = sheet.rows.filter((row) => ["asset", "liability", "equity"].includes(row.type)).slice(0, 8)

  return (
    <BooksChrome
      context={context}
      section="Overview"
      activeHref={`/books/c/${companyId}`}
      title={consolidated ? "Consolidated overview" : (context.company?.name ?? "Books")}
      job="The close at a glance: what was earned, what is owed, and where the cash sits."
      lede="Every figure is read from the posted ledger, so a voided entry is already out of these numbers."
    >
      <Kpis
        items={[
          {
            label: "Revenue",
            value: <Cash minor={pnl.revenue} />,
            delta: pnl.comparison && pnl.comparison.revenue ? `${(((pnl.revenue - pnl.comparison.revenue) / pnl.comparison.revenue) * 100).toFixed(1)}%` : undefined,
            deltaTone: pnl.comparison ? (pnl.revenue >= pnl.comparison.revenue ? "up" : "down") : undefined,
            hint: "Invoiced in the closing month, against the month before.",
          },
          { label: "Gross margin", value: `${(pnl.grossMargin * 100).toFixed(1)}%`, sub: <Cash minor={pnl.grossProfit} />, hint: "Revenue less cost of revenue." },
          { label: "Net income", value: <Cash minor={pnl.netIncome} signed />, hint: "After expense, interest and tax." },
          { label: "Cash", value: <Cash minor={overview?.cash ?? 0} />, hint: "Cash and undeposited funds at the close." },
          { label: "Receivable", value: <Cash minor={overview?.ar ?? 0} />, sub: <span className="text-down">{money((overview?.arOverdue ?? 0) / 100)} past due</span> },
          { label: "Payable", value: <Cash minor={overview?.ap ?? 0} />, sub: <span className="text-down">{money((overview?.apOverdue ?? 0) / 100)} past due</span> },
        ]}
      />

      <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr]">
        <Panel title="Revenue by month" sub="The last six closes, from the posted ledger" flush>
          <div className="flex flex-col gap-1.5 p-2">
            {series.map((row) => (
              <div key={row.period} className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-2">
                <span className="font-mono text-[10px] text-muted-foreground">{monthLabel(row.period)}</span>
                <Bar value={row.revenue} max={maxRevenue} tone={row.netIncome >= 0 ? "up" : "down"} />
                <Cash minor={row.revenue} className="text-[11px]" />
              </div>
            ))}
            {series.length === 0 ? <Empty>No closed months yet.</Empty> : null}
          </div>
        </Panel>

        <Panel title="Profit and loss" sub={monthLabel(period)} flush>
          <div className="flex flex-col gap-1 p-2 text-xs">
            {pnl.sections.map((section) => (
              <div key={section.key} className="flex items-center justify-between border-b border-border/60 py-1">
                <span className="text-muted-foreground">{section.label}</span>
                <Cash minor={section.key === "revenue" || section.key === "other_income" ? section.total : section.total} />
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-border pt-1 font-medium">
              <span>Gross profit</span>
              <Cash minor={pnl.grossProfit} />
            </div>
            <div className="flex items-center justify-between bg-amber/[0.08] px-1 py-1 font-medium text-amber">
              <span>Net income</span>
              <Cash minor={pnl.netIncome} signed />
            </div>
            <Link href={`/books/c/${consolidated ? "consolidated" : context.companyId}/reports`} className="mt-1 font-mono text-[10px] tracking-wider text-amber uppercase hover:underline">
              Full statement →
            </Link>
          </div>
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel title="Balance sheet at the close" sub="Every line from the trial balance" flush>
          <ServerTable
            rows={balanceRows}
            getKey={(row) => row.accountId}
            dense
            empty="No balances yet."
            columns={[
              { key: "code", header: "Code", width: "58px", render: (row) => <span className="font-mono text-[10px] text-amber">{row.code}</span> },
              { key: "name", header: "Account", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "type", header: "Type", render: (row) => <Tag tone={row.type === "asset" ? "info" : row.type === "liability" ? "warn" : "neutral"}>{row.type}</Tag> },
              { key: "bal", header: "Balance", align: "right", render: (row) => <Cash minor={row.balance} /> },
            ]}
          />
        </Panel>

        <Panel title="Receivables" sub={`${aging.rows.length} customers with a balance`} flush>
          <ServerTable
            rows={aging.rows.slice(0, 6)}
            getKey={(row) => row.partyId}
            dense
            empty="Nothing outstanding."
            columns={[
              { key: "name", header: "Customer", render: (row) => <span className="truncate">{row.partyName}</span> },
              { key: "total", header: "Open", align: "right", render: (row) => <Cash minor={row.total} /> },
              { key: "old", header: "Past due", align: "right", render: (row) => <Cash minor={row.d1_30 + row.d31_60 + row.d61_90 + row.d90_plus} className="text-down" /> },
            ]}
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1 text-left font-medium">Total</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={aging.totals.total} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={aging.totals.total - aging.totals.current} /></td>
              </tr>
            }
          />
        </Panel>

        <Panel title="Payables" sub={`${payable.rows.length} vendors with a balance`} flush>
          <ServerTable
            rows={payable.rows.slice(0, 6)}
            getKey={(row) => row.partyId}
            dense
            empty="Nothing outstanding."
            columns={[
              { key: "name", header: "Vendor", render: (row) => <span className="truncate">{row.partyName}</span> },
              { key: "total", header: "Open", align: "right", render: (row) => <Cash minor={row.total} /> },
              { key: "old", header: "Past due", align: "right", render: (row) => <Cash minor={row.d1_30 + row.d31_60 + row.d61_90 + row.d90_plus} className="text-down" /> },
            ]}
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1 text-left font-medium">Total</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payable.totals.total} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payable.totals.total - payable.totals.current} /></td>
              </tr>
            }
          />
        </Panel>
      </div>

      {context.companyId ? (
        <Panel
          title="Recent journals"
          sub="Newest first. A void keeps its entry and takes its effect out of every figure above."
          flush
          action={
            <Link href={`/books/c/${context.companyId}/ledger`} className="font-mono text-[10px] tracking-wider text-amber uppercase hover:underline">
              Ledger →
            </Link>
          }
        >
          <ServerTable
            rows={journals}
            getKey={(row) => row.id}
            dense
            empty="No journals yet."
            columns={[
              { key: "number", header: "No.", width: "80px", render: (row) => <span className="font-mono text-[10px] text-amber">{row.number}</span> },
              { key: "date", header: "Date", width: "90px", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
              { key: "memo", header: "Memo", render: (row) => <span className="truncate">{row.memo}</span> },
              { key: "source", header: "Source", render: (row) => <Tag tone="neutral">{row.source}</Tag> },
              { key: "amount", header: "Amount", align: "right", render: (row) => <Cash minor={row.lines.reduce((sum, line) => sum + line.debit, 0)} /> },
              { key: "status", header: "Status", align: "right", render: (row) => <Status status={row.status} /> },
            ]}
          />
        </Panel>
      ) : null}
    </BooksChrome>
  )
}
