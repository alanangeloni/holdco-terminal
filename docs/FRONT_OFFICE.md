# Front office and the shared agent brain

Two desks landed together: an owner-only rating system over the people and agents on
the book, and a shared briefing packet every agent in the holdco reads from.

The first is the strictest wall in the app. The second is deliberately wide: it is a
company desk, walled by the same `companyIds` every other route uses.

---

## 1. The wall, in one place

A rating is owner-only. That is narrower than the rest of the app, where an admin is
holdco-wide. An admin is a person on the book like anyone else, so an admin is refused
here too.

| Layer | What it does | Where |
| --- | --- | --- |
| Nav | Omits both front-office desks for every session but the owner | `lib/nav.ts` (`ownerOnly`) |
| Search | The palette and the console index the same owner-aware list | `lib/unified-search.ts`, `components/warroom/console.tsx` |
| Page gate | Refuses `/front-office*` and `/ratings*` to a non-owner **with a plain 404** | `lib/ops/gate.tsx`, `lib/ops/access.ts` (`PAGE_SCOPE`) |
| API | Every `/api/ratings/*` route answers a fixed `403` before a handler runs | `lib/front-office/route.ts` |
| Repository | `assertOwner` is the first statement in every read | `lib/front-office/repo.ts` |

The page gate answers **404, not "access wall"**, on purpose. An "owner-only" screen
would tell an employee that a grading desk exists and where it lives. The 404 names
nothing, carries no scope, and is indistinguishable from a missing route.

The API refusal is the same body whether the caller is a company member, a holdco
admin, an agent token, or unauthenticated:

```json
{ "error": "That desk is limited to the holdco owner.", "code": "forbidden", "reason": "owner" }
```

Three fields, no subject, no company, no figures, and no hint that a rating exists.

`lib/front-office/wall.test.ts` proves all of it: the nav omission, the page scope, the
`403` on every route and every method, the repository's fail-closed behaviour, and that
neither the briefing packet nor the agent BI endpoint carries a rating.

---

## 2. The rating system

### 2.1 What a rating is built from

Every figure comes from a **verified event**: a piece of work that was shipped,
checked, and accepted. The events are generated deterministically per seat in
`lib/front-office/events.ts`, from a hand-tuned plan per seat (attempts, verification
rate, on-time rate, rework rate, cycle factor, agent share, magnitudes, evenness). No
clock, no environment seed: the same checkout produces the same book, so a test and a
screenshot agree.

### 2.2 The six sub-scores

`Execution`, `Velocity`, `Reliability`, `Agent Leverage`, `Impact`, `Consistency` — each
0–100, each read off the events through three anchors in `lib/front-office/rating.ts`.

### 2.3 Role weight profiles

Five profiles in `lib/front-office/roles.ts`, each a full set of six weights that sums
to exactly one:

| Profile | What leads | Cycle benchmark | Points target |
| --- | --- | --- | --- |
| Engineering | Execution, reliability | 52h | 460 |
| Sales | Impact (30%) | 96h | 640 |
| Operations | Reliability | 40h | 520 |
| Finance | Reliability (26%) | 36h | 480 |
| Leadership | Impact (30%), consistency | 120h | 720 |

A seat is mapped to a profile by role keyword (`lib/front-office/subjects.ts`), so the
same register `/people` renders is the register the front office scores.

### 2.4 The OVR and the anti-inflation clamp

The OVR is the weighted average of the six sub-scores, then compressed into a **46–99**
band. The compression is the clamp: a full book of ordinary work lands in the 70s, and
100 is not reachable. The seeded book lands where a real front office would:

| OVR | Tier | Seat |
| --- | --- | --- |
| 95 | Franchise | Imani Brooks |
| 87–88 | All-Star | Nora Feldman, Elena Voss, Ledger Clerk, Marcus Hale |
| 76–82 | Solid Starter | Amira Shah, Traffic Watch, Jonah Peck, Ruth Okonkwo, Helen Brooks, Leo Park, Dana Cho, Priya Raman |
| 65–72 | Developing | Chris Daley, Collections Desk, Owen Blake |
| 64 | Watch / Cut Risk | Samir Iqbal, Close Bot |

`lib/front-office/rating.test.ts` guards that spread: the median seat must sit in the
70s or low 80s, at least 70% of the book between 70 and 89, at most two in the 90s, and
one to three on the watch list. A change that inflates the book fails there.

### 2.5 Points and leverage

`lib/front-office/points.ts`:

- Tiers `S=10`, `M=30`, `L=100`, `XL=250–500`.
- **Small-task cap**: at most two `S` awards banked per day; the rest is recorded as
  `capped`, not earned, so tiny tasks cannot be farmed.
- **Rework clawback**: a piece that came back gives back half of its award.
- **Solo vs. agent**: the same total split by who shipped the work. A human's card can
  carry up to 100% of its credit from work an agent shipped under them.

### 2.6 Badges

`Closer`, `High leverage`, `Zero rework`, `Agent multiplier`, `Bottleneck`,
`Underutilized` — each derived from the readings (`badgesFor`), never from a list. A
watch-list seat never wears an achievement badge.

