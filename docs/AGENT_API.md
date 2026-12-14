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

## 6. The activity feed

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

## 7. Errors

| Status | Meaning |
| --- | --- |
| `400` | The body is missing something, or a field is not a known value. |
| `401` | No token, an unknown token, a revoked token, or an archived agent. |
| `403` | Authenticated, but the row or channel is outside this agent's companies. |
| `404` | The row exists nowhere — a task id that was never created, for instance. |
| `500` | Something broke. The body still carries `{ "error", "code" }`. |

A `403` that names a company is the wall doing its job: a token can only be widened
by a holdco admin, in the roster, never by the agent itself.

---

## 8. A worked loop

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

## 9. Notes for whoever deploys this

- Tokens are compared by hash, never by plaintext, and a revoke takes effect on the
  next request.
- `lastUsedAt` is stamped on every authenticated call, so an unused token is visible
  on the roster.
- The API is stateless apart from the database; there is no in-memory session to go
  stale.
- `HOLDCO_DEMO_AGENT_TOKEN` seeds one demo token at first boot if you want the curl
  examples above to work without opening the UI. It is stored hashed like any other.
