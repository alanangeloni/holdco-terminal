import { and, desc, eq, inArray, isNull, or } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  crmAccounts,
  crmActivity,
  crmBoard,
  crmContacts,
  crmDeals,
  crmQuotas,
  crmRuns,
  crmRules,
} from "@/lib/db/crm-schema"
import { actors, memberships } from "@/lib/db/schema"
import {
  badRequest,
  canSeeCompany,
  companyScope,
  forbidden,
  isHoldcoWide,
  notFound,
  type Principal,
} from "@/lib/ops/access"
import { newId, nowIso } from "@/lib/ops/types"
import { companyCode, companyName } from "@/lib/ops/companies"
import { migrateCrm } from "./migrate"
import {
  STAGE_PROBABILITY,
  isAction,
  isActivityKind,
  isHealth,
  isLifecycle,
  isPriority,
  isStage,
  isTrigger,
  isWorkStatus,
  type Account,
  type ActivityEntry,
  type ActivityKind,
  type AutomationRule,
  type AutomationRun,
  type BoardItem,
  type Contact,
  type Deal,
  type DealStage,
  type HealthLevel,
  type LifecycleStage,
  type Priority,
  type TriggerKind,
  type WorkStatus,
} from "./model"
import {
  averageCycleDays,
  capacityRollup,
  evaluateRule,
  isAtRiskRenewal,
  isOverdue,
  isStaleDeal,
  leaderboard,
  monthlyForecast,
  pipelineTotals,
  stageRollup,
  winRate,
  type CapacityRow,
  type LeaderRow,
  type MonthForecast,
  type StageRollup,
} from "./math"
import { seedCrm } from "./seed"

/**
 * The CRM, server-side.
 *
 * Every read and every write starts here, and every read is narrowed by the
 * principal before it is serialised. That ordering is the wall: a company member's
 * request is answered with their own company's accounts, deals, board and rules,
 * and no sibling company's name ever reaches the payload. A member's write is
 * checked against the same scope, so a company id typed into a request body cannot
 * widen what the wall allows.
 *
 * The HoldCo owner and an admin are holdco-wide by `isHoldcoWide`, and get the
 * cross-company command view. Nothing else in this module decides who may read
 * what — the access module does.
 */

/* ------------------------------------------------------------------ */
/* Row mappers                                                         */
/* ------------------------------------------------------------------ */

const iso = (value: Date | null) => (value ? value.toISOString() : null)

function accountRow(row: typeof crmAccounts.$inferSelect): Account {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    segment: row.segment,
    lifecycle: row.lifecycle as LifecycleStage,
    health: row.health as HealthLevel,
    healthScore: row.healthScore,
    acv: row.acv,
    arr: row.arr,
    renewalDate: row.renewalDate,
    ownerActorId: row.ownerActorId,
    industry: row.industry,
    notes: row.notes,
    createdAt: iso(row.createdAt) ?? nowIso(),
    updatedAt: iso(row.updatedAt) ?? nowIso(),
  }
}

function contactRow(row: typeof crmContacts.$inferSelect): Contact {
  return {
    id: row.id,
    companyId: row.companyId,
    accountId: row.accountId,
    name: row.name,
    title: row.title,
    email: row.email,
    phone: row.phone,
    role: row.role,
    createdAt: iso(row.createdAt) ?? nowIso(),
  }
}

function dealRow(row: typeof crmDeals.$inferSelect): Deal {
  return {
    id: row.id,
    companyId: row.companyId,
    accountId: row.accountId,
    accountName: row.accountName,
    name: row.name,
    stage: row.stage as DealStage,
    amount: row.amount,
    // The column stores -1 for "read the stage default", so the model stays the one
    // place a probability is resolved.
    probability: row.probability < 0 ? STAGE_PROBABILITY[row.stage as DealStage] : row.probability / 100,
    ownerActorId: row.ownerActorId,
    nextStep: row.nextStep,
    expectedClose: row.expectedClose,
    createdAt: iso(row.createdAt) ?? nowIso(),
    updatedAt: iso(row.updatedAt) ?? nowIso(),
    closedAt: iso(row.closedAt),
    touchedAt: iso(row.touchedAt) ?? nowIso(),
  }
}

function activityRow(row: typeof crmActivity.$inferSelect): ActivityEntry {
  return {
    id: row.id,
    companyId: row.companyId,
    accountId: row.accountId,
    dealId: row.dealId,
    kind: row.kind as ActivityKind,
    subject: row.subject,
    body: row.body,
    actorActorId: row.actorActorId,
    at: iso(row.at) ?? nowIso(),
    createdAt: iso(row.createdAt) ?? nowIso(),
  }
}

function boardRow(row: typeof crmBoard.$inferSelect): BoardItem {
  return {
    id: row.id,
    companyId: row.companyId,
    title: row.title,
    detail: row.detail,
    ownerActorId: row.ownerActorId,
    status: row.status as WorkStatus,
    priority: row.priority as Priority,
    dueDate: row.dueDate,
    progress: row.progress,
    blockedSince: iso(row.blockedSince),
    escalatedAt: iso(row.escalatedAt),
    createdAt: iso(row.createdAt) ?? nowIso(),
    updatedAt: iso(row.updatedAt) ?? nowIso(),
    completedAt: iso(row.completedAt),
  }
}

