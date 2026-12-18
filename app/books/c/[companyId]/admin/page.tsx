import { Panel, Tag } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, ComingSoon, Kpis, Status } from "@/components/books/kit"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { ActionForm, Disclose, FieldInput, FieldSelect } from "@/components/books/forms"
import { loadBooksContext } from "@/lib/books/page-data"
import { CanWrite } from "@/components/books/can-write"
import {
  createAccountAction,
  fxRateAction,
  logTimeAction,
  receiveStockAction,
  runDepreciationAction,
  runRecurringRow,
  saveBudgetAction,
  setBooksRoleAction,
} from "@/lib/books/actions"
import { accountsByCode, booksRolesFor, listDimensions, listFxRates, listItems, listTaxRates, periodRows } from "@/lib/books/repo"
import { listFixedAssets, listProjects, listRecurring, listTime, inventoryValuation } from "@/lib/books/operations"
import { listAudit } from "@/lib/books/repo"
import { trialBalance } from "@/lib/books/query"
import { todayISO } from "@/lib/books/money"
import { monthLabel } from "@/lib/format"

/**
 * Setup.
 *
 * The chart, the dimensions, the tax rates, the stored exchange rates, the roles,
 * the recurring templates, the fixed-asset register, and the time and inventory
 * registers. It is also where the five stubbed features say plainly that they are
 * stubbed — with no figure invented to fill the space.
 */
