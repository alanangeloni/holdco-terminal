import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksAccounts,
  booksBudgetLines,
  booksBudgets,
  booksCompanies,
  booksCustomers,
  booksDimensions,
  booksExpenses,
  booksInvoices,
  booksItems,
  booksDocLines,
  booksJournalLines,
  booksJournals,
  booksTaxRates,
  booksVendors,
  booksBills,
} from "@/lib/db/books-schema"
import { assertBooksCompany, assertConsolidated, booksCompanyScope, booksError } from "@/lib/books/access"
import { migrateBooks } from "@/lib/books/migrate"
import { periodEnd, periodOf, periodStart, roundHalfUp, shiftPeriod, zero } from "@/lib/books/money"
import type { Principal } from "@/lib/ops/access"
import { CASH_FLOW_BY_SUBTYPE, NORMAL_BALANCE, PNL_TYPES, type AccountSubtype, type AccountType } from "@/lib/books/types"

/**
 * The typed read API for Books. Every figure a screen or a downstream desk shows
 * comes from a function in this file, so the ledger is computed once and the same
 * way everywhere. Each entry point takes a principal and narrows on the wall
 * before a single row is read.
 *
 * Only `posted` journals count. A voided entry and a draft are both invisible to
 * a balance, which is what makes "void instead of delete" mean something.
 */

export interface Scope {
  /** `null` means every company the principal may read. */
  companyIds: string[] | null
}

export interface ReportScope {
  companyIds: string[]
  consolidated: boolean
  currency: string
}

/**
 * Resolve a requested scope against the wall. A member asking for a consolidated
 * view is refused rather than silently narrowed, because a consolidated number
 * that quietly means one company is a lie.
 */
export async function resolveScope(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean } = {},
): Promise<ReportScope> {
  await migrateBooks()
  const visible = await booksCompanyScope(principal)
  if (options.consolidated) {
    assertConsolidated(principal)
    const db = await getDb()
    const rows = await db.select().from(booksCompanies).orderBy(asc(booksCompanies.name))
    const ids = visible === null ? rows.map((row) => row.id) : rows.filter((row) => visible.includes(row.id)).map((row) => row.id)
    if (!ids.length) throw booksError(403, "No company has been assigned to this account yet.", "no_scope")
    return { companyIds: ids, consolidated: true, currency: rows[0]?.baseCurrency ?? "USD" }
  }
  const requested = options.companyId ?? null
  if (requested) {
    await assertBooksCompany(principal, requested)
    return { companyIds: [requested], consolidated: false, currency: "USD" }
  }
  const db = await getDb()
  const rows = await db.select().from(booksCompanies).orderBy(asc(booksCompanies.name))
  const ids = visible === null ? rows.map((row) => row.id) : rows.filter((row) => visible.includes(row.id)).map((row) => row.id)
  if (!ids.length) throw booksError(403, "No company has been assigned to this account yet.", "no_scope")
  return { companyIds: ids, consolidated: ids.length > 1, currency: rows[0]?.baseCurrency ?? "USD" }
}

/* ------------------------------------------------------------------ */
/* Raw line reads                                                      */
/* ------------------------------------------------------------------ */

interface LineRow {
  companyId: string
  accountId: string
  debit: number
  credit: number
  date: string
  period: string
  journalId: string
  journalNumber: string
  memo: string
  lineMemo: string
  source: string
  customerId: string | null
  vendorId: string | null
  itemId: string | null
  projectId: string | null
  classId: string | null
}

async function linesFor(
  companyIds: string[],
  options: { from?: string; to?: string; includeDrafts?: boolean; excludeClosing?: boolean },
): Promise<LineRow[]> {
  if (!companyIds.length) return []
  const db = await getDb()
  const clauses = [inArray(booksJournals.companyId, companyIds)]
  clauses.push(options.includeDrafts ? sql`${booksJournals.status} <> 'voided'` : eq(booksJournals.status, "posted"))
  if (options.from) clauses.push(sql`${booksJournals.date} >= ${options.from}`)
  if (options.to) clauses.push(sql`${booksJournals.date} <= ${options.to}`)
  /**
   * The year-end closing entry is a reclassification inside equity, not activity. It
   * is therefore excluded from the income statement — a P&L for a closed year still
   * reports that year's revenue and cost — while every balance and the trial balance
   * still include it, so the P&L accounts really do net to zero and the profit really
   * does sit in retained earnings.
   */
  if (options.excludeClosing) clauses.push(sql`${booksJournals.source} <> 'closing'`)
  const rows = await db
    .select({
      companyId: booksJournalLines.companyId,
      accountId: booksJournalLines.accountId,
      debit: booksJournalLines.debit,
      credit: booksJournalLines.credit,
      date: booksJournals.date,
      period: booksJournals.period,
      journalId: booksJournals.id,
      journalNumber: booksJournals.number,
      memo: booksJournals.memo,
      lineMemo: booksJournalLines.memo,
      source: booksJournals.source,
      customerId: booksJournalLines.customerId,
      vendorId: booksJournalLines.vendorId,
      itemId: booksJournalLines.itemId,
      projectId: booksJournalLines.projectId,
      classId: booksJournalLines.classId,
    })
    .from(booksJournalLines)
    .innerJoin(booksJournals, eq(booksJournalLines.journalId, booksJournals.id))
    .where(and(...clauses))
    .orderBy(asc(booksJournals.date), asc(booksJournals.number))
  return rows.map((row) => ({
    ...row,
    debit: Number(row.debit),
    credit: Number(row.credit),
  }))
}

export async function accountIndex(companyIds: string[]) {
  if (!companyIds.length) return new Map<string, AccountMeta>()
  const db = await getDb()
  const rows = await db.select().from(booksAccounts).where(inArray(booksAccounts.companyId, companyIds))
  const map = new Map<string, AccountMeta>()
  for (const row of rows) {
    map.set(row.id, {
      id: row.id,
      companyId: row.companyId,
      code: row.code,
      name: row.name,
      type: row.type as AccountType,
      subtype: row.subtype as AccountSubtype,
      isBankAccount: row.isBankAccount,
    })
  }
  return map
}

export interface AccountMeta {
  id: string
  companyId: string
  code: string
  name: string
  type: AccountType
  subtype: AccountSubtype
  isBankAccount: boolean
}

/* ------------------------------------------------------------------ */
/* Trial balance                                                       */
/* ------------------------------------------------------------------ */

export interface TrialBalanceRow {
  accountId: string
  code: string
  name: string
  type: AccountType
  subtype: AccountSubtype
  debit: number
  credit: number
  /** Signed in the account's normal direction. */
  balance: number
}

export interface TrialBalance {
  asOf: string
  from: string | null
  rows: TrialBalanceRow[]
  totalDebit: number
  totalCredit: number
  /** Signed net across every account. Must be zero when the books balance. */
  net: number
  balanced: boolean
}

/**
 * Trial balance as of a date, optionally only the movement since `from`.
 *
 * The debit and credit columns are the raw side totals, so `totalDebit` equals
 * `totalCredit` for any set of balanced journals — that equality is the test the
 * suite asserts, not a rounded comparison.
 */
export async function trialBalance(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; asOf: string; from?: string | null },
): Promise<TrialBalance> {
  const scope = await resolveScope(principal, options)
  const lines = await linesFor(scope.companyIds, { from: options.from ?? undefined, to: periodEnd(periodOf(options.asOf)) })
  const accounts = await accountIndex(scope.companyIds)
  const byAccount = new Map<string, { debit: number; credit: number }>()
  for (const line of lines) {
    const entry = byAccount.get(line.accountId) ?? { debit: 0, credit: 0 }
    entry.debit += line.debit
    entry.credit += line.credit
    byAccount.set(line.accountId, entry)
  }
  const rows: TrialBalanceRow[] = []
  for (const [accountId, entry] of byAccount) {
    const meta = accounts.get(accountId)
    if (!meta) continue
    const sign = NORMAL_BALANCE[meta.type] === "debit" ? 1 : -1
    rows.push({
      accountId,
      code: meta.code,
      name: meta.name,
      type: meta.type,
      subtype: meta.subtype,
      debit: entry.debit,
      credit: entry.credit,
      // `|| 0` keeps a fully reversed account printing `0`, never `-0`.
      balance: sign * (entry.debit - entry.credit) || 0,
    })
  }
  rows.sort((a, b) => a.code.localeCompare(b.code))
  const totalDebit = rows.reduce((sum, row) => sum + row.debit, 0)
  const totalCredit = rows.reduce((sum, row) => sum + row.credit, 0)
  return {
    asOf: options.asOf,
    from: options.from ?? null,
    rows,
    totalDebit,
    totalCredit,
    net: totalDebit - totalCredit,
    balanced: totalDebit === totalCredit,
  }
}

