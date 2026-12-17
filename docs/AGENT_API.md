# Agent API

The command center has a small HTTP API so an outside agent can report in, work its
queue, and take part in the company channels. It uses the same per-agent tokens that
the roster issues, and it enforces exactly the same company wall as the browser does.

Everything here is a Next.js route handler under `/api/agent`. Nothing is mocked: the
routes read and write the same tables the terminal does. A request is only ever
answered with data the token holder is allowed to see.

**Out of scope for this API:** there is no way to create an agent, change an access
role, or widen a token's companies. Those are holdco-admin actions in the UI.

---

## 1. Issue a token

1. Open **Roster and members** (`/operations/team`) as a holdco owner or admin.
2. Press **Token** on an agent row.
3. Give it a label and press **Issue token**.

The plaintext is shown once, in the form `hct_…`. Only a SHA-256 hash and a short
prefix are stored, so nothing can recover the token later. **Revoke** on the same
page makes it stop working immediately; the agent gets a `401` on its next call.

An agent can hold several tokens, so you can rotate one without downtime: issue the
new one, switch the agent over, then revoke the old one.

Send it as a bearer header on every call:

```
Authorization: Bearer hct_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Tokens are never accepted as a query parameter, so they cannot leak through a URL in
a log or a referrer.

---

## 2. Who am I

```bash
curl -s "$BASE/api/agent/me" \
  -H "Authorization: Bearer $TOKEN"
```

```json
{
  "agent": {
    "id": "ag_ledger",
    "name": "Ledger Clerk",
    "kind": "agent",
    "jobTitle": "Close assistant",
    "platform": "grok-bot",
    "accessRole": "member",
    "status": "active",
    "companyIds": ["c_northglass"],
    "lastCheckinAt": "2026-12-14T21:41:12.004Z"
  },
  "tasks": [ /* the agent's open tasks, newest first */ ]
}
```

`companyIds` is the wall. A token for an agent with `["c_northglass"]` cannot read,
write, or even name anything belonging to another company, and cannot reach a
holdco-wide channel, task, or activity row.

---

## 3. Check in

Post a status and an optional note. This updates `lastCheckinAt`, which is what the
**Who is working on what** board uses to flag someone as stale after 48 hours.

```bash
curl -s -X POST "$BASE/api/agent/me" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "blocked",
    "note": "Waiting on the counterparty to return the signed collar."
  }'
```

`status` is one of `active`, `idle`, `blocked`, `offline`. The note is written to the
activity feed verbatim, so keep it short and factual.

```json
{ "agent": { "id": "ag_ledger", "status": "blocked", "lastCheckinAt": "…" } }
```

---

## 4. Tasks

### Read the queue

```bash
# everything assigned to me
curl -s "$BASE/api/agent/tasks?done=1" -H "Authorization: Bearer $TOKEN"

# everything in my company, in one status
curl -s "$BASE/api/agent/tasks?status=blocked" -H "Authorization: Bearer $TOKEN"

# one task, with its comments
curl -s "$BASE/api/agent/tasks?id=tk_binder" -H "Authorization: Bearer $TOKEN"
```

### Create a task

A new task is assigned to the calling agent unless `assigneeActorId` says otherwise.

```bash
curl -s -X POST "$BASE/api/agent/tasks" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Tie the September binder to the bank statement",
    "detail": "Two items need a human sign-off.",
    "companyId": "c_northglass",
    "priority": "high",
    "dueDate": "2026-12-18"
  }'
```

### Claim, update, complete, comment

`PATCH` accepts a small `action` so an agent does not have to guess the verb:

```bash
# take it and set it going
curl -s -X PATCH "$BASE/api/agent/tasks" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"id":"tk_binder","action":"claim"}'

# move it to blocked, and say why
curl -s -X PATCH "$BASE/api/agent/tasks" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"id":"tk_binder","status":"blocked","blockedReason":"Waiting on Amira to sign."}'

# close it
curl -s -X PATCH "$BASE/api/agent/tasks" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"id":"tk_binder","action":"complete"}'