function ruleRow(row: typeof crmRules.$inferSelect): AutomationRule {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    trigger: row.trigger as TriggerKind,
    condition: row.condition,
    thresholdDays: row.thresholdDays,
    action: row.action as AutomationRule["action"],
    actionNote: row.actionNote,
    active: row.active,
    createdByActorId: row.createdByActorId,
    createdAt: iso(row.createdAt) ?? nowIso(),
    updatedAt: iso(row.updatedAt) ?? nowIso(),
  }
}

function runRow(row: typeof crmRuns.$inferSelect): AutomationRun {
  return {
    id: row.id,
    ruleId: row.ruleId,
    ruleName: row.ruleName,
    companyId: row.companyId,
    firedAt: iso(row.firedAt) ?? nowIso(),
    targetId: row.targetId,
    targetLabel: row.targetLabel,
    summary: row.summary,
    result: row.result as AutomationRun["result"],
  }
}

/* ------------------------------------------------------------------ */
/* Seeding                                                             */
/* ------------------------------------------------------------------ */

export async function ensureCrmSeed() {
  await migrateCrm()
  try {
    return await seedCrm()
  } catch {
    // A seed failure must not take the desk down; an empty desk is honest.
    return { seeded: false }
  }
}

/* ------------------------------------------------------------------ */
/* Scope helpers                                                       */
/* ------------------------------------------------------------------ */

/**
 * The companies a principal may read, or `null` for every company.
 *
 * The CRM keeps no holdco-level account or deal, so a member with no company sees
 * nothing at all rather than the whole book — the `[]` scope is honoured by every
 * query in this module.
 */
export function crmScope(principal: Principal) {
  return companyScope(principal)
}

/** Narrow a company id a caller supplied to one the principal may actually write. */
export function resolveWriteCompany(principal: Principal, requested: string | null | undefined) {
  const scope = crmScope(principal)
  if (scope === null) {
    if (!requested) throw badRequest("A company is required for a CRM record.")
    return requested
  }
  if (!requested) {
    if (scope.length === 1) return scope[0]
    throw badRequest("A company is required for a CRM record.")
  }
  if (!scope.includes(requested)) throw forbidden("That company is outside your access.")
  return requested
}

/** Guard one row a caller named by id. */
function assertRowCompany(principal: Principal, companyId: string) {
  if (!canSeeCompany(principal, companyId)) throw forbidden("That record belongs to another company.")
}

/* ------------------------------------------------------------------ */
/* The snapshot                                                        */
/* ------------------------------------------------------------------ */

export interface CrmCompany {
  id: string
  name: string
  code: string
}

export interface CrmSeat {
  actorId: string
  name: string
  kind: "human" | "agent"
  jobTitle: string
  status: string
  companyIds: string[]
  quota: number
}

export interface CrmMetrics {
  totals: ReturnType<typeof pipelineTotals>
  stages: StageRollup[]
  winRate: number | null
  cycleDays: number | null
  forecast: MonthForecast[]
  atRiskRenewals: number
  accountsByLifecycle: { lifecycle: LifecycleStage; count: number; arr: number }[]
  boardByStatus: { status: WorkStatus; count: number }[]
  capacity: CapacityRow[]
  leaders: LeaderRow[]
  staleDeals: number
  blockedItems: number
  overdueItems: number
}

export interface CrmSnapshot {
  holdcoWide: boolean
  /** The companies this session may read. Never `null` for a member. */
  scope: string[] | null
  companies: CrmCompany[]
  seats: CrmSeat[]
  accounts: Account[]
  contacts: Contact[]
  deals: Deal[]
  activity: ActivityEntry[]
  board: BoardItem[]
  rules: AutomationRule[]
  runs: AutomationRun[]
  metrics: CrmMetrics
  asOf: string
  today: string
}

/**
 * The roster the CRM draws, with memberships and quotas.
 *
 * Narrowed by the same rule the ops roster uses: a member sees the people and
 * agents on their own companies, plus themselves. A holdco-wide session sees
 * everyone, which is what makes the agent oversight a cross-company view.
 */
async function seatRows(principal: Principal): Promise<CrmSeat[]> {
  const db = await getDb()
  const rows = await db.select().from(actors).orderBy(actors.name)
  const memberRows = await db.select().from(memberships)
  const quotaRows = await db.select().from(crmQuotas)
  const quotaFor = new Map(quotaRows.map((row) => [row.actorId, row.quota]))
  const companiesFor = new Map<string, string[]>()
  for (const row of memberRows) {
    const list = companiesFor.get(row.actorId) ?? []
    list.push(row.companyId)
    companiesFor.set(row.actorId, list)
  }
  const scope = crmScope(principal)
  return rows
    .filter((row) => !row.archivedAt)
    .map((row) => ({
      actorId: row.id,
      name: row.name,
      kind: row.kind === "agent" ? ("agent" as const) : ("human" as const),
      jobTitle: row.jobTitle,
      status: row.status,
      companyIds: companiesFor.get(row.id) ?? [],
      quota: quotaFor.get(row.id) ?? 0,
    }))
    .filter((seat) => {
      if (scope === null) return true
      if (seat.actorId === principal.actorId) return true
      return seat.companyIds.some((id) => scope.includes(id))
    })
}

/**
 * The whole desk for one principal.
 *
 * Read in one pass and narrowed in SQL, so a member's request never loads another
 * company's rows even into memory. The metrics are computed from the already
 * narrowed rows, which is why a member's weighted pipeline is their own company's
 * and not a slice of the holdco figure.
 */