/* ------------------------------------------------------------------ */
/* Balances                                                            */
/* ------------------------------------------------------------------ */

export interface BalanceSet {
  companyIds: string[]
  asOf: string
  /** Debit-minus-credit per account id. */
  byAccount: Map<string, number>
  accounts: Map<string, AccountMeta>
}

/** Cumulative debit-minus-credit per account through the end of `asOf`. */
export async function balancesAt(companyIds: string[], asOf: string): Promise<BalanceSet> {
  const lines = await linesFor(companyIds, { to: periodEnd(periodOf(asOf)) })
  const accounts = await accountIndex(companyIds)
  const byAccount = new Map<string, number>()
  for (const line of lines) {
    byAccount.set(line.accountId, (byAccount.get(line.accountId) ?? 0) + line.debit - line.credit)
  }
  return { companyIds, asOf, byAccount, accounts }
}

function sumByType(set: BalanceSet, types: AccountType[], direction: "debit" | "credit") {
  let total = 0
  for (const [accountId, value] of set.byAccount) {
    const meta = set.accounts.get(accountId)
    if (!meta || !types.includes(meta.type)) continue
    total += direction === "debit" ? value : -value
  }
  return total
}

/** Cumulative net income from inception through a date: revenue earned less cost incurred. */
export function netIncomeThrough(set: BalanceSet) {
  return sumByType(set, PNL_TYPES, "credit")
}

/* ------------------------------------------------------------------ */
/* Profit and loss                                                     */
/* ------------------------------------------------------------------ */

export interface PnlLine {
  accountId: string
  code: string
  name: string
  type: AccountType
  subtype: AccountSubtype
  amount: number
}

export interface PnlSection {
  key: "revenue" | "cogs" | "expense" | "other_income"
  label: string
  lines: PnlLine[]
  total: number
}

export interface ProfitAndLoss {
  from: string
  to: string
  sections: PnlSection[]
  revenue: number
  cogs: number
  grossProfit: number
  grossMargin: number
  expenses: number
  otherIncome: number
  operatingIncome: number
  netIncome: number
  netMargin: number
  comparison: ProfitAndLoss | null
}

const SECTION_LABEL: Record<PnlSection["key"], string> = {
  revenue: "Revenue",
  cogs: "Cost of revenue",
  expense: "Operating expenses",
  other_income: "Other income",
}

async function pnlFor(companyIds: string[], from: string, to: string): Promise<Omit<ProfitAndLoss, "comparison">> {
  const lines = await linesFor(companyIds, { from, to })
  const accounts = await accountIndex(companyIds)
  const totals = new Map<string, number>()
  for (const line of lines) {
    totals.set(line.accountId, (totals.get(line.accountId) ?? 0) + line.debit - line.credit)
  }
  const sections: PnlSection[] = (["revenue", "cogs", "expense", "other_income"] as const).map((key) => ({
    key,
    label: SECTION_LABEL[key],
    lines: [],
    total: 0,
  }))
  const sectionByKey = new Map(sections.map((section) => [section.key, section]))
  for (const [accountId, value] of totals) {
    const meta = accounts.get(accountId)
    if (!meta || !PNL_TYPES.includes(meta.type)) continue
    const section = sectionByKey.get(meta.type as PnlSection["key"])
    if (!section) continue
    // Revenue and other income grow on the credit side, so their movement is negated.
    const amount = zero(meta.type === "revenue" || meta.type === "other_income" ? -value : value)
    if (amount === 0) continue
    section.lines.push({ accountId, code: meta.code, name: meta.name, type: meta.type, subtype: meta.subtype, amount })
    section.total += amount
  }
  for (const section of sections) section.lines.sort((a, b) => a.code.localeCompare(b.code))
  const revenue = sections.find((section) => section.key === "revenue")?.total ?? 0
  const cogs = sections.find((section) => section.key === "cogs")?.total ?? 0
  const expenses = sections.find((section) => section.key === "expense")?.total ?? 0
  const otherIncome = sections.find((section) => section.key === "other_income")?.total ?? 0
  const grossProfit = revenue - cogs
  return {
    from,
    to,
    sections,
    revenue,
    cogs,
    grossProfit,
    grossMargin: revenue ? grossProfit / revenue : 0,
    expenses,
    otherIncome,
    operatingIncome: grossProfit - expenses,
    netIncome: grossProfit - expenses + otherIncome,
    netMargin: revenue ? (grossProfit - expenses + otherIncome) / revenue : 0,
  }
}

export async function profitAndLoss(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string; compare?: "prior_period" | "prior_year" | "none" },
): Promise<ProfitAndLoss> {
  const scope = await resolveScope(principal, options)
  const current = await pnlFor(scope.companyIds, options.from, options.to)
  let comparison: ProfitAndLoss | null = null
  if (options.compare === "prior_year") {
    const priorFrom = shiftPeriod(periodOf(options.from), -12) + "-01"
    const priorTo = periodEnd(shiftPeriod(periodOf(options.to), -12))
    comparison = { ...(await pnlFor(scope.companyIds, priorFrom, priorTo)), comparison: null }
  } else if (options.compare === "prior_period") {
    const months = monthsBetween(options.from, options.to)
    const priorTo = periodEnd(shiftPeriod(periodOf(options.from), -1))
    const priorFrom = periodStart(shiftPeriod(periodOf(options.from), -months))
    comparison = { ...(await pnlFor(scope.companyIds, priorFrom, priorTo)), comparison: null }
  }
  return { ...current, comparison }
}

function monthsBetween(from: string, to: string) {
  const start = periodOf(from)
  const end = periodOf(to)
  let count = 1
  let cursor = start
  while (cursor < end && count < 240) {
    cursor = shiftPeriod(cursor, 1)
    count += 1
  }
  return count
}