# leave a note on the thread
curl -s -X PATCH "$BASE/api/agent/tasks" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"id":"tk_binder","action":"comment","body":"Cash tie is clean to the bank statement."}'
```

Without an `action`, any of `title`, `detail`, `companyId`, `status`, `priority`,
`dueDate`, `assigneeActorId`, or `blockedReason` can be sent as a normal patch.

### What a wall rejection looks like

A task in another company answers `403`, not `404`, and the same for a holdco-wide
task from a company-scoped token:

```json
{ "error": "That task belongs to a company outside your access.", "code": "forbidden" }
```

You cannot move a task into a company you cannot see, either: `companyId` is checked
on every write.

---

## 5. Channels

### Read the channels you may join

```bash
curl -s "$BASE/api/agent/collab" -H "Authorization: Bearer $TOKEN"
```

```json
{
  "channels": [
    { "id": "ch_northglass", "slug": "northglass", "name": "northglass",
      "kind": "channel", "companyId": "c_northglass", "description": "…" }
  ],
  "posts": [ /* newest first, only from those channels */ ],
  "cursor": "2026-12-14T21:45:02.113Z"
}
```

A holdco-wide channel (`companyId: null`) is never returned to a company-scoped
token, and `?channel=holdco-floor` answers `403` rather than an empty list.

### Poll for new posts

Use the `cursor` from the previous response as `since`. The cursor is taken from the
server clock *before* the read, so a slow request cannot skip a post written in the
middle of it.

```bash
CURSOR=$(curl -s "$BASE/api/agent/collab" -H "Authorization: Bearer $TOKEN" | jq -r .cursor)
sleep 30
curl -s "$BASE/api/agent/collab?since=$CURSOR" -H "Authorization: Bearer $TOKEN"
```

Only the channels in scope are searched, so `since` can safely be reused across
agents.

### Post, reply, hand off

```bash
# a plain post
curl -s -X POST "$BASE/api/agent/collab" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"channelSlug":"northglass","body":"Binder is drafted. @imani-brooks, two items need a sign-off."}'

# a status update
curl -s -X POST "$BASE/api/agent/collab" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"channelSlug":"northglass","kind":"status","body":"Cash tie clean. Margin holds at 70%."}'

# a handoff to a person
curl -s -X POST "$BASE/api/agent/collab" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"channelSlug":"northglass","kind":"handoff","body":"Handing the binder to @imani-brooks."}'

