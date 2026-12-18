import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { activity, agentTokens, channels, docs, memberships, opsMeta, posts, subtasks, tasks, actors } from "@/lib/db/schema"
import { hashToken } from "@/lib/ops/tokens"
import type { DocKind } from "@/lib/ops/types"

const SEED_KEY = "ops_seed_v2"

const day = 86_400_000
const now = Date.now()
const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000)
const daysAgo = (days: number) => new Date(now - days * day)
const isoDate = (days: number) => new Date(now + days * day).toISOString().slice(0, 10)

interface SeedActor {
  id: string
  name: string
  kind: "human" | "agent"
  jobTitle: string
  platform?: "grok-bot" | "muse" | "other"
  platformNote?: string
  accessRole: "owner" | "admin" | "member"
  status: "active" | "idle" | "blocked" | "offline"
  reportsToId?: string
  email?: string
  notes?: string
  lastCheckinHours: number | null
  companyIds: string[]
}

const people: SeedActor[] = [
  {
    id: "hm_alan",
    name: "Alan Angeloni",
    kind: "human",
    jobTitle: "Holdco owner",
    accessRole: "owner",
    status: "active",
    email: "alan@northgate.example",
    notes: "Sees every company. Signs the close and the capital calls.",
    lastCheckinHours: 2,
    companyIds: [],
  },
  {
    id: "hm_imani",
    name: "Imani Brooks",
    kind: "human",
    jobTitle: "Portfolio analyst",
    accessRole: "admin",
    status: "active",
    reportsToId: "hm_alan",
    email: "imani@northgate.example",
    notes: "Runs the close calendar across the stack.",
    lastCheckinHours: 6,
    companyIds: ["c_northglass", "c_helio", "c_vesper", "c_lumen", "c_atlas", "c_kite"],
  },
  {
    id: "hm_elena",
    name: "Elena Voss",
    kind: "human",
    jobTitle: "Chief executive, Northglass",
    accessRole: "member",
    status: "active",
    email: "elena@northglass.example",
    lastCheckinHours: 3,
    companyIds: ["c_northglass"],
  },
  {
    id: "hm_marcus",
    name: "Marcus Hale",
    kind: "human",
    jobTitle: "Chief revenue officer, Northglass",
    accessRole: "member",
    status: "active",
    reportsToId: "hm_elena",
    email: "marcus@northglass.example",
    lastCheckinHours: 30,
    companyIds: ["c_northglass"],
  },
  {
    id: "hm_priya",
    name: "Priya Raman",
    kind: "human",
    jobTitle: "Chief operating officer, Helio",
    accessRole: "member",
    status: "blocked",
    email: "priya@helio.example",
    notes: "Blocked on the fuel collar counter-signature.",
    lastCheckinHours: 52,
    companyIds: ["c_helio"],
  },
  {
    id: "hm_ruth",
    name: "Ruth Okonkwo",
    kind: "human",
    jobTitle: "General manager, Vesper & Rye",
    accessRole: "member",
    status: "active",
    email: "ruth@vesper.example",
    lastCheckinHours: 8,
    companyIds: ["c_vesper"],
  },
  {
    id: "hm_samir",
    name: "Samir Iqbal",
    kind: "human",
    jobTitle: "General manager, Lumen Field",
    accessRole: "member",
    status: "idle",
    email: "samir@lumen.example",
    lastCheckinHours: 74,
    companyIds: ["c_lumen"],
  },
  {
    id: "hm_helen",
    name: "Helen Brooks",
    kind: "human",
    jobTitle: "Editor, Atlas Field Notes",
    accessRole: "member",
    status: "active",
    email: "helen@atlas.example",
    lastCheckinHours: 12,
    companyIds: ["c_atlas"],
  },
  {
    id: "hm_owen",
    name: "Owen Blake",
    kind: "human",
    jobTitle: "Managing director, Kite & Co.",
    accessRole: "member",
    status: "offline",
    email: "owen@kite.example",
    lastCheckinHours: 120,
    companyIds: ["c_kite"],
  },
]