/** Monthly P&L series for a chart: one row per period with revenue, cost, and profit. */
export async function pnlSeries(principal: Principal, options: { companyId?: string | null; consolidated?: boolean; from: string; to: string }) {
  const scope = await resolveScope(principal, options)
  const periods = monthsBetween(options.from, options.to)
  const out: { period: string; revenue: number; cogs: number; expenses: number; netIncome: number }[] = []
  for (let index = 0; index < periods; index += 1) {
    const period = shiftPeriod(periodOf(options.from), index)
    if (period > periodOf(options.to)) break
    const from = index === 0 ? options.from : periodStart(period)
    const to = period === periodOf(options.to) ? options.to : periodEnd(period)
    const result = await pnlFor(scope.companyIds, from, to)
    out.push({ period, revenue: result.revenue, cogs: result.cogs, expenses: result.expenses, netIncome: result.netIncome })
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Balance sheet                                                       */
/* ------------------------------------------------------------------ */

export interface BalanceSheetSection {
  key: "asset" | "liability" | "equity"
  label: string
  lines: (PnlLine & { isContra: boolean })[]
  total: number
}

export interface BalanceSheet {
  asOf: string
  sections: BalanceSheetSection[]
  assets: number
  liabilities: number
  equity: number
  /** Equity accounts plus profit earned and not yet closed to retained earnings. */
  equityTotal: number
  netIncomeToDate: number
  liabilitiesAndEquity: number
  difference: number
  balanced: boolean
  comparison: BalanceSheet | null
}

async function balanceSheetFor(companyIds: string[], asOf: string): Promise<Omit<BalanceSheet, "comparison">> {
  const set = await balancesAt(companyIds, asOf)
  const sections: BalanceSheetSection[] = [
    { key: "asset", label: "Assets", lines: [], total: 0 },
    { key: "liability", label: "Liabilities", lines: [], total: 0 },
    { key: "equity", label: "Equity", lines: [], total: 0 },
  ]
  const byKey = new Map(sections.map((section) => [section.key, section]))
  for (const [accountId, value] of set.byAccount) {
    const meta = set.accounts.get(accountId)
    if (!meta) continue
    if (PNL_TYPES.includes(meta.type)) continue
    const section = byKey.get(meta.type === "asset" ? "asset" : meta.type === "liability" ? "liability" : "equity")
    if (!section) continue
    const normal = zero(NORMAL_BALANCE[meta.type] === "debit" ? value : -value)
    if (normal === 0) continue
    // Accumulated depreciation is a contra-asset: it carries a credit balance inside the asset section.
    const isContra = meta.type === "asset" && normal < 0
    section.lines.push({ accountId, code: meta.code, name: meta.name, type: meta.type, subtype: meta.subtype, amount: normal, isContra })
    section.total += normal
  }
  for (const section of sections) section.lines.sort((a, b) => a.code.localeCompare(b.code))
  const assets = sections[0].total
  const liabilities = sections[1].total
  const equityAccounts = sections[2].total
  const netIncomeToDate = netIncomeThrough(set)
  const equityTotal = equityAccounts + netIncomeToDate
  return {
    asOf,
    sections,
    assets,
    liabilities,
    equity: equityAccounts,
    equityTotal,
    netIncomeToDate,
    liabilitiesAndEquity: liabilities + equityTotal,
    difference: assets - (liabilities + equityTotal),
    balanced: assets === liabilities + equityTotal,
  }
}

export async function balanceSheet(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; asOf: string; compareAsOf?: string | null },
): Promise<BalanceSheet> {
  const scope = await resolveScope(principal, options)
  const current = await balanceSheetFor(scope.companyIds, options.asOf)
  const comparison = options.compareAsOf ? { ...(await balanceSheetFor(scope.companyIds, options.compareAsOf)), comparison: null } : null
  return { ...current, comparison }
}

/* ------------------------------------------------------------------ */
/* Cash flow                                                           */
/* ------------------------------------------------------------------ */

export interface CashFlowLine {
  label: string
  amount: number
}

export interface CashFlowStatement {
  from: string
  to: string
  operating: CashFlowLine[]
  operatingTotal: number
  investing: CashFlowLine[]
  investingTotal: number
  financing: CashFlowLine[]
  financingTotal: number
  netChange: number
  openingCash: number
  closingCash: number
  /** Closing minus opening. Must equal `netChange`. */
  actualChange: number
  ties: boolean
}

/**
 * The indirect cash flow statement.
 *
 * It is derived rather than plugged: start from net income, then take out the
 * movement in every non-cash balance-sheet account in the direction cash moved.
 * Because debits equal credits across the ledger, the three sections add to the
 * change in the cash accounts by construction, which is why `ties` can be a test.
 */
export async function cashFlowStatement(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string },
): Promise<CashFlowStatement> {
  const scope = await resolveScope(principal, options)
  const end = periodEnd(periodOf(options.to))
  const opening = shiftPeriod(periodOf(options.from), -1)
  const openingAsOf = opening >= "1900-01" ? periodEnd(opening) : "1900-01-31"
  const openingBalances = await balancesAt(scope.companyIds, openingAsOf)
  const lines = await linesFor(scope.companyIds, { from: options.from, to: end })
  const accounts = await accountIndex(scope.companyIds)

  const movement = new Map<string, number>()
  for (const line of lines) movement.set(line.accountId, (movement.get(line.accountId) ?? 0) + line.debit - line.credit)

  let netIncome = 0
  const operating: CashFlowLine[] = []
  const investing: CashFlowLine[] = []
  const financing: CashFlowLine[] = []
  let openingCash = 0
  let closingCash = 0

  for (const [accountId, meta] of accounts) {
    const delta = movement.get(accountId) ?? 0
    const openingValue = openingBalances.byAccount.get(accountId) ?? 0
    if (meta.subtype === "cash" || meta.subtype === "undeposited") {
      openingCash += openingValue
      closingCash += openingValue + delta
    }
    if (PNL_TYPES.includes(meta.type)) {
      // A revenue account's delta is negative (it grows on the credit side) and an
      // expense account's is positive, so `-delta` is the profit contribution in
      // both cases: revenue less cost, added up.
      netIncome += -delta
      continue
    }
    if (meta.subtype === "cash" || meta.subtype === "undeposited") continue
    if (delta === 0) continue
    const item: CashFlowLine = { label: meta.name, amount: -delta }
    const category = CASH_FLOW_BY_SUBTYPE[meta.subtype] ?? "operating"
    if (category === "investing") investing.push(item)
    else if (category === "financing") financing.push(item)
    else operating.push(item)
  }

  operating.sort((a, b) => a.label.localeCompare(b.label))
  investing.sort((a, b) => a.label.localeCompare(b.label))
  financing.sort((a, b) => a.label.localeCompare(b.label))
  const operatingTotal = netIncome + operating.reduce((sum, line) => sum + line.amount, 0)
  const investingTotal = investing.reduce((sum, line) => sum + line.amount, 0)
  const financingTotal = financing.reduce((sum, line) => sum + line.amount, 0)
  const netChange = operatingTotal + investingTotal + financingTotal
  const actualChange = closingCash - openingCash
  return {
    from: options.from,
    to: options.to,
    operating,
    operatingTotal,
    investing,
    investingTotal,
    financing,
    financingTotal,
    netChange,
    openingCash,
    closingCash,
    actualChange,
    ties: netChange === actualChange,
  }
}

/* ------------------------------------------------------------------ */
/* General ledger detail                                               */
/* ------------------------------------------------------------------ */

export interface GlDetailRow {
  journalId: string
  number: string
  date: string
  source: string
  memo: string
  accountId: string
  accountCode: string
  accountName: string
  debit: number
  credit: number
  runningBalance: number
}

export async function glDetail(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; accountId?: string | null; from: string; to: string },
): Promise<{ rows: GlDetailRow[]; opening: number; closing: number }> {
  const scope = await resolveScope(principal, options)
  const accounts = await accountIndex(scope.companyIds)
  const openingMonth = shiftPeriod(periodOf(options.from), -1)
  const openingLines = await linesFor(scope.companyIds, { to: periodEnd(openingMonth) })
  const periodLines = await linesFor(scope.companyIds, { from: options.from, to: periodEnd(periodOf(options.to)) })

  const pickType = options.accountId ? accounts.get(options.accountId)?.type : undefined
  const relevant = (accountId: string) => (options.accountId ? accountId === options.accountId : true)
  const direction = (accountId: string) => {
    const meta = accounts.get(accountId)
    if (!meta) return 1
    return NORMAL_BALANCE[meta.type] === "debit" ? 1 : -1
  }

  let opening = 0
  for (const line of openingLines) {
    if (!relevant(line.accountId)) continue
    if (!options.accountId && !PNL_TYPES.includes(accounts.get(line.accountId)?.type ?? "asset")) continue
    opening += direction(line.accountId) * (line.debit - line.credit)
  }
  let running = opening
  const rows: GlDetailRow[] = []
  for (const line of periodLines) {
    if (!relevant(line.accountId)) continue
    if (!options.accountId && !PNL_TYPES.includes(accounts.get(line.accountId)?.type ?? "asset")) continue
    const meta = accounts.get(line.accountId)
    running += direction(line.accountId) * (line.debit - line.credit)
    rows.push({
      journalId: line.journalId,
      number: line.journalNumber,
      date: line.date,
      source: line.source,
      memo: line.lineMemo || line.memo,
      accountId: line.accountId,
      accountCode: meta?.code ?? "—",
      accountName: meta?.name ?? "Unknown",
      debit: line.debit,
      credit: line.credit,
      runningBalance: running,
    })
  }
  void pickType
  return { rows, opening, closing: running }
}

/* ------------------------------------------------------------------ */
/* Aging                                                              */
/* ------------------------------------------------------------------ */

export interface AgingBucketRow {
  partyId: string
  partyName: string
  current: number
  d1_30: number
  d31_60: number
  d61_90: number
  d90_plus: number
  total: number
}

export interface AgingReport {
  asOf: string
  rows: AgingBucketRow[]
  totals: Omit<AgingBucketRow, "partyId" | "partyName">
}

const EMPTY_BUCKETS = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0, total: 0 }

