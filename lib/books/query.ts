import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksAccounts,
  booksBudgetLines,
  booksBudgets,
  booksCompanies,
  booksCustomers,
  booksInvoices,
  booksItems,
  booksDocLines,
  booksJournalLines,
  booksJournals,
  booksVendors,
  booksBills,
} from "@/lib/db/books-schema"
import { assertBooksCompany, assertConsolidated, booksCompanyScope, booksError } from "@/lib/books/access"
import { migrateBooks } from "@/lib/books/migrate"
import { periodEnd, periodOf, periodStart, shiftPeriod, zero } from "@/lib/books/money"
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
}

async function linesFor(companyIds: string[], options: { from?: string; to?: string; includeDrafts?: boolean }): Promise<LineRow[]> {
  if (!companyIds.length) return []
  const db = await getDb()
  const clauses = [inArray(booksJournals.companyId, companyIds)]
  clauses.push(options.includeDrafts ? sql`${booksJournals.status} <> 'voided'` : eq(booksJournals.status, "posted"))
  if (options.from) clauses.push(sql`${booksJournals.date} >= ${options.from}`)
  if (options.to) clauses.push(sql`${booksJournals.date} <= ${options.to}`)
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
    const open = Number(bill.total) - Number(bill.amountPaid)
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
  eliminations: { label: string; amount: number }[]
  totals: {
    revenue: number
    cogs: number
    expenses: number
    netIncome: number
    assets: number
    liabilities: number
    equity: number
    cash: number
  }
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
  const companies = await companySummaries(principal, { from: options.from, to: options.to, asOf })
  const pnl = await profitAndLoss(principal, { consolidated: true, from: options.from, to: options.to, compare: "none" })
  const sheet = await balanceSheet(principal, { consolidated: true, asOf })
  const cashFlow = await cashFlowStatement(principal, { consolidated: true, from: options.from, to: options.to })
  let intercompanyReceivable = 0
  let intercompanyPayable = 0
  for (const section of sheet.sections) {
    for (const line of section.lines) {
      if (line.subtype === "intercompany_receivable") intercompanyReceivable += line.amount
      if (line.subtype === "intercompany_payable") intercompanyPayable += line.amount
    }
  }
  return {
    from: options.from,
    to: options.to,
    asOf,
    companies,
    pnl,
    balanceSheet: sheet,
    cashFlow,
    eliminations: [
      { label: "Intercompany receivable", amount: -intercompanyReceivable },
      { label: "Intercompany payable", amount: intercompanyPayable },
    ],
    totals: {
      revenue: pnl.revenue,
      cogs: pnl.cogs,
      expenses: pnl.expenses,
      netIncome: pnl.netIncome,
      assets: sheet.assets,
      liabilities: sheet.liabilities,
      equity: sheet.equityTotal,
      cash: companies.reduce((sum, company) => sum + company.cash, 0),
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
