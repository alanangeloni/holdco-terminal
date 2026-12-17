import Link from "next/link"
import { Panel, Tag } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, Kpis, Qty, Status } from "@/components/books/kit"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { ActionForm, Disclose, FieldInput, FieldSelect, LineRows } from "@/components/books/forms"
import { loadBooksContext } from "@/lib/books/page-data"
import { CanWrite } from "@/components/books/can-write"
import { roleCan } from "@/lib/books/access"
import {
  createEstimateAction,
  createItemAction,
  createPurchaseOrderAction,
  createRecurringAction,
  createVendorCreditAction,
  convertEstimateRow,
  convertPurchaseOrderRow,
  pauseRecurringRow,
  runPayrollAction,
  runRecurringRow,
  setEstimateStatusRow,
} from "@/lib/books/actions"
import { listEstimates, listInvoices, listCustomers } from "@/lib/books/sales"
import { listBills, listPurchaseOrders, listVendorCredits, listVendors } from "@/lib/books/expenses"
import { listItems, listTaxRates, accountsByCode, listDimensions } from "@/lib/books/repo"
import { dueRecurring, listRecurring } from "@/lib/books/operations"
import { listPayrollRuns as payrollRuns } from "@/lib/books/payroll"
import { todayISO } from "@/lib/books/money"
import { money } from "@/lib/format"

/**
 * Planning.
 *
 * The forward-looking half of the books: estimates waiting to become invoices,
 * purchase orders waiting to become bills, recurring templates and their due runs,
 * the products and services catalog, vendor credits, and the payroll register. Each
 * one converts or runs through the same function the ledger posts with, so a
 * document created here is a real document, not a draft on a side screen.
 */
