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
| `lib/books/banking.ts` | CSV and OFX import, the rule engine, splits, the match queue, reconciliation, transfers. |
| `lib/books/operations.ts` | Recurring templates, budgets, fixed assets, depreciation, projects, time, FIFO inventory. |
| `lib/books/payroll.ts` | The payroll register: one balanced entry per run, with the pricing as a pure function. |
| `lib/books/receipts.ts` | The receipt inbox, its matching, and the audit trail read. |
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
| `budgetVarianceSeries(principal, { companyId?, from, to })` | One row per month: planned net income, actual net income, and the variance, for the chart. |
| `pnlByClass(principal, { companyId?, from, to })` | Profit and loss by the class tagged on each line, plus the untagged remainder as its own row. |
| `salesTaxReport(principal, { companyId?, from, to })` | Tax collected by jurisdiction, less tax paid, and the ledger's own sales-tax liability balance. |
| `vendor1099Summary(principal, { companyId?, year, threshold? })` | Each 1099-eligible vendor's qualifying payments, flagged at or above $600, with its TIN status. |
| `companySummaries(principal, { from, to, asOf? })` | One row per company: revenue, cost, expense, net, assets, liabilities, equity, cash, A/R, A/P. |
| `consolidatedReport(principal, { from, to, asOf? })` | The rollup, including the intercompany eliminations as a labeled line. |
| `booksOverview(principal, { companyId?, consolidated?, period })` | The figures the Books home shows. |

### Rules the API keeps

- **A consolidated request from a member is refused**, not narrowed. A consolidated number that silently means one company is a lie. `assertConsolidated` throws.
- **Only posted journals count.** A draft and a voided entry are both invisible to a balance.
- **A closed period refuses writes**, but reads are unaffected.
- **A void never deletes.** The row and its lines stay for the trail; its effect is excluded because the query reads posted rows only.

## Roles

| Role | Can read | Can keep the books (post documents and journals) | Can close a period or void | Can grant a role |
| --- | --- | --- | --- | --- |
| viewer | yes | | | |
| bookkeeper | yes | yes | | |
| accountant | yes | yes | yes | |
| approver | yes | yes | yes | yes |

A holdco owner or admin is an approver everywhere. **A company member with no explicit grant is a viewer**: they read their own companies' books and change nothing. Posting needs a bookkeeper grant and closing needs an accountant grant, both given deliberately by an owner or admin. Reading is the safe default because it is the one a member can do no harm with.

Every page gate, every form action, and every query resolves the principal and checks the wall on the server. The desks also read the same table through `roleCan` so a read-only session is not offered a form at all — but that is the convenience; the refusal is in `lib/books/access.ts`, and `accounting-defaults.test.ts` pins the two together so they cannot drift.

## Consolidation and elimination

A consolidated report is **not** the sum of the company rows. One company's intercompany receivable is another's payable, so leaving both in counts the group's assets twice. The same is true of an intercompany charge: one company's revenue is another's cost, and counting both inflates group revenue without a penny arriving from outside.

So the consolidated P&L and balance sheet carry three columns — **Companies**, **Eliminations**, **Consolidated** — where the third is the first plus the second:

- Balance-sheet eliminations are driven by the account subtype. A balance on an `intercompany_receivable` or `intercompany_payable` account *is* an intercompany balance whatever journal put it there, so the paired amount comes out of both sides at once. Any unpaired remainder is reported on the face rather than dropped, because removing one side alone would leave the consolidated sheet out of balance.
- Income eliminations need the subtype **and** the journal's `is_intercompany` flag with a counterparty inside the set, so a charge to a company outside the group stays in as the real sale it is.

`buildEliminations` returns the amounts per account as well as per line, which is what lets a statement show the elimination **against the row it belongs to** rather than as a separate list.

## Closing a year

`closeFiscalYear` posts the real closing entry: it zeroes every revenue and expense account for the fiscal year and moves the difference to retained earnings. It is idempotent per year, and it is allowed into the already-closed final period because a year end normally closes after its last month.

Two details make it behave the way an accountant expects:

- **The income statement excludes `source: "closing"`.** A closed year still reports that year's revenue and cost rather than collapsing to zero, while every balance and the trial balance include the entry and therefore tie.
- **It is a reclassification inside equity.** Assets, liabilities and *total* equity are identical before and after; what changes is which part of equity holds the profit.

The demo leaves its year open on purpose: closing September's fiscal year in September would be wrong accounting, and a closing entry dated 31 December would sit in the future of the demo's as-of date. Profit therefore stays in the P&L, and the equity the ledger did not earn sits on retained earnings with that label on it.

## The demo

