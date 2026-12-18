import Link from "next/link"
import { Panel, Tag, Empty } from "@/components/terminal/kit"
import { ServerTable } from "@/components/books/table"
import { Cash, StatementRows, Pct, Variance, Bar } from "@/components/books/kit"
import { CashBridgePanel } from "@/components/books/cash-bridge"
import { BooksWall, BooksChrome } from "@/components/books/chrome"
import { PrintButton } from "@/components/books/print"
import { EliminationsPanel } from "@/components/books/eliminations"
import { loadBooksContext } from "@/lib/books/page-data"
import {
  apAging,
  buildEliminations,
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
import { listPayrollRuns } from "@/lib/books/payroll"
import { BudgetVarianceChart, ClassPnlChart } from "@/components/books/charts"
import { accountsByCode } from "@/lib/books/repo"
import { periodEnd, shiftPeriod } from "@/lib/books/money"
import { monthLabel, money } from "@/lib/format"

/**
 * Reports.
 *
 * Every statement on one page, and every one of them computed from the posted
 * ledger by `lib/books/query.ts`. The comparison column is the same computation over
 * the prior period, so a variance is never an estimate. Print gives the PDF; the
 * CSV link hands the same numbers to a spreadsheet.
 */
const REPORTS = [
  { key: "pnl", label: "P&L" },
  { key: "balance", label: "Balance sheet" },
  { key: "cash", label: "Cash flow" },
  { key: "trial", label: "Trial balance" },
  { key: "gl", label: "GL detail" },
  { key: "ar", label: "A/R aging" },
  { key: "ap", label: "A/P aging" },
  { key: "sales", label: "Sales" },
  { key: "spend", label: "Spend" },
  { key: "budget", label: "Budget vs actual" },
  { key: "class", label: "P&L by class" },
  { key: "salestax", label: "Sales tax" },
  { key: "1099", label: "1099-NEC" },
  { key: "payroll", label: "Payroll" },
  { key: "consolidated", label: "By company" },
] as const

type ReportKey = (typeof REPORTS)[number]["key"]

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>
  searchParams: Promise<{ report?: string; compare?: string; account?: string }>
}) {
  const { companyId } = await params
  const { report, compare, account } = await searchParams
  const context = await loadBooksContext(companyId === "consolidated" ? { consolidated: true } : { companyId })
  if (!context.allowed) return <BooksWall reason={context.reason} />
  const consolidated = !context.companyId
  if (consolidated && !context.holdcoWide) return <BooksWall reason="walled" />
  const scopeId = context.companyId
  const scope = consolidated ? { consolidated: true as const } : { companyId: scopeId! }
  const period = context.period
  if (!period) return <Empty>No closed month yet.</Empty>
  const from = `${period}-01`
  const to = periodEnd(period)
  const prior = shiftPeriod(period, -1)
  const priorTo = periodEnd(prior)
  const active: ReportKey = (REPORTS.find((row) => row.key === report)?.key ?? "pnl") as ReportKey
  /**
   * The by-company report is a cross-company rollup. A member typing the address
   * directly is refused rather than quietly narrowed, for the same reason the
   * consolidated route is: a rollup that means one company would mislead.
   */
  if (active === "consolidated" && !context.holdcoWide) return <BooksWall reason="walled" />
  const comparison = compare !== "off"

  /**
   * On a consolidated report the elimination pass is fetched alongside the statements,
   * so the P&L and the balance sheet can show a reader three columns — the companies as
   * each reports itself, what came out, and what is left — instead of a total that
   * silently differs from the sum of the rows above it.
   */
  const elimination = consolidated
    ? await buildEliminations(
        context.companies.map((row) => row.id),
        from,
        to,
        to,
      )
    : null

  const [pnl, sheet, flow, trial, agingAr, agingAp, byCustomer, byItem, byVendor, byCategory, budget, gl, accounts, companies, byClass, tax, nec, payrollRuns, budgetSeries] = await Promise.all([
    profitAndLoss(context.principal, { ...scope, from, to, compare: comparison ? "prior_period" : "none" }),
    balanceSheet(context.principal, { ...scope, asOf: to, compareAsOf: comparison ? priorTo : null }),
    cashFlowStatement(context.principal, { ...scope, from, to }),
    trialBalance(context.principal, { ...scope, asOf: to }),
    arAging(context.principal, { ...scope, asOf: to }),
    apAging(context.principal, { ...scope, asOf: to }),
    salesByCustomer(context.principal, { ...scope, from, to }),
    salesByItem(context.principal, { ...scope, from, to }),
    expensesByVendor(context.principal, { ...scope, from, to }),
    expensesByCategory(context.principal, { ...scope, from, to }),
    budgetVsActual(context.principal, { ...scope, from, to }),
    glDetail(context.principal, { ...scope, accountId: account || null, from, to }),
    accountsByCode(scopeId ?? ""),
    companySummaries(context.principal, { from, to, asOf: to }),
    pnlByClass(context.principal, { ...scope, from, to }),
    // A sales tax return is filed for a quarter, so the report covers the quarter
    // the close falls in rather than the single month.
    salesTaxReport(context.principal, { ...scope, from: quarterStart(period), to }),
    vendor1099Summary(context.principal, { ...scope, year: Number(period.slice(0, 4)) }),
    scopeId ? listPayrollRuns(context.principal, scopeId) : Promise.resolve([]),
    // Six months back, so the chart shows the trend rather than one bar at the right edge.
    budgetVarianceSeries(context.principal, { ...scope, from: `${shiftPeriod(period, -5)}-01`, to }),
  ])
  const accountName = account ? accounts.find((row) => row.id === account) : null
  /**
   * One account id to the amount a consolidation takes out of it.
   *
   * A statement row presents its figure the way an accountant reads it — revenue
   * positive, an expense positive, a payable positive — and the elimination is stored
   * with the same presentation, so the consolidated column on a line is simply the two
   * added together. On a fully matched intercompany pair that lands on zero, which is
   * the whole point: an internal balance is not the group's balance.
   */
  const eliminatedFor = (accountId: string, statement: "balance_sheet" | "income") =>
    elimination?.byAccount.filter((row) => row.accountId === accountId && row.statement === statement).reduce((total, row) => total + row.amount, 0) ?? 0
  /** The elimination subtotal for a whole P&L section. */
  const eliminatedForSection = (key: string) => {
    const section = pnl.sections.find((candidate) => candidate.key === key)
    if (!section) return 0
    return section.lines.reduce((total, line) => total + eliminatedFor(line.accountId, "income"), 0)
  }
  const base = `/books/c/${companyId}/reports`
  const query = (extra: Record<string, string>) => {
    const params = new URLSearchParams({ report: active, ...extra })
    return `${base}?${params.toString()}`
  }
  const exportHref = `/api/books/export?companyId=${companyId}&report=${active}&period=${period}${account ? `&account=${account}` : ""}`

  return (
    <BooksChrome
      context={context}
      section="Reports"
      activeHref={`${base}?report=${active}`}
      title={`${consolidated ? "Consolidated" : context.company?.name ?? "Books"} · reports`}
      job={`${monthLabel(period)}${comparison && active !== "consolidated" ? ` against ${monthLabel(prior)}` : ""}. Every figure is read from the posted ledger.`}
      lede="The same computation backs the screen, the CSV, and the print. Where a comparison column appears, it is the identical statement over the prior period — never an estimate."
      actions={
        <>
          <PrintButton label="Print / PDF" />
          <a href={exportHref} className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber hover:text-amber">
            CSV
          </a>
        </>
      }
    >
      <div className="no-print flex flex-wrap items-center gap-1">
        {REPORTS.filter((row) => row.key !== "consolidated" || context.holdcoWide).map((row) => (
          <Link
            key={row.key}
            href={query({ report: row.key })}
            className={
              row.key === active
                ? "border border-amber bg-amber/15 px-2 py-1 font-mono text-[10px] tracking-wider text-amber uppercase"
                : "border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber hover:text-amber"
            }
          >
            {row.label}
          </Link>
        ))}
        {/* The by-company table has no prior-period column, so the comparison toggle is pointless there. */}
        {active === "consolidated" ? null : (
          <Link
            href={query({ compare: comparison ? "off" : "prior" })}
            className={
              comparison
                ? "border border-steel/60 px-2 py-1 font-mono text-[10px] tracking-wider text-steel uppercase"
                : "border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase"
            }
          >
            {comparison ? `vs ${monthLabel(prior)}` : "no comparison"}
          </Link>
        )}
      </div>

      {active === "pnl" ? (
        <Panel
          title="Profit and loss"
          sub={
            elimination
              ? `${monthLabel(period)} · every company as it reports itself, the intercompany legs taken out, and what faces outside the group.`
              : `${monthLabel(period)}${comparison ? ` with ${monthLabel(prior)} beside it` : ""}`
          }
          flush
        >
          {elimination ? (
            <StatementRows
              columns={[
                { key: "sum", label: "Companies" },
                { key: "elim", label: "Eliminations" },
                { key: "cons", label: "Consolidated" },
              ]}
              rows={[
                ...pnl.sections.flatMap((section) => {
                  const sectionElim = eliminatedForSection(section.key)
                  return [
                    {
                      label: section.label,
                      kind: "subtotal" as const,
                      values: {
                        sum: <Cash minor={section.total} />,
                        elim: sectionElim ? <Cash minor={sectionElim} signed /> : <span className="text-muted-foreground">—</span>,
                        cons: <Cash minor={section.total + sectionElim} />,
                      },
                    },
                    ...section.lines.map((line) => {
                      const removed = eliminatedFor(line.accountId, "income")
                      return {
                        label: `  ${line.code} · ${line.name}`,
                        values: {
                          sum: <Cash minor={line.amount} />,
                          elim: removed ? <Cash minor={removed} signed /> : <span className="text-muted-foreground">—</span>,
                          cons: <Cash minor={line.amount + removed} />,
                        },
                      }
                    }),
                  ]
                }),
                {
                  label: "Gross profit",
                  kind: "subtotal" as const,
                  values: {
                    sum: <Cash minor={pnl.grossProfit} />,
                    elim: <Cash minor={eliminatedForSection("revenue") - eliminatedForSection("cogs")} signed />,
                    cons: <Cash minor={pnl.grossProfit + eliminatedForSection("revenue") - eliminatedForSection("cogs")} />,
                  },
                },
                {
                  label: "Operating income",
                  kind: "subtotal" as const,
                  values: {
                    sum: <Cash minor={pnl.operatingIncome} />,
                    elim: <Cash minor={elimination.totals.revenue - elimination.totals.cogs - elimination.totals.expense} signed />,
                    cons: <Cash minor={pnl.operatingIncome + elimination.totals.revenue - elimination.totals.cogs - elimination.totals.expense} />,
                  },
                },
              ]}
              total={{
                label: "Net income",
                values: {
                  sum: <Cash minor={pnl.netIncome} signed />,
                  elim: <Cash minor={elimination.totals.netIncome} signed />,
                  cons: <Cash minor={pnl.netIncome + elimination.totals.netIncome} signed />,
                },
              }}
            />
          ) : (
            <StatementRows
              columns={[
                { key: "current", label: monthLabel(period) },
                ...(comparison ? [{ key: "prior", label: monthLabel(prior) }] : []),
                { key: "delta", label: "Change" },
              ]}
              rows={[
                ...pnl.sections.flatMap((section) => [
                  {
                    label: section.label,
                    kind: "subtotal" as const,
                    values: {
                      current: <Cash minor={section.total} />,
                      ...(comparison ? { prior: <Cash minor={priorSection(pnl, section.key)} /> } : {}),
                      delta: comparison ? <Variance value={section.total - priorSection(pnl, section.key)} goodWhenPositive={section.key === "revenue" || section.key === "other_income"} /> : null,
                    },
                  },
                  ...section.lines.map((line) => ({
                    label: `  ${line.code} · ${line.name}`,
                    values: {
                      current: <Cash minor={line.amount} />,
                      ...(comparison
                        ? {
                            prior: (
                              <Cash
                                minor={
                                  pnl.comparison?.sections
                                    .find((candidate) => candidate.key === section.key)
                                    ?.lines.find((candidate) => candidate.accountId === line.accountId)?.amount ?? 0
                                }
                              />
                            ),
                          }
                        : {}),
                      delta: null,
                    },
                  })),
                ]),
                { label: "Gross profit", kind: "subtotal", values: { current: <Cash minor={pnl.grossProfit} />, ...(comparison ? { prior: <Cash minor={pnl.comparison?.grossProfit ?? 0} /> } : {}), delta: comparison ? <Variance value={pnl.grossProfit - (pnl.comparison?.grossProfit ?? 0)} /> : null } },
                { label: "Operating income", kind: "subtotal", values: { current: <Cash minor={pnl.operatingIncome} />, ...(comparison ? { prior: <Cash minor={pnl.comparison?.operatingIncome ?? 0} /> } : {}), delta: comparison ? <Variance value={pnl.operatingIncome - (pnl.comparison?.operatingIncome ?? 0)} /> : null } },
              ]}
              total={{
                label: "Net income",
                values: {
                  current: <Cash minor={pnl.netIncome} signed />,
                  ...(comparison ? { prior: <Cash minor={pnl.comparison?.netIncome ?? 0} signed /> } : {}),
                  delta: comparison ? <Variance value={pnl.netIncome - (pnl.comparison?.netIncome ?? 0)} /> : null,
                },
              }}
            />
          )}
          <p className="border-t border-border px-2 py-1 font-mono text-[10px] text-muted-foreground">
            Gross margin {(pnl.grossMargin * 100).toFixed(1)}% · net margin {(pnl.netMargin * 100).toFixed(1)}%
            {comparison && !elimination ? ` · prior gross margin ${((pnl.comparison?.grossMargin ?? 0) * 100).toFixed(1)}%` : ""}
            {elimination ? ` · intercompany legs removed ${money(-elimination.totals.revenue / 100)} of revenue and ${money(-elimination.totals.expense / 100)} of cost` : ""}
          </p>
        </Panel>
      ) : null}

      {active === "balance" ? (
        <Panel
          title="Balance sheet"
          sub={
            elimination
              ? `At ${to} · every company as it reports itself, the intercompany balances taken out, and what the group actually holds.`
              : `At ${to}${comparison ? ` against ${priorTo}` : ""}. Assets must equal liabilities plus equity.`
          }
          flush
        >
          {elimination ? (
            <StatementRows
              columns={[
                { key: "sum", label: "Companies" },
                { key: "elim", label: "Eliminations" },
                { key: "cons", label: "Consolidated" },
              ]}
              rows={[
                ...sheet.sections.flatMap((section) => [
                  {
                    label: section.label,
                    kind: "subtotal" as const,
                    values: {
                      sum: <Cash minor={section.total} />,
                      elim: <Cash minor={section.lines.reduce((total, line) => total + eliminatedFor(line.accountId, "balance_sheet"), 0)} signed />,
                      cons: <Cash minor={section.total + section.lines.reduce((total, line) => total + eliminatedFor(line.accountId, "balance_sheet"), 0)} />,
                    },
                  },
                  ...section.lines.map((line) => {
                    const removed = eliminatedFor(line.accountId, "balance_sheet")
                    return {
                      label: `  ${line.code} · ${line.name}${line.isContra ? " (contra)" : ""}`,
                      values: {
                        sum: <Cash minor={line.amount} />,
                        elim: removed ? <Cash minor={removed} signed /> : <span className="text-muted-foreground">—</span>,
                        cons: <Cash minor={line.amount + removed} />,
                      },
                    }
                  }),
                ]),
                {
                  label: "Net income in the P&L accounts",
                  kind: "memo" as const,
                  values: {
                    sum: <Cash minor={sheet.netIncomeToDate} />,
                    elim: <Cash minor={elimination.totals.netIncome} signed />,
                    cons: <Cash minor={sheet.netIncomeToDate + elimination.totals.netIncome} />,
                  },
                },
              ]}
              total={{
                label: "Liabilities and equity",
                values: {
                  sum: <Cash minor={sheet.liabilitiesAndEquity} />,
                  elim: <Cash minor={elimination.totals.liabilities + elimination.totals.netIncome} signed />,
                  cons: <Cash minor={sheet.liabilitiesAndEquity + elimination.totals.liabilities + elimination.totals.netIncome} />,
                },
              }}
            />
          ) : (
            <StatementRows
              columns={[
                { key: "current", label: to },
                ...(comparison ? [{ key: "prior", label: priorTo }] : []),
                { key: "delta", label: "Change" },
              ]}
              rows={sheet.sections.flatMap((section) => [
                {
                  label: section.label,
                  kind: "subtotal" as const,
                  values: {
                    current: <Cash minor={section.total} />,
                    ...(comparison
                      ? { prior: <Cash minor={sheet.comparison?.sections.find((candidate) => candidate.key === section.key)?.total ?? 0} /> }
                      : {}),
                    delta: comparison ? <Variance value={section.total - (sheet.comparison?.sections.find((candidate) => candidate.key === section.key)?.total ?? 0)} /> : null,
                  },
                },
                ...section.lines.map((line) => ({
                  label: `  ${line.code} · ${line.name}${line.isContra ? " (contra)" : ""}`,
                  values: {
                    current: <Cash minor={line.amount} />,
                    ...(comparison
                      ? {
                          prior: (
                            <Cash
                              minor={
                                sheet.comparison?.sections
                                  .find((candidate) => candidate.key === section.key)
                                  ?.lines.find((candidate) => candidate.accountId === line.accountId)?.amount ?? 0
                              }
                            />
                          ),
                        }
                      : {}),
                    delta: null,
                  },
                })),
              ])}
              total={{
                label: "Liabilities and equity",
                values: {
                  current: <Cash minor={sheet.liabilitiesAndEquity} />,
                  ...(comparison ? { prior: <Cash minor={sheet.comparison?.liabilitiesAndEquity ?? 0} /> } : {}),
                  delta: comparison ? <Variance value={sheet.liabilitiesAndEquity - (sheet.comparison?.liabilitiesAndEquity ?? 0)} /> : null,
                },
              }}
            />
          )}
          <p className="border-t border-border px-2 py-1 font-mono text-[10px]">
            Assets {money((sheet.assets + (elimination?.totals.assets ?? 0)) / 100)} · liabilities{" "}
            {money((sheet.liabilities + (elimination?.totals.liabilities ?? 0)) / 100)} · equity{" "}
            {money((sheet.equityTotal + (elimination?.totals.equity ?? 0)) / 100)} ·{" "}
            {sheet.balanced ? <Tag tone="up">In balance</Tag> : <Tag tone="down">Off by {money(sheet.difference / 100)}</Tag>}
            {sheet.netIncomeToDate && !elimination ? ` · includes ${money(sheet.netIncomeToDate / 100)} of profit not yet closed to retained earnings` : ""}
            {elimination ? ` · ${money(-elimination.totals.assets / 100)} of intercompany balances removed from both sides` : ""}
          </p>
        </Panel>
      ) : null}

      {active === "cash" ? (
        <div className="grid gap-3 xl:grid-cols-[1.35fr_1fr]">
          <Panel title="Cash flow" sub={`${monthLabel(period)} · the indirect method, derived from the movement in every balance`} flush>
            <StatementRows
              columns={[{ key: "amount", label: monthLabel(period) }]}
              rows={[
                ...flow.operating.map((line) => ({ label: `  ${line.label}`, values: { amount: <Cash minor={line.amount} signed /> } })),
                { label: "Cash from operating activities", kind: "subtotal", values: { amount: <Cash minor={flow.operatingTotal} signed /> } },
                ...flow.investing.map((line) => ({ label: `  ${line.label}`, values: { amount: <Cash minor={line.amount} signed /> } })),
                { label: "Cash from investing activities", kind: "subtotal", values: { amount: <Cash minor={flow.investingTotal} signed /> } },
                ...flow.financing.map((line) => ({ label: `  ${line.label}`, values: { amount: <Cash minor={line.amount} signed /> } })),
                { label: "Cash from financing activities", kind: "subtotal", values: { amount: <Cash minor={flow.financingTotal} signed /> } },
              ]}
              total={{
                label: "Change in cash",
                values: { amount: <Cash minor={flow.netChange} signed /> },
              }}
            />
            <p className="border-t border-border px-2 py-1 font-mono text-[10px]">
              Opening {money(flow.openingCash / 100)} · closing {money(flow.closingCash / 100)} · change {money(flow.actualChange / 100)}{" "}
              {flow.ties ? <Tag tone="up">Ties to the cash accounts</Tag> : <Tag tone="down">Does not tie</Tag>}
            </p>
          </Panel>

          <Panel
            title="Cash bridge"
            sub="The same statement as a picture: opening balance, the three activities, and the closing balance."
            bodyClassName="p-2"
          >
            <CashBridgePanel flow={flow} />
          </Panel>
        </div>
      ) : null}

      {active === "trial" ? (
        <Panel title="Trial balance" sub={`As of ${to} · debits must equal credits`} flush>
          <ServerTable
            rows={trial.rows}
            getKey={(row) => row.accountId}
            dense
            empty="No postings."
            columns={[
              { key: "code", header: "Code", width: "60px", render: (row) => <span className="font-mono text-[10px] text-amber">{row.code}</span> },
              { key: "name", header: "Account", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "debit", header: "Debit", align: "right", render: (row) => <Cash minor={row.debit} /> },
              { key: "credit", header: "Credit", align: "right", render: (row) => <Cash minor={row.credit} /> },
              { key: "balance", header: "Balance", align: "right", render: (row) => <Cash minor={row.balance} signed /> },
            ]}
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1 text-left font-medium" colSpan={2}>
                  {trial.balanced ? <Tag tone="up">Nets to zero</Tag> : <Tag tone="down">Off by {money(trial.net / 100)}</Tag>}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={trial.totalDebit} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={trial.totalCredit} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={trial.net} /></td>
              </tr>
            }
          />
        </Panel>
      ) : null}

      {active === "gl" ? (
        <Panel
          title="General ledger detail"
          sub={accountName ? `${accountName.code} · ${accountName.name} · ${monthLabel(period)}` : `Every account · ${monthLabel(period)}`}
          flush
          action={
            <div className="flex flex-wrap gap-1">
              <Link href={query({ report: "gl" })} className="font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                All
              </Link>
              {accounts
                .filter((row) => ["asset", "liability", "revenue", "expense", "cogs", "equity"].includes(row.type))
                .slice(0, 12)
                .map((row) => (
                  <Link key={row.id} href={query({ report: "gl", account: row.id })} className="font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                    {row.code}
                  </Link>
                ))}
            </div>
          }
        >
          <ServerTable
            rows={gl.rows.slice(0, 200)}
            getKey={(row) => `${row.journalId}-${row.accountId}`}
            dense
            empty="No lines in this month."
            maxHeight={520}
            columns={[
              { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
              { key: "number", header: "Journal", render: (row) => <span className="font-mono text-[10px] text-amber">{row.number}</span> },
              { key: "code", header: "Account", render: (row) => <span className="font-mono text-[10px]">{row.accountCode}</span> },
              { key: "memo", header: "Memo", render: (row) => <span className="truncate">{row.memo}</span> },
              { key: "debit", header: "Debit", align: "right", render: (row) => <Cash minor={row.debit} /> },
              { key: "credit", header: "Credit", align: "right", render: (row) => <Cash minor={row.credit} /> },
              { key: "run", header: "Running", align: "right", render: (row) => <Cash minor={row.runningBalance} signed /> },
            ]}
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1 text-left font-medium" colSpan={4}>
                  Opening {money(gl.opening / 100)} · closing {money(gl.closing / 100)}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={gl.rows.reduce((sum, row) => sum + row.debit, 0)} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={gl.rows.reduce((sum, row) => sum + row.credit, 0)} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={gl.closing} signed /></td>
              </tr>
            }
          />
        </Panel>
      ) : null}

      {active === "ar" || active === "ap" ? (
        <Panel
          title={active === "ar" ? "A/R aging" : "A/P aging"}
          sub={`As of ${to} · what is still open after payments and credits, bucketed by days past due`}
          flush
        >
          <AgingTable report={active === "ar" ? agingAr : agingAp} partyLabel={active === "ar" ? "Customer" : "Vendor"} />
        </Panel>
      ) : null}

      {active === "sales" ? (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Sales by customer" sub={monthLabel(period)} flush>
            <ServerTable
              rows={byCustomer}
              getKey={(row) => row.id}
              dense
              empty="No sales this month."
              columns={[
                { key: "name", header: "Customer", render: (row) => <span className="truncate">{row.name}</span> },
                { key: "count", header: "Invoices", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.count}</span> },
                { key: "amount", header: "Revenue", align: "right", render: (row) => <Cash minor={row.amount} /> },
                { key: "share", header: "Share", align: "right", render: (row) => <Pct value={row.amount / Math.max(1, byCustomer.reduce((sum, item) => sum + item.amount, 0))} /> },
              ]}
              footer={
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium" colSpan={2}>Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={byCustomer.reduce((sum, row) => sum + row.amount, 0)} /></td>
                  <td />
                </tr>
              }
            />
          </Panel>
          <Panel title="Sales by item" sub={monthLabel(period)} flush>
            <ServerTable
              rows={byItem}
              getKey={(row) => row.id}
              dense
              empty="No item lines this month."
              columns={[
                { key: "name", header: "Item", render: (row) => <span className="truncate">{row.name}</span> },
                { key: "count", header: "Lines", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.count}</span> },
                { key: "amount", header: "Revenue", align: "right", render: (row) => <Cash minor={row.amount} /> },
              ]}
              footer={
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium" colSpan={2}>Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={byItem.reduce((sum, row) => sum + row.amount, 0)} /></td>
                </tr>
              }
            />
          </Panel>
        </div>
      ) : null}

      {active === "spend" ? (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Expense by vendor" sub={monthLabel(period)} flush>
            <ServerTable
              rows={byVendor}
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
          <Panel title="Expense by category" sub="Straight off the posted ledger" flush>
            <ServerTable
              rows={byCategory}
              getKey={(row) => row.id}
              dense
              empty="No expense booked this month."
              columns={[
                { key: "name", header: "Category", render: (row) => <span className="truncate">{row.name}</span> },
                { key: "amount", header: "Amount", align: "right", render: (row) => <Cash minor={row.amount} /> },
                { key: "bar", header: "", render: (row) => <Bar value={row.amount} max={Math.max(...byCategory.map((item) => item.amount), 1)} tone="down" /> },
              ]}
            />
          </Panel>
        </div>
      ) : null}

      {active === "budget" ? (
        <>
          <Panel title="Budget versus actual" sub={`${monthLabel(period)} · the plan beside what the ledger actually did`} flush>
            <ServerTable
              rows={budget.rows}
              getKey={(row) => row.accountId}
              dense
              empty="No budget or activity for this month."
              columns={[
                { key: "code", header: "Code", width: "60px", render: (row) => <span className="font-mono text-[10px] text-amber">{row.code}</span> },
                { key: "name", header: "Account", render: (row) => <span className="truncate">{row.name}</span> },
                { key: "budget", header: "Budget", align: "right", render: (row) => <Cash minor={row.budget} /> },
                { key: "actual", header: "Actual", align: "right", render: (row) => <Cash minor={row.actual} /> },
                { key: "variance", header: "Variance", align: "right", render: (row) => <Cash minor={row.variance} signed /> },
                { key: "pct", header: "%", align: "right", render: (row) => (row.variancePct === null ? <span className="text-muted-foreground">—</span> : <Pct value={row.variancePct} />) },
              ]}
              footer={
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium" colSpan={2}>Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={budget.budgetTotal} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={budget.actualTotal} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={budget.actualTotal - budget.budgetTotal} signed /></td>
                  <td />
                </tr>
              }
            />
          </Panel>
          <Panel title="Variance by month" sub="The plan beside the result, month by month. Green is favourable, red is not.">
            <BudgetVarianceChart points={budgetSeries} />
            <div className="mt-2 flex flex-wrap gap-3 px-1 font-mono text-[10px]">
              <span className="text-up">Favourable: actual at or above plan</span>
              <span className="text-down">Unfavourable: actual below plan</span>
            </div>
          </Panel>
        </>
      ) : null}

      {active === "class" ? (
        <>
          <Panel title="Profit and loss by class" sub={`${monthLabel(period)} · each department as the tagged ledger lines report it`} flush>
            <ServerTable
              rows={[...byClass.rows, byClass.unclassified]}
              getKey={(row) => row.classId}
              dense
              empty="No class-tagged activity this month."
              columns={[
                { key: "name", header: "Class", render: (row) => <span className={row.classId === "unclassified" ? "truncate text-muted-foreground" : "truncate"}>{row.className}</span> },
                { key: "revenue", header: "Revenue", align: "right", render: (row) => <Cash minor={row.revenue} /> },
                { key: "other", header: "Other income", align: "right", render: (row) => <Cash minor={row.otherIncome} /> },
                { key: "cogs", header: "Cost of revenue", align: "right", render: (row) => <Cash minor={row.cogs} /> },
                { key: "expenses", header: "Expense", align: "right", render: (row) => <Cash minor={row.expenses} /> },
                { key: "net", header: "Net", align: "right", render: (row) => <Cash minor={row.netIncome} signed /> },
              ]}
              footer={
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium">Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={byClass.totals.revenue} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={byClass.totals.otherIncome} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={byClass.totals.cogs} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={byClass.totals.expenses} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={byClass.totals.netIncome} signed /></td>
                </tr>
              }
            />
          </Panel>
          <Panel title="Net income by class" sub="The same figures as bars. Green for a class that earned, red for one that did not.">
            <ClassPnlChart rows={[...byClass.rows, byClass.unclassified]} />
            <p className="mt-2 text-[11px] text-muted-foreground">
              A class is a tag on a journal line, so the rows above add to the company total only because the untagged remainder is shown as its own row. A class figure
              answers what that department did; it is not the company apportioned.
            </p>
          </Panel>
        </>
      ) : null}

      {active === "salestax" ? (
        <Panel title="Sales tax liability" sub={`Quarter to ${to} · collected on invoices, less tax paid on bills, by jurisdiction`} flush>
          <ServerTable
            rows={tax.rows}
            getKey={(row) => row.rateId}
            dense
            empty="No taxable sales in this month."
            columns={[
              { key: "name", header: "Jurisdiction", render: (row) => <span className="truncate">{row.name}</span> },
              { key: "rate", header: "Rate", align: "right", render: (row) => <span className="font-mono tabular-nums">{(row.bps / 100).toFixed(2)}%</span> },
              { key: "taxable", header: "Taxable sales", align: "right", render: (row) => <Cash minor={row.taxableSales} /> },
              { key: "collected", header: "Collected", align: "right", render: (row) => <Cash minor={row.taxCollected} /> },
              { key: "paid", header: "Paid", align: "right", render: (row) => <Cash minor={row.taxPaid} /> },
              { key: "net", header: "Net due", align: "right", render: (row) => <Cash minor={row.net} signed /> },
            ]}
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1 text-left font-medium" colSpan={2}>Total</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={tax.totals.taxableSales} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={tax.totals.taxCollected} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={tax.totals.taxPaid} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={tax.totals.net} signed /></td>
              </tr>
            }
          />
          <p className="border-t border-border px-2 py-1 font-mono text-[10px] text-muted-foreground">
            Sales tax payable on the balance sheet: {money(tax.liabilityBalance / 100)}. The report is a working paper — nothing here is filed with anyone.
          </p>
        </Panel>
      ) : null}

      {active === "1099" ? (
        <Panel
          title="1099-NEC summary"
          sub={`Calendar ${nec.year} · vendors flagged 1099, aggregated, at or above ${money(nec.threshold / 100)}`}
          flush
          action={<Tag tone={nec.flaggedCount ? "warn" : "up"}>{nec.flaggedCount} at or above the threshold</Tag>}
        >
          <ServerTable
            rows={nec.rows}
            getKey={(row) => row.vendorId}
            dense
            empty="No 1099 vendor has been paid this year."
            columns={[
              { key: "name", header: "Vendor", render: (row) => <span className="truncate">{row.vendorName}</span> },
              { key: "tin", header: "TIN", render: (row) => (row.hasTin ? <span className="font-mono text-[10px]">···{row.taxIdLast4}</span> : <Tag tone="down">not on file</Tag>) },
              { key: "paid", header: "Paid YTD", align: "right", render: (row) => <Cash minor={row.paid} /> },
              { key: "flag", header: "", align: "right", render: (row) => (row.meetsThreshold ? <Tag tone="warn">report</Tag> : <Tag tone="neutral">under</Tag>) },
            ]}
            footer={
              <tr className="border-t border-border">
                <td className="px-2 py-1 text-left font-medium" colSpan={2}>At or above the threshold</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={nec.total} /></td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">{nec.flaggedCount}</td>
              </tr>
            }
          />
          <p className="border-t border-border px-2 py-1 font-mono text-[10px] text-muted-foreground">
            A working list for a preparer, not a filing. A vendor with no TIN on file is shown as such rather than with a made-up number.
          </p>
        </Panel>
      ) : null}

      {active === "payroll" ? (
        <Panel title="Payroll register" sub="Every run, and the single balanced entry each one posted" flush>
          <ServerTable
            rows={payrollRuns}
            getKey={(row) => row.id}
            dense
            empty="No payroll runs on these books."
            columns={[
              { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{row.date}</span> },
              { key: "memo", header: "Memo", render: (row) => <span className="truncate">{row.memo}</span> },
              { key: "heads", header: "Heads", align: "right", render: (row) => <span className="font-mono tabular-nums">{row.headcount}</span> },
              { key: "gross", header: "Gross", align: "right", render: (row) => <Cash minor={row.gross} /> },
              { key: "ee", header: "Employee tax", align: "right", render: (row) => <Cash minor={row.employeeTax} /> },
              { key: "er", header: "Employer tax", align: "right", render: (row) => <Cash minor={row.employerTax} /> },
              { key: "net", header: "Net pay", align: "right", render: (row) => <Cash minor={row.net} /> },
            ]}
            footer={
              payrollRuns.length ? (
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium" colSpan={3}>Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payrollRuns.reduce((sum, run) => sum + run.gross, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payrollRuns.reduce((sum, run) => sum + run.employeeTax, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payrollRuns.reduce((sum, run) => sum + run.employerTax, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={payrollRuns.reduce((sum, run) => sum + run.net, 0)} /></td>
                </tr>
              ) : null
            }
          />
          <p className="border-t border-border px-2 py-1 font-mono text-[10px] text-muted-foreground">
            Gross wages plus employer tax equals employee withholdings plus employer tax plus net pay — the entry balances by construction, not by a plug.
          </p>
        </Panel>
      ) : null}

      {active === "consolidated" ? (
        <>
          <Panel title="By company" sub={`${monthLabel(period)} · the same statements, read company by company`} flush>
            <ServerTable
              rows={companies}
              getKey={(row) => row.companyId}
              dense
              empty="No companies with postings."
              columns={[
                { key: "code", header: "Code", width: "56px", render: (row) => <span className="font-mono text-[10px] text-amber">{row.code}</span> },
                { key: "name", header: "Company", render: (row) => <Link href={`/books/c/${row.companyId}/reports?report=${active}`} className="truncate hover:text-amber">{row.name}</Link> },
                { key: "revenue", header: "Revenue", align: "right", render: (row) => <Cash minor={row.revenue} /> },
                { key: "cogs", header: "Cost", align: "right", render: (row) => <Cash minor={row.cogs} /> },
                { key: "expenses", header: "Expense", align: "right", render: (row) => <Cash minor={row.expenses} /> },
                { key: "net", header: "Net", align: "right", render: (row) => <Cash minor={row.netIncome} signed /> },
                { key: "assets", header: "Assets", align: "right", render: (row) => <Cash minor={row.assets} /> },
                { key: "liab", header: "Liabilities", align: "right", render: (row) => <Cash minor={row.liabilities} /> },
                { key: "equity", header: "Equity", align: "right", render: (row) => <Cash minor={row.equity} /> },
                { key: "check", header: "", align: "right", render: (row) => (row.balanced ? <Tag tone="up">ok</Tag> : <Tag tone="down">off</Tag>) },
              ]}
              footer={
                <tr className="border-t border-border">
                  <td className="px-2 py-1 text-left font-medium" colSpan={2}>Total</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={companies.reduce((sum, row) => sum + row.revenue, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={companies.reduce((sum, row) => sum + row.cogs, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={companies.reduce((sum, row) => sum + row.expenses, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={companies.reduce((sum, row) => sum + row.netIncome, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={companies.reduce((sum, row) => sum + row.assets, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={companies.reduce((sum, row) => sum + row.liabilities, 0)} /></td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={companies.reduce((sum, row) => sum + row.equity, 0)} /></td>
                  <td />
                </tr>
              }
            />
          </Panel>
          {elimination ? (
            <EliminationsPanel
              elimination={elimination}
              statement="balance_sheet"
              sumTotal={companies.reduce((sum, row) => sum + row.assets, 0)}
              consolidatedTotal={companies.reduce((sum, row) => sum + row.assets, 0) + elimination.totals.assets}
              label="Assets"
            />
          ) : null}
          <Panel title="What a consolidation means here" sub="Read this before quoting a consolidated figure">
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <p className="text-muted-foreground">
                The Total row above adds every company as each reports itself. The consolidated figure is lower, and the eliminations panel
                is the difference: an intercompany receivable is another company&apos;s payable, so leaving both in would count the group&apos;s
                assets twice.
              </p>
              <p className="text-muted-foreground">
                A company member never receives this view. The server refuses a consolidated request from a member rather than quietly
                narrowing it, because a consolidated number that means one company would be a lie.
              </p>
            </div>
          </Panel>
        </>
      ) : null}
    </BooksChrome>
  )
}

/** The first day of the calendar quarter a month falls in, so a tax return has a period. */
function quarterStart(period: string) {
  const [year, month] = period.split("-").map(Number)
  const startMonth = Math.floor((month - 1) / 3) * 3 + 1
  return `${year}-${String(startMonth).padStart(2, "0")}-01`
}

function priorSection(pnl: { comparison: { sections: { key: string; total: number }[] } | null }, key: string) {
  return pnl.comparison?.sections.find((section) => section.key === key)?.total ?? 0
}

function AgingTable({
  report,
  partyLabel,
}: {
  report: { rows: { partyId: string; partyName: string; current: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; total: number }[]; totals: { current: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; total: number } }
  partyLabel: string
}) {
  return (
    <ServerTable
      rows={report.rows}
      getKey={(row) => row.partyId}
      dense
      empty="Nothing outstanding."
      columns={[
        { key: "name", header: partyLabel, render: (row) => <span className="truncate">{row.partyName}</span> },
        { key: "current", header: "Current", align: "right", render: (row) => <Cash minor={row.current} /> },
        { key: "d30", header: "1–30", align: "right", render: (row) => <Cash minor={row.d1_30} /> },
        { key: "d60", header: "31–60", align: "right", render: (row) => <Cash minor={row.d31_60} /> },
        { key: "d90", header: "61–90", align: "right", render: (row) => <Cash minor={row.d61_90} /> },
        { key: "old", header: "90+", align: "right", render: (row) => <Cash minor={row.d90_plus} className="text-down" /> },
        { key: "total", header: "Total", align: "right", render: (row) => <Cash minor={row.total} /> },
      ]}
      footer={
        <tr className="border-t border-border">
          <td className="px-2 py-1 text-left font-medium">Total</td>
          <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={report.totals.current} /></td>
          <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={report.totals.d1_30} /></td>
          <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={report.totals.d31_60} /></td>
          <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={report.totals.d61_90} /></td>
          <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={report.totals.d90_plus} /></td>
          <td className="px-2 py-1 text-right font-mono tabular-nums"><Cash minor={report.totals.total} /></td>
        </tr>
      }
    />
  )
}

