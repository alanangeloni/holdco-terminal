# Books

Double-entry books for every company in the portfolio, with a consolidated rollup for the owner. It lives beside the rest of the terminal and shares its access wall, its table, its palette, and its chart rules — but it keeps its own folders, its own tables, and its own migration.

## Where it lives

| Path | What it is |
| --- | --- |
| `lib/books/types.ts` | Domain types, account types, the normal balance of each, and the cash-flow category of each subtype. |
| `lib/books/money.ts` | Integer money: minor units, rates scaled by 1e8, quantities in thousandths, and the date and period arithmetic. |
| `lib/books/access.ts` | The wall. Built on `lib/ops/access.ts`; adds the Books role on top of the company scope. |
| `lib/books/migrate.ts` | The `bk_*` DDL, idempotent, run on first touch. |
| `lib/books/ledger.ts` | Posting, voiding, reversing, period close, numbering, and the audit trail. |
| `lib/books/query.ts` | **The typed read API.** Every report figure comes from here. |
| `lib/books/sales.ts` | Customers, items, estimates, invoices, payments, credit memos, statements. |
| `lib/books/expenses.ts` | Vendors, bills, bill payments, expenses with a local receipt, purchase orders, the 1099 list. |
| `lib/books/banking.ts` | CSV and OFX import, rules, the match queue, reconciliation, transfers. |
| `lib/books/operations.ts` | Recurring templates, budgets, fixed assets, depreciation, projects, time, FIFO inventory. |
| `lib/books/repo.ts` | Companies, the chart, roles, dimensions, tax rates, stored exchange rates, audit reads. |
| `lib/books/seed.ts` | The demo ledger, reconciled to the statements the rest of the terminal already shows. |
| `lib/db/books-schema.ts` | The Drizzle schema for the `bk_*` tables. |
| `app/books/**` | The screens. |
| `app/api/books/**` | CSV export and the local receipt reader. |

Two shared files are touched, and only two: one nav entry in `lib/nav.ts` and one page-scope entry in `lib/ops/access.ts`.

## Money and the demo

Amounts are **minor units** everywhere — an integer number of cents. Rates are integers scaled by `RATE_SCALE` (1e8) and tax rates are integer basis points, so a figure never round-trips through a float.

The seeded statements in `lib/seed.ts` are in **whole dollars**; every other desk formats them with no decimal places. `lib/books/seed.ts` scales them by 100 on the way in, once, and `seed.test.ts` asserts that revenue lands on `statement.revenue * 100` exactly. Without that, the ledger would balance beautifully and read a hundred times smaller than the desk beside it.

## Reading the ledger from elsewhere

`lib/books/query.ts` is the API a BI desk or an agent should call. Nothing else should read `bk_journal_lines` directly. Each function takes a `Principal` and narrows on the wall before it reads a row.

```ts
import { profitAndLoss, balanceSheet, cashFlowStatement, arAging } from "@/lib/books/query"

// One company.
const pnl = await profitAndLoss(principal, {
  companyId: "c_northglass",
  from: "2026-09-01",
  to: "2026-09-30",
  compare: "prior_period",
})

// Every company the principal may read, as one rollup.
const consolidated = await profitAndLoss(principal, {
  consolidated: true,
  from: "2026-09-01",
  to: "2026-09-30",
  compare: "none",
})
```

The functions return integers in minor units. Divide by 100 to show them, or pass them straight into `<Cash minor={...} />` from `components/books/kit.tsx`.

