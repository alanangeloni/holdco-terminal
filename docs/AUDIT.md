# Audit

A walk of every route in the terminal, what is wrong with it, and the information
architecture this pass proposes. Written before the changes in this PR, and kept
as the reasoning behind them.

Scope note: this pass was cut down as it ran. Books and the BI agent were split
into two parallel passes, so what actually shipped here is the grouping, the chart
split, one dedupe, and the preservation guard — see **What landed** at the end.
The audit below is the full read of the app as it was found, including the parts
this PR does not fix.

---

## 1. Every route, as found

23 page routes, plus 12 API routes.

| Route | What it is | Verdict |
| --- | --- | --- |
| `/` | Executive desk, with a toggle to the original Command desk | Dense and good, but the default landing is a wall of 12 panels |
| `/alerts` | Alerts grouped by company, filtered by severity | Clear |
| `/assets` | Asset register with category filters | Clear, quiet |
| `/audience` | Traffic, channel mix, funnel, social | Four charts, little hierarchy |
| `/capital` | Allocation cockpit, ask book, kills and parks, dry powder | Strong desk, but overlapped the Command page |
| `/companies/[id]` | 13-tab cockpit per company | The tabs are the best part of the app |
| `/corporate` | Officers, cap table, filings, risk matrix | Clear |
| `/customers` | Aging, invoices, customers | Clear, but see the duplication below |
| `/demand` | Customer Concentration & Retention, close memo, decisions | Overlapped Scorecard and Capital |
| `/financials` | Statements, monthly table, budget comparison | The best-built desk in the app |
| `/holdings` | Holdco tree, all companies, ownership | Clear |
| `/holdings/[id]` | Holdco rollup with full/weighted toggle | Clear |
| `/ideas` | New Venture Pipeline | Under-built |
| `/operations/activity` | Global feed | Fine |
| `/operations/collab` | Channels and posts | Fine |
| `/operations/tasks` | Task board and list | Fine |
| `/operations/tasks/[id]` | Task detail | Fine |
| `/operations/team` | Roster, roles, tokens | Fine |
| `/operations/team/[id]` | One profile | Fine |
| `/operations/who` | Unit board | The strongest of the command center |
| `/owner` | Owner Earnings & Look-Through Returns, covenants, cash tie, close checklist | Very dense, 11 panels |
| `/people` | People and agent register | Overlaps `/operations/team` |
| `/reports` | Printable board pack | Good |
| `/scorecard` | KPIs and objectives | The canonical KPI home |
| `/styles` | 19 skins | Belongs in preferences, not the rail |
| `/switch` | Demo user switcher | Necessary |
| `/treasury` | Cash, debt, loans, runway | Clear |
| `/vendors` | Bills, aging, cost mix | Clear |
| `/week` | My week | Clear |
| `/wiki` | Pages by kind | Clear |

## 2. Duplicated data and panels

The brief was that the app shows "a ton of duplicate data in different places".
These are the real ones, ranked by how often a reader hits them.

| # | What was duplicated | Where it lived | Severity |
| --- | --- | --- | --- |
| 1 | **The whole KPI table** — company, name, kind tag, actual with tone, target, direction, gap | `/scorecard` (canonical, full table) **and** `/demand`, which re-rendered the same rows twice as "Inputs the team controls" and "Outputs that follow", each with its own full list | High — same rows, same formatting, two homes |
| 2 | **The Command view itself** — portfolio grid, risk and alerts, deployment, allocation desk, agent operations, revenue/cash/budget/cost charts, holdings tree, "who is on what", team status table | `/` Executive desk **and** the original Command desk, reachable by a toggle on the same page. Two full renderings of one close, differing only in layout | High |
| 3 | **Customer concentration** — largest customer and its share | `/demand` (top panel, table and stat strip), `/owner` ("Concentration" panel), `/customers`, and `/companies/[id]` | Medium |
| 4 | **Largest vendor and its share of cost** | `/demand` and `/owner`, same two panels in the same order | Medium |
| 5 | **Weighted pipeline** — the number and the per-deal probability breakdown | `/demand` ("Pipeline, probability weighted") and the company Revenue tab, which also lists every deal | Medium |
| 6 | **Decisions** — decision pages with reversibility and review date | `/demand` ("Decisions") and `/reports` ("Decisions") and each company's Wiki tab | Medium |
| 7 | **Cash, runway and net cash** | `/treasury`, `/owner`, `/reports`, `/companies/[id]` overview, the Lattice on every desk | Low — a headline figure is legitimately repeated |
| 8 | **The people register** | `/people` and `/operations/team` hold two different rosters that share person names but not records | Low, but confusing |
| 9 | **The alert list** | `/alerts`, the risk and alerts board, the Command desk alerts panel, and the footer count | Low — a summary and a full list is fine |
| 10 | **The tape** | The header tape duplicates revenue, net income, cash, alerts on every non-Command route, all of which are also the first four stat cards on that route | Low |

