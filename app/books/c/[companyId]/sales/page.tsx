import Link from "next/link"
import { Panel, Tag, Empty } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, Kpis, Qty, Status, Bar } from "@/components/books/kit"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { ActionForm, Disclose, FieldInput, FieldSelect, LineRows } from "@/components/books/forms"
import { loadBooksContext } from "@/lib/books/page-data"
import { roleCan } from "@/lib/books/access"
import { convertEstimateRow, createCustomerAction, createInvoiceAction, recordPaymentAction, voidInvoiceRow } from "@/lib/books/actions"
import { listCustomers, listInvoices, listPayments, listEstimates, openInvoices } from "@/lib/books/sales"
import { listItems, listTaxRates, accountsByCode, listDimensions } from "@/lib/books/repo"
import { arAging, salesByCustomer, salesByItem } from "@/lib/books/query"
import { todayISO } from "@/lib/books/money"
import { monthLabel } from "@/lib/format"

/**
 * Sales.
 *
 * The invoice list, the customer book, the estimate queue, and the forms that
 * create them. Each form posts to a server action that re-checks the wall, so a
 * member of another company cannot create a document here by posting the form
 * directly.
 */
export default async function SalesPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const context = await loadBooksContext({ companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} />
  if (!context.companyId) return <BooksWall reason="walled" />
  const scope = { companyId: context.companyId }
  const period = context.period
  const [invoices, customers, items, rates, accounts, payments, estimates, aging, byCustomer, byItem, open, dimensions] = await Promise.all([
    listInvoices(context.principal, context.companyId),
    listCustomers(context.principal, context.companyId),
    listItems(context.principal, context.companyId),
    listTaxRates(context.principal, context.companyId),
    accountsByCode(context.companyId),
    listPayments(context.principal, context.companyId),
    listEstimates(context.principal, context.companyId),
    arAging(context.principal, { ...scope, asOf: context.asOf || todayISO() }),
    salesByCustomer(context.principal, { ...scope, from: `${period || todayISO().slice(0, 7)}-01`, to: context.asOf || todayISO() }),
    salesByItem(context.principal, { ...scope, from: `${period || todayISO().slice(0, 7)}-01`, to: context.asOf || todayISO() }),
    openInvoices(context.principal, context.companyId),
    listDimensions(context.principal, context.companyId),
  ])

  const openBalance = invoices.filter((row) => row.status === "open" || row.status === "partial")
  const totalOpen = openBalance.reduce((sum, row) => sum + row.total - row.amountPaid - row.creditTotal, 0)
  const totalBilled = invoices.filter((row) => row.status !== "void").reduce((sum, row) => sum + row.total, 0)
  const maxCustomer = Math.max(...byCustomer.map((row) => row.amount), 1)
  /**
   * Whether this session may change the books. A viewer reads; only a bookkeeper or
   * above is offered a form. The server refuses the action regardless, so this is the
   * convenience of not showing a button that would only be rejected.
   */
  const canWrite = roleCan(context.role, "books.write")
  const canVoid = roleCan(context.role, "books.void")
  const revenueAccounts = accounts.filter((account) => account.type === "revenue" || account.type === "other_income")
  const cashAccounts = accounts.filter((account) => ["cash", "undeposited"].includes(account.subtype))
  const today = todayISO()
  const classes = dimensions.filter((row) => row.kind === "class")
  const locations = dimensions.filter((row) => row.kind === "location")

  return (
    <BooksChrome
      context={context}
      section="Sales"
      activeHref={`/books/c/${companyId}/sales`}
      title={`${context.company?.name ?? "Books"} · sales`}
      job="Customers, invoices, payments, credit memos and estimates, all posting into the same ledger."
      lede="An invoice posts a receivable and its revenue. A payment pays the invoice down. Neither ever deletes a document — a mistake is voided."
      actions={<Tag tone="neutral">{invoices.length} invoices</Tag>}
    >
      <Kpis
        items={[
          { label: "Billed to date", value: <Cash minor={totalBilled} />, hint: "Every live invoice on these books." },
          { label: "Open A/R", value: <Cash minor={totalOpen} />, sub: `${openBalance.length} invoices`, hint: "Invoiced and not yet paid or credited." },
          { label: "Past due", value: <Cash minor={aging.totals.total - aging.totals.current} className="text-down" />, hint: "The part of open A/R past its due date." },
          { label: "Customers", value: <span className="font-mono tabular-nums">{customers.length}</span> },
          { label: "Estimates", value: <span className="font-mono tabular-nums">{estimates.length}</span>, sub: `${estimates.filter((row) => row.status === "converted").length} converted` },
          { label: "Payments", value: <span className="font-mono tabular-nums">{payments.length}</span> },
        ]}
      />

      {canWrite ? (
      <div className="flex flex-wrap items-start gap-2">
        <Disclose label="New invoice">
          <Panel title="New invoice" sub="One form, real lines. A draft touches no balance until it posts.">
            <ActionForm action={createInvoiceAction} submit="Post the invoice">
              <input type="hidden" name="companyId" value={context.companyId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldSelect name="customerId" label="Customer" required options={[{ value: "", label: "Choose a customer" }, ...customers.map((row) => ({ value: row.id, label: row.name }))]} />
                <FieldInput name="issueDate" label="Issue date" type="date" defaultValue={today} required />
                <FieldInput name="termsDays" label="Terms (days)" type="number" min="0" defaultValue="30" />
                <FieldInput name="poNumber" label="Customer PO" placeholder="Optional" />
              </div>
              <LineRows
                accounts={revenueAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))}
                taxRates={rates.map((rate) => ({ value: rate.id, label: `${rate.name} ${(rate.bps / 100).toFixed(2)}%` }))}
                items={items.map((item) => ({ value: item.id, label: `${item.sku || item.name} · ${(item.salesPrice / 100).toFixed(2)}` }))}
                classes={classes.map((row) => ({ value: row.id, label: row.name }))}
                rows={2}
                labels={{ description: "What was delivered", price: "Unit price" }}
              />
              <FieldInput name="memo" label="Memo" placeholder="Shown on the printed invoice" />
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Record a payment">
          <Panel title="Payment received" sub="Applies against one open invoice; the rest stays as a customer credit.">
            <ActionForm action={recordPaymentAction} submit="Record the payment">
              <input type="hidden" name="companyId" value={context.companyId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldSelect
                  name="customerId"
                  label="Customer"
                  required
                  options={[{ value: "", label: "Choose a customer" }, ...customers.map((row) => ({ value: row.id, label: row.name }))]}
                />
                <FieldSelect
                  name="invoiceId"
                  label="Apply to"
                  options={[{ value: "", label: "Leave unapplied" }, ...open.map((row) => ({ value: row.id, label: `${row.number} · ${(row.open / 100).toFixed(2)} open` }))]}
                />
                <FieldInput name="amount" label="Amount" type="number" step="0.01" min="0" required defaultValue="0.00" />
                <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldSelect name="method" label="Method" options={[{ value: "ach", label: "ACH" }, { value: "check", label: "Check" }, { value: "card", label: "Card" }, { value: "cash", label: "Cash" }]} />
                <FieldInput name="reference" label="Reference" placeholder="Check number or transfer id" />
                <FieldInput name="memo" label="Memo" />
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Add a customer">
          <Panel title="New customer">
            <ActionForm action={createCustomerAction} submit="Add the customer">
              <input type="hidden" name="companyId" value={context.companyId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldInput name="name" label="Name" required />
                <FieldInput name="email" label="Email" type="email" />
                <FieldInput name="termsDays" label="Terms (days)" type="number" min="0" defaultValue="30" />
                <FieldInput name="phone" label="Phone" />
              </div>
              <FieldInput name="notes" label="Notes" />
            </ActionForm>
          </Panel>
        </Disclose>
      </div>
      ) : (
        <Panel title="These books are read-only for you" sub="Ask a holdco owner or admin for a bookkeeper grant to enter documents.">
          <p className="text-xs text-muted-foreground">
            You can read every figure on this desk. Changing the books needs the bookkeeper role; closing a period or voiding a posted
            entry needs the accountant role. Both are granted deliberately, and the server refuses the write whether or not this form is
            rendered.
          </p>
        </Panel>
      )}

      <Panel title="Invoices" sub="Newest first. Open one to print it, or void it with a reason that stays on the record." flush>
        <ServerTable
          rows={invoices}
          getKey={(row) => row.id}
          dense
          empty="No invoices on these books yet."
          columns={[
            {
              key: "number",
              header: "Invoice",
              render: (row) => (
                <Link href={`/books/c/${companyId}/sales/${row.id}`} className="font-mono text-[11px] text-amber hover:underline">
                  {row.number}
                </Link>
              ),
            },
            { key: "customer", header: "Customer", render: (row) => <span className="truncate">{customers.find((customer) => customer.id === row.customerId)?.name ?? row.customerId}</span> },
            { key: "issue", header: "Issued", render: (row) => <span className="font-mono text-[10px]">{row.issueDate}</span> },
            { key: "due", header: "Due", render: (row) => <span className="font-mono text-[10px]">{row.dueDate}</span> },
            { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
            { key: "paid", header: "Paid", align: "right", render: (row) => <Cash minor={row.amountPaid} /> },
            { key: "open", header: "Open", align: "right", render: (row) => <Cash minor={row.total - row.amountPaid - row.creditTotal} /> },
            { key: "status", header: "Status", align: "right", render: (row) => <Status status={row.status} /> },
            {
              key: "act",
              header: "",
              align: "right",
              render: (row) =>
                canVoid && row.status !== "void" && row.amountPaid === 0 ? (
                  <form action={voidInvoiceRow}>
                    <input type="hidden" name="companyId" value={companyId} />
                    <input type="hidden" name="invoiceId" value={row.id} />
                    <input type="hidden" name="reason" value="Voided from the sales desk" />
                    <button type="submit" className="font-mono text-[9.5px] tracking-wider text-down uppercase hover:underline">
                      Void
                    </button>
                  </form>
                ) : null,
            },
          ]}
        />
      </Panel>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Sales by customer" sub={`${monthLabel(period || today.slice(0, 7))} · from the invoices`} flush>
          <div className="flex flex-col gap-1.5 p-2">
            {byCustomer.slice(0, 8).map((row) => (
              <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <div className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs">{row.name}</span>
                    <Cash minor={row.amount} className="text-[11px]" />
                  </div>
                  <Bar value={row.amount} max={maxCustomer} />
                </div>
              </div>
            ))}
            {byCustomer.length === 0 ? <Empty>No invoices in this month.</Empty> : null}
          </div>
        </Panel>
        <Panel title="Sales by item" sub="Revenue lines, ranked" flush>
          <ServerTable
            rows={byItem.slice(0, 10)}
            getKey={(row) => row.id}
            dense
            empty="No item lines in this month."
            columns={[
              { key: "name", header: "Item", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "count", header: "Lines", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.count}</span> },
              { key: "amount", header: "Revenue", align: "right", render: (row) => <Cash minor={row.amount} /> },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Estimates" sub="A quote becomes an invoice without retyping a line" flush>
          <ServerTable
            rows={estimates}
            getKey={(row) => row.id}
            dense
            empty="No estimates yet."
            columns={[
              { key: "number", header: "Estimate", render: (row) => <span className="font-mono text-[11px] text-amber">{row.number}</span> },
              { key: "date", header: "Issued", render: (row) => <span className="font-mono text-[10px]">{row.issueDate}</span> },
              { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
              { key: "status", header: "Status", align: "right", render: (row) => <Status status={row.status} /> },
              {
                key: "act",
                header: "",
                align: "right",
                render: (row) =>
                  canWrite && row.status !== "converted" && row.status !== "declined" ? (
                    <form action={convertEstimateRow}>
                      <input type="hidden" name="companyId" value={companyId} />
                      <input type="hidden" name="estimateId" value={row.id} />
                      <button type="submit" className="font-mono text-[9.5px] tracking-wider text-amber uppercase hover:underline">
                        Convert
                      </button>
                    </form>
                  ) : null,
              },
            ]}
          />
        </Panel>
        <Panel title="Items" sub="Products and services with their own revenue account" flush>
          <ServerTable
            rows={items}
            getKey={(row) => row.id}
            dense
            empty="No items yet."
            columns={[
              { key: "name", header: "Item", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "kind", header: "Kind", render: (row) => <Tag tone={row.trackInventory ? "warn" : "neutral"}>{row.kind}</Tag> },
              { key: "price", header: "Price", align: "right", render: (row) => <Cash minor={row.salesPrice} /> },
              { key: "qty", header: "On hand", align: "right", render: (row) => (row.trackInventory ? <Qty milli={Number(row.qtyOnHandMilli)} /> : <span className="text-muted-foreground">—</span>) },
            ]}
          />
        </Panel>
      </div>

      <Panel title="Tax rates and dimensions" sub="Sales tax is charged, never filed. Classes and locations tag a line for reporting.">
        <div className="flex flex-wrap gap-2 text-xs">
          {rates.map((rate) => (
            <Tag key={rate.id} tone={rate.isDefault ? "accent" : "neutral"}>
              {rate.name} · {(rate.bps / 100).toFixed(2)}%
            </Tag>
          ))}
          {classes.map((row) => (
            <Tag key={row.id} tone="info">class · {row.name}</Tag>
          ))}
          {locations.map((row) => (
            <Tag key={row.id} tone="neutral">location · {row.name}</Tag>
          ))}
          {!rates.length && !classes.length && !locations.length ? <span className="text-muted-foreground">None set up yet.</span> : null}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Cash accounts available to receive payments: {cashAccounts.map((account) => account.name).join(", ") || "none"}.</p>
      </Panel>
    </BooksChrome>
  )
}
