import { asc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { booksAccounts, booksJournalLines, booksJournals } from "@/lib/db/books-schema"

/**
 * The journal behind one document, for the invoice page.
 *
 * It is a read-only convenience: it answers "what entry did this invoice actually
 * put on the books" without the caller needing to know how a document links to a
 * journal. The caller has already passed the wall for the company.
 */
export interface InvoiceContext {
  journal: {
    id: string
    number: string
    date: string
    status: string
    memo: string
    lines: { id: string; accountCode: string; accountName: string; debit: number; credit: number }[]
    totalDebit: number
    totalCredit: number
  } | null
  balanced: boolean
}

export async function findInvoiceContext(companyId: string, invoiceId: string): Promise<InvoiceContext> {
  const db = await getDb()
  const [journals, accounts] = await Promise.all([
    db.select().from(booksJournals).where(eq(booksJournals.companyId, companyId)),
    db.select().from(booksAccounts).where(eq(booksAccounts.companyId, companyId)),
  ])
  // Resolve the journal by the document it came from, so the link survives a
  // rebuild that changes a journal id.

  const journal = journals.find((row) => row.sourceId === invoiceId && row.source === "invoice")
  if (!journal) return { journal: null, balanced: true }
  const lines = await db.select().from(booksJournalLines).where(eq(booksJournalLines.journalId, journal.id)).orderBy(asc(booksJournalLines.sortOrder))
  const codeById = new Map(accounts.map((row) => [row.id, row]))
  const mapped = lines.map((line) => ({
    id: line.id,
    accountCode: codeById.get(line.accountId)?.code ?? "—",
    accountName: codeById.get(line.accountId)?.name ?? "Unknown",
    debit: Number(line.debit),
    credit: Number(line.credit),
  }))
  const totalDebit = mapped.reduce((sum, line) => sum + line.debit, 0)
  const totalCredit = mapped.reduce((sum, line) => sum + line.credit, 0)
  return {
    journal: {
      id: journal.id,
      number: journal.number,
      date: journal.date,
      status: journal.status,
      memo: journal.memo,
      lines: mapped,
      totalDebit,
      totalCredit,
    },
    balanced: totalDebit === totalCredit,
  }
}