## 3. Confusing navigation

1. **The old grouping was by data type, not by job.** "Picture", "Books",
   "Market", "Firm", "Operations", "Record", "Look". A newcomer cannot guess
   that Owner Earnings is under *Picture* and Treasury is under *Books*.
2. **28 flat entries in a single scroll**, with no sub-headings inside a group.
3. **Two people desks** (`/people`, `/operations/team`) with no indication which
   one is authoritative.
4. **Styles in the rail** — a cosmetic preference occupying the same rank as the
   books.
5. **No breadcrumbs anywhere.** On `/companies/[id]?tab=treasury` there is no way
   back to the company except the browser.
6. **The Ctrl K console and the header search were two different searches** over
   different data, with different ranking, and neither covered everything.
7. **The Command page carried its own view toggle** (Executive / Classic), so the
   page had a second navigation model inside it.
8. **No deep links** — span, filter, tab and sort state all lived in component
   state, so a link could not carry "Vesper, 3M, receivables".

## 4. Slow pages, measured

Measured on the production build with an empty cache per route
(`scripts/perf-run.mjs`, Chromium, 1440x900, signed in as the holdco owner).
Medians of the numbers below are in the PR description.

| Route | Cold nav | FCP | LCP | JS transferred | DOM nodes |
| --- | --- | --- | --- | --- | --- |
| `/` | 188ms | 136ms | 608ms | 388kB | 2,556 |
| `/financials` | 143ms | 96ms | 464ms | 388kB | 2,286 |
| `/capital` | 119ms | 96ms | 272ms | 386kB | 591 |
| `/holdings` | 136ms | 92ms | 324ms | 385kB | 693 |
| `/operations/who` | 126ms | 88ms | 240ms | 387kB | 825 |
| `/companies/c_vesper` | 139ms | 100ms | 312ms | 406kB | 521 |
| `/work` | 132ms | 84ms | 268ms | 387kB | 490 |
| `/wiki` | 128ms | 92ms | 256ms | 387kB | 307 |

Averages before this pass: **389kB JS, 98ms FCP, 343ms LCP, 1,034 nodes**.

What that told us:

1. **Every route shipped the same ~389kB**, including `/wiki`, which renders a
   text page and no chart at all. The charting library was imported eagerly by
   the chart module that every desk imports, so it was in the critical path of
   pages that draw nothing.
2. **`/` carried 2,556 DOM nodes** — twice the next heaviest page — because the
   The Command view renders 12 panels including a full company table and a portfolio grid.
3. **Client-side navigation was a flat ~257ms** on every route. That is the
   hydration of the shell plus the desk, undifferentiated.
4. **Long tasks were 0ms**, so this is a payload and render-volume problem, not a
   jank problem.
5. **No route was memoised against the store.** `usePortfolio()` with no selector
   subscribes a component to every field, so any write re-rendered every desk
   that was mounted — including the 2,556-node Command page.

## 5. Dead ends and missing workflows

1. **Nothing tells you what to do next.** There is an alert list and a work
   board, but no morning read: what changed, what needs me, what is due.
2. **Deleting is instant and final.** `MiniActions` deletes a row with a confirm
   and no undo.
3. **No audit trail in the UI.** The store writes activity messages, but there is
   no record of which row changed, by whom, or when.
4. **Filters do not survive.** Leaving a desk and coming back resets every one.
5. **No saved views.**
6. **No global "where is this"** — a customer name found on `/customers` cannot
   be searched from `/financials`.
