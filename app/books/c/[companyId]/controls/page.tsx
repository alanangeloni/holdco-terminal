import { Panel, Tag, Empty } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, Kpis } from "@/components/books/kit"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { ActionForm, Disclose, FieldInput, FieldSelect } from "@/components/books/forms"
import { CanWrite } from "@/components/books/can-write"
import { loadBooksContext } from "@/lib/books/page-data"
import { roleCan } from "@/lib/books/access"
import {
  addReceiptAction,
  matchReceiptAction,
  setClosingDateAction,
  unlockClosingDateAction,
} from "@/lib/books/actions"
import { closingDateFor, listPeriods } from "@/lib/books/ledger"
import { auditTrail, listReceipts } from "@/lib/books/receipts"
import { listBills, listExpenses, listVendors } from "@/lib/books/expenses"
import { todayISO } from "@/lib/books/money"
import { monthLabel, money } from "@/lib/format"

/**
 * Controls.
 *
 * The closing date and the wall it puts up, the receipt inbox, and the audit trail.
 * A closing date is the "nothing before this may change" lock: every dated write is
 * checked against it on the server, and only a HoldCo owner can lift it. The audit
 * trail records every accounting mutation with the value before and the value after,
 * which is what makes the wall something a reviewer can audit.
 */
export default async function ControlsPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const context = await loadBooksContext({ companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} />
  if (!context.companyId) return <BooksWall reason="walled" />
  const scopeId = context.companyId
  const role = context.role
  const today = todayISO()

  const [lock, periods, receipts, trail, vendors, bills, expenses] = await Promise.all([
    closingDateFor(scopeId),
    listPeriods(context.principal, scopeId),
    listReceipts(context.principal, scopeId),
    auditTrail(context.principal, scopeId, { limit: 120 }),
    listVendors(context.principal, scopeId),
    listBills(context.principal, scopeId),
    listExpenses(context.principal, scopeId),
  ])

  const unmatched = receipts.filter((row) => row.status === "unmatched")
  const matched = receipts.filter((row) => row.status === "matched")
  const locked = Boolean(lock && !lock.unlocked)
  const closedPeriods = periods.filter((row) => row.status === "closed")
  const canClose = roleCan(role, "books.period.close")
  const canUnlock = context.holdcoWide

  return (
    <BooksChrome
      context={context}
      section="Controls"
      activeHref={`/books/c/${companyId}/controls`}
      title={`${context.company?.name ?? "Books"} · controls`}
      job="The closing date, the receipt inbox, and the audit trail — the parts of the books that protect the record."
      lede="A closing date refuses every dated write on or before it, on the server. An unlock is a HoldCo owner's call and stays on the trail with its reason. Every accounting change is logged with its before and after."
      actions={locked ? <Tag tone="warn">Locked through {lock?.closingDate}</Tag> : <Tag tone="up">Open</Tag>}
    >
      <Kpis
        items={[
          {
            label: "Closing date",
            value: <span className="font-mono tabular-nums">{lock?.closingDate ?? "—"}</span>,
            sub: lock ? (lock.unlocked ? <span className="text-down">unlocked</span> : "locked") : "no lock set",
          },
          { label: "Closed months", value: <span className="font-mono tabular-nums">{closedPeriods.length}</span>, sub: `${periods.length} on the calendar` },
          { label: "Receipts waiting", value: <span className="font-mono tabular-nums">{unmatched.length}</span>, sub: `${matched.length} matched` },
          { label: "Audit entries", value: <span className="font-mono tabular-nums">{trail.length}</span>, hint: "The most recent changes to these books." },
          { label: "Open bills", value: <span className="font-mono tabular-nums">{bills.filter((row) => row.status === "open" || row.status === "partial").length}</span> },
          { label: "Expenses", value: <span className="font-mono tabular-nums">{expenses.length}</span>, sub: `${expenses.filter((row) => row.receiptName).length} with a file` },
        ]}
      />

      <div className="grid gap-3 xl:grid-cols-[1fr_1fr]">
        <Panel
          title="Closing date"
          sub="Nothing dated on or before this day can be created, edited, or voided until a HoldCo owner unlocks the books."
          flush
          action={locked ? <Tag tone="warn">Locked</Tag> : <Tag tone="up">Open</Tag>}
        >
          {lock ? (
            <div className="flex flex-col">
              <div className="grid gap-px border-b border-border bg-border sm:grid-cols-3">
                <div className="bg-card px-2 py-1.5">
                  <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Closing date</div>
                  <span className="font-mono tabular-nums">{lock.closingDate}</span>
                </div>
                <div className="bg-card px-2 py-1.5">
                  <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Set by</div>
                  <span className="text-xs">{lock.lockedByName || "—"}</span>
                </div>
                <div className="bg-card px-2 py-1.5">
                  <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Set at</div>
                  <span className="font-mono text-[10px]">{lock.lockedAt.slice(0, 16).replace("T", " ")}</span>
                </div>
              </div>
              <div className="border-b border-border px-2 py-1.5 text-[11px]">
                {lock.unlocked ? (
                  <span className="text-down">
                    Unlocked by {lock.unlockedByName || "an owner"}
                    {lock.unlockReason ? `: ${lock.unlockReason}` : ""}. The closing date stays on the record.
                  </span>
                ) : (
                  <span className="text-muted-foreground">{lock.note || "No note was left with this lock."}</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2 p-2">
                {canClose ? (
                  <ActionForm action={setClosingDateAction} submit="Move the closing date" compact>
                    <input type="hidden" name="companyId" value={scopeId} />
                    <div className="grid gap-1 sm:grid-cols-2">
                      <FieldInput name="closingDate" label="Closing date" type="date" defaultValue={lock.closingDate} required />
                      <FieldInput name="note" label="Note" placeholder="Why it is locked" />
                    </div>
                  </ActionForm>
                ) : null}
                {canUnlock && !lock.unlocked ? (
                  <ActionForm action={unlockClosingDateAction} submit="Unlock the books" compact>
                    <input type="hidden" name="companyId" value={scopeId} />
                    <FieldInput name="reason" label="Reason for unlocking" placeholder="A correction the owner approved" required />
                  </ActionForm>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="p-2">
              <p className="mb-2 text-[11px] text-muted-foreground">
                No closing date is set, so every month back to the first posting can still be changed. Setting one locks everything on or before it.
              </p>
              {canClose ? (
                <ActionForm action={setClosingDateAction} submit="Set the closing date">
                  <input type="hidden" name="companyId" value={scopeId} />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <FieldInput name="closingDate" label="Closing date" type="date" defaultValue={context.asOf || today} required />
                    <FieldInput name="note" label="Note" placeholder="Why it is locked" />
                  </div>
                </ActionForm>
              ) : (
                <Empty>Setting a closing date needs the accountant role.</Empty>
              )}
            </div>
          )}
        </Panel>

        <Panel title="Closed months" sub="A period close locks one month; the closing date locks everything before a day." flush>
          <ServerTable
            rows={periods.length ? periods : closedPeriods}
            getKey={(row) => row.id}
            dense
            empty="No period has been closed yet."
            columns={[
              { key: "period", header: "Month", render: (row) => <span className="font-mono text-[10px]">{monthLabel(row.period)}</span> },
              { key: "status", header: "Status", render: (row) => <Tag tone={row.status === "closed" ? "warn" : "up"}>{row.status}</Tag> },
              { key: "by", header: "Closed by", render: (row) => <span className="truncate text-muted-foreground">{row.closedByName || "—"}</span> },
              { key: "note", header: "Note", render: (row) => <span className="truncate text-muted-foreground">{row.note || "—"}</span> },
            ]}
          />
        </Panel>
      </div>

      <CanWrite role={role} what="Adding a receipt">
        <div className="flex flex-wrap items-start gap-2">
          <Disclose label="Add a receipt" open>
            <Panel title="Receipt inbox" sub="Metadata and, optionally, the file. Nothing here posts a journal.">
              <ActionForm action={addReceiptAction} submit="Add to the inbox">
                <input type="hidden" name="companyId" value={scopeId} />
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <FieldInput name="date" label="Date" type="date" defaultValue={today} required />
                  <FieldInput name="amount" label="Amount" type="number" step="0.01" min="0" required defaultValue="0.00" />
                  <FieldInput name="taxAmount" label="Tax included" type="number" step="0.01" min="0" defaultValue="0.00" />
                  <FieldSelect name="vendorId" label="Vendor" options={[{ value: "", label: "No vendor" }, ...vendors.map((row) => ({ value: row.id, label: row.name }))]} />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <FieldInput name="memo" label="Memo" placeholder="What it was for" />
                  <div>
                    <label htmlFor="receipt" className="text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">
                      Receipt file
                    </label>
                    <input id="receipt" name="receipt" type="file" accept="image/*,application/pdf" className="mt-0.5 block w-full font-mono text-[10px] text-muted-foreground" />
                  </div>
                </div>
                <FieldInput name="notes" label="Notes" />
              </ActionForm>
            </Panel>
          </Disclose>
        </div>
      </CanWrite>

      <div className="grid gap-3 xl:grid-cols-[1.2fr_1fr]">
        <Panel title="Receipt inbox" sub="Unmatched receipts waiting for the document they belong to" flush action={<Tag tone={unmatched.length ? "warn" : "up"}>{unmatched.length} waiting</Tag>}>
          {unmatched.length ? (
            <div className="flex flex-col divide-y divide-border">
              {unmatched.map((receipt) => (
                <div key={receipt.id} className="grid gap-2 px-2.5 py-2 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] text-muted-foreground">{receipt.date}</span>
                      <span className="truncate text-xs">{receipt.memo || "Receipt"}</span>
                      <Cash minor={receipt.amount} className="text-[11px]" />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      <Tag tone="warn">{receipt.status}</Tag>
                      {receipt.vendorId ? <Tag tone="neutral">{vendors.find((row) => row.id === receipt.vendorId)?.name ?? "vendor"}</Tag> : null}
                      {receipt.fileName ? (
                        <a href={`/api/books/receipt?companyId=${companyId}&path=${encodeURIComponent(receipt.filePath)}`} className="font-mono text-[10px] text-amber hover:underline">
                          {receipt.fileName}
                        </a>
                      ) : null}
                    </div>
                    {receipt.notes ? <p className="mt-0.5 text-[10px] text-muted-foreground">{receipt.notes}</p> : null}
                  </div>
                  <div className="min-w-0">
                    {roleCan(role, "books.write") ? (
                      <ActionForm action={matchReceiptAction} submit="Match" compact>
                        <input type="hidden" name="companyId" value={scopeId} />
                        <input type="hidden" name="receiptId" value={receipt.id} />
                        <div className="grid gap-1 sm:grid-cols-2">
                          <FieldSelect
                            name="entity"
                            label="To"
                            options={[
                              { value: "bill", label: "Bill" },
                              { value: "expense", label: "Expense" },
                            ]}
                          />
                          <FieldSelect
                            name="entityId"
                            label="Document"
                            options={[
                              ...bills.map((row) => ({ value: row.id, label: `${row.number} · bill` })),
                              ...expenses.map((row) => ({ value: row.id, label: `${row.date} · expense ${money(row.amount / 100)}` })),
                            ]}
                          />
                        </div>
                      </ActionForm>
                    ) : (
                      <Tag tone="neutral">read-only</Tag>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty>Nothing in the inbox. Every receipt has been matched or ignored.</Empty>
          )}
        </Panel>

        <Panel title="Matched receipts" sub="The evidence trail behind a bill or an expense" flush>
          <ServerTable
            rows={matched}
            getKey={(row) => row.id}
            dense
            empty="No receipt has been matched yet."
            columns={[
              { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
              { key: "memo", header: "Memo", render: (row) => <span className="truncate">{row.memo || "—"}</span> },
              { key: "amount", header: "Amount", align: "right", render: (row) => <Cash minor={row.amount} /> },
              { key: "to", header: "Matched to", render: (row) => <Tag tone="up">{row.matchedEntity ?? "—"}</Tag> },
            ]}
          />
        </Panel>
      </div>

      <Panel title="Audit trail" sub="Every accounting change, newest first, with the value before and after" flush action={<Tag tone="neutral">{trail.length} shown</Tag>}>
        <ServerTable
          rows={trail}
          getKey={(row) => row.id}
          dense
          empty="Nothing recorded yet."
          maxHeight={460}
          columns={[
            { key: "when", header: "When", width: "130px", render: (row) => <span className="font-mono text-[10px] whitespace-nowrap">{row.createdAt.slice(0, 16).replace("T", " ")}</span> },
            { key: "action", header: "Action", render: (row) => <Tag tone={row.action.includes("void") || row.action.includes("unlock") ? "down" : row.action.includes("posted") || row.action.includes("created") ? "up" : "neutral"}>{row.action}</Tag> },
            { key: "who", header: "Who", render: (row) => <span className="truncate text-muted-foreground">{row.actorName}</span> },
            { key: "entity", header: "Entity", render: (row) => <span className="truncate font-mono text-[10px]">{row.entity}</span> },
            { key: "detail", header: "Detail", render: (row) => <span className="truncate">{row.detail}</span> },
            { key: "before", header: "Before", render: (row) => <span className="truncate font-mono text-[9.5px] text-muted-foreground">{row.before || "—"}</span> },
            { key: "after", header: "After", render: (row) => <span className="truncate font-mono text-[9.5px] text-muted-foreground">{row.after || "—"}</span> },
          ]}
        />
      </Panel>

      <Panel title="How the lock is enforced" sub="The wall is on the server, not on the form">
        <div className="grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-3">
          {[
            ["Every dated write", "A journal, an invoice, a bill, a payment, a split, a transfer, a payroll run, and a void are all checked against the closing date before they touch a row."],
            ["Dated, not entered", "The check is on the date of the entry, not the day it was typed, so a back-dated document is refused exactly like a back-dated journal."],
            ["An owner's unlock", "Only a HoldCo owner or admin can lift the lock, and the reason is written to the trail. The closing date itself is never deleted."],
          ].map(([title, body]) => (
            <div key={title} className="border border-border px-2 py-1.5">
              <div className="font-mono text-[10px] tracking-wider text-amber uppercase">{title}</div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </Panel>
    </BooksChrome>
  )
}