`lib/books/seed.ts` opens one set of books per demo company, on the ids the rest of the terminal already uses, so the existing memberships apply with no second roster. Then, per company:

1. Open the balance sheet two months back.
2. Post the month before the close in full, so every comparison column has a real figure.
3. Post the closing month the same way.
4. Bill exactly the statement's revenue as invoices and its cost as bills.
5. Collect and pay exactly what lands A/R and A/P on the statement's own figures.
6. Split the intercompany loans and one management fee out of the lines they sit in, as a same-type reclassification that moves no total.
7. Post one labeled true-up whose retained-earnings line absorbs the residual.

**Why retained earnings carries the residual.** The seeded statement's `equity` is itself a plug — `plugEquity` in `lib/metrics.ts` computes it as assets less liabilities — and it represents everything earned before this demo's window opened. The ledger starts two months back and never saw those years' profit, so it has nothing to close into retained earnings. The line is labeled *opening retained earnings from before this window*, and it is exactly the part of equity this ledger did not earn. Profit the ledger *did* earn stays in the P&L, which is correct for a September close, and `closeFiscalYear` is there when a real year end comes.

The intercompany split is exact by construction: each source line shrinks by the same amount its target grows, so no statement total moves and the reconciliation survives while the consolidated view has something real to eliminate. `seed.test.ts` asserts the outcome rather than the argument — for all six companies, assets, liabilities, equity, cash, A/R and A/P equal the seeded statement to the cent, every trial balance nets to zero, the cash flow ties, and both aging reports land on the balance sheet.

**No existing seed data, stored data, or calculation is changed.** The seed reads the browser book to know what the statements say; it never writes to it.

## The parity pass

The suite covers every core small-business bookkeeping feature. What follows is the
shape of each one and the invariant it keeps.

### Bank rules, splits, and transfers

A rule is a set of conditions — description or payee contains, amount in a range —
and a set of actions: the account to post to, a vendor, a customer, a class, a memo.
**Apply Rules** books every waiting line a rule matches, through the same
`categorizeTransaction` a person pressing Categorize calls, so the queue and the
ledger move together. A rule with no account tags the line for review instead,
because there is nothing to post it against.

A **split** puts one statement line across several accounts. The parts must add to
the statement amount to the cent — a split that does not balance is refused, not
rounded into place — and the bank account moves exactly once, by the statement
amount. A **transfer** is one debit and one credit between two of the company's own
accounts, so it touches no income and no expense.

### Recurring templates

An invoice, bill, or journal template with a frequency, a next date, and an
active/paused state. **Run Due Now** creates the real document through the same
`createInvoice` / `createBill` / `postJournal` the manual forms use, then advances
the next date. The template is advanced only after the document is created, so a
failure leaves it where it was and a retry produces one document, not two.

### Estimates, credit memos, partial payments

An estimate carries `draft → sent → accepted → converted`, and **Convert** turns it
into an invoice with every line and its tax rate intact. A credit memo posts the
mirror of a sale: revenue debited, receivable credited, and whatever is not applied
stays on the customer's account. A payment applies to one or more invoices, in whole
or in part, and the invoice's status is recomputed from what is actually settled.

### Purchase orders, vendor credits, 1099-NEC

A purchase order is a promise and posts nothing; **Convert** turns it into a bill
with every line and tax rate carried across, and marks the order `converted` so it
cannot be converted twice. A **vendor credit** is a bill's mirror: accounts payable
debited, the expense credited, and whatever is not applied stays on the vendor's
account.

Every vendor can be flagged 1099-eligible with the last four of its TIN. The
**1099-NEC summary** aggregates each eligible vendor's bills and expenses for the
year and flags the ones at or above $600. A vendor with no TIN on file is shown as
such rather than with a fabricated number, and nothing is filed with anyone.

### Products and services catalog

A catalog item carries a name, an SKU, a type (`Service`, `Inventory`,
`Non-inventory`), a default rate, and its own income and COGS accounts. Selecting
one on an invoice line prices it and posts the revenue to that item's account rather
than the default, which is what makes a mixed catalog report correctly.

### Sales tax

A tax rate is a jurisdiction with a basis-point rate and a liability account. Tax is
computed per line and rounded once at the line, so the tax total is the sum of the
tax printed beside each line. It posts to the `sales_tax` account, and the
**sales tax liability** report reads collected tax off the invoice lines by rate,
subtracts tax paid on bills, and shows the ledger's own liability balance beside it.

### Classes and budgets

A class is a dimension tagged on a journal line. The tag is carried from the
document line onto the journal, grouped by account **and** class so two departments
never fold into one posting. **P&L by class** reports each class's revenue, cost and
profit, and the untagged remainder as its own row — so the rows add to the company
total, and a class figure answers what that department did rather than the company
apportioned.

