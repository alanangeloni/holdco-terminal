"use server"

import { revalidatePath } from "next/cache"
import { currentPrincipal } from "@/lib/db/session"
import { OpsError, type Principal } from "@/lib/ops/access"
import { toMinor, toQty, toRate } from "@/lib/books/money"
import { badRequest } from "@/lib/ops/access"

/**
 * The Books server actions.
 *
 * Every one of them re-reads the session and passes the principal into the domain
 * function, which runs its own wall check. A form is reachable by a direct POST, so
 * the page that rendered it is never the control — the repository is.
 */

export interface ActionState {
  ok: boolean
  message: string
}

function failure(error: unknown): ActionState {
  if (error instanceof OpsError) return { ok: false, message: error.message }
  if (error instanceof Error) return { ok: false, message: error.message }
  return { ok: false, message: "Something went wrong." }
}

async function acting(): Promise<Principal> {
  const principal = await currentPrincipal()
  if (!principal) throw new OpsError(401, "Pick a demo user to continue.", "unauthorized")
  return principal
}

function refresh(companyId: string) {
  revalidatePath("/books", "layout")
  revalidatePath(`/books/c/${companyId}`, "layout")
}

const text = (data: FormData, key: string) => String(data.get(key) ?? "").trim()
const moneyField = (data: FormData, key: string) => toMinor(text(data, key))

/* ------------------------------------------------------------------ */
/* Sales                                                              */
/* ------------------------------------------------------------------ */

export async function createCustomerAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { createCustomer } = await import("@/lib/books/sales")
    const customer = await createCustomer(principal, companyId, {
      name: text(data, "name"),
      email: text(data, "email"),
      phone: text(data, "phone"),
      billingAddress: text(data, "address"),
      termsDays: Number(text(data, "termsDays") || 30),
      notes: text(data, "notes"),
    })
    refresh(companyId)
    return { ok: true, message: `${customer.name} added.` }
  } catch (error) {
    return failure(error)
  }
}

/**
 * Create an invoice from the invoice form.
 *
 * A form posts a flat set of fields, so the lines arrive as parallel arrays —
 * description, quantity, price, account — and are zipped back into line objects
 * here. That keeps the form a plain HTML form with no client-side state machine.
 */