export default async function PlanningPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const context = await loadBooksContext({ companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} />
  if (!context.companyId) return <BooksWall reason="walled" />
  const scopeId = context.companyId
  const role = context.role
  const canWrite = roleCan(role, "books.write")
  const today = todayISO()

  const [estimates, orders, recurring, items, customers, vendors, accounts, rates, dimensions, credits, payroll, bills, invoices] = await Promise.all([
    listEstimates(context.principal, scopeId),
    listPurchaseOrders(context.principal, scopeId),
    listRecurring(context.principal, scopeId),
    listItems(context.principal, scopeId),
    listCustomers(context.principal, scopeId),
    listVendors(context.principal, scopeId),
    accountsByCode(scopeId),
    listTaxRates(context.principal, scopeId),
    listDimensions(context.principal, scopeId),
    listVendorCredits(context.principal, scopeId),
    payrollRuns(context.principal, scopeId),
    listBills(context.principal, scopeId),
    listInvoices(context.principal, scopeId),
  ])

  const due = await dueRecurring(context.principal, scopeId, today)
  const dueIds = new Set(due.map((row) => row.id))
  const openEstimates = estimates.filter((row) => row.status !== "converted" && row.status !== "declined")
  const openOrders = orders.filter((row) => !row.billId && row.status !== "void" && row.status !== "converted")
  const revenueAccounts = accounts.filter((account) => account.type === "revenue" || account.type === "other_income")
  const expenseAccounts = accounts.filter((account) => ["expense", "cogs", "asset"].includes(account.type))
  const cashAccounts = accounts.filter((account) => ["cash", "undeposited"].includes(account.subtype))
  const classes = dimensions.filter((row) => row.kind === "class")
  const openBills = bills.filter((row) => row.status === "open" || row.status === "partial")
  const payrollTotal = payroll.reduce((sum, run) => sum + run.gross, 0)

  return (
    <BooksChrome
      context={context}
      section="Planning"
      activeHref={`/books/c/${companyId}/planning`}
      title={`${context.company?.name ?? "Books"} · planning`}
      job="Quotes, purchase orders, recurring runs, the catalog, vendor credits, and payroll — each one converts into a real posting."
      lede="An estimate becomes an invoice, a purchase order becomes a bill, and a payroll register posts one balanced entry. Nothing here invents a figure; each screen reads the same ledger the reports do."
      actions={<Tag tone={due.length ? "warn" : "neutral"}>{due.length} due now</Tag>}
    >
      <Kpis
        items={[
          { label: "Open estimates", value: <span className="font-mono tabular-nums">{openEstimates.length}</span>, sub: <Cash minor={openEstimates.reduce((sum, row) => sum + row.total, 0)} /> },
          { label: "Open orders", value: <span className="font-mono tabular-nums">{openOrders.length}</span>, sub: <Cash minor={openOrders.reduce((sum, row) => sum + row.total, 0)} /> },
          { label: "Recurring due", value: <span className="font-mono tabular-nums">{due.length}</span>, sub: `${recurring.filter((row) => row.isActive).length} active` },
          { label: "Catalog", value: <span className="font-mono tabular-nums">{items.length}</span>, sub: `${items.filter((row) => row.trackInventory).length} tracked` },
          { label: "Vendor credits", value: <span className="font-mono tabular-nums">{credits.length}</span>, sub: <Cash minor={credits.reduce((sum, row) => sum + row.amount - row.applied, 0)} /> },
          { label: "Payroll gross", value: <Cash minor={payrollTotal} />, sub: `${payroll.length} runs` },
        ]}
      />

      <CanWrite role={role} what="Creating a quote or an order">
        <div className="flex flex-wrap items-start gap-2">
          <Disclose label="New estimate" open>
            <Panel title="Estimate" sub="A quote. It posts nothing until it becomes an invoice.">
              <ActionForm action={createEstimateAction} submit="Create the estimate">
                <input type="hidden" name="companyId" value={scopeId} />
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <FieldSelect name="customerId" label="Customer" required options={[{ value: "", label: "Choose a customer" }, ...customers.map((row) => ({ value: row.id, label: row.name }))]} />
                  <FieldInput name="issueDate" label="Issued" type="date" defaultValue={today} required />
                  <FieldInput name="expiryDate" label="Expires" type="date" />
                  <FieldInput name="memo" label="Memo" />
                </div>
                <LineRows
                  accounts={revenueAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))}
                  taxRates={rates.map((rate) => ({ value: rate.id, label: `${rate.name} ${(rate.bps / 100).toFixed(2)}%` }))}
                  rows={2}
                />
              </ActionForm>
            </Panel>
          </Disclose>
          <Disclose label="New purchase order">
            <Panel title="Purchase order" sub="A promise to a vendor. It becomes a bill when the goods arrive.">
              <ActionForm action={createPurchaseOrderAction} submit="Open the purchase order">
                <input type="hidden" name="companyId" value={scopeId} />
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <FieldSelect name="vendorId" label="Vendor" required options={[{ value: "", label: "Choose a vendor" }, ...vendors.map((row) => ({ value: row.id, label: row.name }))]} />
                  <FieldInput name="issueDate" label="Issued" type="date" defaultValue={today} required />
                  <FieldInput name="expectedDate" label="Expected" type="date" />
                  <FieldInput name="memo" label="Memo" />
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  <FieldInput name="description" label="Line" placeholder="What is being ordered" />
                  <FieldInput name="qty" label="Qty" type="number" step="0.01" min="0" defaultValue="1" />
                  <FieldInput name="amount" label="Unit price" type="number" step="0.01" min="0" defaultValue="0.00" />
                  <FieldSelect name="accountId" label="Expense account" options={[{ value: "", label: "Default" }, ...expenseAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))]} />
                </div>
              </ActionForm>
            </Panel>
          </Disclose>
          <Disclose label="New recurring template">
            <Panel title="Recurring" sub="An invoice, bill, or journal that runs on a schedule">
              <ActionForm action={createRecurringAction} submit="Save the template">
                <input type="hidden" name="companyId" value={scopeId} />
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <FieldInput name="name" label="Name" required placeholder="Monthly retainer" />
                  <FieldSelect name="kind" label="Kind" options={[{ value: "invoice", label: "Invoice" }, { value: "bill", label: "Bill" }, { value: "journal", label: "Journal" }]} />
                  <FieldSelect name="frequency" label="Frequency" options={[{ value: "monthly", label: "Monthly" }, { value: "quarterly", label: "Quarterly" }, { value: "yearly", label: "Annual" }, { value: "weekly", label: "Weekly" }]} />
                  <FieldInput name="nextDate" label="Next run" type="date" defaultValue={today} required />
                </div>
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <FieldSelect name="customerId" label="Customer (invoice)" options={[{ value: "", label: "—" }, ...customers.map((row) => ({ value: row.id, label: row.name }))]} />
                  <FieldSelect name="vendorId" label="Vendor (bill)" options={[{ value: "", label: "—" }, ...vendors.map((row) => ({ value: row.id, label: row.name }))]} />
                  <FieldInput name="amount" label="Amount per run" type="number" step="0.01" min="0" defaultValue="0.00" />
                  <FieldInput name="description" label="Line description" placeholder="Standing order" />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <FieldInput name="journalDebitAccountId" label="Journal debit account" placeholder="Optional, for a journal" />
                  <FieldInput name="journalCreditAccountId" label="Journal credit account" placeholder="Optional, for a journal" />
                </div>
              </ActionForm>
            </Panel>
          </Disclose>
          <Disclose label="Add a catalog item">
            <Panel title="Product or service" sub="Selectable on a quote, invoice, order, or bill">
              <ActionForm action={createItemAction} submit="Add the item">
                <input type="hidden" name="companyId" value={scopeId} />
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <FieldInput name="name" label="Name" required />
                  <FieldInput name="sku" label="SKU" />
                  <FieldSelect name="kind" label="Type" options={[{ value: "service", label: "Service" }, { value: "inventory", label: "Inventory" }, { value: "non_inventory", label: "Non-inventory" }]} />
                  <FieldInput name="salesPrice" label="Default rate" type="number" step="0.01" min="0" defaultValue="0.00" />
                </div>
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <FieldInput name="purchasePrice" label="Cost" type="number" step="0.01" min="0" defaultValue="0.00" />
                  <FieldSelect name="incomeAccountId" label="Income account" options={[{ value: "", label: "Default" }, ...revenueAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))]} />
                  <FieldSelect name="expenseAccountId" label="COGS account" options={[{ value: "", label: "Default" }, ...accounts.filter((account) => account.type === "cogs").map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))]} />
                  <FieldSelect name="inventoryAssetAccountId" label="Inventory account" options={[{ value: "", label: "None" }, ...accounts.filter((account) => account.subtype === "inventory").map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))]} />
                </div>
                <FieldInput name="description" label="Description" />
              </ActionForm>
            </Panel>
          </Disclose>
        </div>
      </CanWrite>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel
          title="Estimates"
          sub="A quote becomes an invoice without retyping a line"
          flush
          action={<Tag tone="neutral">{estimates.length}</Tag>}
        >
          <ServerTable
            rows={estimates}
            getKey={(row) => row.id}
            dense
            empty="No estimates yet."
            columns={[
              { key: "number", header: "Estimate", render: (row) => <span className="font-mono text-[11px] text-amber">{row.number}</span> },
              { key: "customer", header: "Customer", render: (row) => <span className="truncate">{customers.find((row2) => row2.id === row.customerId)?.name ?? "—"}</span> },
              { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
              { key: "status", header: "Status", align: "right", render: (row) => <Status status={row.status} /> },
              {
                key: "act",
                header: "",
                align: "right",
                render: (row) =>
                  canWrite && row.status !== "converted" && row.status !== "declined" ? (
                    <div className="flex justify-end gap-1">
                      {row.status !== "accepted" ? (
                        <form action={setEstimateStatusRow}>
                          <input type="hidden" name="companyId" value={scopeId} />
                          <input type="hidden" name="estimateId" value={row.id} />
                          <input type="hidden" name="status" value="accepted" />
                          <button type="submit" className="font-mono text-[9.5px] tracking-wider text-up uppercase hover:underline">
                            Accept
                          </button>
                        </form>
                      ) : null}
                      <form action={convertEstimateRow}>
                        <input type="hidden" name="companyId" value={scopeId} />
                        <input type="hidden" name="estimateId" value={row.id} />
                        <button type="submit" className="font-mono text-[9.5px] tracking-wider text-amber uppercase hover:underline">
                          Convert
                        </button>
                      </form>
                    </div>
                  ) : null,
              },
            ]}
          />
        </Panel>
        <Panel title="Purchase orders" sub="A promise until it is converted to a bill" flush action={<Tag tone="neutral">{orders.length}</Tag>}>
          <ServerTable
            rows={orders}
            getKey={(row) => row.id}
            dense
            empty="No purchase orders."
            columns={[
              { key: "number", header: "PO", render: (row) => <span className="font-mono text-[11px] text-amber">{row.number}</span> },
              { key: "vendor", header: "Vendor", render: (row) => <span className="truncate">{vendors.find((row2) => row2.id === row.vendorId)?.name ?? "—"}</span> },
              { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
              { key: "status", header: "Status", align: "right", render: (row) => <Status status={row.status} /> },
              {
                key: "act",
                header: "",
                align: "right",
                render: (row) =>
                  canWrite && !row.billId && row.status !== "void" && row.status !== "converted" ? (
                    <form action={convertPurchaseOrderRow}>
                      <input type="hidden" name="companyId" value={scopeId} />
                      <input type="hidden" name="poId" value={row.id} />
                      <button type="submit" className="font-mono text-[9.5px] tracking-wider text-amber uppercase hover:underline">
                        Convert
                      </button>
                    </form>
                  ) : row.billId ? (
                    <Tag tone="up">billed</Tag>
                  ) : null,
              },
            ]}
          />
        </Panel>
      </div>

      <Panel
        title="Recurring templates"
        sub="One click runs what is due and advances the schedule. A run creates a real document."
        flush
        action={<Tag tone={due.length ? "warn" : "up"}>{due.length ? `${due.length} due` : "nothing due"}</Tag>}
      >
        <ServerTable
          rows={recurring}
          getKey={(row) => row.id}
          dense
          empty="No recurring templates."
          columns={[
            { key: "name", header: "Template", render: (row) => <span className="truncate">{row.name}</span> },
            { key: "kind", header: "Kind", render: (row) => <Tag tone="neutral">{row.kind}</Tag> },
            { key: "freq", header: "Every", render: (row) => <span className="font-mono text-[10px]">{row.intervalCount} {row.frequency}</span> },
            { key: "next", header: "Next", render: (row) => <span className="font-mono text-[10px]">{row.nextDate}</span> },
            { key: "last", header: "Last", render: (row) => <span className="font-mono text-[10px] text-muted-foreground">{row.lastRunDate ?? "—"}</span> },
            { key: "state", header: "", align: "right", render: (row) => (row.isActive ? (dueIds.has(row.id) ? <Tag tone="warn">due</Tag> : <Tag tone="up">on</Tag>) : <Tag tone="neutral">paused</Tag>) },
            {
              key: "act",
              header: "",
              align: "right",
              render: (row) =>
                canWrite ? (
                  <div className="flex justify-end gap-1">
                    {row.isActive ? (
                      <form action={runRecurringRow}>
                        <input type="hidden" name="companyId" value={scopeId} />
                        <input type="hidden" name="recurringId" value={row.id} />
                        <button type="submit" className="font-mono text-[9.5px] tracking-wider text-amber uppercase hover:underline">
                          Run due now
                        </button>
                      </form>
                    ) : null}
                    <form action={pauseRecurringRow}>
                      <input type="hidden" name="companyId" value={scopeId} />
                      <input type="hidden" name="recurringId" value={row.id} />
                      <input type="hidden" name="active" value={row.isActive ? "false" : "true"} />
                      <button type="submit" className="font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase hover:underline">
                        {row.isActive ? "Pause" : "Resume"}
                      </button>
                    </form>
                  </div>
                ) : null,
            },
          ]}
        />
      </Panel>

      <div className="grid gap-3 xl:grid-cols-[1.2fr_1fr]">
        <Panel title="Catalog" sub="Products and services with their own income and cost accounts" flush>
          <ServerTable
            rows={items}
            getKey={(row) => row.id}
            dense
            empty="No items yet."
            columns={[
              { key: "name", header: "Item", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "sku", header: "SKU", render: (row) => <span className="font-mono text-[10px]">{row.sku || "—"}</span> },
              { key: "kind", header: "Type", render: (row) => <Tag tone={row.kind === "inventory" ? "warn" : "neutral"}>{row.kind.replace("_", "-")}</Tag> },
              { key: "price", header: "Rate", align: "right", render: (row) => <Cash minor={row.salesPrice} /> },
              { key: "qty", header: "On hand", align: "right", render: (row) => (row.trackInventory ? <Qty milli={Number(row.qtyOnHandMilli)} /> : <span className="text-muted-foreground">—</span>) },
            ]}
          />
        </Panel>
        <Panel title="Vendor credits" sub="A vendor owes the company. Applied against a bill or carried." flush>
          <ServerTable
            rows={credits}
            getKey={(row) => row.id}
            dense
            empty="No vendor credits."
            columns={[
              { key: "number", header: "Credit", render: (row) => <span className="font-mono text-[11px] text-amber">{row.number}</span> },
              { key: "vendor", header: "Vendor", render: (row) => <span className="truncate">{vendors.find((row2) => row2.id === row.vendorId)?.name ?? "—"}</span> },
              { key: "amount", header: "Amount", align: "right", render: (row) => <Cash minor={row.amount} /> },
              { key: "open", header: "Unapplied", align: "right", render: (row) => <Cash minor={row.amount - row.applied} /> },
              { key: "status", header: "Status", align: "right", render: (row) => <Status status={row.status} /> },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_1.3fr]">
        <CanWrite role={role} what="Running payroll">
          <Panel title="Payroll register" sub="One balanced entry: gross wages, withholdings, employer tax, net pay">
            <ActionForm action={runPayrollAction} submit="Post the payroll run">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldInput name="date" label="Pay date" type="date" defaultValue={today} required />
                <FieldInput name="memo" label="Memo" placeholder="Payroll register" />
                <FieldInput name="employeeTaxBps" label="Employee tax (bps)" type="number" min="0" defaultValue="1850" hint="18.50% of gross" />
                <FieldInput name="employerTaxBps" label="Employer tax (bps)" type="number" min="0" defaultValue="765" hint="7.65% of gross" />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldSelect name="paidFromAccountId" label="Net pay from" options={cashAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))} />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldInput name="employee" label="Employee" placeholder="Name" />
                <FieldInput name="gross" label="Gross" type="number" step="0.01" min="0" placeholder="0.00" />
                <span />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldInput name="employee" label="Employee" placeholder="Name" />
                <FieldInput name="gross" label="Gross" type="number" step="0.01" min="0" placeholder="0.00" />
                <span />
              </div>
            </ActionForm>
          </Panel>
        </CanWrite>
        <Panel title="Payroll runs" sub="Each run is one balanced journal, never a set of loose numbers" flush>
          <ServerTable
            rows={payroll}
            getKey={(row) => row.id}
            dense
            empty="No payroll runs yet."
            columns={[
              { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
              { key: "memo", header: "Memo", render: (row) => <span className="truncate">{row.memo}</span> },
              { key: "heads", header: "Heads", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.headcount}</span> },
              { key: "gross", header: "Gross", align: "right", render: (row) => <Cash minor={row.gross} /> },
              { key: "tax", header: "Withheld", align: "right", render: (row) => <Cash minor={row.employeeTax + row.employerTax} /> },
              { key: "net", header: "Net", align: "right", render: (row) => <Cash minor={row.net} /> },
            ]}
            footer={
              payroll.length ? (
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium" colSpan={3}>Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payroll.reduce((sum, run) => sum + run.gross, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payroll.reduce((sum, run) => sum + run.employeeTax + run.employerTax, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payroll.reduce((sum, run) => sum + run.net, 0)} /></td>
                </tr>
              ) : null
            }
          />
        </Panel>
      </div>

      <Panel title="Vendor credit and bill conversion" sub="Credits and open bills, so a return can be taken off what is owed">
        <div className="grid gap-2 text-xs sm:grid-cols-2">
          <div className="border border-border px-2 py-1.5">
            <div className="font-mono text-[10px] tracking-wider text-amber uppercase">Open bills</div>
            {openBills.length ? (
              <ul className="mt-1 flex flex-col gap-0.5">
                {openBills.slice(0, 6).map((bill) => (
                  <li key={bill.id} className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[10px]">{bill.number}</span>
                    <span className="truncate text-muted-foreground">{vendors.find((row) => row.id === bill.vendorId)?.name ?? "—"}</span>
                    <span className="font-mono tabular-nums">{money((bill.total - bill.amountPaid - bill.creditTotal) / 100)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-muted-foreground">Nothing open.</p>
            )}
          </div>
          <CanWrite role={role} what="Issuing a vendor credit">
            <ActionForm action={createVendorCreditAction} submit="Issue the credit">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-1 sm:grid-cols-2">
                <FieldSelect name="vendorId" label="Vendor" required options={[{ value: "", label: "Choose a vendor" }, ...vendors.map((row) => ({ value: row.id, label: row.name }))]} />
                <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
              </div>
              <div className="grid gap-1 sm:grid-cols-2">
                <FieldInput name="amount" label="Credit amount" type="number" step="0.01" min="0" required defaultValue="0.00" />
                <FieldSelect name="accountId" label="Credit account" options={[{ value: "", label: "Vendor default" }, ...expenseAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))]} />
              </div>
              <div className="grid gap-1 sm:grid-cols-2">
                <FieldSelect name="billId" label="Apply to bill" options={[{ value: "", label: "Carry as a credit" }, ...openBills.map((row) => ({ value: row.id, label: row.number }))]} />
                <FieldInput name="applyAmount" label="Applied amount" type="number" step="0.01" min="0" placeholder="Full credit" />
              </div>
              <FieldInput name="reason" label="Reason" />
            </ActionForm>
          </CanWrite>
        </div>
      </Panel>

      <p className="px-1 text-[10px] text-muted-foreground">
        Classes on the line drive the P&L by class: {classes.map((row) => row.name).join(", ") || "no classes defined yet"}. A line with no class reports as
        unclassified rather than being folded into another department.
      </p>
      <p className="px-1 text-[10px] text-muted-foreground">
        Invoices on these books: {invoices.filter((row) => row.status === "open" || row.status === "partial").length} open.{" "}
        <Link href={`/books/c/${companyId}/sales`} className="text-amber hover:underline">
          Sales desk →
        </Link>
      </p>
    </BooksChrome>
  )
}
