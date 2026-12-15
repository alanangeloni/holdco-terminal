import Link from "next/link"
import { notFound } from "next/navigation"
import { Panel, Tag } from "@/components/terminal/kit"
import { Cash, Qty, Status } from "@/components/books/kit"
import { BooksWall } from "@/components/books/chrome"
import { ActionForm, FieldInput } from "@/components/books/forms"
import { PrintButton } from "@/components/books/print"
import { loadBooksContext } from "@/lib/books/page-data"
import { recordPaymentAction } from "@/lib/books/actions"
import { getInvoice, listCustomers } from "@/lib/books/sales"
import { findInvoiceContext } from "@/lib/books/invoice-view"
import { OpsError } from "@/lib/ops/access"
import { money } from "@/lib/format"
import { todayISO } from "@/lib/books/money"

/**
 * One invoice, laid out to print.
 *
 * The page carries the whole document: the seller, the customer, every line with
 * its quantity, price, and tax, the totals, and what is still open. It is rendered
 * for paper as well as screen — the toolbar is marked `no-print`, so the browser's
 * own "Print to PDF" produces the document with nothing of the terminal chrome in
 * it. That is the PDF export: a print stylesheet, not a second document.
 */
export default async function InvoicePage({ params }: { params: Promise<{ companyId: string; invoiceId: string }> }) {
  const { companyId, invoiceId } = await params
  const context = await loadBooksContext({ companyId })
  if (!context.allowed || !context.companyId) return <BooksWall reason={context.reason} />

  let invoice
  try {
    invoice = await getInvoice(context.principal, context.companyId, invoiceId)
  } catch (error) {
    if (error instanceof OpsError && error.status === 404) notFound()
    throw error
  }
  const [customers, extra] = await Promise.all([
    listCustomers(context.principal, context.companyId),
    findInvoiceContext(context.companyId, invoiceId),
  ])
  const customer = customers.find((row) => row.id === invoice.customerId)
  const open = invoice.total - invoice.amountPaid - invoice.creditTotal
  const company = context.company

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex items-center gap-2">
          <Link href={`/books/c/${companyId}/sales`} className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
            ← Sales
          </Link>
          <Status status={invoice.status} />
          <span className="font-mono text-[11px] text-amber">{invoice.number}</span>
        </div>
        <div className="flex items-center gap-2">
          <PrintButton />
          <a
            href={`/api/books/export?companyId=${companyId}&report=invoice&id=${invoice.id}`}
            className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber hover:text-amber"
          >
            CSV
          </a>
        </div>
      </div>

      <article className="mx-auto w-full max-w-3xl border border-border bg-card px-6 py-5 print:border-0 print:bg-white print:text-black">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-3 print:border-black">
          <div>
            <div className="font-mono text-[10px] tracking-[0.18em] text-amber uppercase print:text-black">{company?.code}</div>
            <h1 className="text-lg font-medium">{company?.legalName || company?.name}</h1>
            <p className="text-[11px] text-muted-foreground print:text-black">
              {company?.baseCurrency} books · fiscal year ends {company?.fiscalYearEnd}
            </p>
          </div>
          <div className="text-right">
            <div className="font-mono text-[10px] tracking-[0.18em] text-amber uppercase print:text-black">Invoice</div>
            <div className="font-mono text-base">{invoice.number}</div>
            <div className="text-[11px] text-muted-foreground print:text-black">Issued {invoice.issueDate}</div>
            <div className="text-[11px] text-muted-foreground print:text-black">Due {invoice.dueDate}</div>
          </div>
        </header>

        <div className="grid gap-4 py-3 sm:grid-cols-2">
          <div>
            <div className="text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">Bill to</div>
            <div className="text-sm font-medium">{customer?.name ?? "Customer"}</div>
            {customer?.billingAddress ? <div className="text-[11px] whitespace-pre-line text-muted-foreground print:text-black">{customer.billingAddress}</div> : null}
            {customer?.email ? <div className="text-[11px] text-muted-foreground print:text-black">{customer.email}</div> : null}
            {invoice.poNumber ? <div className="mt-1 font-mono text-[10px]">PO {invoice.poNumber}</div> : null}
          </div>
          <div className="sm:text-right">
            <div className="text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">Amount open</div>
            <div className="text-lg font-medium">
              <Cash minor={open} />
            </div>
            <div className="text-[11px] text-muted-foreground print:text-black">{invoice.termsDays} day terms · {invoice.currency}</div>
          </div>
        </div>

        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-y border-border text-[9.5px] tracking-[0.1em] text-amber uppercase print:border-black print:text-black">
              <th className="px-1 py-1.5 text-left font-medium">Description</th>
              <th className="px-1 py-1.5 text-right font-medium">Qty</th>
              <th className="px-1 py-1.5 text-right font-medium">Unit price</th>
              <th className="px-1 py-1.5 text-right font-medium">Tax</th>
              <th className="px-1 py-1.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((line) => (
              <tr key={line.id} className="border-b border-border/60 print:border-black/20">
                <td className="px-1 py-1.5 text-left">{line.description}</td>
                <td className="px-1 py-1.5 text-right font-mono tabular-nums">
                  <Qty milli={line.qtyMilli} />
                </td>
                <td className="px-1 py-1.5 text-right font-mono tabular-nums">
                  <Cash minor={line.unitPrice} />
                </td>
                <td className="px-1 py-1.5 text-right font-mono tabular-nums">
                  <Cash minor={line.taxAmount} />
                </td>
                <td className="px-1 py-1.5 text-right font-mono tabular-nums">
                  <Cash minor={line.amount} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border print:border-black">
              <td colSpan={4} className="px-1 py-1 text-right text-muted-foreground print:text-black">
                Subtotal
              </td>
              <td className="px-1 py-1 text-right font-mono tabular-nums">
                <Cash minor={invoice.subtotal} />
              </td>
            </tr>
            <tr>
              <td colSpan={4} className="px-1 py-1 text-right text-muted-foreground print:text-black">
                Sales tax
              </td>
              <td className="px-1 py-1 text-right font-mono tabular-nums">
                <Cash minor={invoice.taxTotal} />
              </td>
            </tr>
            <tr className="border-t border-border font-medium print:border-black">
              <td colSpan={4} className="px-1 py-1.5 text-right">
                Total
              </td>
              <td className="px-1 py-1.5 text-right font-mono tabular-nums">
                <Cash minor={invoice.total} />
              </td>
            </tr>
            {invoice.amountPaid > 0 ? (
              <tr>
                <td colSpan={4} className="px-1 py-1 text-right text-muted-foreground print:text-black">
                  Paid
                </td>
                <td className="px-1 py-1 text-right font-mono tabular-nums">
                  <Cash minor={invoice.amountPaid} />
                </td>
              </tr>
            ) : null}
            {invoice.creditTotal > 0 ? (
              <tr>
                <td colSpan={4} className="px-1 py-1 text-right text-muted-foreground print:text-black">
                  Credited
                </td>
                <td className="px-1 py-1 text-right font-mono tabular-nums">
                  <Cash minor={invoice.creditTotal} />
                </td>
              </tr>
            ) : null}
          </tfoot>
        </table>

        {invoice.memo ? <p className="mt-3 text-[11px] text-muted-foreground print:text-black">{invoice.memo}</p> : null}
        <p className="mt-3 border-t border-border pt-2 font-mono text-[9.5px] text-muted-foreground print:border-black print:text-black">
          {money(invoice.total / 100)} {invoice.currency} · {invoice.status === "void" ? "VOID — this invoice is not payable" : `Payable by ${invoice.dueDate}`}
        </p>
      </article>

      <div className="no-print grid gap-3 xl:grid-cols-2">
        <Panel title="The journal behind it" sub="An invoice is not a number on a screen; it is this entry" flush>
          <div className="flex flex-col gap-1 p-2 font-mono text-[11px]">
            {extra.journal ? (
              <>
                <div className="text-muted-foreground">
                  {extra.journal.number} · {extra.journal.date} · {extra.journal.status}
                </div>
                {extra.journal.lines.map((line) => (
                  <div key={line.id} className="grid grid-cols-[64px_minmax(0,1fr)_auto_auto] gap-2 border-b border-border/50 py-0.5">
                    <span className="text-amber">{line.accountCode}</span>
                    <span className="truncate">{line.accountName}</span>
                    <span className="tabular-nums">{line.debit ? <Cash minor={line.debit} /> : ""}</span>
                    <span className="tabular-nums">{line.credit ? <Cash minor={line.credit} /> : ""}</span>
                  </div>
                ))}
                <div className="flex justify-between pt-1 text-muted-foreground">
                  <span>Debits equal credits</span>
                  <span>{extra.balanced ? "yes" : "no"}</span>
                </div>
              </>
            ) : (
              <p className="text-muted-foreground">This invoice was carried in with an opening balance and posts no journal of its own.</p>
            )}
          </div>
        </Panel>
        {invoice.status !== "void" && open > 0 ? (
          <Panel title="Take a payment" sub="Applies to this invoice only">
            <ActionForm action={recordPaymentAction} submit="Record the payment">
              <input type="hidden" name="companyId" value={companyId} />
              <input type="hidden" name="customerId" value={invoice.customerId} />
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldInput name="amount" label="Amount" type="number" step="0.01" min="0" defaultValue={(open / 100).toFixed(2)} required />
                <FieldInput name="date" label="Date" type="date" defaultValue={todayISO()} required />
                <FieldInput name="reference" label="Reference" />
              </div>
            </ActionForm>
          </Panel>
        ) : (
          <Panel title="Nothing to collect" sub={invoice.status === "void" ? "This invoice is void." : "This invoice is settled."}>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Tag tone={invoice.status === "void" ? "down" : "up"}>{invoice.status}</Tag>
              <span>
                Total {money(invoice.total / 100)}, paid {money(invoice.amountPaid / 100)}, credited {money(invoice.creditTotal / 100)}.
              </span>
            </div>
          </Panel>
        )}
      </div>
    </div>
  )
}