export async function readCrm(principal: Principal, options: { companyId?: string | null } = {}): Promise<CrmSnapshot> {
  await ensureCrmSeed()
  const db = await getDb()
  const scope = crmScope(principal)
  const focus = options.companyId ?? null
  if (focus && !canSeeCompany(principal, focus)) throw forbidden("That company is outside your access.")

  const accountRows = await db
    .select()
    .from(crmAccounts)
    .where(focus ? eq(crmAccounts.companyId, focus) : scope === null ? undefined : inArray(crmAccounts.companyId, scope))
  const dealRows = await db
    .select()
    .from(crmDeals)
    .where(focus ? eq(crmDeals.companyId, focus) : scope === null ? undefined : inArray(crmDeals.companyId, scope))
  const boardRows = await db
    .select()
    .from(crmBoard)
    .where(focus ? eq(crmBoard.companyId, focus) : scope === null ? undefined : inArray(crmBoard.companyId, scope))
  const activityRows = await db
    .select()
    .from(crmActivity)
    .where(focus ? eq(crmActivity.companyId, focus) : scope === null ? undefined : inArray(crmActivity.companyId, scope))
    .orderBy(desc(crmActivity.at))
  const contactRows = await db
    .select()
    .from(crmContacts)
    .where(focus ? eq(crmContacts.companyId, focus) : scope === null ? undefined : inArray(crmContacts.companyId, scope))

  /**
   * Rules are narrowed differently from every other table, and deliberately so.
   * A holdco-wide rule (no company) is the owner's oversight of the whole group; a
   * member must not learn that it exists. A member therefore reads only the rules
   * written against their own company.
   */
  const ruleRows =
    scope === null
      ? await db
          .select()
          .from(crmRules)
          .where(focus ? or(eq(crmRules.companyId, focus), isNull(crmRules.companyId)) : undefined)
      : await db
          .select()
          .from(crmRules)
          .where(focus ? and(eq(crmRules.companyId, focus), inArray(crmRules.companyId, scope)) : inArray(crmRules.companyId, scope))

  const ruleIds = ruleRows.map((row) => row.id)
  const runRows = ruleIds.length
    ? await db.select().from(crmRuns).where(inArray(crmRuns.ruleId, ruleIds)).orderBy(desc(crmRuns.firedAt)).limit(200)
    : []

  const accounts = accountRows.map(accountRow)
  const deals = dealRows.map(dealRow)
  const board = boardRows.map(boardRow)
  const activity = activityRows.map(activityRow)
  const contacts = contactRows.map(contactRow)
  const rules = ruleRows.map(ruleRow)
  const runs = runRows.map(runRow)

  const seats = await seatRows(principal)
  const named = new Set<string>()
  for (const row of [...accounts, ...deals, ...board]) if (row.ownerActorId) named.add(row.ownerActorId)

  const now = new Date()
  const nowValue = now.toISOString()

  const capacitySeats = seats
    .filter((seat) => named.has(seat.actorId) || seat.quota > 0)
    .map((seat) => ({ actorId: seat.actorId, name: seat.name, kind: seat.kind, companyId: seat.companyIds[0] ?? null }))

  const leaderSeats = seats
    .filter((seat) => seat.quota > 0 || named.has(seat.actorId))
    .map((seat) => ({ actorId: seat.actorId, name: seat.name, kind: seat.kind, quota: seat.quota }))

  const metrics: CrmMetrics = {
    totals: pipelineTotals(deals),
    stages: stageRollup(deals),
    winRate: winRate(deals),
    cycleDays: averageCycleDays(deals),
    forecast: monthlyForecast(deals),
    atRiskRenewals: accounts.filter((account) => isAtRiskRenewal(account, now)).length,
    accountsByLifecycle: [
      "prospect",
      "active",
      "expansion",
      "at_risk",
      "churned",
    ].map((lifecycle) => {
      const rows = accounts.filter((account) => account.lifecycle === lifecycle)
      return { lifecycle: lifecycle as LifecycleStage, count: rows.length, arr: rows.reduce((sum, account) => sum + account.arr, 0) }
    }),
    boardByStatus: ["on_track", "in_progress", "needs_review", "waiting", "at_risk", "blocked", "done"].map((status) => ({
      status: status as WorkStatus,
      count: board.filter((item) => item.status === status).length,
    })),
    capacity: capacityRollup(board, capacitySeats, now).sort(
      (left, right) => right.blocked - left.blocked || right.overdue - left.overdue || right.activeLoad - left.activeLoad,
    ),
    leaders: leaderboard(deals, leaderSeats, activity),
    staleDeals: deals.filter((deal) => isStaleDeal(deal, now)).length,
    blockedItems: board.filter((item) => item.status === "blocked").length,
    overdueItems: board.filter((item) => isOverdue(item.dueDate, now, item.status)).length,
  }

  const companyIds = new Set<string>()
  for (const row of [...accounts, ...deals, ...board]) companyIds.add(row.companyId)
  for (const rule of rules) if (rule.companyId) companyIds.add(rule.companyId)
  if (focus) companyIds.add(focus)
  for (const id of scope ?? []) companyIds.add(id)

  return {
    holdcoWide: isHoldcoWide(principal),
    scope,
    companies: [...companyIds].sort().map((id) => ({ id, name: companyName(id), code: companyCode(id) })),
    seats,
    accounts,
    contacts,
    deals,
    activity,
    board,
    rules,
    runs,
    metrics,
    asOf: nowValue.slice(0, 10),
    today: nowValue.slice(0, 10),
  }
}

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

export interface AccountInput {
  companyId?: string | null
  name?: string
  segment?: string
  lifecycle?: string
  health?: string
  healthScore?: number
  acv?: number
  arr?: number
  renewalDate?: string | null
  ownerActorId?: string | null
  industry?: string
  notes?: string
}