**Budget versus actual** puts the plan beside the result per account and, in
`budgetVarianceSeries`, month by month for the chart. Variance reads green when
favourable and red when not, on the same rule the rest of the terminal uses.

### Payroll register

A payroll run is one balanced journal, not a set of loose numbers. It debits gross
wages and the employer's share of payroll tax to expense, credits the employee
withholdings and the employer tax to payroll liabilities, and credits net pay to the
cash account it is funded from:

```
gross wages + employer tax  =  employee withholdings + employer tax + net pay
```

Every figure is an integer of minor units and every rate is basis points, so the
entry balances to the cent. `pricePayroll` is a pure function, so a screen can show
the run before it is committed and a test can assert the arithmetic directly.

### The closing date and the receipt inbox

A **closing date** is a coarser lock than a period close: it refuses every write
dated on or before one day — a journal, an invoice, a bill, a payment, a split, a
transfer, a payroll run, a void. It is checked on the *date of the entry*, not the
day it is typed, so a back-dated document is refused exactly like a back-dated
journal. Setting it needs the accountant role; **unlocking it is a HoldCo owner's
call**, and the reason is written to the trail. The date is never deleted, so the
trail still says what was locked and who opened it again.

A **receipt** is metadata plus, optionally, the file on this machine. It starts in
the inbox `unmatched` and is matched to a bill or an expense when the operator has
the document it belongs to. Nothing here posts a journal: the cost is already on the
books, and the receipt is the evidence behind it.

The **audit trail** records every accounting mutation through `recordAudit`, with
the actor, the action, the entity, and the value before and after. The before/after
is a compact summary of the fields that moved rather than a full row dump, so a
reviewer can see what changed without the trail growing a copy of the ledger.

## Export

- **CSV** — `GET /api/books/export?companyId=…&report=pnl|balance|cash|trial|gl|ar|ap|sales|spend|budget|class|salestax|1099|payroll|budgetvariance|companies&period=YYYY-MM`. It calls the identical `query.ts` functions the screen does, so the file and the page can never disagree. The wall is checked first.
- **PDF** — the browser's own print dialog plus the print stylesheet on the invoice and the report pages. There is no second renderer and no hosted document service.

## What is stubbed

Live bank feeds, payment processing, payroll *filings*, tax filing, and emailing
invoices. Each one says so on the Setup screen and carries no figures at all. The
payroll *register* is built: it runs and posts a balanced entry. Filing the returns
is not, because that needs tax tables that change every year and a filing
relationship.

## Follow-up: registering with the BI analyst

The BI desk exposes `registerMetric` in `lib/bi/metrics.ts` and `registerTool` in `lib/bi/tools.ts` precisely so a module like Books can plug in without editing anything under `lib/bi`. It is **not** done here, and the reason is a contract mismatch rather than effort:

- Both registries are **synchronous end to end**: a metric's `read` returns `number | null`, a tool's `run` returns `ToolResult`, and `runTool` invokes it without awaiting. Every Books read is `async`, because it queries the ledger.
- Ten of the BI wall tests (`lib/bi/walls.test.ts`, `lib/bi/registry.test.ts`) assert a refusal by expecting `runTool` to **throw synchronously** inside `expectRefused(() => runTool(...))`. Making tools async would turn each of those into an unhandled rejection unless every one of the ~40 call sites were updated to await.

That is a change to another pass's merged contract, not the "small and wall-safe" addition the brief asked for, so it is left as a follow-up. When it is done, the shape is straightforward: an async `runTool`, the wall assertions switched to `rejects`, and then two Books registrations — `books_trialBalance` / `books_profitAndLoss` as tools, and a `ledgerNetIncome` metric reading `profitAndLoss`. Both would take the `BiContext` principal straight into `lib/books/query.ts`, so the wall that already refuses a member a consolidated view would apply to the analyst for free — which is the property worth preserving when it is wired.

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
- the seeded ledger reconciles to the statements the terminal already shows;
- a bank rule books a real journal when Apply Rules runs, and a split whose parts do not add to the statement is refused;
- an estimate converts to an invoice with every line, and a partial payment leaves the rest open;
- a purchase order converts to a bill once, and a vendor credit takes the cost back out;
- 1099 payments aggregate and flag at the threshold;
- sales tax posts to the liability account and the report ties to its balance;
- the P&L by class rows plus the untagged remainder equal the company total;
- the payroll entry balances by construction, and a second identical run is refused;
- the closing date refuses a journal, an invoice, a bill and a void inside it, and only an owner can unlock it;
- the audit trail carries a before and after on a change;
- a viewer is refused a **403** on every new write endpoint, and a company outside the wall is refused before a row is read.

Run them with `npm test`.