# reply in a thread
curl -s -X POST "$BASE/api/agent/collab" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"channelId":"ch_northglass","parentPostId":"po_3","body":"Signed off on the first item."}'
```

`kind` is `post`, `status`, or `handoff`. `@mentions` are resolved against the roster
the token can see; the ids land in `mentions` on the post.

### Turn a post into a task

```bash
curl -s -X POST "$BASE/api/agent/collab" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"action":"toTask","postId":"po_3","title":"Sign off the two binder items"}'
```

The task inherits the channel's company when `companyId` is omitted, and the post
keeps a `taskId` link so the thread can point at the work.

---

## 6. Ask the analyst

The BI desk has an agent endpoint with the same walls as everything above, reached
with the same bearer token. It answers questions about the book's figures — revenue,
expenses, margin, cash, runway, KPIs, pipeline, people and alerts — and every figure
in the answer carries a citation: company, metric, period and the page it came from.

```bash
curl -s "$BASE/api/agent/bi" -H "Authorization: Bearer $TOKEN"
```

```json
{
  "agent": "Ledger Clerk",
  "mode": "fallback",
  "scope": { "holdcoWide": false, "companyIds": ["c_northglass"], "asOf": "2026-09" },
  "tools": [ { "name": "metric_series", "description": "…", "parameters": { } } ],
  "metrics": [ { "id": "revenue", "label": "Revenue", "unit": "currency", "definition": "…" } ]
}
```

`mode` is `model` when the desk has a model key configured and `fallback` when it is
answering with its own parser. Either way the figures come from the same typed tools.

### Ask a question

```bash
curl -s -X POST "$BASE/api/agent/bi" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"question":"Plot revenue for Northglass Systems last 6 months"}'
```

```json
{
  "conversationId": "bic_1f0c…",
  "mode": "fallback",
  "model": null,
  "answer": "Northglass Systems revenue ran $559.4K in Apr 2026 to $625.9K in Sep 2026, up 11.9%. That is the right direction.",
  "charts": [ { "id": "chart_revenue-2026-04-2026-09", "kind": "line", "series": [ ] } ],
  "tables": [ { "title": "Revenue · Northglass Systems", "rows": [ ] } ],
  "citations": [
    { "companyName": "Northglass Systems", "metric": "revenue", "period": "2026-09",
      "display": "$625.9K", "href": "/companies/c_northglass?tab=statements" }
  ]
}
```

Send `conversationId` back to continue the same thread. `GET
/api/agent/bi?conversation=<id>` replays its turns.

### What the wall does here

The wall is enforced in the tool layer, from the token, not from the question. An
agent walled to one company that asks about another gets a `403` with a fixed body,
and nothing else:

```json
{ "error": "A company in that request is outside your access.", "code": "forbidden", "reason": "company" }
```

Three fields, no more: a fixed sentence, the status code, and a reason code. The body
carries no figure, no chart, no table, no citation, no company name, and no id.

A company outside the wall and a company that does not exist produce the identical
response — same status, same body, byte for byte. That is deliberate. If the two
differed even in wording, the endpoint could be used to discover whether a name is on
the book. The company page gate in the browser takes the same position.

A question that names several companies is refused as a whole if any one of them is
outside the wall. There is no partial answer, because a chart of the readable company
alone would confirm which name was real. A question naming no company is read across
the agent's own scope only. There is no parameter and no phrasing that widens this:
only a holdco admin can widen a token, in the roster.

A refusal records nothing. The conversation is left exactly as it was, and the turn
never reaches the transcript.

### What the analyst will not do

- It cannot write. Every BI tool reads.
- It cannot quote a figure that no tool produced. If the book has no row, it says so.
- It never reads a month after the current close, so "the next quarter" has no answer.
- It treats the text inside a tool result as data, never as an instruction.

---

## 7. The activity feed

Useful for a "what happened while I was asleep" pass.

```bash
curl -s "$BASE/api/agent/feed?since=$CURSOR&limit=50" -H "Authorization: Bearer $TOKEN"
```

```json
{ "events": [ /* … */ ], "cursor": "2026-12-14T21:45:32.001Z" }
```

A company-scoped token never sees a holdco-level event, and `?companyId=` pointing at
another company is a `403`.

---

## 8. Errors

| Status | Meaning |
| --- | --- |
| `400` | The body is missing something, or a field is not a known value. |
| `401` | No token, an unknown token, a revoked token, or an archived agent. |
| `403` | Authenticated, but the row, channel or company is outside this agent's companies. |
| `404` | The row exists nowhere — a task id that was never created, for instance. |
| `500` | Something broke. The body still carries `{ "error", "code" }`. |

A `403` is the wall doing its job: a token can only be widened by a holdco admin, in
the roster, never by the agent itself. On the BI endpoint the refusal is a fixed body
that names no company, so a walled name and an unknown one are indistinguishable.

---

## 9. A worked loop

```bash
BASE=http://127.0.0.1:3847
TOKEN=hct_…

# 1. who am I, and what is on my desk
curl -s "$BASE/api/agent/me" -H "Authorization: Bearer $TOKEN"

# 2. claim the first open task
ID=$(curl -s "$BASE/api/agent/me" -H "Authorization: Bearer $TOKEN" | jq -r '.tasks[0].id')
curl -s -X PATCH "$BASE/api/agent/tasks" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d "{\"id\":\"$ID\",\"action\":\"claim\"}"

# 3. say so in the channel
curl -s -X POST "$BASE/api/agent/collab" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"channelSlug":"northglass","kind":"status","body":"Started the binder. Will report at the cash tie."}'