export async function createInvoiceAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const descriptions = data.getAll("lineDescription").map(String)
    const quantities = data.getAll("lineQty").map(String)
    const prices = data.getAll("linePrice").map(String)
    const accounts = data.getAll("lineAccount").map(String)
    const taxRates = data.getAll("lineTaxRate").map(String)
    const itemIds = data.getAll("lineItem").map(String)
    const classIds = data.getAll("lineClass").map(String)
    const lines = descriptions
      .map((description, index) => ({
        description,
        qty: Number(quantities[index] || 0),
        unitPrice: toMinor(prices[index] || "0"),
        accountId: accounts[index] || null,
        taxRateId: taxRates[index] || null,
        itemId: itemIds[index] || null,
        classId: classIds[index] || null,
      }))
      .filter((line) => line.description && line.qty > 0)
    if (!lines.length) throw badRequest("Add at least one line with a description and a quantity.")
    const { createInvoice } = await import("@/lib/books/sales")
    const invoice = await createInvoice(principal, companyId, {
      customerId: text(data, "customerId"),
      issueDate: text(data, "issueDate"),
      dueDate: text(data, "dueDate") || undefined,
      termsDays: Number(text(data, "termsDays") || 30),
      memo: text(data, "memo"),
      poNumber: text(data, "poNumber"),
      lines,
    })
    refresh(companyId)
    return { ok: true, message: `Invoice ${invoice.number} posted for ${(invoice.total / 100).toFixed(2)}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function recordPaymentAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { recordPayment } = await import("@/lib/books/sales")
    const invoiceId = text(data, "invoiceId")
    const amount = moneyField(data, "amount")
    const payment = await recordPayment(principal, companyId, {
      customerId: text(data, "customerId"),
      date: text(data, "date"),
      amount,
      method: text(data, "method") || "check",
      reference: text(data, "reference"),
      applications: invoiceId ? [{ invoiceId, amount }] : [],
    })
    refresh(companyId)
    return { ok: true, message: `Payment ${payment.number} recorded.` }
  } catch (error) {
    return failure(error)
  }
}

export async function voidInvoiceAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { voidInvoice } = await import("@/lib/books/sales")
    await voidInvoice(principal, companyId, text(data, "invoiceId"), text(data, "reason"))
    refresh(companyId)
    return { ok: true, message: "Invoice voided. The document stays on the books, marked void." }
  } catch (error) {
    return failure(error)
  }
}

export async function convertEstimateAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { convertEstimateToInvoice } = await import("@/lib/books/sales")
    const invoice = await convertEstimateToInvoice(principal, companyId, text(data, "estimateId"), { issueDate: text(data, "issueDate") || undefined })
    refresh(companyId)
    return { ok: true, message: `Estimate became invoice ${invoice.number}.` }
  } catch (error) {
    return failure(error)
  }
}

/* ------------------------------------------------------------------ */
/* Expenses                                                           */
/* ------------------------------------------------------------------ */

export async function createVendorAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { createVendor } = await import("@/lib/books/expenses")
    const vendor = await createVendor(principal, companyId, {
      name: text(data, "name"),
      email: text(data, "email"),
      phone: text(data, "phone"),
      termsDays: Number(text(data, "termsDays") || 30),
      is1099: data.get("is1099") === "on",
      taxIdLast4: text(data, "taxIdLast4"),
    })
    refresh(companyId)
    return { ok: true, message: `${vendor.name} added${vendor.is1099 ? " (1099 vendor)" : ""}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function createBillAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { createBill } = await import("@/lib/books/expenses")
    const bill = await createBill(principal, companyId, {
      vendorId: text(data, "vendorId"),
      issueDate: text(data, "issueDate"),
      dueDate: text(data, "dueDate") || undefined,
      memo: text(data, "memo"),
      lines: [
        {
          description: text(data, "description") || "Bill",
          qty: Number(text(data, "qty") || 1),
          unitPrice: moneyField(data, "amount"),
          accountId: text(data, "accountId"),
        },
      ],
    })
    refresh(companyId)
    return { ok: true, message: `Bill ${bill.number} posted for ${(bill.total / 100).toFixed(2)}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function payBillAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { payBills } = await import("@/lib/books/expenses")
    const payment = await payBills(principal, companyId, {
      vendorId: text(data, "vendorId"),
      date: text(data, "date"),
      method: text(data, "method") || "ach",
      reference: text(data, "reference"),
      applications: [{ billId: text(data, "billId"), amount: moneyField(data, "amount") }],
    })
    refresh(companyId)
    return { ok: true, message: `Bill payment ${payment.number} recorded.` }
  } catch (error) {
    return failure(error)
  }
}

export async function recordExpenseAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { recordExpense } = await import("@/lib/books/expenses")
    const file = data.get("receipt")
    let receipt: { name: string; bytes: number; data: string } | null = null
    if (file && typeof file !== "string" && file.size > 0) {
      // A local receipt only: it is written under .data/books-receipts, never uploaded.
      const buffer = Buffer.from(await file.arrayBuffer())
      receipt = { name: file.name, bytes: buffer.byteLength, data: buffer.toString("base64") }
    }
    const result = await recordExpense(principal, companyId, {
      date: text(data, "date"),
      amount: moneyField(data, "amount"),
      taxAmount: moneyField(data, "taxAmount"),
      accountId: text(data, "accountId"),
      paidFromAccountId: text(data, "paidFromAccountId") || undefined,
      vendorId: text(data, "vendorId") || null,
      memo: text(data, "memo"),
      paymentMethod: text(data, "paymentMethod") || "card",
      isBillable: data.get("isBillable") === "on",
      customerId: text(data, "customerId") || null,
      receipt,
    })
    refresh(companyId)
    return { ok: true, message: result.receiptName ? `Expense recorded with receipt ${result.receiptName}.` : "Expense recorded." }
  } catch (error) {
    return failure(error)
  }
}

/* ------------------------------------------------------------------ */
/* Banking                                                            */
/* ------------------------------------------------------------------ */

export async function importStatementAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const bankAccountId = text(data, "bankAccountId")
    const file = data.get("statement")
    let body = text(data, "paste")
    if (!body && file && typeof file !== "string" && file.size > 0) body = await file.text()
    if (!body) throw badRequest("Attach a statement file or paste the rows.")
    const { importTransactions } = await import("@/lib/books/banking")
    const result = await importTransactions(principal, companyId, bankAccountId, body)
    refresh(companyId)
    return {
      ok: true,
      message: `Imported ${result.imported} transaction${result.imported === 1 ? "" : "s"}; ${result.skipped} duplicate${result.skipped === 1 ? "" : "s"} skipped; ${result.ruled} matched a rule.`,
    }
  } catch (error) {
    return failure(error)
  }
}

export async function categorizeAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { categorizeTransaction } = await import("@/lib/books/banking")
    await categorizeTransaction(principal, companyId, text(data, "txnId"), {
      accountId: text(data, "accountId"),
      memo: text(data, "memo"),
      createRule: data.get("makeRule") === "on" ? { name: `Rule from ${text(data, "description")}`.slice(0, 60), autoApply: true } : null,
    })
    refresh(companyId)
    return { ok: true, message: "Categorized and posted." }
  } catch (error) {
    return failure(error)
  }
}

export async function matchAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { matchTransaction } = await import("@/lib/books/banking")
    await matchTransaction(principal, companyId, text(data, "txnId"), text(data, "journalId"))
    refresh(companyId)
    return { ok: true, message: "Matched to the existing journal. Nothing was posted twice." }
  } catch (error) {
    return failure(error)
  }
}

export async function excludeAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { excludeTransaction } = await import("@/lib/books/banking")
    await excludeTransaction(principal, companyId, text(data, "txnId"), text(data, "note"))
    refresh(companyId)
    return { ok: true, message: "Excluded from the queue." }
  } catch (error) {
    return failure(error)
  }
}

export async function startReconciliationAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { startReconciliation } = await import("@/lib/books/banking")
    const recon = await startReconciliation(principal, companyId, {
      bankAccountId: text(data, "bankAccountId"),
      startDate: text(data, "startDate"),
      endDate: text(data, "endDate"),
      statementOpening: moneyField(data, "statementOpening"),
      statementClosing: moneyField(data, "statementClosing"),
    })
    refresh(companyId)
    return { ok: true, message: `Reconciliation opened for ${recon.startDate} to ${recon.endDate}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function setClearedAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { setCleared } = await import("@/lib/books/banking")
    await setCleared(principal, companyId, text(data, "reconciliationId"), text(data, "txnId"), data.get("cleared") === "on" || data.get("cleared") === "true")
    refresh(companyId)
    return { ok: true, message: "Reconciliation updated." }
  } catch (error) {
    return failure(error)
  }
}