function bucketFor(daysPastDue: number): keyof typeof EMPTY_BUCKETS {
  if (daysPastDue <= 0) return "current"
  if (daysPastDue <= 30) return "d1_30"
  if (daysPastDue <= 60) return "d31_60"
  if (daysPastDue <= 90) return "d61_90"
  return "d90_plus"
}

function daysPast(endDate: string, asOf: string) {
  return Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${endDate}T00:00:00Z`)) / 86_400_000)
}

/**
 * A/R aging. A document is bucketed by days past its due date at the as-of date,
 * and the amount is what is still open after payments and credit memos — never the
 * document total, which would double count anything already collected.
 */
export async function arAging(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; asOf: string },
): Promise<AgingReport> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const invoices = await db.select().from(booksInvoices).where(inArray(booksInvoices.companyId, scope.companyIds))
  const customers = await db.select().from(booksCustomers).where(inArray(booksCustomers.companyId, scope.companyIds))
  const nameById = new Map(customers.map((row) => [row.id, row.name]))
  const rows = new Map<string, AgingBucketRow>()
  for (const invoice of invoices) {
    if (invoice.status === "void" || invoice.status === "draft") continue
    if (invoice.issueDate > options.asOf) continue
    const open = Number(invoice.total) - Number(invoice.amountPaid) - Number(invoice.creditTotal)
    if (open <= 0) continue
    const key = invoice.customerId
    const row =
      rows.get(key) ??
      ({ partyId: key, partyName: nameById.get(key) ?? key, ...EMPTY_BUCKETS } as AgingBucketRow)
    row[bucketFor(daysPast(invoice.dueDate, options.asOf))] += open
    row.total += open
    rows.set(key, row)
  }
  const list = [...rows.values()].sort((a, b) => b.total - a.total)
  return { asOf: options.asOf, rows: list, totals: sumAging(list) }
}

export async function apAging(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; asOf: string },
): Promise<AgingReport> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const bills = await db.select().from(booksBills).where(inArray(booksBills.companyId, scope.companyIds))
  const vendors = await db.select().from(booksVendors).where(inArray(booksVendors.companyId, scope.companyIds))
  const nameById = new Map(vendors.map((row) => [row.id, row.name]))
  const rows = new Map<string, AgingBucketRow>()
  for (const bill of bills) {
    if (bill.status === "void" || bill.status === "draft") continue
    if (bill.issueDate > options.asOf) continue
    const open = Number(bill.total) - Number(bill.amountPaid) - Number(bill.creditTotal)
    if (open <= 0) continue
    const key = bill.vendorId
    const row =
      rows.get(key) ??
      ({ partyId: key, partyName: nameById.get(key) ?? key, ...EMPTY_BUCKETS } as AgingBucketRow)
    row[bucketFor(daysPast(bill.dueDate, options.asOf))] += open
    row.total += open
    rows.set(key, row)
  }
  const list = [...rows.values()].sort((a, b) => b.total - a.total)
  return { asOf: options.asOf, rows: list, totals: sumAging(list) }
}

function sumAging(rows: AgingBucketRow[]) {
  const totals = { ...EMPTY_BUCKETS }
  for (const row of rows) {
    totals.current += row.current
    totals.d1_30 += row.d1_30
    totals.d31_60 += row.d31_60
    totals.d61_90 += row.d61_90
    totals.d90_plus += row.d90_plus
    totals.total += row.total
  }
  return totals
}

/* ------------------------------------------------------------------ */
/* Sales and expense breakdowns                                        */
/* ------------------------------------------------------------------ */

export interface RankedRow {
  id: string
  name: string
  amount: number
  count: number
}

export async function salesByCustomer(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string },
): Promise<RankedRow[]> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const invoices = await db.select().from(booksInvoices).where(inArray(booksInvoices.companyId, scope.companyIds))
  const customers = await db.select().from(booksCustomers).where(inArray(booksCustomers.companyId, scope.companyIds))
  const nameById = new Map(customers.map((row) => [row.id, row.name]))
  const rows = new Map<string, RankedRow>()
  for (const invoice of invoices) {
    if (invoice.status === "void" || invoice.status === "draft") continue
    if (invoice.issueDate < options.from || invoice.issueDate > options.to) continue
    const row = rows.get(invoice.customerId) ?? { id: invoice.customerId, name: nameById.get(invoice.customerId) ?? invoice.customerId, amount: 0, count: 0 }
    row.amount += Number(invoice.subtotal)
    row.count += 1
    rows.set(row.id, row)
  }
  return [...rows.values()].sort((a, b) => b.amount - a.amount)
}

export async function salesByItem(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string },
): Promise<RankedRow[]> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const invoices = await db.select().from(booksInvoices).where(inArray(booksInvoices.companyId, scope.companyIds))
  const eligible = new Set(
    invoices
      .filter((invoice) => invoice.status !== "void" && invoice.status !== "draft")
      .filter((invoice) => invoice.issueDate >= options.from && invoice.issueDate <= options.to)
      .map((invoice) => invoice.id),
  )
  if (!eligible.size) return []
  const lines = await db.select().from(booksDocLines).where(eq(booksDocLines.docKind, "invoice"))
  const items = await db.select().from(booksItems).where(inArray(booksItems.companyId, scope.companyIds))
  const nameById = new Map(items.map((row) => [row.id, row.name]))
  const rows = new Map<string, RankedRow>()
  for (const line of lines) {
    if (!eligible.has(line.docId)) continue
    const key = line.itemId ?? `custom:${line.description}`
    const row = rows.get(key) ?? { id: key, name: line.itemId ? nameById.get(line.itemId) ?? line.description : line.description, amount: 0, count: 0 }
    row.amount += Number(line.amount)
    row.count += 1
    rows.set(key, row)
  }
  return [...rows.values()].sort((a, b) => b.amount - a.amount)
}

export async function expensesByVendor(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string },
): Promise<RankedRow[]> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const bills = await db.select().from(booksBills).where(inArray(booksBills.companyId, scope.companyIds))
  const vendors = await db.select().from(booksVendors).where(inArray(booksVendors.companyId, scope.companyIds))
  const nameById = new Map(vendors.map((row) => [row.id, row.name]))
  const rows = new Map<string, RankedRow>()
  for (const bill of bills) {
    if (bill.status === "void" || bill.status === "draft") continue
    if (bill.issueDate < options.from || bill.issueDate > options.to) continue
    const row = rows.get(bill.vendorId) ?? { id: bill.vendorId, name: nameById.get(bill.vendorId) ?? bill.vendorId, amount: 0, count: 0 }
    row.amount += Number(bill.subtotal)
    row.count += 1
    rows.set(row.id, row)
  }
  return [...rows.values()].sort((a, b) => b.amount - a.amount)
}

/** Expense by account, straight off the posted ledger rather than the documents. */
export async function expensesByCategory(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string },
): Promise<RankedRow[]> {
  const pnl = await profitAndLoss(principal, { ...options, compare: "none" })
  const rows: RankedRow[] = []
  for (const section of pnl.sections) {
    if (section.key !== "expense" && section.key !== "cogs") continue
    for (const line of section.lines) rows.push({ id: line.accountId, name: `${line.code} · ${line.name}`, amount: line.amount, count: 1 })
  }
  return rows.sort((a, b) => b.amount - a.amount)
}

/* ------------------------------------------------------------------ */
/* Budget versus actual                                                */
/* ------------------------------------------------------------------ */

export interface BudgetRow {
  accountId: string
  code: string
  name: string
  budget: number
  actual: number
  variance: number
  variancePct: number | null
}

export async function budgetVsActual(
  principal: Principal,
  options: { companyId?: string | null; from: string; to: string },
): Promise<{ rows: BudgetRow[]; budgetTotal: number; actualTotal: number }> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const months = monthsBetween(options.from, options.to)
  const periods: string[] = []
  for (let index = 0; index < months; index += 1) {
    const period = shiftPeriod(periodOf(options.from), index)
    if (period > periodOf(options.to)) break
    periods.push(period)
  }
  const budgets = periods.length
    ? await db.select().from(booksBudgets).where(inArray(booksBudgets.companyId, scope.companyIds))
    : []
  const wanted = budgets.filter((budget) => periods.includes(budget.period))
  const lines = wanted.length ? await db.select().from(booksBudgetLines) : []
  const budgetIds = new Set(wanted.map((budget) => budget.id))
  const actual = await pnlFor(scope.companyIds, options.from, options.to)
  const accounts = await accountIndex(scope.companyIds)
  const byAccount = new Map<string, number>()
  for (const line of lines) {
    if (!budgetIds.has(line.budgetId)) continue
    byAccount.set(line.accountId, (byAccount.get(line.accountId) ?? 0) + Number(line.amount))
  }
  const rows: BudgetRow[] = []
  const seen = new Set<string>()
  for (const section of actual.sections) {
    for (const line of section.lines) {
      seen.add(line.accountId)
      const budget = byAccount.get(line.accountId) ?? 0
      rows.push({
        accountId: line.accountId,
        code: line.code,
        name: line.name,
        budget,
        actual: line.amount,
        variance: line.amount - budget,
        variancePct: budget ? (line.amount - budget) / Math.abs(budget) : null,
      })
    }
  }
  for (const [accountId, budget] of byAccount) {
    if (seen.has(accountId)) continue
    const meta = accounts.get(accountId)
    rows.push({ accountId, code: meta?.code ?? "—", name: meta?.name ?? "Unknown", budget, actual: 0, variance: -budget, variancePct: budget ? -1 : null })
  }
  rows.sort((a, b) => a.code.localeCompare(b.code))
  return { rows, budgetTotal: rows.reduce((sum, row) => sum + row.budget, 0), actualTotal: rows.reduce((sum, row) => sum + row.actual, 0) }
}

/* ------------------------------------------------------------------ */
/* Sales tax liability                                                 */
/* ------------------------------------------------------------------ */

export interface SalesTaxRow {
  rateId: string
  name: string
  bps: number
  taxableSales: number
  taxCollected: number
  taxPaid: number
  net: number
}

export interface SalesTaxReport {
  from: string
  to: string
  rows: SalesTaxRow[]
  totals: { taxableSales: number; taxCollected: number; taxPaid: number; net: number }
  liabilityBalance: number
}

/**
 * Sales tax by jurisdiction, and the liability it left behind.
 *
 * Collected tax is read off the invoice lines that carry a tax rate, so the report
 * names the rate that produced it rather than recomputing a percentage over a
 * subtotal — a line with no tax is not in the numerator or the denominator. Tax paid
 * on bills is subtracted, because a purchase tax is a credit against what is owed.
 * `liabilityBalance` is the ledger's own balance on the sales tax account, so a
 * reader can see the report tie to the balance sheet.
 */
export async function salesTaxReport(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string },
): Promise<SalesTaxReport> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const rates = await db.select().from(booksTaxRates).where(inArray(booksTaxRates.companyId, scope.companyIds))
  const rateById = new Map(rates.map((row) => [row.id, row]))
  const invoices = await db.select().from(booksInvoices).where(inArray(booksInvoices.companyId, scope.companyIds))
  const eligible = new Set(
    invoices
      .filter((invoice) => invoice.status !== "void" && invoice.status !== "draft")
      .filter((invoice) => invoice.issueDate >= options.from && invoice.issueDate <= options.to)
      .map((invoice) => invoice.id),
  )
  const invoiceLines = await db.select().from(booksDocLines).where(eq(booksDocLines.docKind, "invoice"))
  const bills = await db.select().from(booksBills).where(inArray(booksBills.companyId, scope.companyIds))
  const billIds = new Set(
    bills
      .filter((bill) => bill.status !== "void" && bill.status !== "draft")
      .filter((bill) => bill.issueDate >= options.from && bill.issueDate <= options.to)
      .map((bill) => bill.id),
  )
  const billLines = await db.select().from(booksDocLines).where(eq(booksDocLines.docKind, "bill"))

  const rows = new Map<string, SalesTaxRow>()
  const keyFor = (rateId: string | null) => rateId ?? "untaxed"
  const ensure = (rateId: string | null): SalesTaxRow => {
    const key = keyFor(rateId)
    const existing = rows.get(key)
    if (existing) return existing
    const rate = rateId ? rateById.get(rateId) : undefined
    const row: SalesTaxRow = {
      rateId: key,
      name: rate?.name ?? "No tax rate",
      bps: rate?.bps ?? 0,
      taxableSales: 0,
      taxCollected: 0,
      taxPaid: 0,
      net: 0,
    }
    rows.set(key, row)
    return row
  }
  for (const line of invoiceLines) {
    if (!eligible.has(line.docId)) continue
    if (!line.taxRateId && Number(line.taxAmount) === 0) continue
    const row = ensure(line.taxRateId)
    row.taxableSales += Number(line.amount)
    row.taxCollected += Number(line.taxAmount)
  }
  for (const line of billLines) {
    if (!billIds.has(line.docId)) continue
    if (Number(line.taxAmount) === 0) continue
    const row = ensure(line.taxRateId)
    row.taxPaid += Number(line.taxAmount)
  }
  const list = [...rows.values()]
    .map((row) => ({ ...row, net: row.taxCollected - row.taxPaid }))
    .filter((row) => row.taxCollected || row.taxPaid || row.taxableSales)
    .sort((a, b) => b.taxCollected - a.taxCollected)
  const totals = list.reduce(
    (acc, row) => ({
      taxableSales: acc.taxableSales + row.taxableSales,
      taxCollected: acc.taxCollected + row.taxCollected,
      taxPaid: acc.taxPaid + row.taxPaid,
      net: acc.net + row.net,
    }),
    { taxableSales: 0, taxCollected: 0, taxPaid: 0, net: 0 },
  )
  const set = await balancesAt(scope.companyIds, periodEnd(periodOf(options.to)))
  let liabilityBalance = 0
  for (const [accountId, value] of set.byAccount) {
    const meta = set.accounts.get(accountId)
    if (meta?.subtype === "sales_tax") liabilityBalance += -value
  }
  return { from: options.from, to: options.to, rows: list, totals, liabilityBalance }
}

/* ------------------------------------------------------------------ */
/* P&L by class                                                        */
/* ------------------------------------------------------------------ */

export interface ClassPnlRow {
  classId: string
  className: string
  revenue: number
  cogs: number
  expenses: number
  otherIncome: number
  netIncome: number
}

/**
 * Profit and loss by class, straight off the journal lines.
 *
 * A line carries a class only when a person or a document tagged it, so the sum of
 * the class rows is *not* the company's total — the untagged remainder is reported
 * as its own row rather than quietly folded into one class. That is what makes the
 * report honest: a class figure answers "what did this department do", not "what
 * did the company do, apportioned".
 */
export async function pnlByClass(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string },
): Promise<{ rows: ClassPnlRow[]; unclassified: ClassPnlRow; totals: ClassPnlRow }> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const dimensions = await db.select().from(booksDimensions).where(inArray(booksDimensions.companyId, scope.companyIds))
  const nameById = new Map(dimensions.filter((row) => row.kind === "class").map((row) => [row.id, row.name]))
  const accounts = await accountIndex(scope.companyIds)
  const lines = await linesFor(scope.companyIds, { from: options.from, to: options.to })
  const rows = new Map<string, ClassPnlRow>()
  const blank: ClassPnlRow = { classId: "unclassified", className: "Unclassified", revenue: 0, cogs: 0, expenses: 0, otherIncome: 0, netIncome: 0 }
  const ensure = (classId: string | null): ClassPnlRow => {
    const key = classId && nameById.has(classId) ? classId : "unclassified"
    const existing = rows.get(key)
    if (existing) return existing
    const row: ClassPnlRow = key === "unclassified" ? { ...blank } : { classId: key, className: nameById.get(key) ?? key, revenue: 0, cogs: 0, expenses: 0, otherIncome: 0, netIncome: 0 }
    rows.set(key, row)
    return row
  }
  for (const line of lines) {
    const meta = accounts.get(line.accountId)
    if (!meta || !PNL_TYPES.includes(meta.type)) continue
    const row = ensure(line.classId ?? null)
    const amount = line.credit - line.debit
    if (meta.type === "revenue") row.revenue += amount
    else if (meta.type === "other_income") row.otherIncome += amount
    else if (meta.type === "cogs") row.cogs += -amount
    else row.expenses += -amount
  }
  for (const row of rows.values()) row.netIncome = row.revenue + row.otherIncome - row.cogs - row.expenses
  const list = [...rows.values()].filter((row) => row.classId !== "unclassified").sort((a, b) => b.netIncome - a.netIncome)
  const unclassified = rows.get("unclassified") ?? { ...blank }
  const totals = [...rows.values()].reduce(
    (acc, row) => ({
      ...acc,
      revenue: acc.revenue + row.revenue,
      cogs: acc.cogs + row.cogs,
      expenses: acc.expenses + row.expenses,
      otherIncome: acc.otherIncome + row.otherIncome,
      netIncome: acc.netIncome + row.netIncome,
    }),
    { ...blank, classId: "total", className: "Total" },
  )
  return { rows: list, unclassified, totals }
}

/* ------------------------------------------------------------------ */
/* Budget variance series                                              */
/* ------------------------------------------------------------------ */

export interface BudgetMonthRow {
  period: string
  budget: number
  actual: number
  variance: number
}

/**
 * Budget versus actual, one row per month, for a chart and its table.
 *
 * The budget is entered one figure per account per month, so a month's planned
 * profit is the revenue and other income budgeted for it less the cost and expense
 * budgeted for it. Actuals come from the same P&L the statement uses, so the chart
 * and the statement can never disagree; a month with no budget line carries zero
 * rather than an invented share.
 */
export async function budgetVarianceSeries(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; from: string; to: string },
): Promise<BudgetMonthRow[]> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const months = monthsBetween(options.from, options.to)
  const periods: string[] = []
  for (let index = 0; index < months; index += 1) {
    const period = shiftPeriod(periodOf(options.from), index)
    if (period > periodOf(options.to)) break
    periods.push(period)
  }
  const budgets = periods.length ? await db.select().from(booksBudgets).where(inArray(booksBudgets.companyId, scope.companyIds)) : []
  const wanted = budgets.filter((budget) => periods.includes(budget.period))
  const lines = wanted.length ? await db.select().from(booksBudgetLines) : []
  const budgetIds = new Set(wanted.map((budget) => budget.id))
  const accounts = await accountIndex(scope.companyIds)
  const budgetByPeriod = new Map<string, number>()
  for (const budget of wanted) {
    let planned = 0
    for (const line of lines) {
      if (line.budgetId !== budget.id || !budgetIds.has(line.budgetId)) continue
      const meta = accounts.get(line.accountId)
      if (!meta || !PNL_TYPES.includes(meta.type)) continue
      const amount = Number(line.amount)
      planned += meta.type === "revenue" || meta.type === "other_income" ? amount : -amount
    }
    budgetByPeriod.set(budget.period, planned)
  }
  const out: BudgetMonthRow[] = []
  for (const period of periods) {
    const from = periodStart(period)
    const to = periodEnd(period)
    const actual = await pnlFor(scope.companyIds, from, to)
    const budget = budgetByPeriod.get(period) ?? 0
    out.push({ period, budget, actual: actual.netIncome, variance: actual.netIncome - budget })
  }
  return out
}

/* ------------------------------------------------------------------ */
/* 1099-NEC summary                                                    */
/* ------------------------------------------------------------------ */

export interface Vendor1099SummaryRow {
  vendorId: string
  vendorName: string
  taxIdLast4: string
  hasTin: boolean
  paid: number
  meetsThreshold: boolean
}

export interface Vendor1099Summary {
  year: number
  threshold: number
  rows: Vendor1099SummaryRow[]
  total: number
  flaggedCount: number
}

export const NEC_THRESHOLD = 600_00

/**
 * The 1099-NEC working summary for a calendar year.
 *
 * It aggregates what each 1099-eligible vendor was paid in the year — bills entered
 * plus expenses recorded — and flags the ones at or above the $600 threshold, which
 * is the group a preparer needs. A vendor with no TIN on file is shown as such
 * rather than with a made-up number, and the whole list is a working paper: nothing
 * here is filed with anyone.
 */
export async function vendor1099Summary(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; year: number; threshold?: number },
): Promise<Vendor1099Summary> {
  const scope = await resolveScope(principal, options)
  const threshold = options.threshold ?? NEC_THRESHOLD
  const from = `${options.year}-01-01`
  const to = `${options.year}-12-31`
  const db = await getDb()
  const vendors = await db.select().from(booksVendors).where(inArray(booksVendors.companyId, scope.companyIds))
  const bills = await db.select().from(booksBills).where(inArray(booksBills.companyId, scope.companyIds))
  const expenses = await db.select().from(booksExpenses).where(inArray(booksExpenses.companyId, scope.companyIds))
  const rows: Vendor1099SummaryRow[] = vendors
    .filter((vendor) => vendor.is1099)
    .map((vendor) => {
      const mine = bills.filter((bill) => bill.vendorId === vendor.id && bill.status !== "void" && bill.issueDate >= from && bill.issueDate <= to)
      const spent = expenses.filter((expense) => expense.vendorId === vendor.id && !expense.voidedAt && expense.date >= from && expense.date <= to)
      const paid = mine.reduce((sum, bill) => sum + Number(bill.total), 0) + spent.reduce((sum, expense) => sum + Number(expense.amount), 0)
      return {
        vendorId: vendor.id,
        vendorName: vendor.name,
        taxIdLast4: vendor.taxIdLast4,
        hasTin: Boolean(vendor.taxIdLast4),
        paid,
        meetsThreshold: paid >= threshold,
      }
    })
    .filter((row) => row.paid > 0)
    .sort((a, b) => b.paid - a.paid)
  return {
    year: options.year,
    threshold,
    rows,
    total: rows.filter((row) => row.meetsThreshold).reduce((sum, row) => sum + row.paid, 0),
    flaggedCount: rows.filter((row) => row.meetsThreshold).length,
  }
}

/* ------------------------------------------------------------------ */
/* Company-level summary and the consolidated rollup                   */
/* ------------------------------------------------------------------ */

export interface CompanySummary {
  companyId: string
  name: string
  code: string
  revenue: number
  cogs: number
  expenses: number
  netIncome: number
  assets: number
  liabilities: number
  equity: number
  cash: number
  ar: number
  ap: number
  balanced: boolean
}

export async function companySummaries(
  principal: Principal,
  options: { from: string; to: string; asOf?: string },
): Promise<CompanySummary[]> {
  await migrateBooks()
  const visible = await booksCompanyScope(principal)
  const db = await getDb()
  const companies = await db.select().from(booksCompanies).orderBy(asc(booksCompanies.code))
  const allowed = visible === null ? companies : companies.filter((company) => visible.includes(company.id))
  const asOf = options.asOf ?? options.to
  const out: CompanySummary[] = []
  for (const company of allowed) {
    const pnl = await pnlFor([company.id], options.from, options.to)
    const sheet = await balanceSheetFor([company.id], asOf)
    const set = await balancesAt([company.id], asOf)
    let cash = 0
    let ar = 0
    let ap = 0
    for (const [accountId, value] of set.byAccount) {
      const meta = set.accounts.get(accountId)
      if (!meta) continue
      if (meta.subtype === "cash" || meta.subtype === "undeposited") cash += value
      if (meta.subtype === "receivable") ar += value
      if (meta.subtype === "payable") ap += -value
    }
    out.push({
      companyId: company.id,
      name: company.name,
      code: company.code,
      revenue: pnl.revenue,
      cogs: pnl.cogs,
      expenses: pnl.expenses,
      netIncome: pnl.netIncome,
      assets: sheet.assets,
      liabilities: sheet.liabilities,
      equity: sheet.equityTotal,
      cash,
      ar,
      ap,
      balanced: sheet.balanced,
    })
  }
  return out
}

export interface ConsolidatedReport {
  from: string
  to: string
  asOf: string
  companies: CompanySummary[]
  pnl: ProfitAndLoss
  balanceSheet: BalanceSheet
  cashFlow: CashFlowStatement
  elimination: EliminationPass
  /**
   * Three columns a reader can follow: the sum of the companies as each reports it,
   * the eliminations, and what is left. `consolidated` is `sum` plus `eliminated`, and
   * a test asserts it.
   */
  totals: {
    sum: ConsolidatedTotals
    eliminated: ConsolidatedTotals
    consolidated: ConsolidatedTotals
  }
}

export interface ConsolidatedTotals {
  revenue: number
  cogs: number
  expenses: number
  netIncome: number
  assets: number
  liabilities: number
  equity: number
  cash: number
}

/**
 * The consolidated rollup. Intercompany balances are shown as an elimination
 * rather than silently netted, so the reader can see the number that came out and
 * what took it out — the same convention the rest of the terminal uses.
 */
export async function consolidatedReport(
  principal: Principal,
  options: { from: string; to: string; asOf?: string },
): Promise<ConsolidatedReport> {
  assertConsolidated(principal)
  const asOf = options.asOf ?? options.to
  // The companies the principal may read, which for a holdco owner is all of them.
  const scope = await resolveScope(principal, { consolidated: true })
  const companies = await companySummaries(principal, { from: options.from, to: options.to, asOf })
  const pnl = await profitAndLoss(principal, { consolidated: true, from: options.from, to: options.to, compare: "none" })
  const sheet = await balanceSheet(principal, { consolidated: true, asOf })
  const cashFlow = await cashFlowStatement(principal, { consolidated: true, from: options.from, to: options.to })
  const elimination = await buildEliminations(scope.companyIds, options.from, options.to, asOf)

  /**
   * The "sum" column is the companies added up as each one reports itself — which is
   * exactly what the ledger holds before anything is eliminated. The consolidated
   * column is that plus the eliminations, so the two are never allowed to drift.
   */
  const sum: ConsolidatedTotals = {
    revenue: pnl.revenue,
    cogs: pnl.cogs,
    expenses: pnl.expenses,
    netIncome: pnl.netIncome,
    assets: sheet.assets,
    liabilities: sheet.liabilities,
    equity: sheet.equityTotal,
    cash: companies.reduce((total, company) => total + company.cash, 0),
  }
  const eliminated: ConsolidatedTotals = {
    revenue: elimination.totals.revenue,
    cogs: elimination.totals.cogs,
    expenses: elimination.totals.expense,
    netIncome: elimination.totals.netIncome,
    assets: elimination.totals.assets,
    liabilities: elimination.totals.liabilities,
    equity: elimination.totals.equity,
    // An intercompany transfer never left the group, so cash is unchanged by it.
    cash: 0,
  }
  const consolidated: ConsolidatedTotals = {
    revenue: sum.revenue + eliminated.revenue,
    cogs: sum.cogs + eliminated.cogs,
    expenses: sum.expenses + eliminated.expenses,
    netIncome: sum.netIncome + eliminated.netIncome,
    assets: sum.assets + eliminated.assets,
    liabilities: sum.liabilities + eliminated.liabilities,
    equity: sum.equity + eliminated.equity,
    cash: sum.cash + eliminated.cash,
  }

  return {
    from: options.from,
    to: options.to,
    asOf,
    companies,
    pnl,
    balanceSheet: sheet,
    cashFlow,
    elimination,
    totals: { sum, eliminated, consolidated },
  }
}

/* ------------------------------------------------------------------ */
/* Intercompany eliminations                                           */
/* ------------------------------------------------------------------ */

export interface EliminationLine {
  label: string
  /** Signed as the consolidated total should change: negative reduces the line. */
  amount: number
  /** Which statement the line belongs on. */
  statement: "balance_sheet" | "income"
}

export interface EliminationPass {
  /**
   * One entry per intercompany account, keyed by account id, with the amount to take
   * out of that line so a statement can show the elimination **against the line it
   * belongs to** rather than as a separate list. The amount is always the negative of
   * what the line currently presents, so the consolidated column on that row is zero.
   */
  byAccount: { accountId: string; companyId: string; amount: number; statement: EliminationLine["statement"] }[]
  lines: EliminationLine[]
  /**
   * An intercompany receivable with no matching payable (or the reverse). It is *not*
   * eliminated, because removing one side alone would leave the consolidated sheet
   * out of balance — and a rollup that quietly balances by dropping half a pair is
   * worse than one that says the pair does not match.
   */
  unmatched: { receivable: number; payable: number; note: string } | null
  totals: {
    assets: number
    liabilities: number
    equity: number
    revenue: number
    cogs: number
    expense: number
    netIncome: number
  }
}

const NO_ELIMINATIONS: EliminationPass = {
  byAccount: [],
  lines: [],
  unmatched: null,
  totals: { assets: 0, liabilities: 0, equity: 0, revenue: 0, cogs: 0, expense: 0, netIncome: 0 },
}

/**
 * Build the elimination pass for a consolidated statement.
 *
 * On a consolidated statement an intercompany balance is not real: one company's
 * receivable is another's payable, so leaving both in double-counts the group's
 * assets and liabilities. The same holds for intercompany revenue — one company's sale
 * is another's cost, and counting both inflates group revenue without a penny arriving
 * from outside.
 *
 * **Balance sheet** eliminations are driven by the account subtype. A balance sitting
 * on an `intercompany_receivable` or `intercompany_payable` account *is* an
 * intercompany balance by definition, whatever journal put it there, so the subtype is
 * the reliable signal. The paired amount (`min` of the two sides) is removed from both
 * sides at once, which keeps the consolidated sheet in balance; any unpaired remainder
 * is reported in `unmatched` rather than silently dropped.
 *
 * **Income** eliminations are driven by the account subtype *and* the journal's
 * `is_intercompany` flag, with a counterparty inside the consolidation. Both are
 * required: the subtype says the account is internal by design, and the flag plus the
 * counterparty prove this particular entry was an internal charge rather than — say —
 * an opening adjustment dropped on that account. A charge to a company outside the set
 * is a real sale and stays in, which is why the flag alone is not enough.
 */
/** The per-account balances on one intercompany subtype, as positive magnitudes. */
function* cumulativeByAccount(
  accounts: Map<string, AccountMeta>,
  lines: LineRow[],
  subtype: "intercompany_receivable" | "intercompany_payable",
): Generator<{ accountId: string; companyId: string; amount: number }> {
  const totals = new Map<string, { accountId: string; companyId: string; amount: number }>()
  for (const line of lines) {
    const meta = accounts.get(line.accountId)
    if (!meta || meta.subtype !== subtype) continue
    const signed = line.debit - line.credit
    // A receivable presents positive (debit) and a payable positive (credit), so both
    // are normalised to a positive magnitude here and signed by the caller.
    const magnitude = subtype === "intercompany_receivable" ? signed : -signed
    const key = `${line.companyId}:${line.accountId}`
    const existing = totals.get(key) ?? { accountId: line.accountId, companyId: line.companyId, amount: 0 }
    existing.amount += magnitude
    totals.set(key, existing)
  }
  for (const row of totals.values()) if (row.amount > 0) yield row
}

/**
 * Spread a paired amount across the accounts carrying one side, in proportion.
 *
 * When the two sides match exactly this reduces to "take every balance out". When they
 * do not, the paired part is spread proportionally and the remainder stays on the face,
 * which is what keeps the consolidated statement adding up.
 */
function allocateAcross(rows: { accountId: string; companyId: string; amount: number }[], target: number) {
  const total = rows.reduce((sum, row) => sum + row.amount, 0)
  if (total <= 0) return []
  let left = target
  return rows.map((row, index) => {
    const take = index === rows.length - 1 ? Math.min(row.amount, left) : Math.min(row.amount, roundHalfUp((target * row.amount) / total))
    left -= take
    return { accountId: row.accountId, companyId: row.companyId, amount: take }
  })
}

function addTo(map: Map<string, { accountId: string; companyId: string; amount: number }>, accountId: string, companyId: string, amount: number) {
  const key = `${companyId}:${accountId}`
  const existing = map.get(key) ?? { accountId, companyId, amount: 0 }
  existing.amount += amount
  map.set(key, existing)
}

export async function buildEliminations(companyIds: string[], from: string, to: string, asOf: string): Promise<EliminationPass> {
  if (companyIds.length < 2) return NO_ELIMINATIONS
  const db = await getDb()
  const inside = new Set(companyIds)
  const accounts = await accountIndex(companyIds)

  const cumulative = await linesFor(companyIds, { to: periodEnd(periodOf(asOf)) })
  const period = await linesFor(companyIds, { from, to })

  // --- balance sheet, by subtype ---------------------------------------
  let receivable = 0
  let payable = 0
  for (const line of cumulative) {
    const meta = accounts.get(line.accountId)
    if (!meta) continue
    const signed = line.debit - line.credit
    if (meta.subtype === "intercompany_receivable") receivable += signed
    if (meta.subtype === "intercompany_payable") payable += -signed
  }
  const paired = Math.min(Math.max(0, receivable), Math.max(0, payable))

  const lines: EliminationLine[] = []
  const byAccount: EliminationPass["byAccount"] = []
  if (paired > 0) {
    /**
     * Spread the paired amount across the accounts that carry it, so each statement line
     * shows its own elimination. When the two sides match exactly — the normal case —
     * this takes every intercompany balance to zero; when they do not, the remainder
     * stays on the face and is reported below.
     */
    const receivableAccounts = [...cumulativeByAccount(accounts, cumulative, "intercompany_receivable")]
    const payableAccounts = [...cumulativeByAccount(accounts, cumulative, "intercompany_payable")]
    for (const row of allocateAcross(receivableAccounts, paired)) {
      byAccount.push({ ...row, amount: -row.amount, statement: "balance_sheet" })
    }
    for (const row of allocateAcross(payableAccounts, paired)) {
      // A payable presents as a positive liability, so its elimination is negative too.
      byAccount.push({ ...row, amount: -row.amount, statement: "balance_sheet" })
    }
    lines.push({ label: "Intercompany receivable", amount: -paired, statement: "balance_sheet" })
    lines.push({ label: "Intercompany payable", amount: -paired, statement: "balance_sheet" })
  }
  const unmatched =
    receivable !== payable
      ? {
          receivable,
          payable,
          note: `Intercompany receivable of ${receivable} does not match the payable of ${payable}. The paired ${paired} is eliminated; the remainder is left in so the consolidated sheet still balances.`,
        }
      : null

  // --- income, by subtype ----------------------------------------------
  /**
   * Intercompany revenue and cost are driven by the account subtype, the same way the
   * balance sheet is. A balance sitting on an `intercompany_income` or
   * `intercompany_expense` account is internal by construction, whatever journal put
   * it there, so the subtype is the signal that cannot be forgotten. The journal's
   * `is_intercompany` flag is still read, but only to mark the pair in the trail.
   */
  /**
   * The journals that prove an internal charge: flagged `is_intercompany`, and naming a
   * counterparty that is itself inside this consolidation. An unflagged entry on an
   * intercompany account is an adjustment, not a transaction between two of the
   * companies, and eliminating it would remove a balance with no partner.
   */
  const flagged = new Set<string>()
  for (const companyId of companyIds) {
    const rows = await db.select().from(booksJournals).where(and(eq(booksJournals.companyId, companyId), eq(booksJournals.status, "posted")))
    for (const row of rows) {
      if (!row.isIntercompany) continue
      if (row.counterCompanyId && inside.has(row.counterCompanyId)) flagged.add(row.id)
    }
  }

  const incomeTotals = { revenue: 0, cogs: 0, expense: 0 }
  const incomeByAccount = new Map<string, { accountId: string; companyId: string; amount: number }>()
  for (const line of period) {
    if (!flagged.has(line.journalId)) continue
    const meta = accounts.get(line.accountId)
    if (!meta) continue
    const signed = line.debit - line.credit
    if (meta.subtype === "intercompany_income") {
      incomeTotals.revenue += -signed
      // The line presents as -signed, so its elimination is the negative of that.
      addTo(incomeByAccount, line.accountId, line.companyId, signed)
    }
    if (meta.subtype === "intercompany_expense") {
      incomeTotals.expense += signed
      addTo(incomeByAccount, line.accountId, line.companyId, -signed)
    }
  }
  for (const row of incomeByAccount.values()) byAccount.push({ ...row, statement: "income" })
  if (incomeTotals.revenue !== 0) lines.push({ label: "Intercompany revenue", amount: -incomeTotals.revenue, statement: "income" })
  if (incomeTotals.cogs !== 0) lines.push({ label: "Intercompany cost of revenue", amount: -incomeTotals.cogs, statement: "income" })
  if (incomeTotals.expense !== 0) lines.push({ label: "Intercompany expense", amount: -incomeTotals.expense, statement: "income" })

  const sum = (statement: EliminationLine["statement"], match: string) =>
    lines.filter((row) => row.statement === statement && row.label.toLowerCase().includes(match)).reduce((total, row) => total + row.amount, 0)

  const revenue = sum("income", "revenue")
  const cogs = sum("income", "cost")
  const expense = sum("income", "expense")
  return {
    byAccount,
    lines,
    unmatched,
    totals: {
      assets: sum("balance_sheet", "receivable"),
      liabilities: sum("balance_sheet", "payable"),
      equity: 0,
      revenue,
      cogs,
      expense,
      /**
       * The effect on profit, with the cost lines' sign flipped.
       *
       * Each line's `amount` is the change to its own column. Removing an intercompany
       * cost reduces the expense column, which *raises* profit — so profit is
       * `revenue - cogs - expense` on those deltas, not their plain sum. A matched
       * internal charge therefore nets to zero against the revenue it removed, which is
       * the whole point: an internal sale creates no group profit.
       */
      netIncome: revenue - cogs - expense,
    },
  }
}

/* ------------------------------------------------------------------ */
/* A small dashboard read                                              */
/* ------------------------------------------------------------------ */

export interface BooksOverview {
  companyCount: number
  period: string
  openPeriods: string[]
  revenue: number
  expenses: number
  netIncome: number
  cash: number
  ar: number
  ap: number
  arOverdue: number
  apOverdue: number
  unreviewedBankTxns: number
  draftJournals: number
  balanced: boolean
}

export async function booksOverview(
  principal: Principal,
  options: { companyId?: string | null; consolidated?: boolean; period: string },
): Promise<BooksOverview> {
  const scope = await resolveScope(principal, options)
  const db = await getDb()
  const pnl = await pnlFor(scope.companyIds, periodStart(options.period), periodEnd(options.period))
  const set = await balancesAt(scope.companyIds, periodEnd(options.period))
  let cash = 0
  let ar = 0
  let ap = 0
  for (const [accountId, value] of set.byAccount) {
    const meta = set.accounts.get(accountId)
    if (!meta) continue
    if (meta.subtype === "cash" || meta.subtype === "undeposited") cash += value
    if (meta.subtype === "receivable") ar += value
    if (meta.subtype === "payable") ap += -value
  }
  const aging = await arAging(principal, { ...options, asOf: periodEnd(options.period) })
  const payable = await apAging(principal, { ...options, asOf: periodEnd(options.period) })
  const unreviewed = await db.execute<{ n: number }>(
    sql.raw(
      `select count(*)::int as n from bk_bank_txns where status = 'imported' and company_id in (${scope.companyIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`,
    ),
  )
  const drafts = await db.execute<{ n: number }>(
    sql.raw(
      `select count(*)::int as n from bk_journals where status = 'draft' and company_id in (${scope.companyIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`,
    ),
  )
  const countOf = (result: unknown) => {
    const records = (result as { rows?: { n: number }[] }).rows ?? (result as { n: number }[])
    return Array.isArray(records) ? Number(records[0]?.n ?? 0) : 0
  }
  const sheet = await balanceSheetFor(scope.companyIds, periodEnd(options.period))
  return {
    companyCount: scope.companyIds.length,
    period: options.period,
    openPeriods: [],
    revenue: pnl.revenue,
    expenses: pnl.cogs + pnl.expenses,
    netIncome: pnl.netIncome,
    cash,
    ar,
    ap,
    arOverdue: aging.totals.d1_30 + aging.totals.d31_60 + aging.totals.d61_90 + aging.totals.d90_plus,
    apOverdue: payable.totals.d1_30 + payable.totals.d31_60 + payable.totals.d61_90 + payable.totals.d90_plus,
    unreviewedBankTxns: countOf(unreviewed),
    draftJournals: countOf(drafts),
    balanced: sheet.balanced,
  }
}

/** The periods a company has any posting in, newest first. */
export async function postedPeriods(principal: Principal, companyIds: string[]) {
  if (!companyIds.length) return []
  const db = await getDb()
  const rows = await db
    .select({ period: booksJournals.period })
    .from(booksJournals)
    .where(and(inArray(booksJournals.companyId, companyIds), eq(booksJournals.status, "posted")))
  return [...new Set(rows.map((row) => row.period))].sort().reverse()
}