export default async function SetupPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const context = await loadBooksContext({ companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} />
  if (!context.companyId) return <BooksWall reason="walled" />
  // Whether this session may change the books; the server refuses regardless.
  const role = context.role
  const scopeId = context.companyId
  const period = context.period || todayISO().slice(0, 7)
  const today = todayISO()

  const [accounts, dimensions, rates, fx, roles, recurring, assets, projects, time, tracked, items, periods, trial, audit] = await Promise.all([
    accountsByCode(scopeId),
    listDimensions(context.principal, scopeId),
    listTaxRates(context.principal, scopeId),
    listFxRates(context.principal, scopeId),
    booksRolesFor(context.principal, scopeId),
    listRecurring(context.principal, scopeId),
    listFixedAssets(context.principal, scopeId),
    listProjects(context.principal, scopeId),
    listTime(context.principal, scopeId),
    inventoryValuation(context.principal, scopeId),
    listItems(context.principal, scopeId),
    periodRows(context.principal, scopeId),
    trialBalance(context.principal, { companyId: scopeId, asOf: context.asOf || today }),
    listAudit(context.principal, scopeId, 40),
  ])
  const revenueAndExpense = accounts.filter((account) => ["revenue", "cogs", "expense", "other_income"].includes(account.type))
  const openPeriods = periods.length ? periods : [{ period, status: "open" as const, id: period, companyId: scopeId, closedAt: null, closedByActorId: null, closedByName: "", note: "" }]
  const canApprove = context.role === "approver"

  return (
    <BooksChrome
      context={context}
      section="Setup"
      activeHref={`/books/c/${companyId}/admin`}
      title={`${context.company?.name ?? "Books"} · setup`}
      job="The chart, the registers, the roles, the closing date, and an honest list of what is not built."
      lede="Anything marked coming soon has no data behind it and never will until it is actually built. Nothing on this page invents a figure."
      actions={<Tag tone={context.role === "approver" ? "up" : "neutral"}>{context.role ?? "no role"}</Tag>}
    >
      <Kpis
        items={[
          { label: "Accounts", value: <span className="font-mono tabular-nums">{accounts.length}</span> },
          { label: "Books", value: trial.balanced ? <Tag tone="up">In balance</Tag> : <Tag tone="down">Off</Tag> },
          { label: "Roles", value: <span className="font-mono tabular-nums">{roles.length}</span> },
          { label: "Recurring", value: <span className="font-mono tabular-nums">{recurring.filter((row) => row.isActive).length}</span>, sub: `${recurring.length} total` },
          { label: "Assets", value: <span className="font-mono tabular-nums">{assets.length}</span> },
          { label: "Tax rates", value: <span className="font-mono tabular-nums">{rates.length}</span> },
        ]}
      />

      <Panel title="What is not built yet" sub="Each of these is a placeholder with no data behind it.">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <ComingSoon
            title="Live bank feeds"
            what="A direct connection to the bank, so a statement arrives without a download step."
            why="Needs a bank's own credential and a hosted aggregator. Books takes the statement file instead, which works today and needs no third party."
          />
          <ComingSoon
            title="Payment processing"
            what="Charging a customer's card or pulling an ACH from the invoice itself."
            why="Needs a processor account, a merchant agreement, and cardholder data handling that this book is not built to hold. A payment is recorded here, not taken here."
          />
          <ComingSoon
            title="Payroll filings"
            what="Producing and submitting the quarterly and annual payroll returns."
            why="The register runs and posts a balanced entry on the Planning desk. Filing needs tax tables that change every year and a filing relationship, which this book does not hold."
          />
          <ComingSoon
            title="Tax filing"
            what="Producing and submitting a return."
            why="Sales tax is charged and income tax is provided for. Nothing on these books is filed with anyone."
          />
          <ComingSoon
            title="Emailing invoices"
            what="Sending the invoice from the terminal."
            why="Needs a mail service and a deliverability story. The invoice prints to PDF, and the customer file holds the address it would go to."
          />
        </div>
      </Panel>

      <CanWrite role={role} what="Changing the chart or the registers">
      <div className="flex flex-wrap items-start gap-2">
        <Disclose label="Add an account">
          <Panel title="New account" sub="Codes are unique per company">
            <ActionForm action={createAccountAction} submit="Add the account">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldInput name="code" label="Code" required placeholder="6300" />
                <FieldInput name="name" label="Name" required />
                <FieldSelect
                  name="type"
                  label="Type"
                  options={[
                    { value: "asset", label: "Asset" },
                    { value: "liability", label: "Liability" },
                    { value: "equity", label: "Equity" },
                    { value: "revenue", label: "Revenue" },
                    { value: "cogs", label: "Cost of revenue" },
                    { value: "expense", label: "Expense" },
                    { value: "other_income", label: "Other income" },
                  ]}
                />
                <FieldSelect
                  name="subtype"
                  label="Subtype"
                  options={[
                    { value: "expense", label: "Expense" },
                    { value: "cash", label: "Bank / cash" },
                    { value: "receivable", label: "Receivable" },
                    { value: "payable", label: "Payable" },
                    { value: "income", label: "Income" },
                    { value: "cogs", label: "Cost of sales" },
                    { value: "fixed_asset", label: "Fixed asset" },
                    { value: "credit_card", label: "Credit card" },
                  ]}
                />
              </div>
              <FieldInput name="description" label="Description" />
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Store an exchange rate">
          <Panel title="Exchange rate" sub="A document in another currency posts at the newest stored rate on or before its date">
            <ActionForm action={fxRateAction} submit="Save the rate">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldInput name="currency" label="Currency" required placeholder="EUR" defaultValue="EUR" />
                <FieldInput name="rate" label="Rate to base" type="number" step="0.00000001" min="0" required placeholder="1.08" />
                <FieldInput name="asOf" label="As of" type="date" defaultValue={today} required />
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Run depreciation">
          <Panel title="Depreciation" sub="Straight line, one month at a time. A month already charged is skipped.">
            <ActionForm action={runDepreciationAction} submit="Post the charge">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-2">
                <FieldSelect name="period" label="Period" required options={openPeriods.slice(0, 24).map((row) => ({ value: row.period, label: `${monthLabel(row.period)} · ${row.status}` }))} />
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Save a budget">
          <Panel title="Budget" sub="Saving replaces the lines for that month">
            <ActionForm action={saveBudgetAction} submit="Save the budget">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-2">
                <FieldSelect name="period" label="Period" required options={openPeriods.slice(0, 24).map((row) => ({ value: row.period, label: monthLabel(row.period) }))} />
              </div>
              <div className="flex flex-col gap-1">
                {revenueAndExpense.slice(0, 6).map((account) => (
                  <div key={account.id} className="grid grid-cols-[minmax(0,1fr)_120px] items-center gap-2">
                    <span className="truncate font-mono text-[10.5px] text-muted-foreground">
                      {account.code} · {account.name}
                    </span>
                    <input type="hidden" name="accountId" value={account.id} />
                    <FieldInput name="amount" label="" type="number" step="0.01" min="0" defaultValue="0.00" />
                  </div>
                ))}
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Receive stock">
          <Panel title="Stock receipt" sub="Creates a new FIFO layer at the cost given">
            <ActionForm action={receiveStockAction} submit="Receive it">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldSelect name="itemId" label="Item" required options={items.filter((row) => row.trackInventory).map((row) => ({ value: row.id, label: row.name }))} />
                <FieldInput name="qty" label="Quantity" type="number" step="0.001" min="0" required />
                <FieldInput name="unitCost" label="Unit cost" type="number" step="0.01" min="0" required />
                <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Log time">
          <Panel title="Time" sub="Rate is stored per entry, so a project keeps the rate it was worked at">
            <ActionForm action={logTimeAction} submit="Log it">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <FieldSelect name="projectId" label="Project" options={[{ value: "", label: "No project" }, ...projects.map((row) => ({ value: row.id, label: row.name }))]} />
                <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
                <FieldInput name="hours" label="Hours" type="number" step="0.25" min="0" required />
                <FieldInput name="rate" label="Rate" type="number" step="0.01" min="0" defaultValue="150.00" />
              </div>
              <FieldInput name="memo" label="What was done" />
            </ActionForm>
          </Panel>
        </Disclose>
      </div>
      </CanWrite>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Roles" sub="A Books role sits on top of the company wall. Closing a period needs an approver." flush>
          <ServerTable
            rows={roles}
            getKey={(row) => row.id}
            dense
            empty="No explicit grants. A company member keeps the books on their own companies by default."
            columns={[
              { key: "actor", header: "Actor", render: (row) => <span className="truncate font-mono text-[10.5px]">{row.actorId}</span> },
              { key: "role", header: "Role", render: (row) => <Tag tone={row.role === "approver" ? "up" : row.role === "viewer" ? "neutral" : "info"}>{row.role}</Tag> },
              { key: "since", header: "Granted", render: (row) => <span className="font-mono text-[10px] text-muted-foreground">{row.createdAt.toISOString().slice(0, 10)}</span> },
            ]}
          />
          {canApprove ? (
            <div className="border-t border-border p-2">
              <ActionForm action={setBooksRoleAction} submit="Grant">
                <input type="hidden" name="companyId" value={scopeId} />
                <div className="grid gap-2 sm:grid-cols-3">
                  <FieldInput name="actorId" label="Actor id" placeholder="hm_elena" required />
                  <FieldSelect
                    name="role"
                    label="Role"
                    options={[
                      { value: "viewer", label: "Viewer" },
                      { value: "bookkeeper", label: "Bookkeeper" },
                      { value: "accountant", label: "Accountant" },
                      { value: "approver", label: "Approver" },
                    ]}
                  />
                </div>
              </ActionForm>
            </div>
          ) : (
            <p className="border-t border-border px-2 py-1.5 text-[11px] text-muted-foreground">Only an approver can grant a Books role.</p>
          )}
        </Panel>

        <Panel title="Recurring templates" sub="A run creates the document and moves the next date forward" flush>
          <ServerTable
            rows={recurring}
            getKey={(row) => row.id}
            dense
            empty="No recurring templates."
            columns={[
              { key: "name", header: "Template", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "kind", header: "Kind", render: (row) => <Tag tone="neutral">{row.kind}</Tag> },
              { key: "next", header: "Next", render: (row) => <span className="font-mono text-[10px]">{row.nextDate}</span> },
              { key: "active", header: "", align: "right", render: (row) => (row.isActive ? <Tag tone="up">on</Tag> : <Tag tone="neutral">paused</Tag>) },
              {
                key: "run",
                header: "",
                align: "right",
                render: (row) =>
                  row.isActive ? (
                    <form action={runRecurringRow}>
                      <input type="hidden" name="companyId" value={scopeId} />
                      <input type="hidden" name="recurringId" value={row.id} />
                      <button type="submit" className="font-mono text-[9.5px] tracking-wider text-amber uppercase hover:underline">
                        Run
                      </button>
                    </form>
                  ) : null,
              },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel title="Chart of accounts" sub={`${accounts.length} accounts`} flush>
          <ServerTable
            rows={accounts}
            getKey={(row) => row.id}
            dense
            empty="No chart."
            maxHeight={340}
            columns={[
              { key: "code", header: "Code", width: "56px", render: (row) => <span className="font-mono text-[10px] text-amber">{row.code}</span> },
              { key: "name", header: "Account", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "type", header: "Type", render: (row) => <Tag tone="neutral">{row.type}</Tag> },
            ]}
          />
        </Panel>
        <Panel title="Registers" sub="Dimensions, tax rates, and stored rates" flush>
          <div className="flex flex-col gap-1.5 p-2 text-xs">
            <div>
              <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Classes and locations</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {dimensions.map((row) => (
                  <Tag key={row.id} tone={row.kind === "class" ? "info" : row.kind === "location" ? "neutral" : "warn"}>
                    {row.kind} · {row.name}
                  </Tag>
                ))}
                {!dimensions.length ? <span className="text-muted-foreground">None.</span> : null}
              </div>
            </div>
            <div>
              <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Sales tax rates</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {rates.map((row) => (
                  <Tag key={row.id} tone={row.isDefault ? "accent" : "neutral"}>
                    {row.name} · {(row.bps / 100).toFixed(2)}%
                  </Tag>
                ))}
                {!rates.length ? <span className="text-muted-foreground">None.</span> : null}
              </div>
            </div>
            <div>
              <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Stored rates</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {fx.map((row) => (
                  <Tag key={row.id} tone="neutral">
                    {row.currency} · {(Number(row.rateE8) / 1e8).toFixed(4)} · {row.asOf}
                  </Tag>
                ))}
                {!fx.length ? <span className="text-muted-foreground">Only the base currency is in use.</span> : null}
              </div>
            </div>
          </div>
        </Panel>
        <Panel title="Fixed assets" sub="Straight line, cost less salvage over the life" flush>
          <ServerTable
            rows={assets}
            getKey={(row) => row.id}
            dense
            empty="No assets."
            maxHeight={340}
            columns={[
              { key: "name", header: "Asset", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "cost", header: "Cost", align: "right", render: (row) => <Cash minor={row.cost} /> },
              { key: "nbv", header: "NBV", align: "right", render: (row) => <Cash minor={row.netBookValue} /> },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Projects and time" sub={projects.length ? `${projects.length} projects` : "No projects"} flush>
          <ServerTable
            rows={time.slice(0, 12)}
            getKey={(row) => row.id}
            dense
            empty="No time logged."
            columns={[
              { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
              { key: "who", header: "Who", render: (row) => <span className="truncate">{row.personName}</span> },
              { key: "hours", header: "Hours", align: "right", render: (row) => <span className="font-mono tabular-nums">{(row.minutes / 60).toFixed(2)}</span> },
              { key: "value", header: "Value", align: "right", render: (row) => <Cash minor={row.value} /> },
              { key: "state", header: "", align: "right", render: (row) => <Status status={row.invoicedInvoiceId ? "paid" : row.billable ? "open" : "draft"} /> },
            ]}
          />
        </Panel>
        <Panel title="Inventory" sub="FIFO layers and their remaining value" flush>
          <ServerTable
            rows={tracked}
            getKey={(row) => row.itemId}
            dense
            empty="No tracked items."
            columns={[
              { key: "name", header: "Item", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "layers", header: "Layers", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.layers}</span> },
              { key: "avg", header: "Avg cost", align: "right", render: (row) => <Cash minor={row.averageCost} /> },
              { key: "value", header: "Value", align: "right", render: (row) => <Cash minor={row.value} /> },
            ]}
          />
        </Panel>
      </div>

      <Panel title="Audit trail" sub="Every change to these books, newest first" flush>
        <ServerTable
          rows={audit}
          getKey={(row) => row.id}
          dense
          empty="Nothing recorded yet."
          maxHeight={320}
          columns={[
            { key: "when", header: "When", render: (row) => <span className="font-mono text-[10px] whitespace-nowrap">{row.createdAt.toISOString().slice(0, 16).replace("T", " ")}</span> },
            { key: "action", header: "Action", render: (row) => <Tag tone={row.action.includes("void") ? "down" : "neutral"}>{row.action}</Tag> },
            { key: "who", header: "Who", render: (row) => <span className="truncate text-muted-foreground">{row.actorName || "System"}</span> },
            { key: "detail", header: "Detail", render: (row) => <span className="truncate">{row.detail}</span> },
          ]}
        />
      </Panel>

      {!canApprove ? (
        <Panel title="Your role here" sub="What this account can do on these books">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Tag tone="info">{context.role}</Tag>
            <span className="text-muted-foreground">
              {context.role === "viewer"
                ? "You can read the books and nothing else."
                : context.role === "bookkeeper"
                  ? "You can keep the books: documents, payments, and categorized bank lines."
                  : context.role === "accountant"
                    ? "You can also post manual journals and reverse entries."
                    : "You can do everything, including closing a period and voiding a posted entry."}
            </span>
          </div>
        </Panel>
      ) : null}
    </BooksChrome>
  )
}