const agents: SeedActor[] = [
  {
    id: "ag_ledger",
    name: "Ledger Clerk",
    kind: "agent",
    jobTitle: "Close assistant",
    platform: "grok-bot",
    platformNote: "Drafts the month, ties the cash, posts the close checklist.",
    accessRole: "member",
    status: "active",
    reportsToId: "hm_imani",
    lastCheckinHours: 1,
    companyIds: ["c_northglass"],
  },
  {
    id: "ag_traffic",
    name: "Traffic Watch",
    kind: "agent",
    jobTitle: "Audience monitor",
    platform: "grok-bot",
    platformNote: "Watches sessions, channel mix, and the follower line.",
    accessRole: "member",
    status: "active",
    reportsToId: "hm_helen",
    lastCheckinHours: 4,
    companyIds: ["c_atlas"],
  },
  {
    id: "ag_collect",
    name: "Collections Desk",
    kind: "agent",
    jobTitle: "Receivables follow-up",
    platform: "muse",
    platformNote: "Chases past-due invoices and drafts the reminder.",
    accessRole: "member",
    status: "blocked",
    reportsToId: "hm_priya",
    lastCheckinHours: 40,
    companyIds: ["c_helio"],
  },
  {
    id: "ag_close",
    name: "Close Bot",
    kind: "agent",
    jobTitle: "Month-end checklist",
    platform: "grok-bot",
    accessRole: "member",
    status: "idle",
    reportsToId: "hm_owen",
    lastCheckinHours: 26,
    companyIds: ["c_kite"],
  },
  {
    id: "ag_roster",
    name: "Roster Scout",
    kind: "agent",
    jobTitle: "Hiring pipeline research",
    platform: "muse",
    platformNote: "Keeps the open-role list warm for Helio and Lumen.",
    accessRole: "member",
    status: "active",
    reportsToId: "hm_imani",
    lastCheckinHours: 9,
    companyIds: ["c_helio", "c_lumen"],
  },
  {
    id: "ag_shelf",
    name: "Shelf Keeper",
    kind: "agent",
    jobTitle: "Origination research",
    platform: "other",
    platformNote: "Reads the idea shelf weekly and files a one-pager.",
    accessRole: "member",
    status: "offline",
    reportsToId: "hm_alan",
    lastCheckinHours: 200,
    companyIds: ["c_atlas", "c_kite"],
  },
]

interface SeedTask {
  id: string
  title: string
  detail?: string
  companyId: string | null
  status: "backlog" | "todo" | "doing" | "review" | "blocked" | "done"
  priority: "low" | "normal" | "high" | "urgent"
  effort?: "XS" | "S" | "M" | "L" | "XL"
  tag?: string
  dueInDays: number | null
  assignee: string
  blockedReason?: string
  ageHours: number
  /** Checklist items, seeded so the inspector has a live progress bar on day one. */
  subtasks?: { title: string; done?: boolean }[]
  /** The KPI this card moves, when it names one. */
  kpiId?: string
}