export async function completeReconciliationAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { completeReconciliation } = await import("@/lib/books/banking")
    await completeReconciliation(principal, companyId, text(data, "reconciliationId"))
    refresh(companyId)
    return { ok: true, message: "Reconciliation completed. The statement ties." }
  } catch (error) {
    return failure(error)
  }
}

export async function transferAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { recordTransfer } = await import("@/lib/books/banking")
    await recordTransfer(principal, companyId, {
      fromAccountId: text(data, "fromAccountId"),
      toAccountId: text(data, "toAccountId"),
      date: text(data, "date"),
      amount: moneyField(data, "amount"),
      memo: text(data, "memo"),
    })
    refresh(companyId)
    return { ok: true, message: "Transfer recorded." }
  } catch (error) {
    return failure(error)
  }
}

/* ------------------------------------------------------------------ */
/* Ledger                                                             */
/* ------------------------------------------------------------------ */

export async function postJournalAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const accounts = data.getAll("lineAccount").map(String)
    const debits = data.getAll("lineDebit").map(String)
    const credits = data.getAll("lineCredit").map(String)
    const memos = data.getAll("lineMemo").map(String)
    const lines = accounts
      .map((accountId, index) => ({ accountId, debit: toMinor(debits[index] || "0"), credit: toMinor(credits[index] || "0"), memo: memos[index] ?? "" }))
      .filter((line) => line.accountId && (line.debit > 0 || line.credit > 0))
    if (lines.length < 2) throw badRequest("A journal needs at least two lines with an amount.")
    const { postJournal } = await import("@/lib/books/ledger")
    const posted = await postJournal(principal, {
      companyId,
      date: text(data, "date"),
      memo: text(data, "memo"),
      source: "manual",
      // A draft is visible on the ledger but touches no balance; the form says which.
      status: text(data, "status") === "draft" ? "draft" : "posted",
      lines,
    })
    refresh(companyId)
    return { ok: true, message: posted.status === "draft" ? `Journal ${posted.number} saved as a draft. It touches no balance yet.` : `Journal ${posted.number} posted.` }
  } catch (error) {
    return failure(error)
  }
}

export async function voidJournalAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { voidJournal } = await import("@/lib/books/ledger")
    await voidJournal(principal, companyId, text(data, "journalId"), text(data, "reason"))
    refresh(companyId)
    return { ok: true, message: "Journal voided. The entry stays visible with its reason." }
  } catch (error) {
    return failure(error)
  }
}

