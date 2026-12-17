import { Panel, Tag, Empty } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, Kpis } from "@/components/books/kit"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { ActionForm, Disclose, FieldInput, FieldSelect, SplitRows } from "@/components/books/forms"
import { loadBooksContext } from "@/lib/books/page-data"
import { CanWrite } from "@/components/books/can-write"
import { roleCan } from "@/lib/books/access"
import {
  applyRulesRow,
  categorizeAction,
  completeReconciliationAction,
  createBankRuleAction,
  importStatementAction,
  matchAction,
  setBankRuleActiveRow,
  setClearedRow,
  splitBankTxnAction,
  startReconciliationAction,
  transferAction,
} from "@/lib/books/actions"
import {
  bankQueueSummary,
  listBankAccounts,
  listBankQueue,
  listBankRules,
  listReconciliations,
  listTransfers,
  suggestMatches,
} from "@/lib/books/banking"
import { accountsByCode, listDimensions } from "@/lib/books/repo"
import { listVendors as vendorsForCompany } from "@/lib/books/expenses"
import { todayISO, periodEnd } from "@/lib/books/money"
import { money } from "@/lib/format"

/**
 * Banking.
 *
 * The statement import, the review queue with its rules and its match suggestions,
 * the reconciliation and its identity, transfers between accounts, and the rule
 * engine that books a line on the way in. A transaction is only ever categorized,
 * split, or matched — never silently accepted — and the reconciliation refuses to
 * complete until the identity ties.
 */
