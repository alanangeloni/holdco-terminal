import { Panel, Tag, Empty } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, Kpis, Status, Qty } from "@/components/books/kit"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { ActionForm, Disclose, FieldInput, FieldSelect } from "@/components/books/forms"
import { loadBooksContext } from "@/lib/books/page-data"
import { CanWrite } from "@/components/books/can-write"
import { roleCan } from "@/lib/books/access"
import { createBillAction, createVendorAction, payBillAction, recordExpenseAction, voidBillRow } from "@/lib/books/actions"
import { listBills, listExpenses, listPurchaseOrders, listVendors, openBills, vendors1099 } from "@/lib/books/expenses"
import { accountsByCode } from "@/lib/books/repo"
import { listTime, projectCosting, listProjects, inventoryValuation, listFixedAssets } from "@/lib/books/operations"
import { apAging, expensesByVendor } from "@/lib/books/query"
import { todayISO } from "@/lib/books/money"
import { money } from "@/lib/format"

/**
 * Expenses.
 *
 * Vendors, bills, bill payments, receipts, purchase orders, and the 1099 working
 * list. The receipt upload writes to local disk and stores only the name, size, and
 * relative path, so there is nothing to configure and nothing hosted.
 */
export default async function ExpensesPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const context = await loadBooksContext({ companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} />
  if (!context.companyId) return <BooksWall reason="walled" />
  // Write forms are only offered to a session whose role can use them; the server
  // refuses the action regardless.
  const role = context.role

  const period = context.period
  const from = `${period || todayISO().slice(0, 7)}-01`
  const to = context.asOf || todayISO()
  const [vendors, bills, expenses, orders, open, aging, byVendor, accounts, nine99, projects, time, tracked, assets] = await Promise.all([
    listVendors(context.principal, context.companyId),
    listBills(context.principal, context.companyId),
    listExpenses(context.principal, context.companyId),
    listPurchaseOrders(context.principal, context.companyId),
    openBills(context.principal, context.companyId),
    apAging(context.principal, { companyId: context.companyId, asOf: to }),
    expensesByVendor(context.principal, { companyId: context.companyId, from, to }),
    accountsByCode(context.companyId),
    vendors1099(context.principal, context.companyId, Number((period || to).slice(0, 4))),
    listProjects(context.principal, context.companyId),
    listTime(context.principal, context.companyId),
    inventoryValuation(context.principal, context.companyId),
    listFixedAssets(context.principal, context.companyId),
  ])
  const openTotal = bills.filter((row) => row.status === "open" || row.status === "partial").reduce((sum, row) => sum + row.total - row.amountPaid - row.creditTotal, 0)
  const cashAccounts = accounts.filter((account) => ["cash", "undeposited", "credit_card"].includes(account.subtype))
  const expenseAccounts = accounts.filter((account) => ["expense", "cogs", "other_income"].includes(account.type))
  const today = todayISO()
  const withReceipt = expenses.filter((row) => row.receiptName)
  const projectRow = projects[0] ? await projectCosting(context.principal, context.companyId, projects[0].id) : null

  return (
    <BooksChrome
      context={context}
      section="Expenses"
      activeHref={`/books/c/${companyId}/expenses`}
      title={`${context.company?.name ?? "Books"} · expenses`}
      job="Vendors, bills, receipts, and the payables side of the ledger."
      lede="A bill posts a payable and its expense. A bill payment pays it down. A receipt is stored on this machine, never uploaded."
      actions={<Tag tone="neutral">{vendors.length} vendors</Tag>}
    >
      <Kpis
        items={[
          { label: "Open A/P", value: <Cash minor={openTotal} />, sub: `${bills.filter((row) => row.status === "open" || row.status === "partial").length} bills` },
          { label: "Past due", value: <Cash minor={aging.totals.total - aging.totals.current} className="text-down" /> },
          { label: "Bills", value: <span className="font-mono tabular-nums">{bills.length}</span> },
          { label: "Expenses", value: <span className="font-mono tabular-nums">{expenses.length}</span>, sub: `${withReceipt.length} with a receipt` },
          { label: "Purchase orders", value: <span className="font-mono tabular-nums">{orders.length}</span> },
          { label: "1099 vendors", value: <span className="font-mono tabular-nums">{vendors.filter((row) => row.is1099).length}</span>, sub: <Cash minor={nine99.total} /> },
        ]}
      />

      <CanWrite role={role} what="Entering a bill">
      <div className="flex flex-wrap items-start gap-2">
        <Disclose label="New bill">
          <Panel title="New bill" sub="One line per bill is enough for most vendors; split a larger bill by entering it twice.">
            <ActionForm action={createBillAction} submit="Post the bill">
              <input type="hidden" name="companyId" value={context.companyId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldSelect name="vendorId" label="Vendor" required options={[{ value: "", label: "Choose a vendor" }, ...vendors.map((row) => ({ value: row.id, label: row.name }))]} />
                <FieldInput name="issueDate" label="Bill date" type="date" defaultValue={today} required />
                <FieldInput name="dueDate" label="Due" type="date" />
                <FieldSelect name="accountId" label="Expense account" required options={[{ value: "", label: "Choose an account" }, ...expenseAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))]} />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldInput name="description" label="Description" placeholder="What it was for" />
                <FieldInput name="qty" label="Qty" type="number" step="0.01" min="0" defaultValue="1" />
                <FieldInput name="amount" label="Amount" type="number" step="0.01" min="0" required defaultValue="0.00" />
              </div>
              <FieldInput name="memo" label="Memo" />
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Pay bills">
          <Panel title="Pay a bill" sub="One bill at a time; the rest stays open">
            <ActionForm action={payBillAction} submit="Record the payment">
              <input type="hidden" name="companyId" value={context.companyId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldSelect name="vendorId" label="Vendor" required options={[{ value: "", label: "Choose a vendor" }, ...vendors.map((row) => ({ value: row.id, label: row.name }))]} />
                <FieldSelect name="billId" label="Bill" required options={[{ value: "", label: "Choose a bill" }, ...open.map((row) => ({ value: row.id, label: `${row.number} · ${(row.open / 100).toFixed(2)} open` }))]} />
                <FieldInput name="amount" label="Amount" type="number" step="0.01" min="0" required defaultValue="0.00" />
                <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <FieldSelect name="method" label="Method" options={[{ value: "ach", label: "ACH" }, { value: "check", label: "Check" }, { value: "card", label: "Card" }]} />
                <FieldInput name="reference" label="Reference" />
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Record an expense with a receipt">
          <Panel title="Expense" sub="For a card swipe or a receipt in a drawer. The file stays on this machine.">
            <ActionForm action={recordExpenseAction} submit="Record the expense">
              <input type="hidden" name="companyId" value={context.companyId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
                <FieldInput name="amount" label="Amount" type="number" step="0.01" min="0" required defaultValue="0.00" />
                <FieldInput name="taxAmount" label="Tax included" type="number" step="0.01" min="0" defaultValue="0.00" />
                <FieldSelect name="vendorId" label="Vendor" options={[{ value: "", label: "No vendor" }, ...vendors.map((row) => ({ value: row.id, label: row.name }))]} />
              </div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldSelect name="accountId" label="Expense account" required options={[{ value: "", label: "Choose an account" }, ...expenseAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))]} />
                <FieldSelect name="paidFromAccountId" label="Paid from" options={cashAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))} />
                <FieldInput name="memo" label="Memo" />
                <div>
                  <label htmlFor="receipt" className="text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">
                    Receipt
                  </label>
                  <input id="receipt" name="receipt" type="file" accept="image/*,application/pdf" className="mt-0.5 block w-full font-mono text-[10px] text-muted-foreground" />
                </div>
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Add a vendor">
          <Panel title="New vendor">
            <ActionForm action={createVendorAction} submit="Add the vendor">
              <input type="hidden" name="companyId" value={context.companyId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                <FieldInput name="name" label="Name" required />
                <FieldInput name="email" label="Email" type="email" />
                <FieldInput name="termsDays" label="Terms (days)" type="number" min="0" defaultValue="30" />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <input type="checkbox" name="is1099" className="size-3 accent-[var(--amber)]" />
                  1099 vendor
                </label>
                <FieldInput name="taxIdLast4" label="Tax id, last four" />
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
      </div>
      </CanWrite>

      <Panel title="Bills" sub="A voided bill keeps its lines and leaves the payable" flush>
        <ServerTable
          rows={bills}
          getKey={(row) => row.id}
          dense
          empty="No bills yet."
          columns={[
            { key: "number", header: "Bill", render: (row) => <span className="font-mono text-[11px] text-amber">{row.number}</span> },
            { key: "vendor", header: "Vendor", render: (row) => <span className="truncate">{vendors.find((vendor) => vendor.id === row.vendorId)?.name ?? row.vendorId}</span> },
            { key: "issue", header: "Dated", render: (row) => <span className="font-mono text-[10px]">{row.issueDate}</span> },
            { key: "due", header: "Due", render: (row) => <span className="font-mono text-[10px]">{row.dueDate}</span> },
            { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
            { key: "open", header: "Open", align: "right", render: (row) => <Cash minor={row.total - row.amountPaid - row.creditTotal} /> },
            { key: "flag", header: "", align: "right", render: (row) => (row.is1099 ? <Tag tone="warn">1099</Tag> : null) },
            { key: "status", header: "Status", align: "right", render: (row) => <Status status={row.status} /> },
            {
              key: "act",
              header: "",
              align: "right",
              render: (row) =>
                roleCan(role, "books.void") && row.status !== "void" && row.amountPaid === 0 && row.creditTotal === 0 ? (
                  <form action={voidBillRow}>
                    <input type="hidden" name="companyId" value={companyId} />
                    <input type="hidden" name="billId" value={row.id} />
                    <input type="hidden" name="reason" value="Voided from the expenses desk" />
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
        <Panel title="Expenses with a receipt" sub="Stored locally under .data/books-receipts" flush>
          <ServerTable
            rows={withReceipt}
            getKey={(row) => row.id}
            dense
            empty="No receipts yet."
            columns={[
              { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
              { key: "memo", header: "Memo", render: (row) => <span className="truncate">{row.memo || "—"}</span> },
              { key: "amount", header: "Amount", align: "right", render: (row) => <Cash minor={row.amount} /> },
              {
                key: "receipt",
                header: "Receipt",
                align: "right",
                render: (row) => (
                  <a
                    href={`/api/books/receipt?companyId=${companyId}&path=${encodeURIComponent(row.receiptPath)}`}
                    className="font-mono text-[10px] text-amber hover:underline"
                  >
                    {row.receiptName}
                  </a>
                ),
              },
            ]}
          />
        </Panel>
        <Panel title="Spend by vendor" sub="Billed in this month" flush>
          <ServerTable
            rows={byVendor.slice(0, 8)}
            getKey={(row) => row.id}
            dense
            empty="No bills this month."
            columns={[
              { key: "name", header: "Vendor", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "count", header: "Bills", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.count}</span> },
              { key: "amount", header: "Amount", align: "right", render: (row) => <Cash minor={row.amount} /> },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel title="Purchase orders" sub="A PO is a promise, not a posting" flush>
          <ServerTable
            rows={orders}
            getKey={(row) => row.id}
            dense
            empty="No purchase orders."
            columns={[
              { key: "number", header: "PO", render: (row) => <span className="font-mono text-[11px] text-amber">{row.number}</span> },
              { key: "vendor", header: "Vendor", render: (row) => <span className="truncate">{vendors.find((vendor) => vendor.id === row.vendorId)?.name ?? "—"}</span> },
              { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
              { key: "status", header: "Status", align: "right", render: (row) => <Status status={row.status} /> },
            ]}
          />
        </Panel>
        <Panel title="1099 working list" sub={`Paid in ${(period || to).slice(0, 4)}. A list for a preparer, not a filing.`} flush>
          <ServerTable
            rows={nine99.rows}
            getKey={(row) => row.vendorId}
            dense
            empty="No 1099 vendor has been paid this year."
            columns={[
              { key: "name", header: "Vendor", render: (row) => <span className="truncate">{row.vendorName}</span> },
              { key: "id", header: "Tax id", render: (row) => <span className="font-mono text-[10px]">···{row.taxIdLast4 || "—"}</span> },
              { key: "paid", header: "Paid", align: "right", render: (row) => <Cash minor={row.paid} /> },
            ]}
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1 text-left font-medium">Total</td>
                <td />
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  <Cash minor={nine99.total} />
                </td>
              </tr>
            }
          />
        </Panel>
        <Panel title="Inventory at FIFO" sub="Tracked items and what their layers are worth" flush>
          <ServerTable
            rows={tracked}
            getKey={(row) => row.itemId}
            dense
            empty="No tracked items."
            columns={[
              { key: "name", header: "Item", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "qty", header: "On hand", align: "right", render: (row) => <Qty milli={row.qtyMilli} /> },
              { key: "cost", header: "Avg cost", align: "right", render: (row) => <Cash minor={row.averageCost} /> },
              { key: "value", header: "Value", align: "right", render: (row) => <Cash minor={row.value} /> },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Fixed assets" sub="Straight line. A run charges one month and never twice." flush>
          <ServerTable
            rows={assets}
            getKey={(row) => row.id}
            dense
            empty="No assets on the register."
            columns={[
              { key: "name", header: "Asset", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "cost", header: "Cost", align: "right", render: (row) => <Cash minor={row.cost} /> },
              { key: "monthly", header: "Monthly", align: "right", render: (row) => <Cash minor={row.monthly} /> },
              { key: "charged", header: "Charged", align: "right", render: (row) => <Cash minor={row.charged} /> },
              { key: "nbv", header: "NBV", align: "right", render: (row) => <Cash minor={row.netBookValue} /> },
            ]}
          />
        </Panel>
        <Panel title="Time and projects" sub={projectRow?.project ? `${projectRow.project.name} · ${(projectRow.minutes / 60).toFixed(1)} hours` : "No project yet"} flush>
          <ServerTable
            rows={time.slice(0, 10)}
            getKey={(row) => row.id}
            dense
            empty="No time logged."
            columns={[
              { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
              { key: "who", header: "Who", render: (row) => <span className="truncate">{row.personName}</span> },
              { key: "hours", header: "Hours", align: "right", render: (row) => <span className="font-mono tabular-nums">{(row.minutes / 60).toFixed(2)}</span> },
              { key: "value", header: "Value", align: "right", render: (row) => <Cash minor={row.value} /> },
              { key: "bill", header: "", align: "right", render: (row) => (row.invoicedInvoiceId ? <Tag tone="up">Billed</Tag> : row.billable ? <Tag tone="warn">Open</Tag> : <Tag tone="neutral">Internal</Tag>) },
            ]}
          />
          {projectRow ? (
            <p className="border-t border-border px-2 py-1 font-mono text-[10px] text-muted-foreground">
              Billed {money(projectRow.billedValue / 100)} · unbilled {money(projectRow.unbilledValue / 100)} · budget {money((projectRow.project?.budgetAmount ?? 0) / 100)}
            </p>
          ) : null}
        </Panel>
      </div>

      <Panel title="Expense accounts" sub="What this company can post a cost against">
        <div className="flex flex-wrap gap-1.5">
          {expenseAccounts.map((account) => (
            <Tag key={account.id} tone="neutral">
              {account.code} · {account.name}
            </Tag>
          ))}
          {!expenseAccounts.length ? <Empty>No expense accounts on the chart.</Empty> : null}
        </div>
      </Panel>
    </BooksChrome>
  )
}