export async function reverseJournalAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { reverseJournal } = await import("@/lib/books/ledger")
    const posted = await reverseJournal(principal, companyId, text(data, "journalId"), { date: text(data, "date") || undefined, memo: text(data, "memo") || undefined })
    refresh(companyId)
    return { ok: true, message: `Reversing entry ${posted.number} posted for ${posted.date}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function closePeriodAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const period = text(data, "period")
    const { closePeriod, reopenPeriod } = await import("@/lib/books/ledger")
    if (text(data, "intent") === "reopen") {
      await reopenPeriod(principal, companyId, period, text(data, "note"))
      refresh(companyId)
      return { ok: true, message: `${period} reopened.` }
    }
    await closePeriod(principal, companyId, period, text(data, "note"))
    refresh(companyId)
    return { ok: true, message: `${period} closed. Edits to that month are now refused.` }
  } catch (error) {
    return failure(error)
  }
}

export async function runDepreciationAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { runDepreciation } = await import("@/lib/books/operations")
    const result = await runDepreciation(principal, companyId, text(data, "period"))
    refresh(companyId)
    return {
      ok: true,
      message: result.posted.length
        ? `${result.posted.length} asset${result.posted.length === 1 ? "" : "s"} charged ${(result.total / 100).toFixed(2)} for ${result.period}.`
        : `Nothing to charge for ${result.period}${result.skipped.length ? ` (${result.skipped.length} already charged)` : ""}.`,
    }
  } catch (error) {
    return failure(error)
  }
}

export async function saveBudgetAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const accounts = data.getAll("accountId").map(String)
    const amounts = data.getAll("amount").map(String)
    const { saveBudget } = await import("@/lib/books/operations")
    await saveBudget(principal, companyId, {
      period: text(data, "period"),
      lines: accounts.map((accountId, index) => ({ accountId, amount: toMinor(amounts[index] || "0") })).filter((line) => line.accountId),
    })
    refresh(companyId)
    return { ok: true, message: `Budget saved for ${text(data, "period")}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function createAccountAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { createAccount } = await import("@/lib/books/repo")
    const account = await createAccount(principal, companyId, {
      code: text(data, "code"),
      name: text(data, "name"),
      type: text(data, "type") as never,
      subtype: text(data, "subtype") as never,
      description: text(data, "description"),
    })
    refresh(companyId)
    return { ok: true, message: `${account.code} · ${account.name} added to the chart.` }
  } catch (error) {
    return failure(error)
  }
}

export async function fxRateAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { upsertFxRate } = await import("@/lib/books/repo")
    await upsertFxRate(principal, companyId, { currency: text(data, "currency"), rateE8: toRate(text(data, "rate")), asOf: text(data, "asOf") })
    refresh(companyId)
    return { ok: true, message: `Rate saved for ${text(data, "currency").toUpperCase()}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function setBooksRoleAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { setBooksRole } = await import("@/lib/books/repo")
    await setBooksRole(principal, companyId, text(data, "actorId"), text(data, "role") as never)
    refresh(companyId)
    return { ok: true, message: "Books role updated." }
  } catch (error) {
    return failure(error)
  }
}

export async function runRecurringAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { runRecurring } = await import("@/lib/books/operations")
    const result = await runRecurring(principal, companyId, text(data, "recurringId"))
    refresh(companyId)
    return { ok: true, message: `${result.kind} ${result.number} created. Next one is ${result.nextDate}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function receiveStockAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { receiveStock } = await import("@/lib/books/operations")
    await receiveStock(principal, companyId, {
      itemId: text(data, "itemId"),
      qtyMilli: toQty(text(data, "qty")),
      unitCost: moneyField(data, "unitCost"),
      date: text(data, "date"),
    })
    refresh(companyId)
    return { ok: true, message: "Stock received into a new FIFO layer." }
  } catch (error) {
    return failure(error)
  }
}

export async function logTimeAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { logTime } = await import("@/lib/books/operations")
    await logTime(principal, companyId, {
      projectId: text(data, "projectId") || null,
      date: text(data, "date"),
      minutes: Math.round(Number(text(data, "hours") || 0) * 60),
      rateCents: moneyField(data, "rate"),
      billable: data.get("billable") !== "off",
      memo: text(data, "memo"),
    })
    refresh(companyId)
    return { ok: true, message: "Time logged." }
  } catch (error) {
    return failure(error)
  }
}

/* ------------------------------------------------------------------ */
/* One-click actions                                                   */
/* ------------------------------------------------------------------ */

/**
 * The compact actions, for a button that sits inside a table row.
 *
 * React requires `<form action>` to take a bare `FormData`, so these are separate
 * from the `useActionState` actions above. They run the identical domain call and
 * the identical wall check; only the return shape differs, because a one-click
 * button reports through `revalidatePath` rather than an inline message.
 */