function clampScore(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value)))
}

export async function createAccount(principal: Principal, input: AccountInput): Promise<Account> {
  await ensureCrmSeed()
  const companyId = resolveWriteCompany(principal, input.companyId)
  const name = input.name?.trim()
  if (!name) throw badRequest("An account needs a name.")
  const db = await getDb()
  const id = newId("ca")
  const now = new Date()
  await db.insert(crmAccounts).values({
    id,
    companyId,
    name,
    segment: input.segment?.trim() ?? "",
    lifecycle: isLifecycle(input.lifecycle) ? input.lifecycle : "prospect",
    health: isHealth(input.health) ? input.health : "healthy",
    healthScore: clampScore(input.healthScore ?? 70),
    acv: Math.max(0, Math.round(input.acv ?? 0)),
    arr: Math.max(0, Math.round(input.arr ?? 0)),
    renewalDate: input.renewalDate ?? null,
    ownerActorId: input.ownerActorId ?? principal.actorId,
    industry: input.industry?.trim() ?? "",
    notes: input.notes?.trim() ?? "",
    createdAt: now,
    updatedAt: now,
  })
  const [row] = await db.select().from(crmAccounts).where(eq(crmAccounts.id, id))
  return accountRow(row)
}

export async function updateAccount(principal: Principal, id: string, input: AccountInput): Promise<Account> {
  await ensureCrmSeed()
  const db = await getDb()
  const [existing] = await db.select().from(crmAccounts).where(eq(crmAccounts.id, id))
  if (!existing) throw notFound("That account is not on the CRM.")
  assertRowCompany(principal, existing.companyId)
  const patch: Partial<typeof crmAccounts.$inferInsert> = { updatedAt: new Date() }
  if (input.name !== undefined) {
    if (!input.name.trim()) throw badRequest("An account needs a name.")
    patch.name = input.name.trim()
  }
  if (input.segment !== undefined) patch.segment = input.segment.trim()
  if (input.lifecycle !== undefined) {
    if (!isLifecycle(input.lifecycle)) throw badRequest("That is not a lifecycle stage.")
    patch.lifecycle = input.lifecycle
  }
  if (input.health !== undefined) {
    if (!isHealth(input.health)) throw badRequest("That is not a health reading.")
    patch.health = input.health
  }
  if (input.healthScore !== undefined) patch.healthScore = clampScore(input.healthScore)
  if (input.acv !== undefined) patch.acv = Math.max(0, Math.round(input.acv))
  if (input.arr !== undefined) patch.arr = Math.max(0, Math.round(input.arr))
  if (input.renewalDate !== undefined) patch.renewalDate = input.renewalDate || null
  if (input.ownerActorId !== undefined) patch.ownerActorId = input.ownerActorId
  if (input.industry !== undefined) patch.industry = input.industry.trim()
  if (input.notes !== undefined) patch.notes = input.notes
  await db.update(crmAccounts).set(patch).where(eq(crmAccounts.id, id))
  const [row] = await db.select().from(crmAccounts).where(eq(crmAccounts.id, id))
  return accountRow(row)
}

/* ------------------------------------------------------------------ */
/* Deals                                                               */
/* ------------------------------------------------------------------ */

export interface DealInput {
  companyId?: string | null
  accountId?: string | null
  accountName?: string
  name?: string
  stage?: string
  amount?: number
  ownerActorId?: string | null
  nextStep?: string
  expectedClose?: string | null
}

export async function createDeal(principal: Principal, input: DealInput): Promise<Deal> {
  await ensureCrmSeed()
  const name = input.name?.trim()
  if (!name) throw badRequest("A deal needs a name.")
  const db = await getDb()
  let accountName = input.accountName?.trim() ?? ""
  let companyId = input.companyId ?? null
  if (input.accountId) {
    const [account] = await db.select().from(crmAccounts).where(eq(crmAccounts.id, input.accountId))
    if (!account) throw notFound("That account is not on the CRM.")
    assertRowCompany(principal, account.companyId)
    if (!companyId) companyId = account.companyId
    if (companyId !== account.companyId) throw badRequest("The account belongs to another company.")
    if (!accountName) accountName = account.name
  }
  const resolved = resolveWriteCompany(principal, companyId)
  if (!accountName) throw badRequest("A deal needs an account name.")
  const stage: DealStage = isStage(input.stage) ? input.stage : "lead"
  const now = new Date()
  const id = newId("cd")
  await db.insert(crmDeals).values({
    id,
    companyId: resolved,
    accountId: input.accountId ?? null,
    accountName,
    name,
    stage,
    amount: Math.max(0, Math.round(input.amount ?? 0)),
    probability: -1,
    ownerActorId: input.ownerActorId ?? principal.actorId,
    nextStep: input.nextStep?.trim() ?? "",
    expectedClose: input.expectedClose ?? null,
    createdAt: now,
    updatedAt: now,
    closedAt: stage === "won" || stage === "lost" ? now : null,
    touchedAt: now,
  })
  const [row] = await db.select().from(crmDeals).where(eq(crmDeals.id, id))
  return dealRow(row)
}

