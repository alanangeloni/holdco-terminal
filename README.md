# Holdco Terminal

A dense, terminal-style operating picture for a holding company. It keeps the jobs of a ledger, an analytics view, and a company notebook in one dark terminal: structure, statements, customers, vendors, cash, audience, people, agents, assets, work, and the corporate record.

The default look is now the **War Room**: a situation room over the same close, with a boot sequence on the way in, a portfolio theatre map, a threat board, a capital allocation cockpit, an operator console on the keyboard, and a unit-status board for the agents. The previous **Terminal** look and every other style on `/styles` are still there, and the original Command desk is one toggle away on the Command page.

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
sheet, the Ctrl K console, the search palette and the breadcrumb trail all read
from it, so a desk cannot appear in one place and be missing from another.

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
| **Ask the book** | `/bi` | Corporate | `company` | Placeholder page, "in progress" |

Both placeholders print no figures — a placeholder that invented numbers would be
worse than one that admits it is not built yet. A company member who types
`/books` is refused by the server page gate, not merely hidden from the nav.

## Command center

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

A company-scoped session loses the rollup desks (Owner's math, Customer's math, My week, Capital, Origination, Holdings, Treasury, Board pack) and the `#holdco-floor` style channels. It sees its own Command page, its own books, its own alerts, its own roster and board. The nav, the search palette, and the API all narrow together, and the page itself answers with an access wall rather than rendering the desk.

This is enforced on the server: every `/api/ops/*` and `/api/agent/*` route resolves a principal and narrows by `lib/ops/access.ts` before it touches a row. UI hiding is a convenience on top of that, never the control. `lib/ops/repo.test.ts` and `lib/ops/routes.test.ts` prove a company-scoped user or token cannot read another company's data or any holdco-level row.

The wall hides; it never deletes. Nothing is dropped from the book, the roster, or the feed — the holdco admin still sees all of it.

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
- Read alerts, the holdings rollup (full or ownership-weighted), and a printable board pack.
- Read owner's math, customer's math, and my week beside the desks that were already there.

Consolidation adds subsidiary books without eliminating intercompany loans. Those loans stay labeled uneliminated on the rollup. Owner's math also shows them taken out of combined cash and debt.

## Design notes

The **War Room** is the default look. The other styles on `/styles` still work: every new surface uses the same design tokens (`--amber`, `--up`, `--down`, `--border`, `--card`) rather than hard-coded colors, and the tactical garnish — corner brackets, scanline wash, the glow on critical items — is scoped to `[data-style="warroom"]` in `globals.css`, so every other look gets a plain hairline panel instead.

The terminal look is still available, and the other styles on `/styles` still work the same way they always did.

Charts follow one rule: **green for up, red for down, never blue** for anything directional. The palette's fourth slot is a warm clay rather than a blue so a third series still separates from the up/down pair. The sparkline keeps its original behaviour.

Numbers use tabular figures and are right-aligned in every table.

### War Room surfaces

| What | Where | Notes |
| --- | --- | --- |
| Boot sequence | over Command, after a sign-in | Skips on any key, is short after the first visit on a browser, and stops entirely under `prefers-reduced-motion`. No password, no typed credential: clearance is read from the session the switcher set. |
| War Room layout | `/` | Situation-room grid: feed ribbon, readouts, portfolio theatre, threat board, capital deployment, allocation cockpit, agent ops, then the full statement tables. Toggle to **Desk** for the original Command desk. |
| Allocation cockpit | `/capital` and the Command page | Every open ask side by side with the owner-earnings math, a conviction reading, a decision log, and Kill / Park / Double down. Those write to the existing ask record, so the Kills and parks table below it updates. |
| Operator console | `Ctrl K` or `/` | Keyboard-first: desks, companies, open tasks, agents, customers, documents, and the capital asks. Arrows move, Enter opens, Escape closes. |
| Unit-status board | `/operations/who` | Every person and agent as an operator with the mission in front of them. Reads the same roster and task rows the board does. |
| Sound | header toggle, `/styles` | Off by default. Short synthesised cues, no audio files. |
| Replay the boot | `/styles` | Forgets the "seen" flag so the full sequence runs once more. |

Allocation figures are derived in `lib/alloc.ts` from the ask, the company's closed month, and the holdco hurdle — the console divides one real figure by another and never invents a number. `lib/warroom.ts` does the same for the theatre map, threat board, and feed.

A company-scoped session keeps the wall on the new surfaces: the theatre map drops dry powder, the #1 priority and the ask book (they are holdco-level records), the allocation cockpit and capital deployment panel are not rendered, and the operator console indexes the book through `filterBook` so no walled company or ask can be surfaced.


## Data

Everything the browser saves uses the existing `holdco-terminal-v1` localStorage key and the same shape, so a saved book still loads. The command center keeps its own tables in Postgres and never rewrites the browser book; the one data change in this work is the demo holdco rename to **Northgate Holdings**.

`lib/preserved.test.ts` is the guard on that promise: it diffs every route and every seeded leaf value against `lib/preserved-baseline.json`, captured before this work, and fails if anything is missing.