export async function voidInvoiceRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { voidInvoice } = await import("@/lib/books/sales")
  await voidInvoice(principal, String(data.get("companyId")), String(data.get("invoiceId")), String(data.get("reason") ?? ""))
  refresh(String(data.get("companyId")))
}

export async function voidJournalRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { voidJournal } = await import("@/lib/books/ledger")
  await voidJournal(principal, String(data.get("companyId")), String(data.get("journalId")), String(data.get("reason") ?? ""))
  refresh(String(data.get("companyId")))
}

export async function reverseJournalRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { reverseJournal } = await import("@/lib/books/ledger")
  await reverseJournal(principal, String(data.get("companyId")), String(data.get("journalId")), { date: String(data.get("date") ?? "") || undefined })
  refresh(String(data.get("companyId")))
}

export async function closePeriodRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { closePeriod, reopenPeriod } = await import("@/lib/books/ledger")
  const companyId = String(data.get("companyId"))
  const period = String(data.get("period"))
  if (String(data.get("intent")) === "reopen") await reopenPeriod(principal, companyId, period)
  else await closePeriod(principal, companyId, period)
  refresh(companyId)
}

export async function voidBillRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { voidBill } = await import("@/lib/books/expenses")
  await voidBill(principal, String(data.get("companyId")), String(data.get("billId")), String(data.get("reason") ?? ""))
  refresh(String(data.get("companyId")))
}

export async function completeReconciliationRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { completeReconciliation } = await import("@/lib/books/banking")
  await completeReconciliation(principal, String(data.get("companyId")), String(data.get("reconciliationId")))
  refresh(String(data.get("companyId")))
}

export async function setClearedRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { setCleared } = await import("@/lib/books/banking")
  await setCleared(principal, String(data.get("companyId")), String(data.get("reconciliationId")), String(data.get("txnId")), data.get("cleared") === "true")
  refresh(String(data.get("companyId")))
}

/** Post a journal that was saved as a draft. The period check runs here, not on save. */
export async function postDraftRow(data: FormData): Promise<void> {
  const principal = await acting()
  const companyId = String(data.get("companyId"))
  const journalId = String(data.get("journalId"))
  const { getJournal } = await import("@/lib/books/ledger")
  const { assertPeriodOpen } = await import("@/lib/books/ledger")
  const draft = await getJournal(principal, companyId, journalId)
  if (draft.status !== "draft") return
  // A draft can have been saved while the period was open and posted after it closed.
  await assertPeriodOpen(companyId, draft.period)
  const db = await (await import("@/lib/db/client")).getDb()
  const { booksJournals } = await import("@/lib/db/books-schema")
  const { eq } = await import("drizzle-orm")
  await db.update(booksJournals).set({ status: "posted", postedAt: new Date() }).where(eq(booksJournals.id, journalId))
  await (await import("@/lib/books/ledger")).recordAudit({
    companyId,
    principal,
    action: "journal.posted",
    entity: "journal",
    entityId: journalId,
    detail: `${draft.number} posted from a draft`,
  })
  refresh(companyId)
}

export async function createRecurringAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const kind = (text(data, "kind") || "invoice") as "invoice" | "bill" | "journal"
    const amount = moneyField(data, "amount")
    const description = text(data, "description") || "Recurring line"
    const payload: Record<string, unknown> = { memo: text(data, "memo") || text(data, "name") }
    if (kind === "invoice") {
      if (!text(data, "customerId")) throw badRequest("A recurring invoice needs a customer.")
      payload.customerId = text(data, "customerId")
      payload.lines = [{ description, qty: 1, unitPrice: amount }]
    } else if (kind === "bill") {
      if (!text(data, "vendorId")) throw badRequest("A recurring bill needs a vendor.")
      payload.vendorId = text(data, "vendorId")
      payload.lines = [{ description, qty: 1, unitPrice: amount, accountId: text(data, "accountId") || "" }]
    } else {
      const debit = text(data, "journalDebitAccountId")
      const credit = text(data, "journalCreditAccountId")
      if (!debit || !credit || amount <= 0) throw badRequest("A recurring journal needs both accounts and an amount.")
      payload.journalLines = [
        { accountId: debit, debit: amount },
        { accountId: credit, credit: amount },
      ]
    }
    const { createRecurring } = await import("@/lib/books/operations")
    await createRecurring(principal, companyId, {
      kind,
      name: text(data, "name"),
      frequency: (text(data, "frequency") || "monthly") as "weekly" | "monthly" | "quarterly" | "yearly",
      nextDate: text(data, "nextDate"),
      payload: payload as never,
    })
    refresh(companyId)
    return { ok: true, message: `Recurring ${kind} template saved.` }
  } catch (error) {
    return failure(error)
  }
}