export async function updateDeal(principal: Principal, id: string, input: DealInput): Promise<Deal> {
  await ensureCrmSeed()
  const db = await getDb()
  const [existing] = await db.select().from(crmDeals).where(eq(crmDeals.id, id))
  if (!existing) throw notFound("That deal is not on the CRM.")
  assertRowCompany(principal, existing.companyId)
  const patch: Partial<typeof crmDeals.$inferInsert> = { updatedAt: new Date() }
  let touched = false
  if (input.name !== undefined) {
    if (!input.name.trim()) throw badRequest("A deal needs a name.")
    patch.name = input.name.trim()
  }
  if (input.accountName !== undefined) patch.accountName = input.accountName.trim()
  if (input.amount !== undefined) patch.amount = Math.max(0, Math.round(input.amount))
  if (input.ownerActorId !== undefined) patch.ownerActorId = input.ownerActorId
  if (input.nextStep !== undefined) {
    patch.nextStep = input.nextStep
    // A next step written is a touch: the stale clock resets when someone does work.
    if (input.nextStep !== existing.nextStep) touched = true
  }
  if (input.expectedClose !== undefined) patch.expectedClose = input.expectedClose || null
  if (input.stage !== undefined) {
    if (!isStage(input.stage)) throw badRequest("That is not a pipeline stage.")
    patch.stage = input.stage
    const closing = input.stage === "won" || input.stage === "lost"
    patch.closedAt = closing ? new Date() : null
    touched = true
  }
  if (touched) patch.touchedAt = new Date()
  await db.update(crmDeals).set(patch).where(eq(crmDeals.id, id))
  const [row] = await db.select().from(crmDeals).where(eq(crmDeals.id, id))
  return dealRow(row)
}

/**
 * Move a deal to a stage — the drag-and-drop write.
 *
 * Kept apart from `updateDeal` because a move always resets the stale clock and
 * always stamps a close, which is the whole meaning of a stage change.
 */
export async function moveDeal(principal: Principal, id: string, stage: string): Promise<Deal> {
  if (!isStage(stage)) throw badRequest("That is not a pipeline stage.")
  await ensureCrmSeed()
  const db = await getDb()
  const [existing] = await db.select().from(crmDeals).where(eq(crmDeals.id, id))
  if (!existing) throw notFound("That deal is not on the CRM.")
  assertRowCompany(principal, existing.companyId)
  const now = new Date()
  const closing = stage === "won" || stage === "lost"
  await db
    .update(crmDeals)
    .set({ stage, closedAt: closing ? now : null, touchedAt: now, updatedAt: now })
    .where(eq(crmDeals.id, id))
  const [row] = await db.select().from(crmDeals).where(eq(crmDeals.id, id))
  return dealRow(row)
}

/* ------------------------------------------------------------------ */
/* Activity                                                            */
/* ------------------------------------------------------------------ */

export interface ActivityInput {
  companyId?: string | null
  accountId?: string | null
  dealId?: string | null
  kind?: string
  subject?: string
  body?: string
  at?: string | null
}

export async function logActivity(principal: Principal, input: ActivityInput): Promise<ActivityEntry> {
  await ensureCrmSeed()
  const db = await getDb()
  let companyId = input.companyId ?? null
  if (input.dealId) {
    const [deal] = await db.select().from(crmDeals).where(eq(crmDeals.id, input.dealId))
    if (!deal) throw notFound("That deal is not on the CRM.")
    assertRowCompany(principal, deal.companyId)
    companyId = deal.companyId
  } else if (input.accountId) {
    const [account] = await db.select().from(crmAccounts).where(eq(crmAccounts.id, input.accountId))
    if (!account) throw notFound("That account is not on the CRM.")
    assertRowCompany(principal, account.companyId)
    companyId = account.companyId
  }
  const resolved = resolveWriteCompany(principal, companyId)
  const kind: ActivityKind = isActivityKind(input.kind) ? input.kind : "note"
  const at = input.at ? new Date(input.at) : new Date()
  const id = newId("cx")
  await db.insert(crmActivity).values({
    id,
    companyId: resolved,
    accountId: input.accountId ?? null,
    dealId: input.dealId ?? null,
    kind,
    subject: input.subject?.trim() ?? "",
    body: input.body?.trim() ?? "",
    actorActorId: principal.actorId,
    at,
    createdAt: new Date(),
  })
  // A touch against a deal resets its stale clock, which is the point of the
  // quick-log composer.
  if (input.dealId) {
    await db.update(crmDeals).set({ touchedAt: new Date(), updatedAt: new Date() }).where(eq(crmDeals.id, input.dealId))
  }
  const [row] = await db.select().from(crmActivity).where(eq(crmActivity.id, id))
  return activityRow(row)
}

/* ------------------------------------------------------------------ */
/* Team and agent board                                                */
/* ------------------------------------------------------------------ */

export interface BoardInput {
  companyId?: string | null
  title?: string
  detail?: string
  ownerActorId?: string | null
  status?: string
  priority?: string
  dueDate?: string | null
  progress?: number
}

export async function createBoardItem(principal: Principal, input: BoardInput): Promise<BoardItem> {
  await ensureCrmSeed()
  const title = input.title?.trim()
  if (!title) throw badRequest("A board item needs a title.")
  const companyId = resolveWriteCompany(principal, input.companyId)
  const db = await getDb()
  const status: WorkStatus = isWorkStatus(input.status) ? input.status : "in_progress"
  const now = new Date()
  const id = newId("cb")
  await db.insert(crmBoard).values({
    id,
    companyId,
    title,
    detail: input.detail?.trim() ?? "",
    ownerActorId: input.ownerActorId ?? principal.actorId,
    status,
    priority: isPriority(input.priority) ? input.priority : "medium",
    dueDate: input.dueDate ?? null,
    progress: clampScore(input.progress ?? 0),
    blockedSince: status === "blocked" ? now : null,
    createdAt: now,
    updatedAt: now,
    completedAt: status === "done" ? now : null,
  })
  const [row] = await db.select().from(crmBoard).where(eq(crmBoard.id, id))
  return boardRow(row)
}