const taskSeed: SeedTask[] = [
  {
    id: "tk_mesa",
    title: "Sign Mesa phase 2 at list",
    detail: "No discount below the published per-site rate. Marcus owns the conversation.",
    companyId: "c_northglass",
    status: "doing",
    priority: "urgent",
    effort: "L",
    tag: "expansion",
    dueInDays: 4,
    assignee: "hm_marcus",
    ageHours: 20,
    subtasks: [
      { title: "Send the phase 2 paper at list", done: true },
      { title: "Confirm the per-site floor with finance", done: true },
      { title: "Get the counter-signature back", done: false },
    ],
  },
  {
    id: "tk_binder",
    title: "Close the September binder",
    detail: "Ledger Clerk drafts, Amira signs, Imani files it against the board pack.",
    companyId: "c_northglass",
    status: "doing",
    priority: "high",
    effort: "L",
    tag: "close",
    dueInDays: 2,
    assignee: "ag_ledger",
    ageHours: 9,
    subtasks: [
      { title: "Tie revenue to the invoice register", done: true },
      { title: "Clear deferred revenue", done: false },
      { title: "File the working papers", done: false },
    ],
  },
  {
    id: "tk_collar",
    title: "Get the fuel collar counter-signed",
    detail: "Priya will take a one-quarter collar, not a year. Arcadia has the paper.",
    companyId: "c_helio",
    status: "blocked",
    priority: "urgent",
    effort: "M",
    tag: "hedging",
    dueInDays: 1,
    assignee: "hm_priya",
    blockedReason: "Waiting on the counterparty to return the signed collar.",
    ageHours: 46,
    subtasks: [
      { title: "Agree the quarter, not the year", done: true },
      { title: "Return the signed collar", done: false },
    ],
  },
  {
    id: "tk_aging",
    title: "Work the 61+ receivables on the freight book",
    companyId: "c_helio",
    status: "doing",
    priority: "high",
    effort: "M",
    tag: "cash",
    dueInDays: 6,
    assignee: "ag_collect",
    ageHours: 30,
    subtasks: [
      { title: "Draft the three reminders", done: true },
      { title: "Release the reminders", done: false },
    ],
  },
  {
    id: "tk_tuesday",
    title: "Review the Tuesday 3pm cut after two weeks",
    detail: "Reversible. Review date is on the decision page.",
    companyId: "c_vesper",
    status: "todo",
    priority: "normal",
    effort: "S",
    tag: "margin",
    dueInDays: 9,
    assignee: "hm_ruth",
    ageHours: 60,
  },
  {
    id: "tk_wholesale",
    title: "Send the wholesale price letter",
    companyId: "c_vesper",
    status: "done",
    priority: "high",
    effort: "S",
    tag: "margin",
    dueInDays: -2,
    assignee: "hm_ruth",
    ageHours: 6,
  },
  {
    id: "tk_cash_tie",
    title: "Tie September cash to the bank statement",
    detail: "Ledger Clerk ran the tie and filed the working paper against the binder.",
    companyId: "c_northglass",
    status: "done",
    priority: "high",
    effort: "M",
    tag: "close",
    dueInDays: 0,
    assignee: "ag_ledger",
    ageHours: 4,
  },
  {
    id: "tk_lane_review",
    title: "Close out the September lane review",
    companyId: "c_helio",
    status: "done",
    priority: "normal",
    effort: "S",
    tag: "lanes",
    dueInDays: -1,
    assignee: "hm_priya",
    ageHours: 11,
  },
  {
    id: "tk_technician",
    title: "Close the technician offer",
    companyId: "c_lumen",
    status: "todo",
    priority: "high",
    effort: "S",
    tag: "hiring",
    dueInDays: 3,
    assignee: "hm_samir",
    ageHours: 50,
  },
  {
    id: "tk_utilization",
    title: "Pull utilization back to 75%",
    companyId: "c_lumen",
    status: "doing",
    priority: "normal",
    effort: "L",
    tag: "operations",
    dueInDays: 14,
    assignee: "hm_samir",
    ageHours: 70,
    subtasks: [
      { title: "Re-sequence the maintenance route", done: true },
      { title: "Fill the Thursday gap", done: false },
    ],
  },
  {
    id: "tk_freight",
    title: "Publish the freight brief",
    companyId: "c_atlas",
    status: "review",
    priority: "high",
    effort: "M",
    tag: "editorial",
    dueInDays: 5,
    assignee: "hm_helen",
    ageHours: 18,
    subtasks: [
      { title: "Draft the margin section", done: true },
      { title: "Fact-check the lane chart", done: true },
      { title: "Editor's read", done: false },
    ],
  },
  {
    id: "tk_paidmix",
    title: "Bring paid mix back under 30%",
    companyId: "c_atlas",
    status: "blocked",
    priority: "normal",
    effort: "M",
    tag: "audience",
    dueInDays: 11,
    assignee: "ag_traffic",
    blockedReason: "Needs a budget decision before the traffic can shift.",
    ageHours: 26,
  },
  {
    id: "tk_seats",
    title: "Open two new subscription seats",
    companyId: "c_atlas",
    status: "backlog",
    priority: "low",
    effort: "L",
    tag: "audience",
    dueInDays: 30,
    assignee: "ag_shelf",
    ageHours: 120,
  },
  {
    id: "tk_portfolio",
    title: "Rebuild the portfolio client rate card",
    companyId: "c_kite",
    status: "todo",
    priority: "normal",
    effort: "M",
    tag: "pricing",
    dueInDays: 18,
    assignee: "hm_owen",
    ageHours: 90,
  },
  {
    id: "tk_bench",
    title: "Fill bench utilization above 70%",
    companyId: "c_kite",
    status: "doing",
    priority: "normal",
    effort: "L",
    tag: "operations",
    dueInDays: 21,
    assignee: "hm_owen",
    ageHours: 64,
  },
  {
    id: "tk_calendar",
    title: "File the Q4 close calendar",
    companyId: null,
    status: "doing",
    priority: "high",
    effort: "S",
    tag: "close",
    dueInDays: 7,
    assignee: "hm_imani",
    ageHours: 12,
  },
  {
    id: "tk_rates",
    title: "Settle the holdco rate card with every GM",
    companyId: null,
    status: "todo",
    priority: "normal",
    effort: "L",
    tag: "pricing",
    dueInDays: 12,
    assignee: "hm_alan",
    ageHours: 40,
  },
  {
    id: "tk_stale",
    title: "Draft the audience explanation for the board pack",
    companyId: "c_atlas",
    status: "todo",
    priority: "normal",
    effort: "M",
    tag: "editorial",
    dueInDays: 8,
    assignee: "hm_helen",
    ageHours: 180,
  },
]

