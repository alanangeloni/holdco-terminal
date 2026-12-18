import { NextResponse } from "next/server"
import { fail } from "@/lib/ops/handler"
import { currentPrincipal } from "@/lib/db/session"
import { booksError, assertBooksCompany, assertConsolidated } from "@/lib/books/access"
import { ensureBooksSeed } from "@/lib/books/ensure"
import {
  apAging,
  arAging,
  balanceSheet,
  budgetVarianceSeries,
  budgetVsActual,
  cashFlowStatement,
  companySummaries,
  expensesByCategory,
  expensesByVendor,
  glDetail,
  pnlByClass,
  profitAndLoss,
  salesByCustomer,
  salesByItem,
  salesTaxReport,
  trialBalance,
  vendor1099Summary,
} from "@/lib/books/query"
import { getInvoice } from "@/lib/books/sales"
import { periodEnd, shiftPeriod, todayISO } from "@/lib/books/money"

/**
 * CSV export for every Books report.
 *
 * It goes through the same `lib/books/query.ts` functions the screens use, so the
 * file and the page can never disagree. The session's wall is checked before a
 * single row is read: a company a member cannot see is refused, not blanked.
 */
export async function GET(request: Request) {
  try {
    await ensureBooksSeed()
    const principal = await currentPrincipal()
    if (!principal) throw booksError(401, "Pick a demo user to continue.", "unauthorized")
    const url = new URL(request.url)
    const companyId = url.searchParams.get("companyId") ?? ""
    const report = url.searchParams.get("report") ?? "pnl"
    const period = url.searchParams.get("period") ?? todayISO().slice(0, 7)
    const accountId = url.searchParams.get("account")
    const id = url.searchParams.get("id")
    const consolidated = companyId === "consolidated" || !companyId
    if (consolidated) assertConsolidated(principal)
    else await assertBooksCompany(principal, companyId)

    const scope = consolidated ? { consolidated: true as const } : { companyId }
    const from = `${period}-01`
    const to = periodEnd(period)
    const priorTo = periodEnd(shiftPeriod(period, -1))

    let rows: string[][] = []
    let name = report

    if (report === "invoice" && id) {
      const invoice = await getInvoice(principal, companyId, id)
      rows = [["Description", "Quantity", "Unit price", "Tax", "Amount", "Invoice", "Issued", "Due", "Status"]]
      for (const line of invoice.lines) {
        rows.push([
          line.description,
          (line.qtyMilli / 1000).toString(),
          (line.unitPrice / 100).toFixed(2),
          (line.taxAmount / 100).toFixed(2),
          (line.amount / 100).toFixed(2),
          invoice.number,
          invoice.issueDate,
          invoice.dueDate,
          invoice.status,
        ])
      }
      rows.push([])
      rows.push(["", "", "", "Subtotal", (invoice.subtotal / 100).toFixed(2)])
      rows.push(["", "", "", "Tax", (invoice.taxTotal / 100).toFixed(2)])
      rows.push(["", "", "", "Total", (invoice.total / 100).toFixed(2)])
      rows.push(["", "", "", "Open", ((invoice.total - invoice.amountPaid - invoice.creditTotal) / 100).toFixed(2)])
      name = `${invoice.number}`
    } else if (report === "pnl") {
      const pnl = await profitAndLoss(principal, { ...scope, from, to, compare: "prior_period" })
      rows = [["Section", "Code", "Account", period, shiftPeriod(period, -1)]]
      for (const section of pnl.sections) {
        for (const line of section.lines) {
          const prior = pnl.comparison?.sections.find((candidate) => candidate.key === section.key)?.lines.find((candidate) => candidate.accountId === line.accountId)?.amount ?? 0
          rows.push([section.label, line.code, line.name, (line.amount / 100).toFixed(2), (prior / 100).toFixed(2)])
        }
        rows.push([section.label, "", "Total " + section.label, (section.total / 100).toFixed(2), ""])
      }
      rows.push(["", "", "Gross profit", (pnl.grossProfit / 100).toFixed(2), ((pnl.comparison?.grossProfit ?? 0) / 100).toFixed(2)])
      rows.push(["", "", "Net income", (pnl.netIncome / 100).toFixed(2), ((pnl.comparison?.netIncome ?? 0) / 100).toFixed(2)])
    } else if (report === "balance") {
      const sheet = await balanceSheet(principal, { ...scope, asOf: to, compareAsOf: priorTo })
      rows = [["Section", "Code", "Account", to, priorTo]]
      for (const section of sheet.sections) {
        for (const line of section.lines) {
          const prior = sheet.comparison?.sections.find((candidate) => candidate.key === section.key)?.lines.find((candidate) => candidate.accountId === line.accountId)?.amount ?? 0
          rows.push([section.label, line.code, line.name, (line.amount / 100).toFixed(2), (prior / 100).toFixed(2)])
        }
        rows.push([section.label, "", "Total " + section.label, (section.total / 100).toFixed(2), ""])
      }
      rows.push(["", "", "Liabilities and equity", (sheet.liabilitiesAndEquity / 100).toFixed(2), ((sheet.comparison?.liabilitiesAndEquity ?? 0) / 100).toFixed(2)])
      rows.push(["", "", "Balanced", sheet.balanced ? "yes" : `off by ${(sheet.difference / 100).toFixed(2)}`, ""])
    } else if (report === "cash") {
      const flow = await cashFlowStatement(principal, { ...scope, from, to })
      rows = [["Section", "Line", "Amount"]]
      for (const line of flow.operating) rows.push(["Operating", line.label, (line.amount / 100).toFixed(2)])
      rows.push(["Operating", "Total", (flow.operatingTotal / 100).toFixed(2)])
      for (const line of flow.investing) rows.push(["Investing", line.label, (line.amount / 100).toFixed(2)])
      rows.push(["Investing", "Total", (flow.investingTotal / 100).toFixed(2)])
      for (const line of flow.financing) rows.push(["Financing", line.label, (line.amount / 100).toFixed(2)])
      rows.push(["Financing", "Total", (flow.financingTotal / 100).toFixed(2)])
      rows.push(["", "Change in cash", (flow.netChange / 100).toFixed(2)])
      rows.push(["", "Opening cash", (flow.openingCash / 100).toFixed(2)])
      rows.push(["", "Closing cash", (flow.closingCash / 100).toFixed(2)])
    } else if (report === "trial") {
      const tb = await trialBalance(principal, { ...scope, asOf: to })
      rows = [["Code", "Account", "Type", "Debit", "Credit", "Balance"]]
      for (const row of tb.rows) {
        rows.push([row.code, row.name, row.type, (row.debit / 100).toFixed(2), (row.credit / 100).toFixed(2), (row.balance / 100).toFixed(2)])
      }
      rows.push(["", "Total", "", (tb.totalDebit / 100).toFixed(2), (tb.totalCredit / 100).toFixed(2), (tb.net / 100).toFixed(2)])
    } else if (report === "gl") {
      const detail = await glDetail(principal, { ...scope, accountId: accountId || null, from, to })
      rows = [["Date", "Journal", "Account", "Memo", "Debit", "Credit", "Running"]]
      for (const row of detail.rows) {
        rows.push([row.date, row.number, `${row.accountCode} ${row.accountName}`, row.memo, (row.debit / 100).toFixed(2), (row.credit / 100).toFixed(2), (row.runningBalance / 100).toFixed(2)])
      }
      rows.push(["", "", "", `Opening ${(detail.opening / 100).toFixed(2)}`, "", "", (detail.closing / 100).toFixed(2)])
    } else if (report === "ar" || report === "ap") {
      const aging = report === "ar" ? await arAging(principal, { ...scope, asOf: to }) : await apAging(principal, { ...scope, asOf: to })
      rows = [[report === "ar" ? "Customer" : "Vendor", "Current", "1-30", "31-60", "61-90", "90+", "Total"]]
      for (const row of aging.rows) {
        rows.push([row.partyName, ...([row.current, row.d1_30, row.d31_60, row.d61_90, row.d90_plus, row.total].map((value) => (value / 100).toFixed(2)))])
      }
      rows.push(["Total", ...([aging.totals.current, aging.totals.d1_30, aging.totals.d31_60, aging.totals.d61_90, aging.totals.d90_plus, aging.totals.total].map((value) => (value / 100).toFixed(2)))])
    } else if (report === "sales") {
      const [byCustomer, byItem] = await Promise.all([salesByCustomer(principal, { ...scope, from, to }), salesByItem(principal, { ...scope, from, to })])
      rows = [["By customer", "", ""]]
      rows.push(["Customer", "Invoices", "Revenue"])
      for (const row of byCustomer) rows.push([row.name, String(row.count), (row.amount / 100).toFixed(2)])
      rows.push([])
      rows.push(["By item", "", ""])
      rows.push(["Item", "Lines", "Revenue"])
      for (const row of byItem) rows.push([row.name, String(row.count), (row.amount / 100).toFixed(2)])
    } else if (report === "spend") {
      const [byVendor, byCategory] = await Promise.all([expensesByVendor(principal, { ...scope, from, to }), expensesByCategory(principal, { ...scope, from, to })])
      rows = [["By vendor", "", ""]]
      for (const row of byVendor) rows.push([row.name, String(row.count), (row.amount / 100).toFixed(2)])
      rows.push([])
      rows.push(["By category", "", ""])
      for (const row of byCategory) rows.push([row.name, "", (row.amount / 100).toFixed(2)])
    } else if (report === "budget") {
      const budget = await budgetVsActual(principal, { ...scope, from, to })
      rows = [["Code", "Account", "Budget", "Actual", "Variance"]]
      for (const row of budget.rows) {
        rows.push([row.code, row.name, (row.budget / 100).toFixed(2), (row.actual / 100).toFixed(2), (row.variance / 100).toFixed(2)])
      }
    } else if (report === "companies" || report === "consolidated") {
      assertConsolidated(principal)
      const summaries = await companySummaries(principal, { from, to, asOf: to })
      rows = [["Code", "Company", "Revenue", "Cost", "Expense", "Net", "Cash", "A/R", "A/P", "Assets", "Liabilities", "Equity"]]
      for (const row of summaries) {
        rows.push([
          row.code,
          row.name,
          ...[row.revenue, row.cogs, row.expenses, row.netIncome, row.cash, row.ar, row.ap, row.assets, row.liabilities, row.equity].map((value) => (value / 100).toFixed(2)),
        ])
      }
    } else if (report === "salestax") {
      const quarterStart = (() => {
        const [year, month] = period.split("-").map(Number)
        return `${year}-${String(Math.floor((month - 1) / 3) * 3 + 1).padStart(2, "0")}-01`
      })()
      const tax = await salesTaxReport(principal, { ...scope, from: quarterStart, to })
      rows = [["Jurisdiction", "Rate %", "Taxable sales", "Tax collected", "Tax paid", "Net due"]]
      for (const row of tax.rows) {
        rows.push([row.name, (row.bps / 100).toFixed(2), (row.taxableSales / 100).toFixed(2), (row.taxCollected / 100).toFixed(2), (row.taxPaid / 100).toFixed(2), (row.net / 100).toFixed(2)])
      }
      rows.push(["Total", "", (tax.totals.taxableSales / 100).toFixed(2), (tax.totals.taxCollected / 100).toFixed(2), (tax.totals.taxPaid / 100).toFixed(2), (tax.totals.net / 100).toFixed(2)])
      rows.push([])
      rows.push(["Sales tax payable on the balance sheet", "", "", "", "", (tax.liabilityBalance / 100).toFixed(2)])
    } else if (report === "class") {
      const byClass = await pnlByClass(principal, { ...scope, from, to })
      rows = [["Class", "Revenue", "Other income", "Cost of revenue", "Expense", "Net income"]]
      for (const row of [...byClass.rows, byClass.unclassified]) {
        rows.push([row.className, ...[row.revenue, row.otherIncome, row.cogs, row.expenses, row.netIncome].map((value) => (value / 100).toFixed(2))])
      }
      rows.push(["Total", ...[byClass.totals.revenue, byClass.totals.otherIncome, byClass.totals.cogs, byClass.totals.expenses, byClass.totals.netIncome].map((value) => (value / 100).toFixed(2))])
    } else if (report === "1099") {
      const year = Number(url.searchParams.get("year") ?? period.slice(0, 4))
      const summary = await vendor1099Summary(principal, { ...scope, year })
      rows = [["Vendor", "TIN on file", "Tax id (last four)", "Paid", "At or above 600"]]
      for (const row of summary.rows) {
        rows.push([row.vendorName, row.hasTin ? "yes" : "no", row.taxIdLast4 ? `···${row.taxIdLast4}` : "", (row.paid / 100).toFixed(2), row.meetsThreshold ? "yes" : "no"])
      }
      rows.push(["Total at or above the threshold", "", "", (summary.total / 100).toFixed(2), String(summary.flaggedCount)])
    } else if (report === "payroll") {
      const { listPayrollRuns } = await import("@/lib/books/payroll")
      const runs = await listPayrollRuns(principal, companyId)
      rows = [["Date", "Memo", "Headcount", "Gross", "Employee tax", "Employer tax", "Net pay"]]
      for (const run of runs) {
        rows.push([run.date, run.memo, String(run.headcount), (run.gross / 100).toFixed(2), (run.employeeTax / 100).toFixed(2), (run.employerTax / 100).toFixed(2), (run.net / 100).toFixed(2)])
      }
    } else if (report === "budgetvariance") {
      const series = await budgetVarianceSeries(principal, { ...scope, from: `${shiftPeriod(period, -5)}-01`, to })
      rows = [["Month", "Budget", "Actual", "Variance"]]
      for (const row of series) rows.push([row.period, (row.budget / 100).toFixed(2), (row.actual / 100).toFixed(2), (row.variance / 100).toFixed(2)])
    } else {
      throw booksError(400, "That report has no export.", "bad_report")
    }

    const csv = rows.map((row) => row.map(escapeCsv).join(",")).join("\n")
    const filename = `books-${name}-${consolidated ? "consolidated" : companyId}-${period}.csv`
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    })
  } catch (error) {
    return fail(error)
  }
}

function escapeCsv(value: string) {
  const text = String(value ?? "")
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const dynamic = "force-dynamic"