export async function updateBoardItem(principal: Principal, id: string, input: BoardInput): Promise<BoardItem> {
  await ensureCrmSeed()
  const db = await getDb()
  const [existing] = await db.select().from(crmBoard).where(eq(crmBoard.id, id))
  if (!existing) throw notFound("That item is not on the board.")
  assertRowCompany(principal, existing.companyId)
  const patch: Partial<typeof crmBoard.$inferInsert> = { updatedAt: new Date() }
  if (input.title !== undefined) {
    if (!input.title.trim()) throw badRequest("A board item needs a title.")
    patch.title = input.title.trim()
  }
  if (input.detail !== undefined) patch.detail = input.detail
  if (input.ownerActorId !== undefined) patch.ownerActorId = input.ownerActorId
  if (input.priority !== undefined) {
    if (!isPriority(input.priority)) throw badRequest("That is not a priority.")
    patch.priority = input.priority
  }
  if (input.dueDate !== undefined) patch.dueDate = input.dueDate || null
  if (input.progress !== undefined) {
    const progress = clampScore(input.progress)
    patch.progress = progress
    // Progress to 100 is the same statement as Done, so it closes the item.
    if (progress === 100 && existing.status !== "done" && input.status === undefined) {
      patch.status = "done"
      patch.completedAt = new Date()
    }
  }
  if (input.status !== undefined) {
    if (!isWorkStatus(input.status)) throw badRequest("That is not a board status.")
    patch.status = input.status
    // The blocked clock starts when a status becomes blocked and stops when it
    // leaves, so the escalation rule measures one block rather than a lifetime.
    if (input.status === "blocked" && existing.status !== "blocked") patch.blockedSince = new Date()
    if (input.status !== "blocked") patch.blockedSince = null
    if (input.status === "done") {
      patch.completedAt = new Date()
      if (input.progress === undefined) patch.progress = 100
    } else if (existing.status === "done") {
      patch.completedAt = null
    }
  }
  await db.update(crmBoard).set(patch).where(eq(crmBoard.id, id))
  const [row] = await db.select().from(crmBoard).where(eq(crmBoard.id, id))
  return boardRow(row)
}

/** Reassign a board item, which is the one-click control on the capacity strip. */
export async function reassignBoardItem(principal: Principal, id: string, ownerActorId: string): Promise<BoardItem> {
  if (!ownerActorId) throw badRequest("Pick who takes it.")
  return updateBoardItem(principal, id, { ownerActorId })
}

/** Flag an item for CEO escalation, which stamps the time the flag was raised. */
export async function escalateBoardItem(principal: Principal, id: string, flag = true): Promise<BoardItem> {
  await ensureCrmSeed()
  const db = await getDb()
  const [existing] = await db.select().from(crmBoard).where(eq(crmBoard.id, id))
  if (!existing) throw notFound("That item is not on the board.")
  assertRowCompany(principal, existing.companyId)
  await db
    .update(crmBoard)
    .set({ escalatedAt: flag ? new Date() : null, updatedAt: new Date() })
    .where(eq(crmBoard.id, id))
  const [row] = await db.select().from(crmBoard).where(eq(crmBoard.id, id))
  return boardRow(row)
}

/* ------------------------------------------------------------------ */
/* Automations                                                         */
/* ------------------------------------------------------------------ */

export interface RuleInput {
  companyId?: string | null
  name?: string
  trigger?: string
  condition?: string
  thresholdDays?: number
  action?: string
  actionNote?: string
  active?: boolean
}

export async function createRule(principal: Principal, input: RuleInput): Promise<AutomationRule> {
  await ensureCrmSeed()
  const name = input.name?.trim()
  if (!name) throw badRequest("A rule needs a name.")
  if (!isTrigger(input.trigger)) throw badRequest("That is not a trigger.")
  if (!isAction(input.action)) throw badRequest("That is not an action.")
  /**
   * A holdco-wide rule is an owner's instrument. A member may write only against
   * their own company: naming `null` explicitly is refused, and an omitted company
   * resolves to the member's own scope rather than widening to the group.
   */
  let companyId: string | null
  if (input.companyId === undefined) {
    companyId = isHoldcoWide(principal) ? null : resolveWriteCompany(principal, null)
  } else if (input.companyId === null) {
    if (!isHoldcoWide(principal)) throw forbidden("A holdco-wide rule is the owner's to write.")
    companyId = null
  } else {
    companyId = resolveWriteCompany(principal, input.companyId)
  }
  const db = await getDb()
  const id = newId("cr")
  const now = new Date()
  await db.insert(crmRules).values({
    id,
    companyId,
    name,
    trigger: input.trigger,
    condition: input.condition?.trim() ?? "",
    thresholdDays: Math.max(0, Math.round(input.thresholdDays ?? 0)),
    action: input.action,
    actionNote: input.actionNote?.trim() ?? "",
    active: input.active ?? true,
    createdByActorId: principal.actorId,
    createdAt: now,
    updatedAt: now,
  })
  const [row] = await db.select().from(crmRules).where(eq(crmRules.id, id))
  return ruleRow(row)
}

async function ruleForWrite(principal: Principal, id: string) {
  const db = await getDb()
  const [existing] = await db.select().from(crmRules).where(eq(crmRules.id, id))
  if (!existing) throw notFound("That rule is not on the desk.")
  if (existing.companyId) assertRowCompany(principal, existing.companyId)
  else if (!isHoldcoWide(principal)) throw forbidden("A holdco-wide rule is the owner's to change.")
  return existing
}

