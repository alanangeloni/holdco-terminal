import Link from "next/link"
import { Panel, Tag, Empty } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, Kpis, Status } from "@/components/books/kit"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { ActionForm, Disclose, FieldInput, FieldSelect, LineRows } from "@/components/books/forms"
import { loadBooksContext } from "@/lib/books/page-data"
import { CanWrite } from "@/components/books/can-write"
import { roleCan } from "@/lib/books/access"
import { closePeriodAction, closePeriodRow, postDraftRow, postJournalAction, reverseJournalRow, voidJournalRow } from "@/lib/books/actions"
import { listJournals, listPeriods } from "@/lib/books/ledger"
import { accountsByCode, listAudit } from "@/lib/books/repo"
import { trialBalance } from "@/lib/books/query"
import { todayISO } from "@/lib/books/money"
import { monthLabel } from "@/lib/format"

/**
 * The ledger desk.
 *
 * The trial balance, the journal list, the period calendar, and the forms that post
 * a journal, void one, or reverse one. A closed period shows its lock here, and the
 * action behind it refuses a write whether or not the button is present.
 */
export default async function LedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>
  searchParams: Promise<{ journal?: string; account?: string }>
}) {
  const { companyId } = await params
  const { journal: focusId, account: focusAccount } = await searchParams
  const context = await loadBooksContext({ companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} />
  if (!context.companyId) return <BooksWall reason="walled" />
  // Whether this session may change the books; the server refuses regardless.
  const role = context.role
  const scopeId = context.companyId
  const asOf = context.asOf || todayISO()

  const [accounts, journals, periods, trial, audit] = await Promise.all([
    accountsByCode(scopeId),
    listJournals(context.principal, scopeId, { limit: 120 }),
    listPeriods(context.principal, scopeId),
    trialBalance(context.principal, { companyId: scopeId, asOf }),
    listAudit(context.principal, scopeId, 60),
  ])

  const focused = focusId ? journals.find((row) => row.id === focusId) : undefined
  const accountOptions = accounts.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))
  const periodRows = periods.length
    ? periods
    : [...new Set(journals.map((row) => row.period))].sort().reverse().map((period) => ({ id: period, companyId: scopeId, period, status: "open" as const, closedAt: null, closedByActorId: null, closedByName: "", note: "" }))
  const today = todayISO()
  const totals = {
    debit: trial.rows.reduce((sum, row) => sum + row.debit, 0),
    credit: trial.rows.reduce((sum, row) => sum + row.credit, 0),
  }

  return (
    <BooksChrome
      context={context}
      section="Ledger"
      activeHref={`/books/c/${companyId}/ledger`}
      title={`${context.company?.name ?? "Books"} · ledger`}
      job="The chart, the journal, the trial balance, and the period calendar."
      lede="Every entry must balance before it is written. A void keeps the entry and takes its effect out of every figure. A closed period refuses new postings."
      actions={<Tag tone={trial.balanced ? "up" : "down"}>{trial.balanced ? "Debits equal credits" : `Off by ${(trial.net / 100).toFixed(2)}`}</Tag>}
    >
      <Kpis
        items={[
          { label: "Debits", value: <Cash minor={totals.debit} />, hint: "Total debits on the trial balance." },
          { label: "Credits", value: <Cash minor={totals.credit} />, hint: "Total credits. These must equal the debits." },
          { label: "Difference", value: <Cash minor={trial.net} signed />, hint: "Zero when the books balance." },
          { label: "Accounts", value: <span className="font-mono tabular-nums">{accounts.length}</span> },
          { label: "Journals", value: <span className="font-mono tabular-nums">{journals.length}</span> },
          { label: "Open periods", value: <span className="font-mono tabular-nums">{periodRows.filter((row) => row.status === "open").length}</span>, sub: `${periodRows.filter((row) => row.status === "closed").length} closed` },
        ]}
      />

      <CanWrite role={role} what="Posting a journal">
      <div className="flex flex-wrap items-start gap-2">
        <Disclose label="Post a journal" open={Boolean(focusAccount)}>
          <Panel title="New journal" sub="Debits must equal credits. The form refuses an entry that does not balance, and so does the server.">
            <ActionForm action={postJournalAction} submit="Post the journal">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
                <FieldInput name="memo" label="Memo" placeholder="What this entry records" />
                <FieldSelect
                  name="status"
                  label="Posting"
                  options={[
                    { value: "posted", label: "Post now" },
                    { value: "draft", label: "Save as draft" },
                  ]}
                />
              </div>
              <LineRows accounts={accountOptions} rows={3} priceMode="debit_credit" />
            </ActionForm>
          </Panel>
        </Disclose>
        <Disclose label="Close or reopen a period">
          <Panel title="Period close" sub="Closing refuses edits to that month. Reopening is logged on the audit trail.">
            <ActionForm action={closePeriodAction} submit="Apply">
              <input type="hidden" name="companyId" value={scopeId} />
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldSelect
                  name="period"
                  label="Period"
                  required
                  options={periodRows.slice(0, 24).map((row) => ({ value: row.period, label: `${monthLabel(row.period)} · ${row.status}` }))}
                />
                <FieldSelect
                  name="intent"
                  label="Action"
                  options={[
                    { value: "close", label: "Close it" },
                    { value: "reopen", label: "Reopen it" },
                  ]}
                />
                <FieldInput name="note" label="Note" placeholder="Why" />
              </div>
            </ActionForm>
          </Panel>
        </Disclose>
      </div>
      </CanWrite>

      <div className="grid gap-3 xl:grid-cols-[1.5fr_1fr]">
        <Panel title="Trial balance" sub={`As of ${asOf} · every account with activity`} flush>
          <ServerTable
            rows={trial.rows.filter((row) => Boolean(focusAccount) ? row.accountId === focusAccount : true)}
            getKey={(row) => row.accountId}
            dense
            empty="No postings yet."
            columns={[
              { key: "code", header: "Code", width: "60px", render: (row) => <span className="font-mono text-[10px] text-amber">{row.code}</span> },
              { key: "name", header: "Account", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "type", header: "Type", render: (row) => <Tag tone={row.type === "asset" ? "info" : row.type === "liability" ? "warn" : row.type === "revenue" ? "up" : "neutral"}>{row.type}</Tag> },
              { key: "debit", header: "Debit", align: "right", render: (row) => <Cash minor={row.debit} /> },
              { key: "credit", header: "Credit", align: "right", render: (row) => <Cash minor={row.credit} /> },
              { key: "balance", header: "Balance", align: "right", render: (row) => <Cash minor={row.balance} signed /> },
            ]}
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1 text-left font-medium" colSpan={3}>
                  Totals {trial.balanced ? <Tag tone="up">balanced</Tag> : <Tag tone="down">out by {trial.net / 100}</Tag>}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={trial.totalDebit} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={trial.totalCredit} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={trial.net} signed /></td>
              </tr>
            }
          />
        </Panel>

        <Panel title="Period calendar" sub="Newest first. A closed month is locked." flush>
          <ServerTable
            rows={periodRows}
            getKey={(row) => `${row.companyId}-${row.period}`}
            dense
            empty="No periods yet."
            columns={[
              { key: "period", header: "Period", render: (row) => <span className="font-mono text-[11px]">{monthLabel(row.period)}</span> },
              { key: "status", header: "Status", render: (row) => <Tag tone={row.status === "closed" ? "neutral" : "warn"}>{row.status}</Tag> },
              { key: "by", header: "Closed by", render: (row) => <span className="truncate text-muted-foreground">{row.closedByName || "—"}</span> },
              {
                key: "act",
                header: "",
                align: "right",
                render: (row) =>
                  !roleCan(role, "books.period.close") ? null : (
                  <form action={closePeriodRow}>
                    <input type="hidden" name="companyId" value={scopeId} />
                    <input type="hidden" name="period" value={row.period} />
                    <input type="hidden" name="intent" value={row.status === "closed" ? "reopen" : "close"} />
                    <button type="submit" className="font-mono text-[9.5px] tracking-wider uppercase text-muted-foreground hover:text-amber">
                      {row.status === "closed" ? "Reopen" : "Close"}
                    </button>
                  </form>
                ),
              },
            ]}
          />
        </Panel>
      </div>

      <Panel
        title="Journals"
        sub={focused ? `Showing ${focused.number}` : "Newest first. Every entry, with its lines and its status."}
        flush
        action={
          focused ? (
            <Link href={`/books/c/${companyId}/ledger`} className="font-mono text-[10px] tracking-wider text-amber uppercase hover:underline">
              Show all
            </Link>
          ) : null
        }
      >
        {journals.length === 0 ? (
          <Empty>No journals yet.</Empty>
        ) : (
          <div className="flex flex-col divide-y divide-border">
            {(focused ? [focused] : journals.slice(0, 40)).map((entry) => (
              <div key={entry.id} className="px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-amber">{entry.number}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{entry.date}</span>
                  <span className="min-w-0 flex-1 truncate text-xs">{entry.memo}</span>
                  <Tag tone="neutral">{entry.source}</Tag>
                  <Status status={entry.status} />
                  {entry.isIntercompany ? <Tag tone="info">intercompany</Tag> : null}
                </div>
                <div className="mt-1 grid gap-0.5 font-mono text-[10.5px]">
                  {entry.lines.map((line) => {
                    const meta = accounts.find((account) => account.id === line.accountId)
                    return (
                      <div key={line.id} className="grid grid-cols-[56px_minmax(0,1fr)_90px_90px] gap-2">
                        <span className="text-amber">{meta?.code ?? "—"}</span>
                        <span className="truncate text-muted-foreground">{meta?.name ?? "Unknown"}{line.memo ? ` · ${line.memo}` : ""}</span>
                        <span className="text-right tabular-nums">{line.debit ? <Cash minor={line.debit} /> : ""}</span>
                        <span className="text-right tabular-nums">{line.credit ? <Cash minor={line.credit} /> : ""}</span>
                      </div>
                    )
                  })}
                </div>
                {entry.status === "posted" && roleCan(role, "books.void") ? (
                  <div className="mt-1 flex flex-wrap items-center gap-3">
                    <form action={reverseJournalRow} className="flex items-center gap-1">
                      <input type="hidden" name="companyId" value={scopeId} />
                      <input type="hidden" name="journalId" value={entry.id} />
                      <input type="hidden" name="date" value={today} />
                      <button type="submit" className="font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                        Reverse today
                      </button>
                    </form>
                    <form action={voidJournalRow} className="flex items-center gap-1">
                      <input type="hidden" name="companyId" value={scopeId} />
                      <input type="hidden" name="journalId" value={entry.id} />
                      <input type="hidden" name="reason" value="Voided from the ledger desk" />
                      <button type="submit" className="font-mono text-[9.5px] tracking-wider text-down uppercase hover:underline">
                        Void
                      </button>
                    </form>
                    {entry.reversesJournalId ? <Tag tone="info">reverses another entry</Tag> : null}
                    {entry.reversedByJournalId ? <Tag tone="warn">reversed later</Tag> : null}
                  </div>
                ) : null}
                {entry.status === "draft" && roleCan(role, "books.write") ? (
                  <form action={postDraftRow} className="mt-1">
                    <input type="hidden" name="companyId" value={scopeId} />
                    <input type="hidden" name="journalId" value={entry.id} />
                    <button type="submit" className="font-mono text-[9.5px] tracking-wider text-amber uppercase hover:underline">
                      Post this draft
                    </button>
                  </form>
                ) : null}
                {entry.status === "voided" ? <p className="mt-1 font-mono text-[10px] text-down">Void: {entry.voidReason || "no reason given"}</p> : null}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Chart of accounts" sub={`${accounts.length} accounts`} flush>
          <ServerTable
            rows={accounts}
            getKey={(row) => row.id}
            dense
            empty="No chart yet."
            maxHeight={320}
            columns={[
              { key: "code", header: "Code", width: "60px", render: (row) => <span className="font-mono text-[10px] text-amber">{row.code}</span> },
              { key: "name", header: "Account", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "type", header: "Type", render: (row) => <Tag tone="neutral">{row.type}</Tag> },
              { key: "sub", header: "Subtype", render: (row) => <span className="font-mono text-[10px] text-muted-foreground">{row.subtype}</span> },
            ]}
          />
        </Panel>
        <Panel title="Audit trail" sub="Every posting, void, close, and change, newest first" flush>
          <ServerTable
            rows={audit}
            getKey={(row) => row.id}
            dense
            empty="Nothing recorded yet."
            maxHeight={320}
            columns={[
              { key: "when", header: "When", render: (row) => <span className="font-mono text-[10px] whitespace-nowrap">{row.createdAt.toISOString().slice(0, 16).replace("T", " ")}</span> },
              { key: "action", header: "Action", render: (row) => <Tag tone={row.action.includes("void") ? "down" : row.action.includes("closed") ? "warn" : "neutral"}>{row.action}</Tag> },
              { key: "who", header: "Who", render: (row) => <span className="truncate text-muted-foreground">{row.actorName || "System"}</span> },
              { key: "detail", header: "Detail", render: (row) => <span className="truncate">{row.detail}</span> },
            ]}
          />
        </Panel>
      </div>
    </BooksChrome>
  )
}