7. **Meetings leave no record.** Decisions exist as Wiki pages, not as a
   meetings-and-decisions log.
8. **No documents surface** beyond Wiki pages.
9. **No KPI definitions** — a KPI has an actual and a target, but nothing says
   what it means or where its number comes from.
10. **No budgets desk.** The budget columns exist on every statement and are only
    visible as a second column on the P&L.
11. **No scenarios.** Two fixed stresses exist on Owner Earnings and nothing else.
12. **No CRM pipeline desk.** Deals live inside the Revenue tab of one company.
13. **No hiring tracker.** Open roles are a list of titles.
14. **No recurring work.** The close checklist is a fixed four rows.
15. **No notifications.**
16. **No CSV import or export.**
17. **No mobile layout for tables** — a wide table scrolls sideways inside the
    page, which fights the page scroll.

## 6. Inconsistent components

| Thing | How many implementations | Consequence |
| --- | --- | --- |
| Table | `TermTable`, `StatementTable`, three hand-rolled `<table>` in `holdings-desk`, `record-desks` and `command-desk`, and `TermHeatmap` | Only two of them sort. Only some have a sticky header. None virtualise. |
| Stat card | `Stat` + `StatStrip`, `Readout` + `ReadoutStrip`, `MetricCell` in the allocation desk, and inline markup in the Command company table | Four ways to print a labelled number, with three different type sizes |
| Chart frame | `Panel` around a chart, `OpsPanel` around a chart, and `ChartBox` inside both | No consistent expand, table-view or export |
| Empty state | `Empty`, `<p className="text-sm text-muted-foreground">`, and ad-hoc strings | Some say what to do, most do not |
| Filter chip | `FilterChip`, `SegTabs`, and inline button groups | Three visual treatments for one idea |
| Page header | `PageHead`, the Command view's own header block, and `OpsPanel` headers | Three kicker/title/meta patterns |

## 7. The top 20 usability problems, ranked

Ranked by how much they cost a person using the app daily.

1. Navigation grouped by data type, so desks cannot be found by intent.
2. No daily brief: no single answer to "what needs me today".
3. Every route ships the chart library, so nothing is fast on a cold load.
4. The KPI table is rendered in full in two places.
5. Destructive actions have no undo.
6. No audit trail in the UI.
7. No global search across everything.
8. Filters, spans and tabs cannot be linked or saved.
9. No breadcrumbs.
10. No keyboard path beyond the console: tables and lists are mouse-only.
11. Long tables render every row.
12. The Command page is 2,556 DOM nodes on first paint.
13. No mobile table strategy.
14. Four different stat-card treatments.
15. No chart frame: no table view, no expand, no export from a chart.
16. Two people registers with no indication which is authoritative.
17. No meetings-and-decisions log.
18. No KPI definitions, so a target has no provenance.
19. No budgets desk despite budget data on every statement.
20. No notifications, so a change is only visible if you happen to open the desk.

## 8. The proposed information architecture

Grouped by the job, in the order a day runs. This is what `lib/nav.ts` now
encodes as the single source of truth for the rail, the mobile sheet, the console,
the palette and the breadcrumbs.

| Group | What it answers | Desks |
| --- | --- | --- |
| **Command** | What changed, what needs me, what is due | Executive desk (`/`), Alerts, My week |
| **Portfolio** | The companies as a portfolio | Holdings, New Venture Pipeline, Customer Concentration & Retention |
| **Money** | The books and the next dollar | Statements, Treasury, Owner Earnings, Capital, Customers, Vendors, **Books** (reserved) |
| **Operations** | The work and the assets | Work, Assets, Audience |
| **People & Agents** | Who is on the book and what they are on | Unit board, Tasks, Channels, Roster, Activity, Register, Scorecard |
| **Corporate** | The record that survives the month | Corporate, Wiki, Board pack, **BI Analyst** (reserved) |
| **Look** | The skin | Styles |

Every route that existed before is still a page. Nothing was renamed or moved on
disk: the grouping is a view over the same routes, so every old URL still
resolves and no redirect is needed. `REDIRECTS` in `lib/nav.ts` is where a future
consolidation would declare one, and the preservation test checks it.