export async function updateRule(principal: Principal, id: string, input: RuleInput): Promise<AutomationRule> {
  await ensureCrmSeed()
  await ruleForWrite(principal, id)
  const patch: Partial<typeof crmRules.$inferInsert> = { updatedAt: new Date() }
  if (input.name !== undefined) {
    if (!input.name.trim()) throw badRequest("A rule needs a name.")
    patch.name = input.name.trim()
  }
  if (input.trigger !== undefined) {
    if (!isTrigger(input.trigger)) throw badRequest("That is not a trigger.")
    patch.trigger = input.trigger
  }
  if (input.condition !== undefined) patch.condition = input.condition.trim()
  if (input.thresholdDays !== undefined) patch.thresholdDays = Math.max(0, Math.round(input.thresholdDays))
  if (input.action !== undefined) {
    if (!isAction(input.action)) throw badRequest("That is not an action.")
    patch.action = input.action
  }
  if (input.actionNote !== undefined) patch.actionNote = input.actionNote
  if (input.active !== undefined) patch.active = input.active
  const db = await getDb()
  await db.update(crmRules).set(patch).where(eq(crmRules.id, id))
  const [row] = await db.select().from(crmRules).where(eq(crmRules.id, id))
  return ruleRow(row)
}

export async function deleteRule(principal: Principal, id: string): Promise<{ deleted: string }> {
  await ensureCrmSeed()
  await ruleForWrite(principal, id)
  const db = await getDb()
  await db.delete(crmRules).where(eq(crmRules.id, id))
  return { deleted: id }
}

/**
 * Run one rule and write the log.
 *
 * The evaluation is pure (`evaluateRule`); this is the part that persists. Each
 * matched row becomes a run line, and a rule that matched nothing writes a single
 * `skipped` line so the log never looks like the button did nothing.
 */
export async function runRule(principal: Principal, id: string): Promise<{ runs: AutomationRun[]; hits: number }> {
  await ensureCrmSeed()
  const existing = await ruleForWrite(principal, id)
  const rule = ruleRow(existing)
  const snapshot = await readCrm(principal, { companyId: rule.companyId })
  const hits = evaluateRule(rule, {
    accounts: snapshot.accounts,
    deals: snapshot.deals,
    boardItems: snapshot.board,
    now: new Date(),
  })
  const db = await getDb()
  const written: AutomationRun[] = []
  const stamp = new Date()
  if (!hits.length) {
    const run: AutomationRun = {
      id: newId("crn"),
      ruleId: rule.id,
      ruleName: rule.name,
      companyId: rule.companyId,
      firedAt: stamp.toISOString(),
      targetId: null,
      targetLabel: "",
      summary: "Nothing matched the rule on this pass.",
      result: "skipped",
    }
    await db.insert(crmRuns).values({ ...run, firedAt: stamp })
    return { runs: [run], hits: 0 }
  }
  for (const hit of hits) {
    const run: AutomationRun = {
      id: newId("crn"),
      ruleId: rule.id,
      ruleName: rule.name,
      companyId: hit.companyId,
      firedAt: stamp.toISOString(),
      targetId: hit.targetId,
      targetLabel: hit.targetLabel,
      summary: `${hit.summary} ${rule.actionNote}`.trim(),
      result: "fired",
    }
    await db.insert(crmRuns).values({ ...run, firedAt: stamp })
    written.push(run)
    await applyAction(principal, rule, hit.targetId)
  }
  return { runs: written, hits: written.length }
}

/**
 * The side effect of a fired rule.
 *
 * Only the actions that write to this desk are applied here, and each is written so
 * that running a rule twice does not create a second copy: an escalation only
 * stamps an item that is not already flagged, and a created task is keyed on the
 * rule and the target.
 */