export async function runRecurringRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { runRecurring } = await import("@/lib/books/operations")
  await runRecurring(principal, String(data.get("companyId")), String(data.get("recurringId")))
  refresh(String(data.get("companyId")))
}

export async function applyRulesRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { applyRulesToQueue } = await import("@/lib/books/banking")
  await applyRulesToQueue(principal, String(data.get("companyId")), String(data.get("bankAccountId") ?? "") || undefined)
  refresh(String(data.get("companyId")))
}

export async function convertPurchaseOrderRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { convertPurchaseOrderToBill } = await import("@/lib/books/expenses")
  await convertPurchaseOrderToBill(principal, String(data.get("companyId")), String(data.get("poId")))
  refresh(String(data.get("companyId")))
}

export async function convertEstimateRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { convertEstimateToInvoice } = await import("@/lib/books/sales")
  await convertEstimateToInvoice(principal, String(data.get("companyId")), String(data.get("estimateId")))
  refresh(String(data.get("companyId")))
}

export async function setEstimateStatusRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { setEstimateStatus } = await import("@/lib/books/sales")
  await setEstimateStatus(principal, String(data.get("companyId")), String(data.get("estimateId")), String(data.get("status")) as "draft" | "sent" | "accepted" | "declined")
  refresh(String(data.get("companyId")))
}

export async function pauseRecurringRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { setRecurringActive } = await import("@/lib/books/operations")
  await setRecurringActive(principal, String(data.get("companyId")), String(data.get("recurringId")), data.get("active") === "true")
  refresh(String(data.get("companyId")))
}

export async function setBankRuleActiveRow(data: FormData): Promise<void> {
  const principal = await acting()
  const { setBankRuleActive } = await import("@/lib/books/banking")
  await setBankRuleActive(principal, String(data.get("companyId")), String(data.get("ruleId")), data.get("active") === "true")
  refresh(String(data.get("companyId")))
}

/* ------------------------------------------------------------------ */
/* Bank rules, splits, and the closing date                            */
/* ------------------------------------------------------------------ */

export async function applyRulesAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { applyRulesToQueue } = await import("@/lib/books/banking")
    const result = await applyRulesToQueue(principal, companyId, text(data, "bankAccountId") || undefined)
    refresh(companyId)
    return {
      ok: true,
      message: result.applied
        ? `${result.applied} line${result.applied === 1 ? "" : "s"} matched a rule; ${result.posted} posted to the ledger.`
        : "No waiting line matched an active rule.",
    }
  } catch (error) {
    return failure(error)
  }
}

export async function createBankRuleAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const conditions: { field: "description" | "payee" | "amount"; op: "contains" | "equals" | "gt" | "lt" | "between"; value: string }[] = []
    const description = text(data, "matchDescription")
    if (description) conditions.push({ field: "description", op: "contains", value: description })
    const amountMin = text(data, "amountMin")
    const amountMax = text(data, "amountMax")
    if (amountMin || amountMax) conditions.push({ field: "amount", op: "between", value: `${amountMin || "0"}:${amountMax || "100000000"}` })
    if (!conditions.length) throw badRequest("A rule needs a description match or an amount range.")
    const { createBankRule } = await import("@/lib/books/banking")
    await createBankRule(principal, companyId, {
      name: text(data, "name") || `Rule for ${description || "an amount range"}`,
      conditions,
      actions: {
        accountId: text(data, "accountId") || undefined,
        vendorId: text(data, "vendorId") || undefined,
        classId: text(data, "classId") || undefined,
        memo: text(data, "memo") || undefined,
      },
      autoApply: data.get("autoApply") === "on",
      priority: Number(text(data, "priority") || 100),
    })
    refresh(companyId)
    return { ok: true, message: "Rule saved. Apply Rules books the waiting lines it matches." }
  } catch (error) {
    return failure(error)
  }
}

export async function splitBankTxnAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const accounts = data.getAll("splitAccount").map(String)
    const amounts = data.getAll("splitAmount").map(String)
    const memos = data.getAll("splitMemo").map(String)
    const lines = accounts
      .map((accountId, index) => ({ accountId, amount: toMinor(amounts[index] || "0"), memo: memos[index] ?? "" }))
      .filter((line) => line.accountId && line.amount > 0)
    const { splitBankTransaction } = await import("@/lib/books/banking")
    const result = await splitBankTransaction(principal, companyId, text(data, "txnId"), { lines, memo: text(data, "memo") })
    refresh(companyId)
    return { ok: true, message: `Split across ${result.parts} accounts for ${(result.total / 100).toFixed(2)} and posted.` }
  } catch (error) {
    return failure(error)
  }
}