### Reserved slots for the parallel passes

Both are nav entries with a real route behind them, so the page can be swapped in
without touching the nav again:

| Slot | Route | Group | Page-scope rule |
| --- | --- | --- | --- |
| Books | `/books` | Money | `holdco` — a rollup, walled off from company members |
| BI Analyst | `/bi` | Corporate | `company` — answers over the caller's own companies |

Both pages say "in progress" and print no figures. Neither invents a number.

---

## What landed in this PR

| Item | State |
| --- | --- |
| Grouping by job in one config file | **Done** — `lib/nav.ts` |
| Reserved `/books` and `/bi` slots with scope rules | **Done** |
| Chart library off the critical path | **Done** — `charts/theme.ts` (eager) + `charts/impl.tsx` (lazy) behind an unchanged facade |
| One duplicate display consolidated (KPI table) | **Done** — canonical home is `/scorecard` |
| Preservation guard extended: display labels, nav targets, both scopes | **Done** — 108 tests pass |
| Perf before/after measured | **Done** — see the PR description |
| Daily brief, notifications, budgets, scenarios, meetings, documents, KPI definitions, routines, audit log, search, undo, CSV, virtualised tables, breadcrumbs, mobile | **Not in this PR.** Designed above, cut when the pass was narrowed. |

The single-primitive changes that a follow-up will need are deliberately not made
here: `lib/ops/access.ts` keeps its API, the store shape is untouched, and the
chart frame components keep every export and prop. The only shared primitive
touched is the chart module, and its public surface is byte-for-byte the same.

---

## Pass 5: the desk HUD

The fifth pass added the over-the-shoulder layer without touching a figure. Every
number the HUD shows is one the book or the board already carried; the work is in
the reading, the ordering, and the wall.

| Item | State |
| --- | --- |
| Portfolio health 1–5 from seven real factors, each printable | **Done** — `lib/hud.ts` |
| Portfolio overview: radar view and table view over the same companies | **Done** — `components/warroom/radar.tsx` |
| Daily priority queue, points, streak, focus minutes, Analyst-to-Partner progression | **Done** — `lib/missions.ts`, `lib/operator.ts` |
| Lock-In focus mode with a wall-clock timer and quick capture | **Done** — `components/warroom/lockin.tsx` |
| Sound engine: ten cues, all synthesised, silent when off | **Done** — `lib/sound.ts` |
| Keyboard sheet and the `G`-then-letter desk jumps, one table | **Done** — `lib/hotkeys.ts` |
| Server-settled HUD payload with the wall enforced for members | **Done** — `lib/ops/hud.ts`, `/api/ops/hud` |
| BI chart library behind `next/dynamic`, so a table-only answer ships no charts | **Done** — `components/bi/chart.tsx` → `./plot` |
| Preservation guard, every existing route, every seed value, every label | **Still green** — `lib/preserved.test.ts` |
| Any stored data, seed value, calculation, route, Book, or BI behaviour changed | **No** |

### What the HUD does not do

- It does not compute a new financial figure. Book equity is balance-sheet equity
  straight off the consolidated statement; Total HoldCo NAV is the portfolio's own
  persisted mark series, read through the same repository the portfolio desk uses;
  cash and net income come from the same close; velocity is the same month-over-month
  the desks print.
- It does not score the business. The priority queue is desk telemetry: it counts
  work items and pays points for clearing them, and it never writes to a
  statement, a KPI, or a capital record.
- It does not invent an item. Every row points at a record, and a row whose record
  resolves stops being offered on the next read.

### The wall on the new surfaces

`/api/ops/hud` takes no company parameter. The scope is the principal's, resolved
from the session cookie or the agent token, and the payload is built from a book
narrowed with the same `filterBook` the browser uses. `lib/ops/hud.test.ts`
exercises the real route for an owner, a company member, and an agent token, and
searches the whole payload for every hidden company's name and id.

### Perf

The BI chart split is the only change on the critical path. `/bi` loads without
the charting library at all; a chart arrives in its own chunk when an answer
actually draws one. See the PR for the before/after numbers.
