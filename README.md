# Holdco Terminal

A dense, terminal-style operating picture for a holding company. It keeps the jobs of a ledger, an analytics view, and a company notebook in one dark terminal: structure, statements, customers, vendors, cash, audience, people, agents, assets, work, and the corporate record.

The default look is now the **Executive** desk: a command view over the same close, with a session-init sequence on the way in, a portfolio grid, a risk and alerts board, a capital allocation desk, a command console on the keyboard, and a team-status board for the agents. The previous **Terminal** look and every other style on `/styles` are still there, and the original Command desk is one toggle away on the Command page.

Alongside the book sits a **command center** for the people and the agents: a roster with company-level access walls, a live "who is working on what" board, tasks, a collab space, an activity feed, and a small HTTP API so an outside agent can report in.

The book itself (statements, invoices, and the rest) lives in this browser. The command center is server-backed, because a wall that only hides rows in the browser is not a wall.

## Run

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:3847](http://127.0.0.1:3847).

```bash
npm test            # vitest, including the API and the wall tests
npm run lint        # eslint
npm run typecheck   # next typegen, then tsc --noEmit
npm run build       # production build
```

The first request seeds the demo book and the demo roster. There are **no passwords**: open `/switch` and pick a person or an agent to view the terminal as them.

## Environment

| Variable | Default | What it is |
| --- | --- | --- |
| `DATABASE_URL` | unset | A Postgres connection string. When set, the command center uses it. Nothing hosted is configured, and none is needed. |
| `HOLDCO_DB_DIR` | `.data/ops` | Where the embedded Postgres keeps its files when `DATABASE_URL` is unset. `:memory:` gives a throwaway database, which is what the tests use. |
| `HOLDCO_DEMO_AGENT_TOKEN` | unset | If set at first boot, seeds one demo token for the `Ledger Clerk` agent so the curl examples in `docs/AGENT_API.md` work without opening the UI. It is stored hashed, like any other token. |

With nothing set, the app boots an embedded Postgres (PGlite) under `.data/ops` — zero config, no server to install, and no connection to anything hosted. `.data/` is git-ignored.

### Schema and migrations

- `lib/db/schema.ts` is the Drizzle schema.
- `lib/db/client.ts` holds the idempotent DDL that runs on boot, so `npm run dev` and `npm test` need no separate migration step.
- `lib/ops/seed.ts` is the demo roster, tasks, channels, and activity. It runs once per database, guarded by a marker row, so a reviewer can reset the book without losing team records.

## Navigation

`lib/nav.ts` is the **single source of truth** for the desks. The rail, the mobile
sheet, the Ctrl K console, the launcher, the workspace sub-tab strip, the scope
switcher and the breadcrumb trail all read from it, so a desk cannot appear in one
place and be missing from another. `lib/nav-desks.ts` adds the shape the reader
moves through — the families a desk belongs to, the pinned list, which sections are
open, the recent list and the trail — and never adds a desk of its own.

### Getting anywhere in one click or two keys

| Surface | What it does |
| --- | --- |
| **Pinned** | The six or seven daily desks sit at the very top of the rail, before the sections. A pin/unpin star appears on hover on every row; the choice is saved in `localStorage`, and a pin the session may not open is dropped rather than rendered. Defaults: Executive desk, Holdings, Books, Statements, Ask BI, Agent brain, and (owner only) Front office. |
| **Accordion sections** | Every section header collapses and expands. On arrival only the section you are standing in is open, so the whole rail fits one screen; the choice is saved in `localStorage`. A collapsed section shows its desk count, and `COMMAND` carries a red badge when alerts exist. |
| **Quick filter** | The box at the top of the rail filters every desk in every section as you type. `/` focuses it from anywhere (unless you are typing or a dialog is open), `Escape` clears it. |
| **Sub-tab strip** | A slim strip in the workspace header lists every other desk in the same family, so Money → Books → Statements is one click. Both walls are applied: no non-owner sees a front-office tab, and no member sees a holdco-only one. |
| **Breadcrumbs & recent** | `HoldCo › Money › Books` sits under the strip, with the last four desks you visited as quick-jump pills (`sessionStorage`). |
| **Scope switcher** | The `HOLDCO-WIDE ▾` pill in the header lists the holdco row and every company in scope with its revenue and health dot, each with Overview, Books and Ask BI. A member's pill is locked to their own companies and shows no holdco row. |
| **Command launcher** | `Ctrl/Cmd K` opens on Pinned, Recent and Instant Actions (Lock-In `⇧L`, Ask BI `⌘⇧B`, Open Books `G B`, Executive Desk `G D`, Toggle Sound, Keyboard Shortcuts `?`), then fuzzy-searches every desk, company, person, agent and action, printing each row's shortcut pill. |

Desks are grouped by the job the operator is doing rather than by the table the
data happens to live in:

| Group | What it answers |
| --- | --- |
| **Command** | What changed, what needs me, what is due |
| **Portfolio** | The companies as a portfolio |
| **Money** | The books, the cash, the budget, the next dollar |
| **Operations** | The work, the assets behind it, the traffic |
| **People & Agents** | Who is on the book and what they are on |
| **Corporate** | The record that survives the month |
| **Look** | The skin, not the substance |

Nothing was retired to build this grouping: every entry is a page that already
existed, so every old URL still resolves and no redirect is needed. `REDIRECTS`
in the same file is where a future consolidation declares one.

The reader's own preferences — pinned desks, which sections are open, and the last
few desks visited — are owned by `lib/nav-prefs.ts` and documented in
[`docs/NAVIGATION.md`](docs/NAVIGATION.md), along with how the two walls are
applied to every surface.

**To add a desk:** add an entry to `NAV` and set its name in `PAGE_SCOPE` in
`lib/ops/access.ts` (`holdco`, `company` or `open`). Nothing else needs touching —
`lib/preserved.test.ts` fails if a nav entry points at a route that does not exist.

### Reserved slots

Two desks are reserved for work in flight. The nav entry, the route and the page
scope are already in place, so the page can be swapped in without touching the
nav again:

| Slot | Route | Group | Scope | Today |
| --- | --- | --- | --- | --- |
| **Books** | `/books` | Money | `holdco` | Placeholder page, "in progress" |
| **BI Analyst** | `/bi` | Corporate | `company` | Placeholder page, "in progress" |

Both placeholders print no figures — a placeholder that invented numbers would be
worse than one that admits it is not built yet. A company member who types
`/books` is refused by the server page gate, not merely hidden from the nav.

## Operations

| Route | What it is |
| --- | --- |
| `/operations/who` | The live board: everyone grouped by person or by company, with the current task, status, blockers, and a stale flag. |
| `/operations/tasks` | The task board and the list. Create, assign, set status/priority/due/company, comment. |
| `/operations/collab` | Channels for a company or the holdco. Posts, replies, `@mentions`, handoffs, and turning a post into a task. |
| `/operations/team` | The roster: add, edit, archive. Company memberships, access roles, and agent token issue/revoke. |
| `/operations/team/[id]` | One profile: current work, completed work, activity timeline, company access. |
| `/operations/activity` | The global feed, filtered by company, kind, and person. |
| `/switch` | The demo user switcher. |

The **Command** desk also carries the essentials: blocked items, stale agents, and today's completions.

### Access walls

Three roles:

- **Holdco owner / admin** — everything.
- **Company member** — only the companies on their membership list.
- **Agent** — the same rule, carried by its token.

A company-scoped session loses the rollup desks (Owner Earnings & Look-Through Returns, Customer Concentration & Retention, My week, Capital, M&A Pipeline & New Builds, New Venture Pipeline, Holdings, Treasury, Board pack) and the `#holdco-floor` style channels. It sees its own Command page, its own books, its own alerts, its own roster and board, and the report studio scoped to its own company. The nav, the search palette, and the API all narrow together, and the page itself answers with an access wall rather than rendering the desk.

This is enforced on the server: every `/api/ops/*` and `/api/agent/*` route resolves a principal and narrows by `lib/ops/access.ts` before it touches a row. UI hiding is a convenience on top of that, never the control. `lib/ops/repo.test.ts` and `lib/ops/routes.test.ts` prove a company-scoped user or token cannot read another company's data or any holdco-level row.

The wall hides; it never deletes. Nothing is dropped from the portfolio, the roster, or the feed — the holdco admin still sees all of it.

### Creating an agent token

1. Sign in as a holdco owner or admin (`/switch`).
2. Open **Roster** (`/operations/team`).
3. Press **Token** on an agent row, label it, press **Issue token**.
4. Copy it now. Only a hash is stored, and it will not be shown again.

Send it as `Authorization: Bearer hct_…`. Full endpoint list, curl examples, and the error table are in [`docs/AGENT_API.md`](docs/AGENT_API.md).

## What you can do in the book

- Create a holding company, add a subsidiary, or add a standalone company.
- Enter or edit a closed month: P&L, budget, balance sheet, cash flow, site, and social.
- Record customers, invoices, vendors, bills, bank accounts, assets, people, agents, work, and wiki pages.
- Move the as-of month. Statement figures, aging, runway, and scorecards follow it.
- Switch a chart between 1M (daily), quarter (weekly), and 3M, 6M, 12M, or all (monthly). Daily and weekly points are split from the closed month and add back to it.
- Read alerts, the holdings rollup (full or ownership-weighted), and a printable board pack at `/board-pack`.
- Generate a real institutional PDF — equity research, board packet, lender package, close binder, or tax package — at `/reports`, for the whole holdco or any single company.
- Read owner earnings, customer concentration and retention, and my week beside the desks that were already there.
- Work the books: a bank rule engine that books a line, splits across several accounts, recurring templates with a due-now run, estimates that convert to invoices, purchase orders that convert to bills, vendor credits, a products and services catalog, sales tax by jurisdiction, classes with a P&L by class, budgets with a variance chart, a payroll register that posts one balanced entry, a closing date that refuses a dated write, a receipt inbox, and an audit trail with a before and after on every change.

Consolidation adds subsidiary books without eliminating intercompany loans. Those loans stay labeled uneliminated on the rollup. Owner Earnings & Look-Through Returns also shows them taken out of combined cash and debt.

## Corporate structure

`/corporate/structure` is a multi-tier ownership record over the same companies the
book already carries. It answers a question the flat holdings tree cannot: with one
holdco owning two sub-holdcos that each own their own subsidiaries, what actually
reaches the top?

The record ships seeded — one apex, two sub-holdcos, six operating companies and one
SPV, with partial stakes at both the sub level (85%) and the operating level (80%,
70%, 35%) so minority interest is visible on the first screen. It never changes a
company's own figures: every number it reports is read from that company's statement
through the same function the company page uses.

The basis toggle switches between **100% consolidated** (each controlled entity at
100%, with minority interest stripped out separately) and the **owner's economic
share** (each entity weighted by effective ownership from the apex). The two agree by
construction: consolidated net income less minority interest equals the owner's
pro-rata share at every node and every depth, which is what `lib/hierarchy.test.ts`
pins. A 35% stake held through an 85%-owned sub reaches the apex at 29.75% and
contributes its share of net income but none of its revenue, because that is what the
equity method does.

The record lives on the server rather than in the browser book, because its whole
shape is confidential. A company member is answered with one node and no edges — no
parent name, no sibling, no other sub-holdco — and a write is a `403`. An admin reads
the whole tree; only the owner edits it. Cycles, orphans and a second apex are
refused before anything is written. See `docs/CORPORATE_STRUCTURE.md`.

## Design notes

The **Executive** look is the default. The other styles on `/styles` still work: every new surface uses the same design tokens (`--amber`, `--up`, `--down`, `--border`, `--card`) rather than hard-coded colors, and the garnish — corner brackets, scanline wash, the glow on critical items — is scoped to `[data-style="warroom"]` in `globals.css`, so every other look gets a plain hairline panel instead.

The terminal look is still available, and the other styles on `/styles` still work the same way they always did. The visual layer — the radar sweep, the clear flash, the Lock-In grid, the session wash — is scoped to `[data-style="warroom"]`, so the other looks get a plain hairline panel with the same readings in it.

Charts follow one rule: **green for up, red for down, never blue** for anything directional. The palette's fourth slot is a warm clay rather than a blue so a third series still separates from the up/down pair. The sparkline keeps its original behaviour.

Numbers use tabular figures and are right-aligned in every table.

### Executive desk surfaces

| What | Where | Notes |
| --- | --- | --- |
| Session init | over Command, after a sign-in | Seven lines read from the real session and the real close: link, user, access, scope, ledger tie, agent link, provisional portfolio health. Skips on any key or a click, is remembered for the tab, lands inside 1.2s cold and 0.8s warm, and stops entirely under `prefers-reduced-motion`. No password, no typed credential. |
| Telemetry bar | every desk | Portfolio health 1–5 with the exact factors behind it, UTC and ET clocks, live agent and people counts, the scope reading — Total HoldCo NAV in HoldCo scope, that company's own EQUITY in a company scope — plus cash and monthly net income, each with delta chips, the desk's own progression, and the Lock-In switch. |
| Portfolio map | `/` | One node per company in scope: health ring, revenue velocity, runway warning, staffing pips, alert count. Toggle between the **Portfolio Map** and the **Table view** for the same companies as a dense financial grid with live sparklines. A node opens its detail panel with drill-downs to the company, its books, and Ask BI. |
| Priority queue | `/` and Lock-In | Every real item that needs attention today, ordered by what it costs to leave alone, with its own primary action and its points. |
| Operations feed | `/` | A terminal log of alerts, agent work, blocked items, and close checks. `j`/`k` step, `Enter` opens or acknowledges. |
| Lock-In | `Shift L`, header, or the Command page | Full-bleed focus mode: the active item with its real context, a 25/50/90/stopwatch timer, the queue, quick capture on `N`, and the portfolio pulse along the bottom. `Escape` or `Shift L` leaves. |
| Keyboard sheet | `?` | Every hotkey, from `lib/hotkeys.ts`, which is the same table the shell listens on. |
| Executive desk layout | `/` | Command grid: feed ribbon, readouts, portfolio map, priority queue and feed, portfolio grid, risk and alerts, capital deployment, allocation desk, agent operations, then the full statement tables. Toggle to **Classic** for the original Command desk. |
| Allocation cockpit | `/capital` and the Command page | Every open request side by side with the owner-earnings math, an underwriting summary, a decision log, and Decline / Defer / Double down. Those write to the existing request record, so the Declined & Deferred Requests table below it updates. |
| Command launcher | `Ctrl K` | Keyboard-first: pinned, recent and instant actions before you type, then every desk, company, person, agent and action with its shortcut pill. Arrows move, Enter opens, `Cmd/Ctrl-Enter` opens in a new tab, Escape closes. |
| Operator console | `Ctrl J` | Keyboard-first: desks, companies, open tasks, agents, customers, documents, and the capital asks. Arrows move, Enter opens, Escape closes. |
| Rail filter | `/` | Focuses the rail's quick filter from any desk; `Escape` clears it. |
| Workload board | `/operations/who` | Every person and agent as an operator with the current item in front of them. Reads the same roster and task rows the board does. |
| Sound | header toggle, `/styles` | Off by default. Short synthesised cues, no audio files, silent and safe in a headless browser. |
| Replay the boot | `/styles` | Forgets the "seen" flag so the full sequence runs once more. |

Allocation figures are derived in `lib/alloc.ts` from the ask, the company's closed month, and the holdco hurdle — the console divides one real figure by another and never invents a number. `lib/warroom.ts` does the same for the portfolio grid, risk board, and feed.

### Portfolio health and the priority queue

`lib/hud.ts` computes **PORTFOLIO HEALTH 1–5** from seven factors, each one a count of real records: elevated alerts, companies with runway inside six months, KPIs off target, close checks still open, blocked work, stale check-ins, and past-due filings. Each factor takes points off 100 up to its own cap, so one noisy input cannot run the score to zero, and the level is capped by the elevated count — an unencumbered close is the only thing that reads STRONG, and five or more elevated alerts can never read better than WATCH. The bands are `5/5 · STRONG`, `4/5 · STEADY`, `3/5 · WATCH`, `2/5 · AT RISK` and `1/5 · CRITICAL`. Every factor prints its count, its demerit, and the desk that carries the record, so the number is never a mood.

`lib/missions.ts` builds the **daily priority queue** the same way: one item per real record, carrying the action that resolves it, the points it pays, and the weight that orders the queue. It is explicitly *desk telemetry*, kept apart from every financial figure — the book's numbers are never touched by the scoreboard. Clearing an item writes to the record it names first (a task to `done`, a close check to ticked, a routine advanced) and only then pays the points. The desk's own state — cleared items, streak, lifetime, points, focus minutes and the Analyst-to-Partner progression — lives under `holdco-operator-v1`, bucketed by actor, so two people on one browser do not share a streak and a reset never touches it.

### The work desk and the live docs

`/work` is one task database read four ways, and `/wiki` is a block editor whose
live blocks read that same database. Both are server-backed: the board, the
roster, the pages and the metrics all come from `/api/ops/workspace`, built from
the principal and never from a request body.

| What | Where | Notes |
| --- | --- | --- |
| Execution readout | `/work` | Velocity 0–100 in five capped bands, a momentum grade, the Lock-In streak, the weekly shipped-XP bar, and the live lane counts. A ship pulses the strip green once. |
| Company execution leaderboard | `/work`, owner only | Every operating company ranked on completion, on-time delivery, velocity and zero-blocker uptime. `null` for a member — the Master View is the owner's. |
| Board | `/work`, `1` | Pointer drag across five lanes and reorder inside one. Sparse ranks, so a drop rewrites one row; a WIP badge reads amber at the limit and red past it. `+ Quick add` in every lane. |
| Sprint backlog | `/work`, `2` | Grouped by lane, company, owner or priority. `J`/`K` walk, `Space` ships, `N` adds. |
| Spreadsheet | `/work`, `3` | Every cell is an editor; every column sorts; multi-select acts in bulk. |
| Roadmap | `/work`, `4` | Bars on a real date axis with a today hairline and red overdue bars, grouped by company or tag. |
| Inspector | any card | Right-side drawer: lane, priority, company, owner, date, effort, blocker, a subtask checklist with a live bar, notes, a linked page, and the card's activity. |
| Lock-In | `Shift L`, or the readout | On the work desk it is the session overlay: pick the top three priorities, run a 25/50/90 timer, ship cards and tick subtasks, then read the recap. Every other desk keeps the queue stage. |
| Live Block Docs | `/wiki` | `/` opens the block menu: headings, prose, callouts, checklists, lists, dividers, tables, code, and the three live blocks. Drag or Alt+arrow reorders a block. |
| `/kpi` | any page | A live strip: MRR, cash, runway and net margin from the closed month, plus the shipped and velocity readings. Bound to a company, it reads that company's statement. |
| `/board` | any page | A live mini Kanban, filterable to a company and a tag. |
| `/metric` | any page | One live figure inline, so a memo cannot go stale. |
| Templates | `/wiki` | SOP, Product Spec, Weekly Executive Review, Deal Memo, Meeting Notes. |

The points model is one number, and it is derived: `lib/ops/work-engine.ts` sets
what a ship pays by effort weight, and `lib/ops/execution.ts` turns the board into
the velocity reading, the streak and the leaderboard. Nothing is stored twice, so
the readout cannot drift from the work it describes.

`lib/ops/work-engine.test.ts`, `lib/ops/execution.test.ts` and `lib/ops/doc.test.ts`
cover the drop rules, the rank rewrite, the WIP readings, the points, the score,
the streak, the leaderboard, and the parse/serialize round trip.
`lib/ops/workspace.test.ts` proves the wall over the real routes: a member's
payload carries only their own company's cards and pages, never the leaderboard,
and a holdco-level page or task never reaches them. `lib/ops/zero-blue.test.ts`
holds the colour rule across every new surface — no blue or cyan utility, and no
literal outside the palette.

### The HUD wall

The HUD is settled on the server too. `/api/ops/hud` builds the whole payload — health, pulse, radar, priority queue, feed — from the principal, narrowing the book with `lib/narrow.ts` (the same `filterBook` the browser uses) and reading the board and roster through `lib/ops/repo`, which already narrows on the same principal. There is no company parameter: the scope is the session's.

A company-scoped session keeps the wall on every new surface: the radar holds only their own company and never the holdco-level flagship flag, the priority queue drops the holdco close checklist, the feed carries only their own records, and the pulse is their own companies' equity and cash rather than the rollup. `lib/ops/hud.test.ts` proves it over the real route, including a search of the whole payload for every hidden company's name and id.

The portfolio grid drops dry powder, the #1 priority and the ask book (they are holdco-level records), the allocation desk and capital deployment panel are not rendered, and the command console indexes the book through `filterBook` so no walled company or ask can be surfaced.

### Institutional report studio

`/reports` generates five real, multi-page PDFs from the live book, for the whole holding company or for any single company. The file is built in Node with a small TypeScript PDF writer (`lib/reports/writer.ts`) — no headless browser, no canvas, no native binding — so it runs identically in a route handler, in Vitest, and in a build step.

| Template | Pages | What it is |
| --- | --- | --- |
| Equity research & M&A dossier | 4 | Initiation with rating and key snapshot, financial performance, portfolio contribution or unit economics, and a valuation sensitivity matrix with risks |
| Board & investor packet | 3 | Executive summary and consolidated scorecard, cash and runway, KPI attainment, capital asks, and decisions needed |
| Lender & bank credit package | 3 | Credit summary and liquidity coverage, debt profile, cash-floor stress, statements, and A/R and A/P aging |
| Monthly close binder | 3 | Consolidated statements, eliminations summary, trial balance, and close status |
| CPA & year-end tax package | 3 | Annual P&L, year-end balance sheet, retained earnings and owner earnings, expense by account, and vendor summary |

**The document model is the page.** `lib/reports/facts.ts` settles every figure once from the same statements, aging, runway and alerts the desks read; `lib/reports/build.ts` turns the facts into a list of pages and blocks; and both `lib/reports/render.ts` (the PDF) and `components/reports/preview.tsx` (the studio preview) draw that one model. A test asserts the page count each template's card promises is the page count the builder returns, and another reads the colours back out of the generated bytes to prove the palette.

**The aesthetic is fixed on paper.** White stock, charcoal ink, a warm amber rule accent, emerald for a positive delta and crimson for a negative one, and no blue anywhere. Every colour in `lib/reports/palette.ts` is run through the same `isBlue` guard the BI charts use. Every page carries the scope, the as-of close, `CONFIDENTIAL · PREPARED FOR AUTHORIZED RECIPIENTS`, and `Page X of Y`.

**The valuation is the only derived number, and it says so.** The sensitivity grid multiplies the trailing-twelve-month owner earnings the statements produce by the multiple range the operator picks, and its downside and upside cases recompute that figure at the lowest and highest gross margin the trailing year actually printed. A reader can retrace every cell from the P&L on the same report.

**Nothing internal leaves the building.** `lib/reports/guard.ts` rewrites any rating vocabulary on the way onto paper — the seeded "Delaware franchise tax" filing becomes "Delaware state tax", because "franchise" is also a rating tier — and the engine never imports the rating module. A test searches the payload, the page model and the generated file bytes of all five templates at several scopes for `OVR`, `Scout`, `Franchise`, `Cut Risk` and `Front Office`.

**The wall is server-side.** `POST /api/reports/pdf` (and the `GET` preview) resolve the principal and narrow the book through `lib/reports/access.ts` before a figure is read. A company member asking for the holdco rollup or a sibling company gets the same unnamed `403` an unknown company gets, with no company name and no figure in the body. The studio only offers the scopes a session may pick, and the endpoint refuses anything wider independently — `lib/reports/api.test.ts` proves both over the real route.

`/board-pack` is the printable board pack that used to live at `/reports`. It is unchanged and stays holdco-only, so the printable pack and the generated PDF are two different files rather than one replacing the other. The studio is a company page: a member opens it for their own company. Both the Executive desk and Company Overview carry a quick **Export PDF** link into it.

## Data

Everything the browser saves uses the existing `holdco-terminal-v1` localStorage key and the same shape, so a saved book still loads. The command center keeps its own tables in Postgres and never rewrites the browser book; the one data change in this work is the demo holdco rename to **Northgate Holdings**.

`lib/preserved.test.ts` is the guard on that promise: it diffs every route and every seeded leaf value against `lib/preserved-baseline.json`, captured before this work, and fails if anything is missing.
