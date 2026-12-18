import Link from "next/link"
import { PageHead, Panel, Tag, Empty, type Column } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, Compact, Kpis } from "@/components/books/kit"
import { BooksWall } from "@/components/books/chrome"
import { loadBooksContext } from "@/lib/books/page-data"
import { companySummaries, arAging, apAging } from "@/lib/books/query"
import { periodEnd } from "@/lib/books/money"
import { money } from "@/lib/format"

/**
 * Books home.
 *
 * A holdco session gets the consolidated picture: every company side by side with
 * its own figure, and the totals those figures add to. A member gets the same
 * layout narrowed to their companies by the server, so the page never has to know
 * who is looking.
 */
export default async function BooksHome() {
  const context = await loadBooksContext()
  if (!context.allowed) return <BooksWall reason={context.reason} companyName={context.company?.name} />
  const period = context.period
  if (!period) {
    return (
      <div className="flex flex-col">
        <PageHead kicker="Books" title="No ledger yet" lede="Once a month has postings, the close desk appears here." />
        <div className="p-3">
          <Empty>These books have no posted journal yet.</Empty>
        </div>
      </div>
    )
  }
  const asOf = periodEnd(period)
  const summaries = await companySummaries(context.principal, { from: `${period}-01`, to: asOf })
  const aging = await arAging(context.principal, { companyId: context.companyId, consolidated: context.consolidated, asOf })
  const payable = await apAging(context.principal, { companyId: context.companyId, consolidated: context.consolidated, asOf })
  const overview = context.overview
  const totals = summaries.reduce(
    (acc, row) => ({
      revenue: acc.revenue + row.revenue,
      netIncome: acc.netIncome + row.netIncome,
      cash: acc.cash + row.cash,
      ar: acc.ar + row.ar,
      ap: acc.ap + row.ap,
      assets: acc.assets + row.assets,
      liabilities: acc.liabilities + row.liabilities,
      equity: acc.equity + row.equity,
    }),
    { revenue: 0, netIncome: 0, cash: 0, ar: 0, ap: 0, assets: 0, liabilities: 0, equity: 0 },
  )

  const columns: Column<(typeof summaries)[number]>[] = [
    {
      key: "company",
      header: "Company",
      render: (row) => (
        <Link href={`/books/c/${row.companyId}`} className="flex items-center gap-2 hover:text-amber">
          <span className="font-mono text-[10px] text-amber">{row.code}</span>
          <span className="truncate">{row.name}</span>
        </Link>
      ),
    },
    { key: "revenue", header: "Revenue", align: "right", render: (row) => <Cash minor={row.revenue} /> },
    { key: "cogs", header: "Cost", align: "right", render: (row) => <Cash minor={row.cogs} /> },
    { key: "expenses", header: "Expense", align: "right", render: (row) => <Cash minor={row.expenses} /> },
    { key: "net", header: "Net", align: "right", render: (row) => <Cash minor={row.netIncome} signed /> },
    { key: "cash", header: "Cash", align: "right", render: (row) => <Cash minor={row.cash} /> },
    { key: "ar", header: "A/R", align: "right", render: (row) => <Cash minor={row.ar} /> },
    { key: "ap", header: "A/P", align: "right", render: (row) => <Cash minor={row.ap} /> },
    { key: "books", header: "Books", align: "right", render: (row) => (row.balanced ? <Tag tone="up">Balanced</Tag> : <Tag tone="down">Off</Tag>) },
  ]

  return (
    <div className="flex flex-col">
      <PageHead
        kicker="Books"
        title={context.holdcoWide ? "The portfolio's books" : "Your books"}
        job="Double-entry books for every company, posted from real documents, with a consolidated view for the owner."
        lede="Every figure here is read from the posted ledger. A void leaves its entry visible and takes its effect out of the numbers; a closed period refuses new entries."
        meta={
          <>
            <span className="text-amber">{context.holdcoWide ? "HOLDCO" : "SCOPED"}</span>
            <span>{summaries.length} compan{summaries.length === 1 ? "y" : "ies"}</span>
            <span className="text-border">/</span>
            <span>close {period}</span>
            <span className="text-border">/</span>
            <span>{context.role ?? "member"}</span>
            {overview?.balanced ? <Tag tone="up">All in balance</Tag> : null}
          </>
        }
        actions={
          <Link
            href={`/books/c/${context.companyId ?? "consolidated"}/reports`}
            className="border border-amber bg-amber px-2.5 py-1 font-mono text-[10px] tracking-wider text-primary-foreground uppercase"
          >
            Open the reports
          </Link>
        }
      />

      <div className="flex flex-col gap-3 p-3">
        <Kpis
          items={[
            { label: "Revenue", value: <Cash minor={totals.revenue} />, sub: `${period}`, hint: "Everything invoiced in the closing month." },
            {
              label: "Net income",
              value: <Cash minor={totals.netIncome} signed />,
              hint: "Revenue less cost, expense, interest and tax.",
              accent: totals.netIncome >= 0 ? "up" : "down",
            },
            { label: "Cash", value: <Cash minor={totals.cash} />, hint: "Cash and undeposited funds at the close.", accent: "amber" },
            { label: "Receivable", value: <Cash minor={totals.ar} />, sub: overview ? <span className="text-down">{money(overview.arOverdue / 100)} past due</span> : undefined },
            { label: "Payable", value: <Cash minor={totals.ap} />, sub: overview ? <span className="text-down">{money(overview.apOverdue / 100)} past due</span> : undefined, accent: "down" },
            {
              label: "Queue",
              value: <span className="font-mono tabular-nums">{overview?.unreviewedBankTxns ?? 0}</span>,
              sub: `${overview?.draftJournals ?? 0} draft journals`,
              hint: "Bank transactions waiting for a person to categorize or match.",
            },
          ]}
        />

        <Panel title={context.holdcoWide ? "Every company, side by side" : "Your companies"} sub="Read from the posted ledger at the close. A consolidated figure is the sum of these rows." flush>
          <ServerTable
            rows={summaries}
            columns={columns}
            empty="No company has postings in this period."
            getKey={(row) => row.companyId}
            dense
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1.5 text-left font-medium">Total · {summaries.length} companies</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  <Cash minor={totals.revenue} />
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  <Compact minor={summaries.reduce((sum, row) => sum + row.cogs, 0)} />
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  <Compact minor={summaries.reduce((sum, row) => sum + row.expenses, 0)} />
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  <Cash minor={totals.netIncome} signed />
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  <Cash minor={totals.cash} />
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  <Cash minor={totals.ar} />
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  <Cash minor={totals.ap} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  {summaries.every((row) => row.balanced) ? <Tag tone="up">Balanced</Tag> : <Tag tone="down">Check</Tag>}
                </td>
              </tr>
            }
          />
        </Panel>

        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Receivables aging" sub={`As of ${asOf} · what customers still owe, bucketed by days past due`} flush>
            <ServerTable
              rows={aging.rows}
              getKey={(row) => row.partyId}
              dense
              empty="Nothing outstanding."
              columns={[
                { key: "name", header: "Customer", render: (row) => <span className="truncate">{row.partyName}</span> },
                { key: "current", header: "Current", align: "right", render: (row) => <Cash minor={row.current} /> },
                { key: "d30", header: "1–30", align: "right", render: (row) => <Cash minor={row.d1_30} /> },
                { key: "d60", header: "31–60", align: "right", render: (row) => <Cash minor={row.d31_60} /> },
                { key: "d90", header: "61–90", align: "right", render: (row) => <Cash minor={row.d61_90} /> },
                { key: "old", header: "90+", align: "right", render: (row) => <Cash minor={row.d90_plus} className="text-down" /> },
                { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
              ]}
              footer={
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium">Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={aging.totals.current} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={aging.totals.d1_30} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={aging.totals.d31_60} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={aging.totals.d61_90} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={aging.totals.d90_plus} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={aging.totals.total} /></td>
                </tr>
              }
            />
          </Panel>
          <Panel title="Payables aging" sub={`As of ${asOf} · what the companies still owe, bucketed by days past due`} flush>
            <ServerTable
              rows={payable.rows}
              getKey={(row) => row.partyId}
              dense
              empty="Nothing outstanding."
              columns={[
                { key: "name", header: "Vendor", render: (row) => <span className="truncate">{row.partyName}</span> },
                { key: "current", header: "Current", align: "right", render: (row) => <Cash minor={row.current} /> },
                { key: "d30", header: "1–30", align: "right", render: (row) => <Cash minor={row.d1_30} /> },
                { key: "d60", header: "31–60", align: "right", render: (row) => <Cash minor={row.d31_60} /> },
                { key: "d90", header: "61–90", align: "right", render: (row) => <Cash minor={row.d61_90} /> },
                { key: "old", header: "90+", align: "right", render: (row) => <Cash minor={row.d90_plus} className="text-down" /> },
                { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
              ]}
              footer={
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium">Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payable.totals.current} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payable.totals.d1_30} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payable.totals.d31_60} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payable.totals.d61_90} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payable.totals.d90_plus} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payable.totals.total} /></td>
                </tr>
              }
            />
          </Panel>
        </div>

        <Panel title="What is in here" sub="The suite as it stands, so a reviewer can see what is real and what is not.">
          <div className="grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-3">
            {(
              [
                ["Ledger", "Chart of accounts, journals, trial balance, recurring and reversing entries, period close, closing date, audit trail with before and after, void instead of delete.", "up"],
                ["Sales", "Customers, items, estimates to invoices, printable invoices, payments, credit memos, partial payments, recurring invoices, A/R aging, statements.", "up"],
                ["Expenses", "Vendors, bills, bill payments, expenses with a local receipt, purchase orders that convert to bills, vendor credits, A/P aging, the 1099-NEC summary.", "up"],
                ["Banking", "Accounts, CSV and OFX import, a rule engine that books a line, splits across several accounts, a categorize and match queue, reconciliation, transfers.", "up"],
                ["Planning", "Quotes, purchase orders, recurring templates with a due-now run, the products and services catalog, vendor credits, and the payroll register.", "up"],
                ["Reports", "P&L, balance sheet, cash flow, GL detail, aging, sales and expense breakdowns, budget versus actual with a variance chart, P&L by class, sales tax by jurisdiction, 1099-NEC, payroll, CSV and PDF.", "up"],
                ["Beyond the core", "Budgets, classes and locations, sales tax rates and liability, multi-currency, fixed assets, time and projects, FIFO inventory, a scoped accountant role.", "up"],
                ["Stubbed", "Live bank feeds, payment processing, tax filing, emailing invoices. Each says so plainly and shows no figures.", "warn"],
              ] as [string, string, "up" | "warn"][]
            ).map(([title, body, tone]) => (
              <div key={title} className="border border-border px-2 py-1.5">
                <div className="flex items-center gap-1.5">
                  <Tag tone={tone}>{tone === "up" ? "Built" : "Stub"}</Tag>
                  <span className="font-medium">{title}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{body}</p>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  )
}