| Function | Returns |
| --- | --- |
| `trialBalance(principal, { companyId?, consolidated?, asOf, from? })` | Every account with activity, its debit and credit totals, its signed balance, and whether the set nets to zero. |
| `profitAndLoss(principal, { companyId?, consolidated?, from, to, compare? })` | Sections for revenue, cost of revenue, operating expense and other income, with gross profit, operating income, net income, and an optional comparison statement. |
| `pnlSeries(principal, { companyId?, consolidated?, from, to })` | One row per month, for a chart. |
| `balanceSheet(principal, { companyId?, consolidated?, asOf, compareAsOf? })` | Assets, liabilities, equity, profit not yet closed to retained earnings, and `balanced`. |
| `cashFlowStatement(principal, { companyId?, consolidated?, from, to })` | Operating, investing and financing sections, with `ties` — true when the three add to the change in the cash accounts. |
| `glDetail(principal, { companyId?, consolidated?, accountId?, from, to })` | Every line with a running balance, plus the opening and closing. |
| `arAging(principal, { companyId?, consolidated?, asOf })` | Open receivables bucketed by days past due, per customer. |
| `apAging(principal, { companyId?, consolidated?, asOf })` | The same for payables. |
| `salesByCustomer` / `salesByItem` / `expensesByVendor` / `expensesByCategory` | Ranked breakdowns for a period. |
| `budgetVsActual(principal, { companyId?, from, to })` | Budget beside actual per account, with the variance. |
| `companySummaries(principal, { from, to, asOf? })` | One row per company: revenue, cost, expense, net, assets, liabilities, equity, cash, A/R, A/P. |
| `consolidatedReport(principal, { from, to, asOf? })` | The rollup, including the intercompany eliminations as a labeled line. |
| `booksOverview(principal, { companyId?, consolidated?, period })` | The figures the Books home shows. |

### Rules the API keeps

- **A consolidated request from a member is refused**, not narrowed. A consolidated number that silently means one company is a lie. `assertConsolidated` throws.
- **Only posted journals count.** A draft and a voided entry are both invisible to a balance.
- **A closed period refuses writes**, but reads are unaffected.
- **A void never deletes.** The row and its lines stay for the trail; its effect is excluded because the query reads posted rows only.

## Roles

| Role | Can read | Can keep the books | Can post a journal | Can close a period, void, or grant a role |
| --- | --- | --- | --- | --- |
| viewer | yes | | | |
| bookkeeper | yes | yes | | |
| accountant | yes | yes | yes | |
| approver | yes | yes | yes | yes |

A holdco owner or admin is an approver everywhere. A company member with no explicit grant is a bookkeeper on their own companies — enough to keep the books, not enough to close them.

Every page gate, every form action, and every query resolves the principal and checks the wall on the server. Hiding a button is a convenience; the refusal is in `lib/books/access.ts`.

## The demo

`lib/books/seed.ts` opens one set of books per demo company, on the ids the rest of the terminal already uses, so the existing memberships apply with no second roster. Then, per company:

1. Open the balance sheet two months back.
2. Post the month before the close in full, so every comparison column has a real figure.
3. Post the closing month the same way.
4. Bill exactly the statement's revenue as invoices and its cost as bills.
5. Collect and pay exactly what lands A/R and A/P on the statement's own figures.
6. Post one labeled true-up whose equity line absorbs the residual.

Equity is the residual on purpose: the month's profit sits in the P&L accounts until a year-end close, so the balance-sheet deltas alone never sum to zero. `seed.test.ts` asserts the outcome rather than the argument — for all six companies, assets, liabilities, equity, cash, A/R and A/P equal the seeded statement to the cent, every trial balance nets to zero, the cash flow ties, and both aging reports land on the balance sheet.

**No existing seed data, stored data, or calculation is changed.** The seed reads the browser book to know what the statements say; it never writes to it.

## Export

- **CSV** — `GET /api/books/export?companyId=…&report=pnl|balance|cash|trial|gl|ar|ap|sales|spend|budget|companies&period=YYYY-MM`. It calls the identical `query.ts` functions the screen does, so the file and the page can never disagree. The wall is checked first.
- **PDF** — the browser's own print dialog plus the print stylesheet on the invoice and the report pages. There is no second renderer and no hosted document service.

## What is stubbed

Live bank feeds, payment processing, payroll, tax filing, and emailing invoices. Each one says so on the Setup screen and carries no figures at all.

## Tests

`lib/books/*.test.ts`. The suite proves, among other things:

- every posting balances, and an unbalanced one writes nothing;
- the balance sheet balances, and the trial balance nets to zero;
- a closed period rejects a new posting, a void, and a reopened period accepts both again;
- a void keeps the entry and removes its effect, and a reversal nets to zero;
- A/R and A/P aging bucket by days past due, and the seeded aging ties to the balance sheet;
- the reconciliation identity ties, and a wrong statement closing is reported rather than absorbed;
- depreciation reaches salvage exactly, and a month is never charged twice;
- FIFO takes the oldest layer and reports a shortfall rather than inventing stock;
- a member sees only their own company's books, is refused another company's, and is refused a consolidated view;
- the seeded ledger reconciles to the statements the terminal already shows.

Run them with `npm test`.
