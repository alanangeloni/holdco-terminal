# Corporate structure

A multi-tier ownership record over the companies the terminal already carries, and
the roll-up that reads it. The screen is `/corporate/structure`; the data is
`/api/corporate/structure`; the math is `lib/hierarchy.ts`.

## Why it is server-side

The structure is the one collection in the app whose *whole shape* is confidential.
A subsidiary's manager must not learn that a sibling exists, what it is called,
what it earned, or which sub-holdco owns them both. A structure that lived in the
browser book would be narrowed in the UI but would still have been sent in full.

So the ownership record lives in its own tables (`cs_entities`, `cs_edges`,
`cs_audit`), is resolved on the server against the principal, and is narrowed
*before* any figure is computed. `lib/corporate/repo.ts#readStructure` is the one
read path, and `lib/hierarchy.ts#narrowStructure` is the wall.

It never writes to a company, a statement, or a ledger. Every figure it reports is
read from the company's own statement through `statementAt`, the same function the
company page uses, so the two can never disagree.

## The record

Ten entities ship with the book:

```
Northgate Holdings (APEX_HOLDCO, NGH, 100%)
├── Northgate Industrial & Commerce Holdings (SUB_HOLDCO, IND, 100%)
│   ├── Helio Freight            (OPERATING_CO, HEL, 80%)   full, 20% minority
│   ├── Lumen Field Co           (OPERATING_CO, LUM, 70%)   full, 30% minority
│   └── Vesper & Rye             (OPERATING_CO, VES, 100%)  full
└── Northgate Digital & Services Holdings (SUB_HOLDCO, DIG, 85%)   15% minority at the sub
    ├── Northglass Systems       (OPERATING_CO, NGL, 100%)  full, 85% effective
    ├── Kite & Co                (OPERATING_CO, KIT, 100%)  full, 85% effective
    └── Northgate Media Ventures (SPV, NMV, 100%)
        └── Atlas Field Notes    (OPERATING_CO, ATL, 35%)   equity method, 29.75% effective
```

The percentages are chosen so every branch of the roll-up is exercised. Atlas is
deliberately the equity-method stake: its revenue never enters a consolidated
revenue line, which is the clearest possible test that the roll-up is not just
adding everything up.

### Edges carry three numbers and three memos

| Field | What it is |
| --- | --- |
| `ownershipPct` | Direct economic ownership, 0–100 |
| `votingPct` | Voting rights on the same edge, 0–100; may exceed the economic interest |
| `consolidationMethod` | Derived from `ownershipPct`, never typed |
| `managementFeeAnnual` | Memo: a fee charged down the edge |
| `dividendUpstreamAnnual` | Memo: a dividend declared up the edge |
| `intercompanyLoanBalance` | Memo: a loan carried down the edge |

The three memos are eliminated on a full consolidation and never move a company
figure.

## The three readings

The screen's basis toggle switches between the first and the third. The second is
printed as the difference between them, because that is what it is.

### 1. 100% consolidated

A node's own figures plus, for every child it **controls** (more than half), that
child's *whole* consolidated result. A subsidiary is consolidated line by line at
100%, never at the ownership percentage, because the group controls all of it and
answers for all of it.

A 20–50% holding is carried by the **equity method**: only the group's share of
that company's net income enters, and none of its revenue, cash or debt. Below 20%
the holding sits at **cost** and contributes nothing to the consolidated statement.

### 2. Minority interest (NCI)

The slice of a consolidated subsidiary that the group does not own. It is stripped
out of consolidated net income to reach the figure attributable to the owner, and it
is computed per level, so a minority at a sub-holdco and a minority at a subsidiary
below it both reach the apex correctly:

```
nci(parent) += (1 − share) × child.consolidated.netIncome + share × child.nci
```

### 3. Owner's economic share (pro-rata)

Each entity's own figures weighted by its effective ownership from the node:

```
effectivePct(apex → node) = Π ownershipPct along the path
ownerRevenue(node)        = Σ own.revenue(e) × effectivePct(node → e)
```

Each entity enters the sum exactly once, so it cannot double count.

### The invariant the tests pin

For net income, **consolidated − NCI = owner's pro-rata share**, at every node and
at every depth. A three-tier fixture with hand-checkable numbers pins it
(`lib/hierarchy.test.ts`), and the seeded structure is checked against the same
identity so a change to the seed cannot quietly break the roll-up.

## Editing

Only a **holdco owner** may write. An admin reads the whole tree, the same way an
admin reads the company profile and the cap table but does not rewrite them. A
company member is refused with a plain `403` carrying no detail about the tree.

Four validations, each because breaking it makes the roll-up meaningless rather
than merely untidy:

- **No cycles.** A walk must terminate.
- **One owner per entity.** Effective ownership is a single number.
- **Every entity reachable from the apex.** No subtree is silently stranded.
- **Ownership inside 0–100.** A share is a share.

A **seeded** entity is never archived, and neither is a custom entity that holds a
seeded one: removing a seeded operating company would silently change every roll-up
above it. A custom entity a reader added can be archived, and its subtree goes with
it.

Every write records a line in `cs_audit`, readable at
`GET /api/corporate/structure?audit=1`.

## The wall

| Session | Reads | Writes |
| --- | --- | --- |
| Holdco owner | The whole tree, every node's roll-up, the audit trail | Yes |
| Holdco admin | The whole tree, every node's roll-up | No (`403`) |
| Company member | Their own operating company, **no edges**, effective ownership reported as unknown | No (`403`) |
| No session | Nothing (`401`) | No (`401`) |

A company member's payload contains one entity and zero edges. There is no parent
name to read, no sibling, no other sub-holdco, and no other company's figures —
because the narrowing runs before the roll-up, not after it. `effectiveKnown` is
false for a narrowed node, so a desk prints "outside the wall" rather than the 100%
a root would otherwise carry.

The nav entry is a company desk, so a member may open `/corporate/structure` and is
answered with their own node. That is the same shape as the company page: the wall
is the narrowing, not a refusal.

`lib/corporate/wall.test.ts` checks the route payload field by field, because a
single extra field would be enough to name a sibling.

## Files

| File | What it holds |
| --- | --- |
| `lib/hierarchy.ts` | The record's types, the seeded structure, the roll-up, validation, edits, narrowing, layout |
| `lib/corporate/repo.ts` | The server read/write path, the seed guard, the audit trail |
| `lib/corporate/view.ts` | The screen's derivations: readings per basis, health, highlight, table rows, CSV |
| `lib/corporate/migrate.ts` | The idempotent DDL |
| `lib/db/structure-schema.ts` | The Drizzle schema for the three tables |
| `app/api/corporate/structure/route.ts` | `GET` narrows, `POST` writes |
| `app/corporate/structure/page.tsx` | Resolves the structure on the server and hands it to the desk |
| `components/corporate/*` | The tree, the table, the inspector, the editor, the desk |