export default async function BankingPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>
  searchParams: Promise<{ recon?: string }>
}) {
  const { companyId } = await params
  const { recon: reconId } = await searchParams
  const context = await loadBooksContext({ companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} />
  if (!context.companyId) return <BooksWall reason="walled" />
  // Write forms are only offered to a session whose role can use them; the server
  // refuses the action regardless.
  const role = context.role
  // Narrowed once, so the loaders and the hidden form fields all see a plain string.
  const scopeId = context.companyId

  const [banks, queue, rules, reconciliations, transfers, accounts, summary, dimensions, vendors] = await Promise.all([
    listBankAccounts(context.principal, scopeId),
    listBankQueue(context.principal, scopeId),
    listBankRules(context.principal, scopeId),
    listReconciliations(context.principal, scopeId),
    listTransfers(context.principal, scopeId),
    accountsByCode(scopeId),
    bankQueueSummary(context.principal, scopeId),
    listDimensions(context.principal, scopeId),
    vendorsForCompany(context.principal, scopeId),
  ])

  const active = reconId ?? reconciliations.find((row) => row.status === "open")?.id
  const { getReconciliation } = await import("@/lib/books/banking")
  const reconciliation = active ? await getReconciliation(context.principal, scopeId, active).catch(() => null) : null
  const matches = await suggestMatches(context.principal, scopeId)
  const waiting = queue.filter((row) => row.status === "imported")
  const handled = queue.filter((row) => row.status !== "imported")
  const suggestionFor = new Map(matches.map((match) => [match.bankTxnId, match]))
  const today = todayISO()
  const period = context.period || today.slice(0, 7)
  const accountOptions = accounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))
  const cashAccounts = accounts.filter((account) => ["cash", "undeposited"].includes(account.subtype))
  const classes = dimensions.filter((row) => row.kind === "class")
  const canWrite = roleCan(role, "books.write")

  return (
    <BooksChrome
      context={context}
      section="Banking"
      activeHref={`/books/c/${companyId}/banking`}
      title={`${context.company?.name ?? "Books"} · banking`}
      job="Import a statement, work the queue with rules and splits, reconcile the month, and move money between your own accounts."
      lede="An import is idempotent on the bank's own reference, so the same file twice changes nothing. A rule books a real journal; a split keeps the bank side true to the statement to the cent."
      actions={<Tag tone={waiting.length ? "warn" : "up"}>{waiting.length} to review</Tag>}
    >
      <Kpis
        items={[
          { label: "Waiting", value: <span className="font-mono tabular-nums">{summary.waiting}</span>, hint: "Imported and not yet categorized, split, or matched." },
          { label: "Money in", value: <Cash minor={summary.inflow} />, hint: "The inflow still sitting in the queue." },
          { label: "Money out", value: <Cash minor={summary.outflow} /> },
          { label: "Suggestions", value: <span className="font-mono tabular-nums">{matches.length}</span>, hint: "Transactions that look like a journal already on the books." },
          { label: "Rules", value: <span className="font-mono tabular-nums">{summary.rules}</span>, sub: `${summary.autoRules} auto` },
          { label: "Accounts", value: <span className="font-mono tabular-nums">{banks.length}</span> },
        ]}
      />

      {banks.length === 0 ? (
        <Panel title="No bank account yet" sub="A bank account links a statement to a cash account already on the chart.">
          <Empty>Add a cash account on the chart, then link it here. Books never invents a cash account.</Empty>
        </Panel>
      ) : null}

      <CanWrite role={role} what="Importing a statement">
        <div className="flex flex-wrap items-start gap-2">
          {banks.length ? (
            <Disclose label="Import a statement" open>
              <Panel title="Import" sub="CSV or OFX. Columns are found by name, so any export order works.">
                <ActionForm action={importStatementAction} submit="Import">
                  <input type="hidden" name="companyId" value={scopeId} />
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    <FieldSelect name="bankAccountId" label="Account" required options={banks.map((bank) => ({ value: bank.id, label: `${bank.name} · ${bank.mask}` }))} />
                    <div>
                      <label htmlFor="statement" className="text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">
                        Statement file
                      </label>
                      <input id="statement" name="statement" type="file" accept=".csv,.ofx,.qfx,text/csv" className="mt-0.5 block w-full font-mono text-[10px] text-muted-foreground" />
                    </div>
                    <FieldInput name="paste" label="Or paste rows" placeholder="Date,Description,Amount" />
                  </div>
                </ActionForm>
              </Panel>
            </Disclose>
          ) : null}
          {cashAccounts.length >= 2 ? (
            <Disclose label="Transfer between accounts">
              <Panel title="Transfer" sub="One debit, one credit, no income">
                <ActionForm action={transferAction} submit="Record the transfer">
                  <input type="hidden" name="companyId" value={scopeId} />
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    <FieldSelect name="fromAccountId" label="From" required options={cashAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))} />
                    <FieldSelect name="toAccountId" label="To" required options={cashAccounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))} />
                    <FieldInput name="amount" label="Amount" type="number" step="0.01" min="0" required defaultValue="0.00" />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
                    <FieldInput name="memo" label="Memo" />
                  </div>
                </ActionForm>
              </Panel>
            </Disclose>
          ) : null}
        </div>
      </CanWrite>

      <Panel
        title="Review queue"
        sub="Each line needs a decision: match it to an entry already on the books, categorize it, split it, or exclude it."
        flush
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Tag tone={waiting.length ? "warn" : "up"}>{waiting.length} waiting</Tag>
            {canWrite && waiting.length ? (
              <form action={applyRulesRow}>
                <input type="hidden" name="companyId" value={scopeId} />
                <button type="submit" className="border border-amber bg-amber/15 px-2 py-1 font-mono text-[9.5px] tracking-wider text-amber uppercase hover:bg-amber hover:text-primary-foreground">
                  Apply Rules
                </button>
              </form>
            ) : null}
          </div>
        }
      >
        {waiting.length === 0 ? (
          <Empty>Nothing waiting. Every imported line has been handled.</Empty>
        ) : (
          <div className="flex flex-col divide-y divide-border">
            {waiting.map((txn) => {
              const suggestion = suggestionFor.get(txn.id)
              return (
                <div key={txn.id} className="grid gap-2 px-2.5 py-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.1fr)]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] text-muted-foreground">{txn.date}</span>
                      <span className="truncate text-xs">{txn.description}</span>
                      <Cash minor={txn.amount} signed className="text-[11px]" />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      <Tag tone="warn">{txn.status}</Tag>
                      {txn.ruleId ? <Tag tone="accent">rule applied</Tag> : null}
                      {txn.accountId ? <Tag tone="neutral">{accounts.find((account) => account.id === txn.accountId)?.name ?? "account"}</Tag> : null}
                    </div>
                  </div>
                  <div className="min-w-0">
                    {suggestion ? (
                      <ActionForm action={matchAction} submit="Accept the match" compact>
                        <input type="hidden" name="companyId" value={scopeId} />
                        <input type="hidden" name="txnId" value={txn.id} />
                        <input type="hidden" name="journalId" value={suggestion.journalId} />
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {suggestion.journalNumber} · {suggestion.reason} · {money(suggestion.amount / 100)}
                        </p>
                      </ActionForm>
                    ) : (
                      <p className="font-mono text-[10px] text-muted-foreground">No matching entry yet.</p>
                    )}
                  </div>
                  <div className="min-w-0">
                    {canWrite ? (
                      <ActionForm action={categorizeAction} submit="Categorize" compact>
                        <input type="hidden" name="companyId" value={scopeId} />
                        <input type="hidden" name="txnId" value={txn.id} />
                        <input type="hidden" name="description" value={txn.description} />
                        <div className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto]">
                          <FieldSelect name="accountId" label="Post to" required options={[{ value: "", label: "Choose an account" }, ...accountOptions]} />
                          <label className="flex items-end gap-1 pb-1 text-[10px] text-muted-foreground">
                            <input type="checkbox" name="makeRule" className="size-3 accent-[var(--amber)]" />
                            rule
                          </label>
                        </div>
                      </ActionForm>
                    ) : (
                      <Tag tone="neutral">read-only</Tag>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Panel>

      <div className="grid gap-3 xl:grid-cols-[1.3fr_1fr]">
        <Panel
          title="Reconciliation"
          sub={reconciliation ? `${reconciliation.startDate} to ${reconciliation.endDate} · statement closes at ${money(reconciliation.statementClosing / 100)}` : "Open a statement period to reconcile it"}
          flush
          action={reconciliation ? <Tag tone={reconciliation.math.balanced ? "up" : "down"}>{reconciliation.math.balanced ? "Ties" : `Off by ${money(reconciliation.math.difference / 100)}`}</Tag> : null}
        >
          {reconciliation ? (
            <div className="flex flex-col">
              <div className="grid gap-px border-b border-border bg-border sm:grid-cols-4">
                {[
                  { label: "Book balance", value: reconciliation.math.glBalance, hint: "The cash account in the ledger through the statement's end date." },
                  { label: "+ Not in books", value: reconciliation.math.uncleared, hint: "Statement lines with no journal behind them yet." },
                  { label: "− Outstanding", value: reconciliation.math.outstanding, hint: "Book entries the statement never showed." },
                  { label: "= Reconciled", value: reconciliation.math.reconciled, hint: "This must equal the statement's closing balance." },
                ].map((cell) => (
                  <div key={cell.label} className="bg-card px-2 py-1.5" title={cell.hint}>
                    <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">{cell.label}</div>
                    <Cash minor={cell.value} />
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1.5">
                <span className="font-mono text-[10px] text-muted-foreground">
                  Statement closing {money(reconciliation.statementClosing / 100)} · {reconciliation.clearedIds.length} ticked
                </span>
                {reconciliation.status === "completed" ? (
                  <Tag tone="up">Completed by {reconciliation.completedByName}</Tag>
                ) : !canWrite ? (
                  <Tag tone="neutral">read-only</Tag>
                ) : (
                  <ActionForm action={completeReconciliationAction} submit="Complete the reconciliation" compact>
                    <input type="hidden" name="companyId" value={scopeId} />
                    <input type="hidden" name="reconciliationId" value={reconciliation.id} />
                  </ActionForm>
                )}
              </div>
              <ServerTable
                rows={reconciliation.transactions}
                getKey={(row) => row.id}
                dense
                empty="No statement lines in this window."
                columns={[
                  {
                    key: "tick",
                    header: "Cleared",
                    width: "72px",
                    render: (row) =>
                      reconciliation.status === "completed" || !canWrite ? (
                        <span className="font-mono text-[10px] text-muted-foreground">{row.cleared ? "yes" : "no"}</span>
                      ) : (
                        <form action={setClearedRow}>
                          <input type="hidden" name="companyId" value={scopeId} />
                          <input type="hidden" name="reconciliationId" value={reconciliation.id} />
                          <input type="hidden" name="txnId" value={row.id} />
                          <input type="hidden" name="cleared" value={row.cleared ? "false" : "true"} />
                          <button
                            type="submit"
                            className={`border px-1.5 py-px font-mono text-[9.5px] tracking-wider uppercase ${row.cleared ? "border-up/60 text-up" : "border-border text-muted-foreground hover:border-amber hover:text-amber"}`}
                          >
                            {row.cleared ? "Ticked" : "Tick"}
                          </button>
                        </form>
                      ),
                  },
                  { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
                  { key: "description", header: "Line", render: (row) => <span className="truncate">{row.description}</span> },
                  { key: "amount", header: "Amount", align: "right", render: (row) => <Cash minor={row.amount} signed /> },
                  { key: "status", header: "Queue", render: (row) => <Tag tone={row.status === "matched" ? "up" : row.status === "categorized" ? "accent" : "warn"}>{row.status}</Tag> },
                ]}
              />
            </div>
          ) : (
            <div className="p-2">
              <ActionForm action={startReconciliationAction} submit="Open the reconciliation">
                <input type="hidden" name="companyId" value={scopeId} />
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                  <FieldSelect name="bankAccountId" label="Account" required options={banks.map((bank) => ({ value: bank.id, label: `${bank.name} · ${bank.mask}` }))} />
                  <FieldInput name="startDate" label="From" type="date" defaultValue={`${period}-01`} required />
                  <FieldInput name="endDate" label="To" type="date" defaultValue={context.asOf || periodEnd(period)} required />
                  <FieldInput name="statementOpening" label="Opening" type="number" step="0.01" defaultValue="0.00" />
                  <FieldInput name="statementClosing" label="Closing" type="number" step="0.01" defaultValue="0.00" required />
                </div>
              </ActionForm>
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-3">
          <Panel title="Rules" sub="A rule fills in an account on the way in, or books the line" flush>
            <ServerTable
              rows={rules}
              getKey={(row) => row.id}
              dense
              empty="No rules yet."
              columns={[
                { key: "name", header: "Rule", render: (row) => <span className="truncate">{row.name}</span> },
                {
                  key: "when",
                  header: "When",
                  render: (row) => (
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {row.conditions.map((condition) => `${condition.field} ${condition.op} "${condition.value}"`).join(" and ")}
                    </span>
                  ),
                },
                { key: "hits", header: "Used", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.timesApplied}</span> },
                {
                  key: "auto",
                  header: "",
                  align: "right",
                  render: (row) =>
                    canWrite ? (
                      <form action={setBankRuleActiveRow}>
                        <input type="hidden" name="companyId" value={scopeId} />
                        <input type="hidden" name="ruleId" value={row.id} />
                        <input type="hidden" name="active" value={row.autoApply ? "false" : "true"} />
                        <button type="submit" className="font-mono text-[9.5px] tracking-wider uppercase hover:underline">
                          {row.autoApply ? <span className="text-up">auto</span> : <span className="text-muted-foreground">manual</span>}
                        </button>
                      </form>
                    ) : row.autoApply ? (
                      <Tag tone="up">auto</Tag>
                    ) : (
                      <Tag tone="neutral">manual</Tag>
                    ),
                },
              ]}
            />
            {canWrite ? (
              <div className="border-t border-border p-2">
                <ActionForm action={createBankRuleAction} submit="Save the rule" compact>
                  <input type="hidden" name="companyId" value={scopeId} />
                  <div className="grid gap-1 sm:grid-cols-2">
                    <FieldInput name="name" label="Rule name" placeholder="Fuel charges" />
                    <FieldInput name="matchDescription" label="Description contains" placeholder="fuel" />
                  </div>
                  <div className="grid gap-1 sm:grid-cols-2">
                    <FieldInput name="amountMin" label="Amount at least" type="number" step="0.01" min="0" placeholder="0.00" />
                    <FieldInput name="amountMax" label="Amount at most" type="number" step="0.01" min="0" placeholder="500.00" />
                  </div>
                  <div className="grid gap-1 sm:grid-cols-2">
                    <FieldSelect name="accountId" label="Post to" options={[{ value: "", label: "Tag only" }, ...accountOptions]} />
                    <FieldSelect name="vendorId" label="Vendor" options={[{ value: "", label: "None" }, ...vendors.map((vendor) => ({ value: vendor.id, label: vendor.name }))]} />
                  </div>
                  <div className="grid gap-1 sm:grid-cols-2">
                    <FieldSelect name="classId" label="Class" options={[{ value: "", label: "None" }, ...classes.map((row) => ({ value: row.id, label: row.name }))]} />
                    <label className="flex items-end gap-1 pb-1 text-[10px] text-muted-foreground">
                      <input type="checkbox" name="autoApply" defaultChecked className="size-3 accent-[var(--amber)]" />
                      auto-apply
                    </label>
                  </div>
                </ActionForm>
              </div>
            ) : null}
          </Panel>
          <Panel title="Reconciliations" sub="Closed statements stay locked" flush>
            <ServerTable
              rows={reconciliations}
              getKey={(row) => row.id}
              dense
              empty="None yet."
              columns={[
                { key: "range", header: "Period", render: (row) => <span className="font-mono text-[10px]">{row.startDate} → {row.endDate}</span> },
                { key: "close", header: "Closing", align: "right", render: (row) => <Cash minor={row.statementClosing} /> },
                { key: "status", header: "Status", align: "right", render: (row) => <Tag tone={row.status === "completed" ? "up" : "warn"}>{row.status}</Tag> },
              ]}
            />
          </Panel>
          <Panel title="Handled" sub={`${handled.length} lines already decided`} flush>
            <ServerTable
              rows={handled.slice(0, 8)}
              getKey={(row) => row.id}
              dense
              empty="Nothing handled yet."
              columns={[
                { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
                { key: "desc", header: "Line", render: (row) => <span className="truncate">{row.description}</span> },
                { key: "amt", header: "Amount", align: "right", render: (row) => <Cash minor={row.amount} signed /> },
                {
                  key: "status",
                  header: "",
                  align: "right",
                  render: (row) =>
                    row.splits.length ? (
                      <Tag tone="warn">{row.splits.length}-way split</Tag>
                    ) : (
                      <Tag tone={row.status === "matched" ? "up" : row.status === "categorized" ? "accent" : "neutral"}>{row.status}</Tag>
                    ),
                },
              ]}
            />
          </Panel>
        </div>
      </div>

      <CanWrite role={role} what="Splitting a bank line">
        <Panel
          title="Split a bank line"
          sub="One statement line across several accounts. The parts must add to the statement amount to the cent."
          flush
        >
          {waiting.length ? (
            <div className="p-2">
              <ActionForm action={splitBankTxnAction} submit="Split and post">
                <input type="hidden" name="companyId" value={scopeId} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <FieldSelect
                    name="txnId"
                    label="Statement line"
                    required
                    options={waiting.map((txn) => ({ value: txn.id, label: `${txn.date} · ${txn.description} · ${money(txn.amount / 100)}` }))}
                  />
                  <FieldInput name="memo" label="Memo" placeholder="What the split was for" />
                </div>
                <SplitRows accounts={accountOptions} rows={2} />
                <p className="text-[10px] text-muted-foreground">
                  Each part posts to the account you choose, with its own amount. The bank account moves once, by the statement amount.
                </p>
              </ActionForm>
            </div>
          ) : (
            <Empty>Nothing in the queue to split. Import a statement first.</Empty>
          )}
        </Panel>
      </CanWrite>

      <Panel title="Transfers" sub="Between your own accounts, so no income and no expense" flush>
        <ServerTable
          rows={transfers}
          getKey={(row) => row.id}
          dense
          empty="No transfers yet."
          columns={[
            { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
            { key: "from", header: "From", render: (row) => <span className="truncate">{accounts.find((account) => account.id === row.fromAccountId)?.name ?? "—"}</span> },
            { key: "to", header: "To", render: (row) => <span className="truncate">{accounts.find((account) => account.id === row.toAccountId)?.name ?? "—"}</span> },
            { key: "amount", header: "Amount", align: "right", render: (row) => <Cash minor={row.amount} /> },
            { key: "memo", header: "Memo", render: (row) => <span className="truncate text-muted-foreground">{row.memo}</span> },
          ]}
        />
      </Panel>

      <Panel title="How the reconciliation is proved" sub="The identity is computed from the ledger, never from the difference.">
        <div className="grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Book balance", "The cash account in the ledger, through the statement's end date."],
            ["Plus lines not in the books", "Statement lines with no journal behind them yet. They are what the books are missing."],
            ["Less outstanding entries", "Book entries the statement never showed, such as a check not yet presented."],
            ["Equals the closing balance", "Only when this lands on the bank's own figure can the statement be closed."],
          ].map(([title, body]) => (
            <div key={title} className="border border-border px-2 py-1.5">
              <div className="font-mono text-[10px] tracking-wider text-amber uppercase">{title}</div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          A line that has already been matched or categorized is inside the book balance, so it is never counted again as missing. That is what stops a reconciliation
          from balancing when it is not.
        </p>
      </Panel>
    </BooksChrome>
  )
}