export async function setClosingDateAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { setClosingDate } = await import("@/lib/books/ledger")
    await setClosingDate(principal, companyId, { closingDate: text(data, "closingDate"), note: text(data, "note") })
    refresh(companyId)
    return { ok: true, message: `Books locked through ${text(data, "closingDate")}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function unlockClosingDateAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { unlockClosingDate } = await import("@/lib/books/ledger")
    await unlockClosingDate(principal, companyId, text(data, "reason"))
    refresh(companyId)
    return { ok: true, message: "Books unlocked. The closing date stays on the record." }
  } catch (error) {
    return failure(error)
  }
}

/* ------------------------------------------------------------------ */
/* Estimates, vendor credits, purchase orders                          */
/* ------------------------------------------------------------------ */

export async function createEstimateAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const descriptions = data.getAll("lineDescription").map(String)
    const quantities = data.getAll("lineQty").map(String)
    const prices = data.getAll("linePrice").map(String)
    const accounts = data.getAll("lineAccount").map(String)
    const taxRates = data.getAll("lineTaxRate").map(String)
    const lines = descriptions
      .map((description, index) => ({
        description,
        qty: Number(quantities[index] || 0),
        unitPrice: toMinor(prices[index] || "0"),
        accountId: accounts[index] || null,
        taxRateId: taxRates[index] || null,
      }))
      .filter((line) => line.description && line.qty > 0)
    if (!lines.length) throw badRequest("Add at least one line with a description and a quantity.")
    const { createEstimate } = await import("@/lib/books/sales")
    const estimate = await createEstimate(principal, companyId, {
      customerId: text(data, "customerId"),
      issueDate: text(data, "issueDate"),
      expiryDate: text(data, "expiryDate") || undefined,
      memo: text(data, "memo"),
      lines,
    })
    refresh(companyId)
    return { ok: true, message: `Estimate ${estimate.number} created for ${(estimate.total / 100).toFixed(2)}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function convertPurchaseOrderAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { convertPurchaseOrderToBill } = await import("@/lib/books/expenses")
    const bill = await convertPurchaseOrderToBill(principal, companyId, text(data, "poId"), { issueDate: text(data, "issueDate") || undefined })
    refresh(companyId)
    return { ok: true, message: `Purchase order became bill ${bill.number}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function createVendorCreditAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const billId = text(data, "billId")
    const amount = moneyField(data, "amount")
    const { createVendorCredit } = await import("@/lib/books/expenses")
    const credit = await createVendorCredit(principal, companyId, {
      vendorId: text(data, "vendorId"),
      date: text(data, "date"),
      amount,
      accountId: text(data, "accountId") || undefined,
      reason: text(data, "reason"),
      bills: billId ? [{ billId, amount: Math.min(amount, moneyField(data, "applyAmount") || amount) }] : [],
    })
    refresh(companyId)
    return { ok: true, message: `Vendor credit ${credit.number} posted for ${(credit.amount / 100).toFixed(2)}.` }
  } catch (error) {
    return failure(error)
  }
}

export async function createPurchaseOrderAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { createPurchaseOrder } = await import("@/lib/books/expenses")
    const order = await createPurchaseOrder(principal, companyId, {
      vendorId: text(data, "vendorId"),
      issueDate: text(data, "issueDate"),
      expectedDate: text(data, "expectedDate") || undefined,
      memo: text(data, "memo"),
      lines: [
        {
          description: text(data, "description") || "Order",
          qty: Number(text(data, "qty") || 1),
          unitPrice: moneyField(data, "amount"),
          accountId: text(data, "accountId") || null,
          taxRateId: text(data, "taxRateId") || null,
        },
      ],
    })
    refresh(companyId)
    return { ok: true, message: `Purchase order ${order.number} opened for ${(order.total / 100).toFixed(2)}.` }
  } catch (error) {
    return failure(error)
  }
}

/* ------------------------------------------------------------------ */
/* Payroll, receipts, and setup registers                              */
/* ------------------------------------------------------------------ */

export async function runPayrollAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const employees = data.getAll("employee").map(String)
    const gross = data.getAll("gross").map(String)
    const lines = employees
      .map((employee, index) => ({ employee, gross: toMinor(gross[index] || "0") }))
      .filter((line) => line.gross > 0)
    const { runPayroll } = await import("@/lib/books/payroll")
    const run = await runPayroll(principal, companyId, {
      date: text(data, "date"),
      memo: text(data, "memo"),
      paidFromAccountId: text(data, "paidFromAccountId") || undefined,
      employeeTaxBps: text(data, "employeeTaxBps") ? Number(text(data, "employeeTaxBps")) : undefined,
      employerTaxBps: text(data, "employerTaxBps") ? Number(text(data, "employerTaxBps")) : undefined,
      lines,
    })
    refresh(companyId)
    return {
      ok: true,
      message: `Payroll ${run.number} posted: gross ${(run.gross / 100).toFixed(2)}, net ${(run.net / 100).toFixed(2)}, ${run.lines.length} employee${run.lines.length === 1 ? "" : "s"}.`,
    }
  } catch (error) {
    return failure(error)
  }
}

export async function addReceiptAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const file = data.get("receipt")
    let receipt: { name: string; bytes: number; data: string } | null = null
    if (file && typeof file !== "string" && file.size > 0) {
      const buffer = Buffer.from(await file.arrayBuffer())
      receipt = { name: file.name, bytes: buffer.byteLength, data: buffer.toString("base64") }
    }
    const { addReceipt } = await import("@/lib/books/receipts")
    const added = await addReceipt(principal, companyId, {
      date: text(data, "date"),
      amount: moneyField(data, "amount"),
      taxAmount: moneyField(data, "taxAmount"),
      vendorId: text(data, "vendorId") || null,
      memo: text(data, "memo"),
      notes: text(data, "notes"),
      file: receipt,
    })
    refresh(companyId)
    return { ok: true, message: added.fileName ? `Receipt ${added.fileName} added to the inbox.` : "Receipt added to the inbox." }
  } catch (error) {
    return failure(error)
  }
}

export async function matchReceiptAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { matchReceipt } = await import("@/lib/books/receipts")
    await matchReceipt(principal, companyId, text(data, "receiptId"), {
      entity: text(data, "entity") === "expense" ? "expense" : "bill",
      id: text(data, "entityId"),
      notes: text(data, "notes"),
    })
    refresh(companyId)
    return { ok: true, message: "Receipt matched to its document." }
  } catch (error) {
    return failure(error)
  }
}

export async function createItemAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { createItem } = await import("@/lib/books/repo")
    const item = await createItem(principal, companyId, {
      name: text(data, "name"),
      sku: text(data, "sku"),
      kind: (text(data, "kind") || "service") as "service" | "inventory" | "non_inventory",
      description: text(data, "description"),
      salesPrice: moneyField(data, "salesPrice"),
      purchasePrice: moneyField(data, "purchasePrice"),
      incomeAccountId: text(data, "incomeAccountId") || null,
      expenseAccountId: text(data, "expenseAccountId") || null,
      inventoryAssetAccountId: text(data, "inventoryAssetAccountId") || null,
      taxable: data.get("taxable") !== "off",
      trackInventory: text(data, "kind") === "inventory",
    })
    refresh(companyId)
    return { ok: true, message: `${item.name} added to the catalog.` }
  } catch (error) {
    return failure(error)
  }
}

export async function createTaxRateAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { createTaxRate } = await import("@/lib/books/repo")
    const bps = Math.round(Number(text(data, "percent") || 0) * 100)
    const rate = await createTaxRate(principal, companyId, {
      name: text(data, "name"),
      bps,
      isDefault: data.get("isDefault") === "on",
      liabilityAccountId: text(data, "liabilityAccountId") || null,
    })
    refresh(companyId)
    return { ok: true, message: `${rate.name} at ${(rate.bps / 100).toFixed(2)}% saved.` }
  } catch (error) {
    return failure(error)
  }
}

export async function createClassAction(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { createDimension } = await import("@/lib/books/repo")
    const dimension = await createDimension(principal, companyId, { kind: "class", name: text(data, "name"), code: text(data, "code") })
    refresh(companyId)
    return { ok: true, message: `Class ${dimension.name} added.` }
  } catch (error) {
    return failure(error)
  }
}

export async function updateVendor1099Action(_state: ActionState, data: FormData): Promise<ActionState> {
  try {
    const principal = await acting()
    const companyId = text(data, "companyId")
    const { updateVendor } = await import("@/lib/books/expenses")
    const vendor = await updateVendor(principal, companyId, text(data, "vendorId"), {
      is1099: data.get("is1099") === "on",
      taxIdLast4: text(data, "taxIdLast4"),
    })
    refresh(companyId)
    return { ok: true, message: `${vendor.name} ${vendor.is1099 ? "flagged for 1099" : "no longer 1099"}.` }
  } catch (error) {
    return failure(error)
  }
}