### 2.7 PROVISIONAL

Fewer than **ten** verified events and the card is marked provisional. That is a fact
about the sample, not a judgement.

### 2.8 Manager scout override

The owner can set a scout OVR (0–99) and a note on any card. It is stored in its own
table (`fo_scout_overrides`), shown **beside** the telemetry OVR, and **never** overwrites
it — a test asserts the telemetry reading is byte-identical before and after a write.
Every write and clear is logged in `fo_rating_audit`.

### 2.9 Score over time

`lib/front-office/history.ts` freezes a monthly and a weekly reading of every seat,
derived from the same events read at earlier cut-offs. The last monthly point equals the
card's OVR, so the trajectory and the card cannot disagree. The card draws the
trajectory with 3M/6M/12M/All, a signed delta against the prior close (green up, red
down), and names the peak, the slump and the biggest mover.

### 2.10 Squad OVR and moneyball

`lib/front-office/squad.ts`:

- Squad OVR per department (`Revenue`, `Operations`, `Tech & Agents`), weighted by
  verified output so an idle seat does not drag the squad.
- **Value efficiency**: `OVR per $100k` of total comp plus agent spend, from the same
  economics `/people` shows.
- Contracts to renegotiate: bottom quarter on value efficiency **and** above the squad
  median cost. Both, so a cheap developing seat is not labelled overpaid.

### 2.11 Agent cards

Every agent as a card of its own: OVR, throughput, reliability, cost efficiency, and the
owning human seat. `/front-office/agents`.

---

## 3. The shared agent brain

### 3.1 The briefing packet

`GET /api/agent/brief` (browser) and `GET /api/agent/brain/brief` (agent token) return the
same packet from `lib/brain/repo.ts`:

```json
{
  "scope": { "holdcoWide": false, "companyIds": ["c_northglass"] },
  "companies": [{ "id": "c_northglass", "name": "Northglass Systems" }],
  "kpis": [{ "companyId": "c_northglass", "name": "Net revenue retention", "actual": 108, "target": 110, "onTarget": false }],
  "alerts": [{ "severity": "high", "title": "Runway inside six months", "href": "/companies/c_vesper?tab=treasury" }],
  "priorities": [{ "id": "tk_binder", "title": "Close the September binder", "priority": "high", "overdue": false }],
  "handoffs": [{ "fromName": "Ledger Clerk", "toName": "Imani Brooks", "status": "open", "blockers": "…" }],
  "decisions": [{ "title": "Sign the one-quarter fuel collar", "status": "pending" }],
  "activeAgents": [{ "name": "Ledger Clerk", "status": "active", "companyIds": ["c_northglass"] }],
  "counts": { "kpis": 7, "offTarget": 5, "alerts": 18, "highAlerts": 8, "openHandoffs": 3, "pendingDecisions": 4, "agents": 6 }
}
```

The packet is **narrowed before it is assembled**: the companies come from the principal,
the tasks come from `listTasks` (which already applies the wall), the alerts are derived
from a book pruned to the same companies, and the handoffs and decisions are read through
the same scope. `?companyId=` narrows further, inside the wall only; a company outside the
wall gets the same body an unknown one gets.

### 3.2 Structured handoffs

`GET|POST|PATCH /api/agent/handoffs`. From, to, company, summary, blockers, status,
timestamp. A company member can hand off inside their own company and nowhere else; a
holdco-wide handoff is owner/admin. A handoff stays `open` until the receiving seat
resolves it, so a stuck one is visible rather than buried in a channel.

### 3.3 The decision escalation queue

`GET|POST|PATCH /api/agent/decisions`. An agent or an operator raises a decision; the
owner approves, rejects or defers with one click, and the outcome is written back with
who decided and when. **A member can raise but cannot clear even their own decision**, so
the queue cannot be emptied by the seat that opened it.

### 3.4 The wire

`GET|POST /api/agent/events`:

- The live event feed, narrowed to the caller's companies.
- Webhook subscriptions: label, https endpoint, company, event kinds, active. Stored
  configuration, not delivery — this book has no outbound network, and the desk says so in
  words rather than implying a delivery that never happens. Only `https` is accepted.

---

## 4. Copy and colour rules

- Front-office and financial-terminal language throughout. No military jargon.
- Green for up, red for down, **never blue**. The form diagnostic and every chart use the
  shared categorical palette (amber, violet, teal, pink, slate, lime, orange, white).
- Every rating chart is drawn on the shared chart frame, so it carries the same legend,
  table toggle, CSV, PNG and expand as every other chart in the app.

---

## 5. Verification

```
npm test        # 682 tests, 108 of them new
npx tsc --noEmit
npm run lint
npm run build
```

The 48 wall tests in `lib/front-office/wall.test.ts` and the 60 engine tests in
`lib/front-office/rating.test.ts` are the two files that matter most: one proves a
non-owner cannot see a rating, the other proves the calibration cannot inflate.
