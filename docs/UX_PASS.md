# UX pass

A walk of every route, as the holdco owner and as a company member, with what was
wrong on each screen, what changed, and whether the records on it can now be
added, edited and archived. Written as the pass landed, so each row is a claim the
branch supports.

Two rules run through every row:

- **One edit pattern.** A record is created and edited in a side sheet with inline
  validation, applied optimistically, recorded in the audit log, and archived
  rather than deleted, with an undo toast. Inline cell edit is only used for a
  single simple field.
- **Nothing computed is typed.** A derived figure is printed read-only and marked
  as computed, with a link to the desk that owns its inputs.

The wall is enforced in `lib/ops/edit.ts` and in the route at `/api/ops/edit`, and
the browser only applies a write the route approved. `lib/ops/edit.test.ts` and
`lib/ops/edit-route.test.ts` pin it.

## How to read the table

| Column | Meaning |
| --- | --- |
| Screen | The route |
| Wrong | What the walk found. `—` means the screen was already sound. |
| Changed | What this pass did |
| Add / edit | `yes` when every user-owned record on the screen can be created and edited; `read` when the screen is a reading with nothing to own; `n/a` when the data belongs to another desk |

## Command

| Screen | Wrong | Changed | Add / edit |
| --- | --- | --- | --- |
| `/` War room | Charts carried no reading, no period control and no exports; the four panels sat inside headers that already said what they were. | Every chart in the room is now framed: current value, delta chip, period selector, table, PNG and CSV. Cost mix and revenue-by-company gained exports. The sparkline is untouched. | read |
| `/brief` | Hierarchy was flat: six stat cards above six equal panels. | Untouched; it already had one job per section and an empty state in each. | read |
| `/alerts` | Already clear, grouped by company and filtered by severity. | Untouched. | read |
| `/notifications` | Already had read state and a group per kind. | Untouched. | read |
| `/week` | Already one list with a due date. | Untouched. | read |

## Portfolio

| Screen | Wrong | Changed | Add / edit |
| --- | --- | --- | --- |
| `/holdings` | "All companies" was one of the hand-rolled tables: no sorting, no export, and six columns on a phone. | Now on the shared table, so it sorts, exports, and folds its detail columns under the company name on a narrow screen. | yes — company profile, add and edit |
| `/holdings/[id]` | Two unbounded line charts, no reading, no exports. | Consolidated chart is framed with its value and delta; net income by company is now small multiples on one shared scale, which is comparable where the old per-company panels were not. | read |
| `/ideas` | Already had create and edit, through a dialog rather than the one pattern. | Left as it is: it is a single-column shelf, not a table, and the dialog already validates the kill reason. | yes |
| `/demand` | Duplicated the KPI table in full; the audit folded it into a reference. | Untouched in this pass. | read |

## Money

| Screen | Wrong | Changed | Add / edit |
| --- | --- | --- | --- |
| `/financials` | Charts had no reading, no period control, no table and no export; the per-company grid of twelve panels was a wall. | Revenue-and-margin, cost mix and revenue-versus-costs are framed with value, delta, period, table and exports. The P&L waterfall has an axis that reads as steps rather than as numbers. The per-company grid became small multiples on one shared scale. | yes — statement months, deals, product lines |
| `/treasury` | Two bar charts with no value or export; accounts had no edit. | Cash-by-company and runway are framed and exportable. | yes — bank accounts read-only here, customers and vendors own their records |
| `/owner` | Maturity wall and concentration had no reading; the stress panel was a sentence list. | Maturity wall is framed with its total. | yes — the hurdle rate, edits as before; the close checklist and sign-off unchanged |
| `/capital` | The desk argued about whether dry powder covers the asks, but never said so. | A gauge states dry powder against the cash the open asks want, with the share covered in green or red. | yes — asks and the capital call |
| `/scenarios` | **No way to create a scenario at all** — the shelf was seeded and read-only — and the arithmetic was a bare table with nothing to look at. | A create and edit form, which is the gap the brief named. Horizon and the two deltas open on in-range defaults. A new scenario is a holdco write. The shelf now draws a fan: the closed months solid, then the scenario dashed and shaded from the join, labelled as arithmetic rather than a forecast. | yes |
| `/customers` | Rows could be deleted but not edited; no saved views. | Every invoice and customer row has an edit sheet; the table has filter chips and saved views. Aging still reads every invoice on the book. | yes |
| `/vendors` | Same as customers. | Same fix. | yes |
| `/books` | Delivered by another pass while this one ran, and now open to a member read-only for their own companies. | Untouched here, as instructed. The company overview links to that company's own books at `/books/c/<id>`, and the Books wall narrows it. | n/a |

## Operations

| Screen | Wrong | Changed | Add / edit |
| --- | --- | --- | --- |
| `/work` | A board with no edit: delete and move only. | Every card has an edit sheet; the sheet is the same one the overview opens. | yes |
| `/routines` | Add and delete, but no edit. | Edit through the sheet; running one still advances its own next-due date. | yes |
| `/assets` | Delete only; no saved views; no mobile story. | Edit sheet per row; the register folds its six columns under the asset name on a phone; filter chips and saved views. | yes |
| `/audience` | One chart with no frame. | Chart keeps its place; page already had its read. | add — posts |
| `/audit` | Already a plain log. | Untouched; every write from this pass lands in it. | read |