async function applyAction(principal: Principal, rule: AutomationRule, targetId: string | null) {
  if (!targetId) return
  const db = await getDb()
  if (rule.action === "flag_escalation") {
    const [item] = await db.select().from(crmBoard).where(eq(crmBoard.id, targetId))
    if (item && !item.escalatedAt) {
      await db.update(crmBoard).set({ escalatedAt: new Date(), updatedAt: new Date() }).where(eq(crmBoard.id, targetId))
    }
    return
  }
  if (rule.action === "create_task") {
    const id = `cb_${rule.id}_${targetId}`
    const [existing] = await db.select().from(crmBoard).where(eq(crmBoard.id, id))
    if (existing) return
    const companyId = rule.companyId ?? (await companyOfTarget(db, targetId))
    if (!companyId) return
    await db
      .insert(crmBoard)
      .values({
        id,
        companyId,
        title: rule.actionNote ? rule.actionNote.slice(0, 120) : `Follow up from ${rule.name}`,
        detail: `Opened by the automation desk: ${rule.name}.`,
        ownerActorId: principal.actorId,
        status: "in_progress",
        priority: "medium",
        progress: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoNothing()
  }
}

async function companyOfTarget(db: Awaited<ReturnType<typeof getDb>>, targetId: string) {
  const [deal] = await db.select().from(crmDeals).where(eq(crmDeals.id, targetId))
  if (deal) return deal.companyId
  const [account] = await db.select().from(crmAccounts).where(eq(crmAccounts.id, targetId))
  if (account) return account.companyId
  const [item] = await db.select().from(crmBoard).where(eq(crmBoard.id, targetId))
  return item?.companyId ?? null
}

/** Run every active rule this principal can see, which is the desk's "run all". */
export async function runAllRules(principal: Principal): Promise<{ runs: AutomationRun[]; hits: number }> {
  const snapshot = await readCrm(principal)
  const runs: AutomationRun[] = []
  let hits = 0
  for (const rule of snapshot.rules.filter((row) => row.active)) {
    const result = await runRule(principal, rule.id)
    runs.push(...result.runs)
    hits += result.hits
  }
  return { runs, hits }
}

/* ------------------------------------------------------------------ */
/* Parsing                                                             */
/* ------------------------------------------------------------------ */

const text = (value: unknown) => (typeof value === "string" ? value : undefined)
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined)

export function parseAccountInput(body: Record<string, unknown>): AccountInput {
  const input: AccountInput = {}
  if (body.companyId === null) input.companyId = null
  else if (text(body.companyId) !== undefined) input.companyId = text(body.companyId)
  if (text(body.name) !== undefined) input.name = text(body.name)
  if (text(body.segment) !== undefined) input.segment = text(body.segment)
  if (text(body.lifecycle) !== undefined) input.lifecycle = text(body.lifecycle)
  if (text(body.health) !== undefined) input.health = text(body.health)
  if (number(body.healthScore) !== undefined) input.healthScore = number(body.healthScore)
  if (number(body.acv) !== undefined) input.acv = number(body.acv)
  if (number(body.arr) !== undefined) input.arr = number(body.arr)
  if (body.renewalDate === null) input.renewalDate = null
  else if (text(body.renewalDate) !== undefined) input.renewalDate = text(body.renewalDate)
  if (body.ownerActorId === null) input.ownerActorId = null
  else if (text(body.ownerActorId) !== undefined) input.ownerActorId = text(body.ownerActorId)
  if (text(body.industry) !== undefined) input.industry = text(body.industry)
  if (text(body.notes) !== undefined) input.notes = text(body.notes)
  return input
}

export function parseDealInput(body: Record<string, unknown>): DealInput {
  const input: DealInput = {}
  if (body.companyId === null) input.companyId = null
  else if (text(body.companyId) !== undefined) input.companyId = text(body.companyId)
  if (body.accountId === null) input.accountId = null
  else if (text(body.accountId) !== undefined) input.accountId = text(body.accountId)
  if (text(body.accountName) !== undefined) input.accountName = text(body.accountName)
  if (text(body.name) !== undefined) input.name = text(body.name)
  if (text(body.stage) !== undefined) input.stage = text(body.stage)
  if (number(body.amount) !== undefined) input.amount = number(body.amount)
  if (body.ownerActorId === null) input.ownerActorId = null
  else if (text(body.ownerActorId) !== undefined) input.ownerActorId = text(body.ownerActorId)
  if (text(body.nextStep) !== undefined) input.nextStep = text(body.nextStep)
  if (body.expectedClose === null) input.expectedClose = null
  else if (text(body.expectedClose) !== undefined) input.expectedClose = text(body.expectedClose)
  return input
}

export function parseBoardInput(body: Record<string, unknown>): BoardInput {
  const input: BoardInput = {}
  if (body.companyId === null) input.companyId = null
  else if (text(body.companyId) !== undefined) input.companyId = text(body.companyId)
  if (text(body.title) !== undefined) input.title = text(body.title)
  if (text(body.detail) !== undefined) input.detail = text(body.detail)
  if (body.ownerActorId === null) input.ownerActorId = null
  else if (text(body.ownerActorId) !== undefined) input.ownerActorId = text(body.ownerActorId)
  if (text(body.status) !== undefined) input.status = text(body.status)
  if (text(body.priority) !== undefined) input.priority = text(body.priority)
  if (body.dueDate === null) input.dueDate = null
  else if (text(body.dueDate) !== undefined) input.dueDate = text(body.dueDate)
  if (number(body.progress) !== undefined) input.progress = number(body.progress)
  return input
}

export function parseRuleInput(body: Record<string, unknown>): RuleInput {
  const input: RuleInput = {}
  if (body.companyId === null) input.companyId = null
  else if (text(body.companyId) !== undefined) input.companyId = text(body.companyId)
  if (text(body.name) !== undefined) input.name = text(body.name)
  if (text(body.trigger) !== undefined) input.trigger = text(body.trigger)
  if (text(body.condition) !== undefined) input.condition = text(body.condition)
  if (number(body.thresholdDays) !== undefined) input.thresholdDays = number(body.thresholdDays)
  if (text(body.action) !== undefined) input.action = text(body.action)
  if (text(body.actionNote) !== undefined) input.actionNote = text(body.actionNote)
  if (typeof body.active === "boolean") input.active = body.active
  return input
}

export function parseActivityInput(body: Record<string, unknown>): ActivityInput {
  const input: ActivityInput = {}
  if (body.companyId === null) input.companyId = null
  else if (text(body.companyId) !== undefined) input.companyId = text(body.companyId)
  if (body.accountId === null) input.accountId = null
  else if (text(body.accountId) !== undefined) input.accountId = text(body.accountId)
  if (body.dealId === null) input.dealId = null
  else if (text(body.dealId) !== undefined) input.dealId = text(body.dealId)
  if (text(body.kind) !== undefined) input.kind = text(body.kind)
  if (text(body.subject) !== undefined) input.subject = text(body.subject)
  if (text(body.body) !== undefined) input.body = text(body.body)
  if (text(body.at) !== undefined) input.at = text(body.at)
  return input
}