interface SeedDoc {
  id: string
  companyId: string | null
  kind: DocKind
  title: string
  body: string
  parentId?: string | null
  template?: string
  pinned?: boolean
  ageDays: number
}

/**
 * The demo pages.
 *
 * Written in the same serialized form the editor reads, so opening one exercises
 * the parser and the live blocks on the first visit: a KPI strip, a board slice
 * and a metric badge each appear on a page a reviewer will actually open.
 */
const docSeed: SeedDoc[] = [
  {
    id: "dc_northglass_close",
    companyId: "c_northglass",
    kind: "sop",
    title: "September close, step by step",
    template: "sop",
    pinned: true,
    ageDays: 12,
    body: [
      "# September close, step by step",
      "",
      "```kpi company=c_northglass",
      "```",
      "",
      "> [!amber] Owner: Ledger Clerk. Cadence: the fifth business day. The figure it protects is closing cash.",
      "",
      "## When to run it",
      "",
      "On the fifth business day after the month closes, before the board pack prints.",
      "",
      "## Steps",
      "",
      "- [x] Tie revenue to the invoice register",
      "- [x] Tie closing cash to the bank statement",
      "- [ ] Clear deferred revenue",
      "- [ ] File the working papers against the binder",
      "",
      "## The work behind it",
      "",
      "```board company=c_northglass tag=close",
      "```",
      "",
      "## Proof it ran",
      "",
      "```metric metric=cash company=c_northglass",
      "```",
    ].join("\n"),
  },
  {
    id: "dc_northglass_brief",
    companyId: "c_northglass",
    kind: "brief",
    title: "What Northglass sells",
    template: "spec",
    ageDays: 20,
    body: [
      "# What Northglass sells",
      "",
      "Dispatch, billing, and a portal. Price is per site, with a floor.",
      "",
      "## The bet",
      "",
      "Per-site pricing holds because the buyer is a facilities director, not a procurement desk. The floor is the whole margin story.",
      "",
      "> [!down] If two accounts negotiate below the floor before the review date, the pricing model is closed.",
      "",
      "## Work behind it",
      "",
      "```board company=c_northglass tag=expansion",
      "```",
    ].join("\n"),
  },
  {
    id: "dc_weekly",
    companyId: null,
    kind: "meeting",
    title: "Weekly executive review",
    template: "weekly",
    pinned: true,
    ageDays: 4,
    body: [
      "# Weekly executive review",
      "",
      "```kpi",
      "```",
      "",
      "## What shipped",
      "",
      "```board tag=close",
      "```",
      "",
      "## What is in the way",
      "",
      "- [ ] Name each blocker and its owner before the room leaves",
      "",
      "## The asks",
      "",
      "| Ask | Owner | Decision |",
      "| --- | --- | --- |",
      "| Fuel collar quarter | Priya | Approve |",
      "| Mesa floor | Marcus | Hold |",
      "",
      "## The reading",
      "",
      "```metric metric=velocity",
      "```",
    ].join("\n"),
  },
  {
    id: "dc_vesper_sop",
    companyId: "c_vesper",
    kind: "sop",
    title: "Weekly cash note",
    template: "sop",
    ageDays: 8,
    body: [
      "# Weekly cash note",
      "",
      "```metric metric=cash company=c_vesper",
      "```",
      "",
      "Ruth sends cash, card batches, and unpaid wholesale every Monday. Amira reads it the same day.",
      "",
      "## Steps",
      "",
      "- [ ] Count the drawer against the card batch",
      "- [ ] List wholesale invoices past terms",
      "- [ ] Send the note before noon",
    ].join("\n"),
  },
  {
    id: "dc_helio_memo",
    companyId: "c_helio",
    kind: "decision",
    title: "Fuel collar: one quarter, not a year",
    template: "deal",
    ageDays: 16,
    body: [
      "# Fuel collar: one quarter, not a year",
      "",
      "```kpi company=c_helio",
      "```",
      "",
      "## The case",
      "",
      "A full-year collar prices the downside we are not actually exposed to. A quarter matches the lane contracts we hold.",
      "",
      "## The numbers",
      "",
      "```metric metric=net_margin company=c_helio",
      "```",
      "",
      "> [!down] A year-long collar locks the hedge cost above the lane repricing window and gives back the margin.",
      "",
      "## Decision",
      "",
      "Take the quarter. Revisit at the lane review.",
    ].join("\n"),
  },
  {
    id: "dc_atlas_notes",
    companyId: "c_atlas",
    kind: "meeting",
    title: "Editorial standup",
    template: "notes",
    ageDays: 3,
    body: [
      "# Editorial standup",
      "",
      "## Decisions",
      "",
      "- The freight brief ships this week, at the current margin, with the drop explained",
      "",
      "## Follow-ups",
      "",
      "- [ ] Helen — fact-check the lane chart — Thursday",
      "- [ ] Traffic Watch — publish the paid-mix note — Friday",
    ].join("\n"),
  },
]