## People & Agents

| Screen | Wrong | Changed | Add / edit |
| --- | --- | --- | --- |
| `/operations/who` | Already the strongest board. | Untouched. | read |
| `/operations/tasks` | Server-backed board; already had create, edit and detail. | Untouched. | yes |
| `/operations/collab` | Already fine. | Untouched. | yes |
| `/operations/team` | Already fine. | Untouched. | yes |
| `/operations/activity` | Already fine. | Untouched. | read |
| `/people` | Delete only; cost and allocation could not be corrected. | Edit sheet per person and agent, with allocation still owned by the allocation rows. Saved views and a people/agent filter. | yes |
| `/goals` | A bare title field, no edit, no key results. | Create and edit through the sheet: quarter, owner, key results, progress. Progress stays the reader's own input; the average across goals is computed and lives on the desk. | yes |
| `/hiring` | A candidate could be added and moved, but roles could not be created, and a candidate could not be corrected. | Create a role, create a candidate, edit either. Passing on someone keeps the record. | yes |
| `/scorecard` | A KPI table with a gap column and nothing that read at a glance. | **KPI bullets**: each reading against its marker, green when on the good side, red when not, the gap printed to a sane number of decimals. The table stays underneath. | yes |
| `/kpis` | The threshold was the only editable cell. | Full definition sheet per row, filter chips for undefined, alerting and off target, saved views. | yes |

## Corporate

| Screen | Wrong | Changed | Add / edit |
| --- | --- | --- | --- |
| `/corporate` | Dates and risks could be added but not edited; a risk on the matrix was not clickable. | Edit sheet for both; a risk on the matrix opens its record. | yes |
| `/meetings` | A meeting could be logged but not corrected; decisions could not be added. | Edit sheet for the meeting, with kind, date, attendees and notes. | yes |
| `/documents` | File and delete only. | Edit sheet; the quick-file form stays for a fast one-liner. | yes |
| `/wiki` | Already had create and edit. | Untouched. | yes |
| `/reports` | A printable pack, holdco-only. | Untouched. | read |
| `/bi` | Delivered by the merged analyst pass. | Untouched, apart from keeping its Ask BI button on the company overview. | read |

## The company page

| Screen | Wrong | Changed | Add / edit |
| --- | --- | --- | --- |
| `/companies/[id]` overview | The overview was a duplicate: a sparkline, a marketplace strip, alerts and "who is on what", with the other twelve tabs behind it. It answered no question about the company as a whole. | Rebuilt as the single best page about one company. See the section below. | yes — profile, tasks, KPIs, meetings |
| `/companies/[id]?tab=*` | The tabs were the best part of the app. | Every tab is still the desk that owns its subject, unchanged, and every deep link still resolves. | yes, through the desk |

## What the company overview now answers

One page, in the order a reader asks:

1. **Header** — name, stage, health, status, model, owner, ownership, last close,
   how many high alerts are firing, and the quick actions: Add task, Log decision,
   Add KPI, Edit profile, and Ask BI.
2. **Key numbers** — revenue, gross margin, net income, cash, runway, A/R,
   headcount and owner earnings, each measured against the prior month, each
   labelled with its source, each a link to the desk that owns it.
3. **Trends** — revenue, margin and cash over twelve closed months, framed.
   The revenue chart annotates the months where a decision was minuted, spaced so
   two labels can never print over each other.
4. **P&L bridge** — the waterfall from revenue to net income for the close.
5. **KPIs against target** — bullets, off-target first.
6. **Goals** — progress, quarter, key results, owner.
7. **Needs attention** — the company's own alerts.
8. **Who is on what** — open work, blocked first, with the person or agent on it.
9. **Decisions and meetings** — the most recent, with their decisions and status.
10. **Key customers** — concentration, largest first.
11. **Team and agents** — who is allocated here, at what percentage, at what cost.
12. **Data room** — what is filed, kind by kind.
13. **Recent activity** — the book's own feed, for this company.
14. **Capital** — owner earnings and return on capital, both computed.

Every section carries an empty state that says what to do and a link to its
canonical desk. `lib/overview-sections.ts` declares them once and
`lib/company-overview.test.ts` checks each one has both.

The page introduces no duplicate full table: each section is a compact summary of
at most six rows, and the full table lives on the desk the link points at.

## Dead ends closed

| Dead end | Closed by |
| --- | --- |
| A scenario could not be created | the scenario form |
| A role could not be created | the hiring sheet |
| A customer, vendor, invoice, bill or asset could only be deleted | the edit sheet on each row |
| A meeting could be logged but not corrected | the meeting sheet |
| A goal could be typed but not edited | the goal sheet |
| The KPI threshold was the only editable thing on the KPI desk | the definition sheet |
| Nothing on the company page could be changed | the overview's quick actions |
| Filters could not be kept | saved views on the unified table |

## Mobile

The unified table measures its own width. Below 640px it keeps the identity column
and folds the rest into a labelled list under it, so nothing is reachable only by
swiping sideways. The frame's period selector and exports stay on one line, and the
chart's axis drops labels with a fixed budget rather than by measured width, so the
label set does not jump on resize.