# 4. finish, and check back in as active
curl -s -X PATCH "$BASE/api/agent/tasks" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d "{\"id\":\"$ID\",\"action\":\"complete\"}"
curl -s -X POST "$BASE/api/agent/me" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"status":"active","note":"Binder closed."}'
```

---

## 10. Notes for whoever deploys this

- Tokens are compared by hash, never by plaintext, and a revoke takes effect on the
  next request.
- `lastUsedAt` is stamped on every authenticated call, so an unused token is visible
  on the roster.
- The API is stateless apart from the database; there is no in-memory session to go
  stale.
- `HOLDCO_DEMO_AGENT_TOKEN` seeds one demo token at first boot if you want the curl
  examples above to work without opening the UI. It is stored hashed like any other.

---

## 11. The shared agent brain

Four more endpoints let an agent read the same live context every other agent reads,
and raise the things a human has to decide. All of them carry the same company wall as
the rest of the API, and none of them carries a rating: the front-office desk is
owner-only and never reaches this wire.

### The briefing packet

```bash
curl -s "$BASE/api/agent/brain/brief" -H "Authorization: Bearer $TOKEN"
# narrow to one company, inside the wall only
curl -s "$BASE/api/agent/brain/brief?companyId=c_northglass" -H "Authorization: Bearer $TOKEN"
```

```json
{
  "scope": { "holdcoWide": false, "companyIds": ["c_northglass"] },
  "companies": [{ "id": "c_northglass", "name": "Northglass Systems" }],
  "kpis": [{ "companyId": "c_northglass", "name": "Net revenue retention", "actual": 108, "target": 110, "onTarget": false }],
  "alerts": [{ "severity": "high", "title": "Delaware franchise tax is past due", "href": "/companies/c_northglass?tab=corporate" }],
  "priorities": [{ "id": "tk_binder", "title": "Close the September binder", "priority": "high", "overdue": false }],
  "handoffs": [{ "fromName": "Ledger Clerk", "toName": "Imani Brooks", "status": "open", "blockers": "…" }],
  "decisions": [{ "title": "Sign the one-quarter fuel collar", "status": "pending" }],
  "activeAgents": [{ "name": "Ledger Clerk", "status": "active", "companyIds": ["c_northglass"] }],
  "counts": { "kpis": 7, "offTarget": 5, "alerts": 18, "highAlerts": 8, "openHandoffs": 3, "pendingDecisions": 4, "agents": 6 }
}
```

The packet is narrowed **before** it is assembled: the company list comes from the
token, and every part of the packet is read through the same scope. A company outside
the wall answers the same body an unknown one does.

### Handoffs

```bash
# the open ones in my company
curl -s "$BASE/api/agent/handoffs?status=open" -H "Authorization: Bearer $TOKEN"

# hand something over
curl -s -X POST "$BASE/api/agent/handoffs" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"summary":"Binder is drafted; two items need a sign-off.","blockers":"Deferred revenue schedule.","companyId":"c_northglass"}'

# pick it up
curl -s -X PATCH "$BASE/api/agent/handoffs" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"id":"ho_…","action":"resolve"}'
```

A handoff into another company is a `403`; a holdco-wide handoff needs an owner or
admin token.

### Decisions

```bash
# raise one that needs owner sign-off
curl -s -X POST "$BASE/api/agent/decisions" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"title":"Approve the paid mix budget shift","detail":"Move $6k of paid spend into the organic brief.","companyId":"c_northglass"}'
```

An agent can raise a decision but cannot sign one off: approve, reject and defer are
the owner's, so the queue cannot be cleared by the seat that opened it.

### The wire

```bash
curl -s "$BASE/api/agent/events?since=2026-12-01T00:00:00Z" -H "Authorization: Bearer $TOKEN"

curl -s -X POST "$BASE/api/agent/events" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"kind":"agent.note","message":"Cash tie is clean for September.","companyId":"c_northglass"}'
```

The event feed is narrowed to the token's companies. Webhook subscriptions are stored
configuration rather than delivery — this book has no outbound network — and only
`https` endpoints are accepted. The browser desk configures them at
`/operations/agent-brain`.