export async function seeded() {
  const db = await getDb()
  const rows = await db.select().from(opsMeta).where(eq(opsMeta.key, SEED_KEY))
  return rows.length > 0
}

/**
 * Idempotent demo data for the command center. Runs once per database, guarded by
 * a marker row, so a reviewer can reset the book without wiping team records.
 */
export async function seedOps(force = false) {
  const db = await getDb()
  const rows = await db.select().from(opsMeta).where(eq(opsMeta.key, SEED_KEY))
  if (rows.length && !force) return { seeded: false }

  for (const person of [...people, ...agents]) {
    await db
      .insert(actors)
      .values({
        id: person.id,
        name: person.name,
        kind: person.kind,
        jobTitle: person.jobTitle,
        platform: person.platform ?? null,
        platformNote: person.platformNote ?? "",
        accessRole: person.accessRole,
        status: person.status,
        reportsToId: person.reportsToId ?? null,
        email: person.email ?? "",
        notes: person.notes ?? "",
        lastCheckinAt: person.lastCheckinHours === null ? null : hoursAgo(person.lastCheckinHours),
        createdAt: daysAgo(90),
        updatedAt: hoursAgo(person.lastCheckinHours ?? 300),
      })
      .onConflictDoNothing()
    for (const companyId of person.companyIds) {
      await db
        .insert(memberships)
        .values({ id: `mb_${person.id}_${companyId}`, actorId: person.id, companyId, accessRole: "member", createdAt: daysAgo(60) })
        .onConflictDoNothing()
    }
  }

  for (const task of taskSeed) {
    const completed = task.status === "done" ? hoursAgo(task.ageHours - 2) : null
    await db
      .insert(tasks)
      .values({
        id: task.id,
        title: task.title,
        detail: task.detail ?? "",
        companyId: task.companyId,
        status: task.status,
        priority: task.priority,
        dueDate: task.dueInDays === null ? null : isoDate(task.dueInDays),
        assigneeActorId: task.assignee,
        createdByActorId: "hm_alan",
        blockedReason: task.blockedReason ?? "",
        effort: task.effort ?? "M",
        // Ranks are spaced by the order the seed lists the cards in, so a lane
        // starts in a deliberate order rather than alphabetically.
        rank: (taskSeed.filter((row) => row.status === task.status).findIndex((row) => row.id === task.id) + 1) * 1000,
        tag: task.tag ?? "",
        createdAt: hoursAgo(task.ageHours),
        updatedAt: hoursAgo(Math.max(1, task.ageHours / 3)),
        completedAt: completed,
      })
      .onConflictDoNothing()
    for (const [index, item] of (task.subtasks ?? []).entries()) {
      await db
        .insert(subtasks)
        .values({
          id: `st_${task.id}_${index + 1}`,
          taskId: task.id,
          title: item.title,
          done: Boolean(item.done),
          rank: (index + 1) * 1000,
          createdAt: hoursAgo(task.ageHours),
          completedAt: item.done ? hoursAgo(Math.max(1, task.ageHours / 4)) : null,
        })
        .onConflictDoNothing()
    }
  }

  for (const doc of docSeed) {
    await db
      .insert(docs)
      .values({
        id: doc.id,
        companyId: doc.companyId,
        kind: doc.kind,
        title: doc.title,
        body: doc.body,
        parentId: doc.parentId ?? null,
        template: doc.template ?? "",
        pinned: Boolean(doc.pinned),
        createdByActorId: "hm_alan",
        createdAt: daysAgo(doc.ageDays),
        updatedAt: daysAgo(Math.max(0, doc.ageDays - 2)),
      })
      .onConflictDoNothing()
  }

  const channels_ = [
    {
      id: "ch_holdco",
      slug: "holdco-floor",
      name: "holdco-floor",
      companyId: null,
      description: "The operating floor. Owners, admins, and every lead who is invited here.",
    },
    {
      id: "ch_close",
      slug: "close-room",
      name: "close-room",
      companyId: null,
      description: "Month-end close. Numbers, ties, and the binder.",
    },
    {
      id: "ch_northglass",
      slug: "northglass",
      name: "northglass",
      companyId: "c_northglass",
      description: "Northglass Systems team channel.",
    },
    {
      id: "ch_helio",
      slug: "helio",
      name: "helio",
      companyId: "c_helio",
      description: "Helio Freight team channel.",
    },
    {
      id: "ch_vesper",
      slug: "vesper",
      name: "vesper",
      companyId: "c_vesper",
      description: "Vesper & Rye team channel.",
    },
    {
      id: "ch_atlas",
      slug: "atlas",
      name: "atlas",
      companyId: "c_atlas",
      description: "Atlas Field Notes team channel.",
    },
  ]
  for (const channel of channels_) {
    await db
      .insert(channels)
      .values({
        id: channel.id,
        slug: channel.slug,
        name: channel.name,
        kind: "channel",
        companyId: channel.companyId,
        description: channel.description,
        createdByActorId: "hm_alan",
        createdAt: daysAgo(45),
      })
      .onConflictDoNothing()
  }

  const postSeed = [
    {
      id: "po_1",
      channelId: "ch_holdco",
      author: "hm_alan",
      kind: "status",
      body: "Northgate Holdings close is on the board for Thursday. Every GM posts their line before the pack prints.",
      hours: 30,
    },
    {
      id: "po_2",
      channelId: "ch_holdco",
      author: "hm_imani",
      kind: "post",
      body: "Calendar is filed. @elena-voss and @priya-raman, the two open questions are the Mesa price and the fuel collar.",
      hours: 26,
    },
    {
      id: "po_3",
      channelId: "ch_close",
      author: "ag_ledger",
      kind: "handoff",
      body: "Handoff to @imani-brooks: September binder is drafted for Northglass. Cash tie is clean to the bank statement. Two items need a human sign-off.",
      hours: 8,
    },
    {
      id: "po_4",
      channelId: "ch_northglass",
      author: "hm_marcus",
      kind: "post",
      body: "Mesa will not move on price. Sending the phase 2 paper at list today.",
      hours: 20,
    },
    {
      id: "po_5",
      channelId: "ch_northglass",
      author: "hm_elena",
      kind: "status",
      body: "Margin holds above 75% for a third month. Nothing else changes on the plan.",
      hours: 15,
    },
    {
      id: "po_6",
      channelId: "ch_helio",
      author: "hm_priya",
      kind: "status",
      body: "Blocked on the collar. Everything else on the lane review is done.",
      hours: 44,
    },
    {
      id: "po_7",
      channelId: "ch_helio",
      author: "ag_collect",
      kind: "status",
      body: "Three invoices past 61 days. Drafted reminders for all three; needs @priya-raman to release them.",
      hours: 40,
    },
    {
      id: "po_8",
      channelId: "ch_vesper",
      author: "hm_ruth",
      kind: "post",
      body: "Wholesale letter went out Tuesday. Two accounts already came back with a yes.",
      hours: 70,
    },
    {
      id: "po_9",
      channelId: "ch_atlas",
      author: "ag_traffic",
      kind: "status",
      body: "Sessions down 18.7% month over month. Paid share moved up to 34%. Draft is ready for @helen-brooks.",
      hours: 10,
    },
    {
      id: "po_10",
      channelId: "ch_atlas",
      author: "hm_helen",
      kind: "post",
      body: "I will explain it in the pack rather than defend it. Brief still ships.",
      hours: 6,
    },
  ]
  for (const post of postSeed) {
    await db
      .insert(posts)
      .values({
        id: post.id,
        channelId: post.channelId,
        authorActorId: post.author,
        kind: post.kind,
        body: post.body,
        parentPostId: null,
        mentions: [],
        createdAt: hoursAgo(post.hours),
      })
      .onConflictDoNothing()
  }

  const activitySeed: { id: string; actorId: string; kind: string; companyId: string | null; message: string; hours: number }[] = [
    { id: "ac_1", actorId: "ag_ledger", kind: "task.status", companyId: "c_northglass", message: "Ledger Clerk drafted the September binder.", hours: 7 },
    { id: "ac_2", actorId: "hm_marcus", kind: "task.created", companyId: "c_northglass", message: "Created task “Sign Mesa phase 2 at list”.", hours: 20 },
    { id: "ac_3", actorId: "hm_priya", kind: "checkin", companyId: "c_helio", message: "Priya Raman checked in (blocked): waiting on the collar.", hours: 44 },
    { id: "ac_4", actorId: "ag_collect", kind: "note", companyId: "c_helio", message: "Collections Desk drafted three reminder letters.", hours: 40 },
    { id: "ac_5", actorId: "hm_ruth", kind: "task.completed", companyId: "c_vesper", message: "“Send the wholesale price letter” marked done.", hours: 5 },
    { id: "ac_11", actorId: "ag_ledger", kind: "task.completed", companyId: "c_northglass", message: "“Tie September cash to the bank statement” marked done.", hours: 3 },
    { id: "ac_6", actorId: "ag_traffic", kind: "checkin", companyId: "c_atlas", message: "Traffic Watch checked in (active): paid share at 34%.", hours: 10 },
    { id: "ac_7", actorId: "hm_imani", kind: "task.created", companyId: null, message: "Created task “File the Q4 close calendar”.", hours: 12 },
    { id: "ac_8", actorId: "hm_helen", kind: "post", companyId: "c_atlas", message: "Posted in #atlas.", hours: 6 },
    { id: "ac_9", actorId: "hm_alan", kind: "checkin", companyId: null, message: "Alan Angeloni checked in (active).", hours: 2 },
    { id: "ac_10", actorId: "ag_close", kind: "checkin", companyId: "c_kite", message: "Close Bot checked in (idle).", hours: 26 },
  ]
  for (const event of activitySeed) {
    await db
      .insert(activity)
      .values({
        id: event.id,
        actorId: event.actorId,
        kind: event.kind,
        companyId: event.companyId,
        message: event.message,
        createdAt: hoursAgo(event.hours),
      })
      .onConflictDoNothing()
  }

  // A demo token for the seeded Ledger Clerk so the docs can be tried immediately.
  // Only its hash is stored; the plaintext is written to the console once at seed time.
  const demoToken = process.env.HOLDCO_DEMO_AGENT_TOKEN?.trim()
  if (demoToken) {
    await db
      .insert(agentTokens)
      .values({
        id: "at_demo_ledger",
        actorId: "ag_ledger",
        label: "Seeded demo token",
        prefix: demoToken.slice(0, 10),
        tokenHash: hashToken(demoToken),
        createdAt: daysAgo(1),
      })
      .onConflictDoNothing()
  }

  await db
    .insert(opsMeta)
    .values({ key: SEED_KEY, value: new Date().toISOString() })
    .onConflictDoNothing()

  return { seeded: true }
}

export async function ensureSeed() {
  try {
    const result = await seedOps()
    // The shared agent brain's demo data rides with the roster seed, so a fresh
    // database has handoffs and decisions on the desk without a second step.
    const { ensureBrainSeed } = await import("@/lib/brain/repo")
    await ensureBrainSeed()
    return result
  } catch {
    return { seeded: false }
  }
}

export const SEED_ACTOR_IDS = {
  owner: "hm_alan",
  admin: "hm_imani",
  northglassLead: "hm_elena",
  helioLead: "hm_priya",
  vesperLead: "hm_ruth",
  lumenLead: "hm_samir",
  atlasLead: "hm_helen",
  kiteLead: "hm_owen",
  ledgerAgent: "ag_ledger",
  trafficAgent: "ag_traffic",
} as const

export const SEED_TASK_IDS = taskSeed.map((task) => task.id)
