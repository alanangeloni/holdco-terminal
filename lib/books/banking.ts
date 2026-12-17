import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  booksBankAccounts,
  booksBankRules,
  booksBankTxns,
  booksBankTxnSplits,
  booksReconCleared,
  booksReconciliations,
  booksTransfers,
} from "@/lib/db/books-schema"
import { assertBooksCapability, assertBooksCompany, booksError } from "@/lib/books/access"
import { migrateBooks } from "@/lib/books/migrate"
import { newBooksId, postJournal, recordAudit, assertAfterClosingDate } from "@/lib/books/ledger"
import { daysBetween, periodEnd, periodOf, roundHalfUp, toMinor } from "@/lib/books/money"
import { accountsByCode } from "@/lib/books/repo"
import type { Principal } from "@/lib/ops/access"
import { badRequest } from "@/lib/ops/access"
import type { BankRuleAction, BankRuleCondition } from "@/lib/books/types"

/* ------------------------------------------------------------------ */
/* Bank accounts                                                       */
/* ------------------------------------------------------------------ */

/**
 * A bank account is a link between a statement and a GL account. The GL account
 * must already be a cash account on the chart; Books never invents one, because a
 * cash account that exists only on a bank screen would hold money no statement
 * reports.
 */
export async function linkBankAccount(
  principal: Principal,
  companyId: string,
  input: { name: string; glAccountId: string; institution?: string; mask?: string; openedOn?: string },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const accounts = await accountsByCode(companyId)
  const gl = accounts.find((account) => account.id === input.glAccountId)
  if (!gl) throw booksError(422, "That account is not on these books.", "missing_account")
  if (!["cash", "undeposited", "credit_card"].includes(gl.subtype)) {
    throw booksError(422, "A bank account must link to a cash, undeposited funds, or card account.", "wrong_account")
  }
  const db = await getDb()
  const id = newBooksId("bba")
  await db.insert(booksBankAccounts).values({
    id,
    companyId,
    name: input.name?.trim() || gl.name,
    institution: input.institution?.trim() ?? "",
    mask: (input.mask ?? "").slice(-4),
    currency: gl.currency,
    glAccountId: gl.id,
    openedOn: input.openedOn ?? new Date().toISOString().slice(0, 10),
    isActive: true,
  })
  await recordAudit({ companyId, principal, action: "bank_account.linked", entity: "bank_account", entityId: id, detail: `${gl.code} · ${gl.name}` })
  return getBankAccount(principal, companyId, id)
}

export async function listBankAccounts(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksBankAccounts).where(eq(booksBankAccounts.companyId, companyId)).orderBy(asc(booksBankAccounts.name))
  return rows
}

export async function getBankAccount(principal: Principal, companyId: string, bankAccountId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [row] = await db.select().from(booksBankAccounts).where(and(eq(booksBankAccounts.id, bankAccountId), eq(booksBankAccounts.companyId, companyId)))
  if (!row) throw booksError(404, "That bank account is not on these books.", "not_found")
  return row
}

/* ------------------------------------------------------------------ */
/* Statement parsing                                                   */
/* ------------------------------------------------------------------ */

export interface ParsedTxn {
  date: string
  description: string
  payee: string
  amount: number
  externalId: string
}

function normaliseDate(value: string): string | null {
  const trimmed = value.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  // MM/DD/YYYY and DD/MM/YYYY are both common; the first wins when ambiguous.
  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (slash) {
    const [, a, b, rawYear] = slash
    const year = rawYear.length === 2 ? `20${rawYear}` : rawYear
    const month = Number(a)
    const day = Number(b)
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    }
  }
  const parsed = Date.parse(trimmed)
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10)
  return null
}

/** Split one CSV line, honouring quoted fields and doubled quotes. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let current = ""
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"'
          index += 1
        } else quoted = false
      } else current += char
    } else if (char === '"') quoted = true
    else if (char === ",") {
      out.push(current)
      current = ""
    } else current += char
  }
  out.push(current)
  return out.map((value) => value.trim())
}

/**
 * Parse a bank CSV.
 *
 * The columns are found by header name rather than by position, because every
 * bank exports a different order. When a file has a single signed amount column
 * the sign decides the direction; when it has separate debit and credit columns
 * those are used instead. A file with neither is refused rather than guessed at.
 */
export function parseCsv(text: string): ParsedTxn[] {
  const rows = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((line) => line.trim().length)
  if (rows.length < 2) throw booksError(422, "That file has no rows to import.", "empty_file")
  const header = splitCsvLine(rows[0]).map((cell) => cell.toLowerCase().replace(/[^a-z0-9]/g, ""))
  const find = (...names: string[]) => {
    for (const name of names) {
      const index = header.indexOf(name)
      if (index >= 0) return index
    }
    return -1
  }
  const dateIndex = find("date", "transactiondate", "posteddate", "postdate")
  const descriptionIndex = find("description", "memo", "details", "narrative", "transaction")
  const payeeIndex = find("payee", "name", "merchant", "counterparty")
  const amountIndex = find("amount", "transactionamount", "value")
  const debitIndex = find("debit", "withdrawal", "moneyout", "outflow")
  const creditIndex = find("credit", "deposit", "moneyin", "inflow")
  const idIndex = find("id", "transactionid", "reference", "fitid")
  if (dateIndex < 0) throw booksError(422, "That file has no date column.", "no_date")
  if (amountIndex < 0 && debitIndex < 0 && creditIndex < 0) throw booksError(422, "That file has no amount, debit, or credit column.", "no_amount")

  const out: ParsedTxn[] = []
  for (let index = 1; index < rows.length; index += 1) {
    const cells = splitCsvLine(rows[index])
    const date = normaliseDate(cells[dateIndex] ?? "")
    if (!date) continue
    let amount = 0
    if (amountIndex >= 0 && cells[amountIndex]) amount = toMinor(cells[amountIndex])
    else {
      const debit = debitIndex >= 0 ? toMinor(cells[debitIndex] ?? "0") : 0
      const credit = creditIndex >= 0 ? toMinor(cells[creditIndex] ?? "0") : 0
      amount = credit - Math.abs(debit)
    }
    if (amount === 0) continue
    const description = (descriptionIndex >= 0 ? cells[descriptionIndex] : "") || (payeeIndex >= 0 ? cells[payeeIndex] : "") || "Bank transaction"
    out.push({
      date,
      description,
      payee: payeeIndex >= 0 ? cells[payeeIndex] ?? "" : "",
      amount,
      externalId: idIndex >= 0 ? cells[idIndex] ?? "" : "",
    })
  }
  if (!out.length) throw booksError(422, "That file had no transaction rows Books could read.", "empty_file")
  return out
}

/**
 * Parse an OFX or QFX file.
 *
 * OFX is SGML-ish rather than strict XML, so this reads the tags by name rather
 * than by walking a tree. Each `<STMTTRN>` is one transaction; `TRNAMT` carries
 * the sign and `FITID` is the bank's own id, which is what makes a second import
 * of the same file a no-op rather than a duplicate.
 */
export function parseOfx(text: string): ParsedTxn[] {
  const blocks = text.split(/<STMTTRN>/i).slice(1)
  if (!blocks.length) throw booksError(422, "That OFX file has no transactions in it.", "empty_file")
  const tag = (block: string, name: string) => {
    const match = block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, "i"))
    return match ? match[1].trim() : ""
  }
  const out: ParsedTxn[] = []
  for (const block of blocks) {
    const raw = tag(block, "DTPOSTED")
    const date = raw ? normaliseDate(`${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`) : null
    const amount = toMinor(tag(block, "TRNAMT"))
    if (!date || amount === 0) continue
    const name = tag(block, "NAME")
    const memo = tag(block, "MEMO")
    out.push({
      date,
      description: [name, memo].filter(Boolean).join(" · ") || "Bank transaction",
      payee: name,
      amount,
      externalId: tag(block, "FITID"),
    })
  }
  if (!out.length) throw booksError(422, "That OFX file had no transaction rows Books could read.", "empty_file")
  return out
}

export function parseStatement(text: string, format: "csv" | "ofx" | "auto" = "auto") {
  const trimmed = text.trim()
  const looksOfx = /<OFX>|<STMTTRN>/i.test(trimmed)
  const kind = format === "auto" ? (looksOfx ? "ofx" : "csv") : format
  return kind === "ofx" ? parseOfx(trimmed) : parseCsv(trimmed)
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

export interface ImportResult {
  imported: number
  skipped: number
  matched: number
  ruled: number
}

/** The key that makes an import idempotent: the bank's id, or a stable fingerprint. */
function dedupeKey(txn: ParsedTxn) {
  if (txn.externalId) return `id:${txn.externalId}`
  return `fp:${txn.date}|${txn.amount}|${txn.description.toLowerCase().slice(0, 60)}`
}

export async function importTransactions(
  principal: Principal,
  companyId: string,
  bankAccountId: string,
  text: string,
  options: { format?: "csv" | "ofx" | "auto" } = {},
): Promise<ImportResult> {
  await migrateBooks()
  await assertBooksCapability(principal, companyId, "books.write")
  await getBankAccount(principal, companyId, bankAccountId)
  const parsed = parseStatement(text, options.format ?? "auto")
  const db = await getDb()
  const existing = await db.select().from(booksBankTxns).where(and(eq(booksBankTxns.companyId, companyId), eq(booksBankTxns.bankAccountId, bankAccountId)))
  const seen = new Set(existing.map((row) => row.externalId))
  const rules = await db
    .select()
    .from(booksBankRules)
    .where(and(eq(booksBankRules.companyId, companyId), eq(booksBankRules.isActive, true)))
    .orderBy(asc(booksBankRules.priority))

  let imported = 0
  let skipped = 0
  let ruled = 0
  const insertedIds: string[] = []
  for (const txn of parsed) {
    const key = dedupeKey(txn)
    if (seen.has(key)) {
      skipped += 1
      continue
    }
    seen.add(key)
    const id = newBooksId("btx")
    const rule = rules.find((candidate) => matchesRule(candidate, txn))
    const actions = rule ? (JSON.parse(rule.actions) as BankRuleAction) : null
    const status = rule && rule.autoApply && actions?.accountId ? "categorized" : "imported"
    await db.insert(booksBankTxns).values({
      id,
      companyId,
      bankAccountId,
      date: txn.date,
      description: txn.description,
      payee: txn.payee,
      amount: txn.amount,
      externalId: key,
      status,
      matchedJournalId: null,
      ruleId: rule?.id ?? null,
      accountId: actions?.accountId ?? null,
      note: "",
    })
    if (rule) {
      ruled += 1
      await db.update(booksBankRules).set({ timesApplied: sql`${booksBankRules.timesApplied} + 1` }).where(eq(booksBankRules.id, rule.id))
    }
    insertedIds.push(id)
    imported += 1
  }
  await recordAudit({
    companyId,
    principal,
    action: "bank.imported",
    entity: "bank_account",
    entityId: bankAccountId,
    detail: `Imported ${imported} transaction${imported === 1 ? "" : "s"}, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}, ${ruled} by rule.`,
  })
  const matched = await suggestMatches(principal, companyId, bankAccountId)
  return { imported, skipped, matched: matched.length, ruled }
}

/* ------------------------------------------------------------------ */
/* Rules                                                               */
/* ------------------------------------------------------------------ */

export function matchesRule(rule: { conditions: string }, txn: ParsedTxn) {
  let conditions: BankRuleCondition[] = []
  try {
    conditions = JSON.parse(rule.conditions) as BankRuleCondition[]
  } catch {
    return false
  }
  if (!conditions.length) return false
  return conditions.every((condition) => {
    const haystack = condition.field === "description" ? txn.description : condition.field === "payee" ? txn.payee : String(Math.abs(txn.amount) / 100)
    switch (condition.op) {
      case "contains":
        return haystack.toLowerCase().includes(condition.value.toLowerCase())
      case "equals":
        return haystack.toLowerCase() === condition.value.toLowerCase()
      case "gt":
        return Number(haystack) > Number(condition.value)
      case "lt":
        return Number(haystack) < Number(condition.value)
      case "between": {
        // "min:max" as major units, inclusive. An amount range is what a rule needs
        // for "any fuel charge between 50 and 200".
        const [low, high] = condition.value.split(":").map((part) => Number(part.trim()))
        const amount = Math.abs(txn.amount) / 100
        if (!Number.isFinite(low) || !Number.isFinite(high)) return false
        return amount >= Math.min(low, high) && amount <= Math.max(low, high)
      }
      default:
        return false
    }
  })
}

export async function createBankRule(
  principal: Principal,
  companyId: string,
  input: { name: string; conditions: BankRuleCondition[]; actions: BankRuleAction; autoApply?: boolean; priority?: number },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const name = input.name?.trim()
  if (!name) throw badRequest("A rule needs a name.")
  if (!input.conditions?.length) throw badRequest("A rule needs at least one condition.")
  if (input.actions?.accountId) {
    const accounts = await accountsByCode(companyId)
    if (!accounts.some((account) => account.id === input.actions.accountId)) throw booksError(422, "That account is not on these books.", "missing_account")
  }
  const db = await getDb()
  const id = newBooksId("brule")
  await db.insert(booksBankRules).values({
    id,
    companyId,
    name,
    priority: input.priority ?? 100,
    conditions: JSON.stringify(input.conditions),
    actions: JSON.stringify(input.actions),
    autoApply: Boolean(input.autoApply),
    isActive: true,
    timesApplied: 0,
  })
  await recordAudit({ companyId, principal, action: "bank_rule.created", entity: "bank_rule", entityId: id, detail: name })
  return listBankRules(principal, companyId)
}

export async function listBankRules(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksBankRules).where(eq(booksBankRules.companyId, companyId)).orderBy(asc(booksBankRules.priority))
  return rows.map((row) => ({
    ...row,
    conditions: JSON.parse(row.conditions) as BankRuleCondition[],
    actions: JSON.parse(row.actions) as BankRuleAction,
  }))
}

export async function setBankRuleActive(principal: Principal, companyId: string, ruleId: string, active: boolean) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [row] = await db.select().from(booksBankRules).where(and(eq(booksBankRules.id, ruleId), eq(booksBankRules.companyId, companyId)))
  if (!row) throw booksError(404, "That rule is not on these books.", "not_found")
  await db.update(booksBankRules).set({ isActive: active }).where(eq(booksBankRules.id, ruleId))
  return { id: ruleId, isActive: active }
}

/**
 * Apply every active rule that auto-applies to the transactions still waiting.
 *
 * A rule that carries an account posts the entry, exactly as a person pressing
 * Categorize would, so the queue and the ledger move together: "Apply Rules" is one
 * click that books real, balanced journals rather than merely tagging rows. A rule
 * with no account (a memo-only rule) marks the line for review instead, because
 * there is nothing to post it against.
 */
export async function applyRulesToQueue(principal: Principal, companyId: string, bankAccountId?: string) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const rules = await db
    .select()
    .from(booksBankRules)
    .where(and(eq(booksBankRules.companyId, companyId), eq(booksBankRules.isActive, true), eq(booksBankRules.autoApply, true)))
    .orderBy(asc(booksBankRules.priority))
  const clauses = [eq(booksBankTxns.companyId, companyId), eq(booksBankTxns.status, "imported")]
  if (bankAccountId) clauses.push(eq(booksBankTxns.bankAccountId, bankAccountId))
  const txns = await db.select().from(booksBankTxns).where(and(...clauses))
  let applied = 0
  let posted = 0
  for (const txn of txns) {
    const rule = rules.find((candidate) =>
      matchesRule(candidate, { date: txn.date, description: txn.description, payee: txn.payee, amount: Number(txn.amount), externalId: txn.externalId }),
    )
    if (!rule) continue
    const actions = JSON.parse(rule.actions) as BankRuleAction
    if (!actions.accountId) {
      await db.update(booksBankTxns).set({ status: "categorized", ruleId: rule.id }).where(eq(booksBankTxns.id, txn.id))
      applied += 1
      continue
    }
    await categorizeTransaction(principal, companyId, txn.id, {
      accountId: actions.accountId,
      memo: actions.memo,
      vendorId: actions.vendorId ?? null,
      customerId: actions.customerId ?? null,
      classId: actions.classId ?? null,
      ruleId: rule.id,
    })
    await db.update(booksBankRules).set({ timesApplied: sql`${booksBankRules.timesApplied} + 1` }).where(eq(booksBankRules.id, rule.id))
    applied += 1
    posted += 1
  }
  if (applied) {
    await recordAudit({ companyId, principal, action: "bank.rules_applied", entity: "bank_account", entityId: bankAccountId ?? companyId, detail: `${applied} line${applied === 1 ? "" : "s"} matched a rule, ${posted} posted.` })
  }
  return { applied, posted }
}

/* ------------------------------------------------------------------ */
/* The review queue                                                    */
/* ------------------------------------------------------------------ */

export async function listBankQueue(principal: Principal, companyId: string, filter: { bankAccountId?: string; status?: string[] } = {}) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksBankTxns.companyId, companyId)]
  if (filter.bankAccountId) clauses.push(eq(booksBankTxns.bankAccountId, filter.bankAccountId))
  if (filter.status?.length) clauses.push(inArray(booksBankTxns.status, filter.status))
  const rows = await db.select().from(booksBankTxns).where(and(...clauses)).orderBy(desc(booksBankTxns.date))
  const splits = await db.select().from(booksBankTxnSplits).where(eq(booksBankTxnSplits.companyId, companyId))
  return rows.map((row) => ({
    id: row.id,
    bankAccountId: row.bankAccountId,
    date: row.date,
    description: row.description,
    payee: row.payee,
    amount: Number(row.amount),
    status: row.status,
    accountId: row.accountId,
    matchedJournalId: row.matchedJournalId,
    ruleId: row.ruleId,
    note: row.note,
    splits: splits
      .filter((split) => split.txnId === row.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((split) => ({ accountId: split.accountId, amount: Number(split.amount), memo: split.memo })),
  }))
}

export interface MatchSuggestion {
  bankTxnId: string
  journalId: string
  journalNumber: string
  date: string
  amount: number
  memo: string
  /** How close the two are, 0 to 1. Only strong suggestions are returned. */
  score: number
  reason: string
}

/**
 * Suggest a match between a bank transaction and an already-posted journal.
 *
 * The score prefers an exact amount on the same day, then an exact amount within a
 * few days. A shared word in the memo nudges it up. Nothing is matched
 * automatically here: the queue shows the suggestion and a person accepts it,
 * because a wrong match silently rewrites the bank balance.
 */
export async function suggestMatches(principal: Principal, companyId: string, bankAccountId?: string): Promise<MatchSuggestion[]> {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksBankTxns.companyId, companyId), eq(booksBankTxns.status, "imported")]
  if (bankAccountId) clauses.push(eq(booksBankTxns.bankAccountId, bankAccountId))
  const txns = await db.select().from(booksBankTxns).where(and(...clauses))
  if (!txns.length) return []
  const bankAccounts = await db.select().from(booksBankAccounts).where(eq(booksBankAccounts.companyId, companyId))
  const glByBank = new Map(bankAccounts.map((row) => [row.id, row.glAccountId]))
  const journals = await db.execute<{
    id: string
    number: string
    date: string
    memo: string
    account_id: string
    net: number
  }>(
    sql.raw(`select j.id, j.number, j.date, j.memo, l.account_id, sum(l.debit - l.credit)::bigint as net
             from bk_journals j
             join bk_journal_lines l on l.journal_id = j.id
             where j.company_id = '${companyId.replace(/'/g, "''")}' and j.status = 'posted'
             group by j.id, j.number, j.date, j.memo, l.account_id
             having sum(l.debit - l.credit) <> 0`),
  )
  const rows = (journals as unknown as { rows?: typeof journals }).rows ?? journals
  const journalRows = (Array.isArray(rows) ? rows : []) as unknown as { id: string; number: string; date: string; memo: string; account_id: string; net: string | number }[]

  const used = new Set(
    (await db.select().from(booksBankTxns).where(eq(booksBankTxns.companyId, companyId)))
      .map((row) => row.matchedJournalId)
      .filter((value): value is string => Boolean(value)),
  )

  const out: MatchSuggestion[] = []
  for (const txn of txns) {
    const gl = glByBank.get(txn.bankAccountId)
    if (!gl) continue
    const amount = Number(txn.amount)
    let best: MatchSuggestion | null = null
    for (const journal of journalRows) {
      if (journal.account_id !== gl) continue
      if (used.has(journal.id)) continue
      // The journal's net on the cash account is already the direction the statement shows:
      // a deposit debits cash, so both read positive; a withdrawal credits it, so both read negative.
      const journalAmount = Number(journal.net)
      if (journalAmount !== amount) continue
      const gap = Math.abs(daysBetween(journal.date, txn.date))
      if (gap > 7) continue
      const words = journal.memo
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length > 3)
      const describes = words.some((word) => txn.description.toLowerCase().includes(word))
      const score = 1 - gap * 0.05 + (describes ? 0.1 : 0)
      const reason = gap === 0 ? "Same amount, same day" : `Same amount, ${gap} day${gap === 1 ? "" : "s"} apart`
      if (!best || score > best.score) {
        best = {
          bankTxnId: txn.id,
          journalId: journal.id,
          journalNumber: journal.number,
          date: journal.date,
          amount: journalAmount,
          memo: journal.memo,
          score: Math.min(1, score),
          reason: describes ? `${reason}, memo matches` : reason,
        }
      }
    }
    if (best && best.score >= 0.5) {
      out.push(best)
      used.add(best.journalId)
    }
  }
  return out
}

/** Accept a suggestion, or a match a person picked by hand. */
export async function matchTransaction(principal: Principal, companyId: string, txnId: string, journalId: string) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [txn] = await db.select().from(booksBankTxns).where(and(eq(booksBankTxns.id, txnId), eq(booksBankTxns.companyId, companyId)))
  if (!txn) throw booksError(404, "That transaction is not in the queue.", "not_found")
  if (txn.status === "matched") throw booksError(409, "That transaction is already matched.", "already_matched")
  const journalRows = await db.execute<{ net: string | number }>(
    sql.raw(`select coalesce(sum(debit - credit), 0)::bigint as net from bk_journal_lines
             where journal_id = '${journalId.replace(/'/g, "''")}'
               and account_id = (select gl_account_id from bk_bank_accounts where id = '${txn.bankAccountId.replace(/'/g, "''")}')`),
  )
  const record = ((journalRows as unknown as { rows?: { net: string | number }[] }).rows ?? (journalRows as unknown as { net: string | number }[]))[0]
  const net = Number(record?.net ?? 0)
  if (net !== Number(txn.amount)) throw booksError(422, "That journal does not move the bank account by the amount on the statement.", "amount_mismatch")
  await db.update(booksBankTxns).set({ status: "matched", matchedJournalId: journalId }).where(eq(booksBankTxns.id, txnId))
  await recordAudit({ companyId, principal, action: "bank.matched", entity: "bank_txn", entityId: txnId, detail: `Matched to journal ${journalId}` })
  return { id: txnId, status: "matched" as const, journalId }
}

/**
 * Categorize a transaction: post a journal for it and mark it done.
 *
 * A deposit is a debit to the bank account and a credit to the chosen account; a
 * withdrawal is the mirror. That makes the bank account's ledger balance move by
 * exactly the statement amount, which is what reconciliation then agrees with.
 */
export async function categorizeTransaction(
  principal: Principal,
  companyId: string,
  txnId: string,
  input: { accountId: string; memo?: string; vendorId?: string | null; customerId?: string | null; classId?: string | null; ruleId?: string | null; createRule?: { name: string; autoApply?: boolean } | null },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [txn] = await db.select().from(booksBankTxns).where(and(eq(booksBankTxns.id, txnId), eq(booksBankTxns.companyId, companyId)))
  if (!txn) throw booksError(404, "That transaction is not in the queue.", "not_found")
  if (txn.status === "matched" || txn.status === "categorized") throw booksError(409, "That transaction is already handled.", "already_handled")
  const [bank] = await db.select().from(booksBankAccounts).where(eq(booksBankAccounts.id, txn.bankAccountId))
  if (!bank) throw booksError(404, "That bank account is not linked.", "not_found")
  const accounts = await accountsByCode(companyId)
  const counter = accounts.find((account) => account.id === input.accountId)
  if (!counter) throw booksError(422, "That account is not on these books.", "missing_account")
  if (counter.id === bank.glAccountId) throw booksError(422, "A transaction cannot be categorized to the account it came from.", "same_account")

  const amount = Number(txn.amount)
  const memo = input.memo?.trim() || txn.description
  await assertAfterClosingDate(companyId, txn.date, "A categorized bank line")
  const dims = { vendorId: input.vendorId ?? null, customerId: input.customerId ?? null, classId: input.classId ?? null }
  const lines =
    amount > 0
      ? [
          { accountId: bank.glAccountId, debit: amount, memo },
          { accountId: counter.id, credit: amount, memo, ...dims },
        ]
      : [
          { accountId: counter.id, debit: -amount, memo, ...dims },
          { accountId: bank.glAccountId, credit: -amount, memo },
        ]
  const posted = await postJournal(principal, {
    companyId,
    date: txn.date,
    memo: `Bank · ${txn.description}`,
    source: "bank_import",
    sourceId: txn.id,
    lines,
  })
  await db.update(booksBankTxns).set({ status: "categorized", accountId: counter.id, matchedJournalId: posted.id, ruleId: input.ruleId ?? txn.ruleId }).where(eq(booksBankTxns.id, txnId))
  if (input.createRule) {
    await createBankRule(principal, companyId, {
      name: input.createRule.name,
      conditions: [{ field: "description", op: "contains", value: txn.description.split(/\s+/).slice(0, 2).join(" ") || txn.description }],
      actions: { accountId: counter.id, memo },
      autoApply: input.createRule.autoApply ?? true,
    })
  }
  await recordAudit({ companyId, principal, action: "bank.categorized", entity: "bank_txn", entityId: txnId, detail: `${txn.description} → ${counter.name}` })
  return { id: txnId, status: "categorized" as const, journalId: posted.id, accountId: counter.id }
}

/* ------------------------------------------------------------------ */
/* Splitting one bank line across several accounts                     */
/* ------------------------------------------------------------------ */

export interface SplitLineInput {
  accountId: string
  /** Positive for a withdrawal-side line, matched against the statement amount. */
  amount: number
  memo?: string
  classId?: string | null
}

/**
 * Split one bank transaction across several expense or income accounts.
 *
 * The bank account moves by the statement amount exactly once, and the counter
 * accounts take the parts. The parts must add to the statement amount to the cent —
 * a split that does not balance is refused rather than rounded into place, because
 * the whole point of the split is that the bank side stays true to the statement.
 *
 * The sign follows the statement: a withdrawal is split across debits (cost) and a
 * deposit across credits (income). A caller passes positive parts in both cases and
 * the direction comes from the transaction itself.
 */
export async function splitBankTransaction(
  principal: Principal,
  companyId: string,
  txnId: string,
  input: { lines: SplitLineInput[]; memo?: string },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [txn] = await db.select().from(booksBankTxns).where(and(eq(booksBankTxns.id, txnId), eq(booksBankTxns.companyId, companyId)))
  if (!txn) throw booksError(404, "That transaction is not in the queue.", "not_found")
  if (txn.status === "matched" || txn.status === "categorized") throw booksError(409, "That transaction is already handled.", "already_handled")
  const lines = (input.lines ?? []).filter((line) => line.accountId && Math.trunc(line.amount) > 0)
  if (lines.length < 2) throw booksError(422, "A split needs at least two parts with an amount.", "split_too_short")
  const total = lines.reduce((sum, line) => sum + Math.trunc(line.amount), 0)
  const statement = Math.abs(Number(txn.amount))
  if (total !== statement) {
    throw booksError(422, `The split adds to ${total} but the statement line is ${statement}. They must agree to the cent.`, "split_unbalanced")
  }
  const [bank] = await db.select().from(booksBankAccounts).where(eq(booksBankAccounts.id, txn.bankAccountId))
  if (!bank) throw booksError(404, "That bank account is not linked.", "not_found")
  const accounts = await accountsByCode(companyId)
  for (const line of lines) {
    const account = accounts.find((row) => row.id === line.accountId)
    if (!account) throw booksError(422, "One of the split accounts is not on these books.", "missing_account")
    if (account.id === bank.glAccountId) throw booksError(422, "A split cannot post back to the account it came from.", "same_account")
  }
  const deposit = Number(txn.amount) > 0
  const memo = input.memo?.trim() || txn.description
  await assertAfterClosingDate(companyId, txn.date, "A split bank line")
  const journalLines: Parameters<typeof postJournal>[1]["lines"] = lines.map((line) => ({
    accountId: line.accountId,
    credit: deposit ? Math.trunc(line.amount) : undefined,
    debit: deposit ? undefined : Math.trunc(line.amount),
    memo: line.memo?.trim() || memo,
    classId: line.classId ?? null,
  }))
  journalLines.push({
    accountId: bank.glAccountId,
    debit: deposit ? statement : undefined,
    credit: deposit ? undefined : statement,
    memo,
  })
  const posted = await postJournal(principal, {
    companyId,
    date: txn.date,
    memo: `Bank split · ${txn.description}`,
    source: "bank_import",
    sourceId: txn.id,
    lines: journalLines,
  })
  const splitId = newBooksId("bsplit")
  let order = 0
  for (const line of lines) {
    await db.insert(booksBankTxnSplits).values({
      id: `${splitId}_${order}`,
      companyId,
      txnId,
      accountId: line.accountId,
      amount: Math.trunc(line.amount),
      memo: line.memo?.trim() ?? "",
      classId: line.classId ?? null,
      sortOrder: order,
    })
    order += 1
  }
  await db.update(booksBankTxns).set({ status: "categorized", matchedJournalId: posted.id, note: `Split across ${lines.length} accounts` }).where(eq(booksBankTxns.id, txnId))
  await recordAudit({
    companyId,
    principal,
    action: "bank.split",
    entity: "bank_txn",
    entityId: txnId,
    detail: `${txn.description} split across ${lines.length} accounts for ${total}`,
    after: { amount: total, memo },
  })
  return { id: txnId, status: "categorized" as const, journalId: posted.id, parts: lines.length, total }
}

/** The parts a transaction was split into, for the queue to show. */
export async function listSplits(principal: Principal, companyId: string, txnId?: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksBankTxnSplits.companyId, companyId)]
  if (txnId) clauses.push(eq(booksBankTxnSplits.txnId, txnId))
  const rows = await db.select().from(booksBankTxnSplits).where(and(...clauses)).orderBy(asc(booksBankTxnSplits.sortOrder))
  return rows.map((row) => ({ id: row.id, txnId: row.txnId, accountId: row.accountId, amount: Number(row.amount), memo: row.memo, classId: row.classId }))
}

export async function excludeTransaction(principal: Principal, companyId: string, txnId: string, note = "") {  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  const [txn] = await db.select().from(booksBankTxns).where(and(eq(booksBankTxns.id, txnId), eq(booksBankTxns.companyId, companyId)))
  if (!txn) throw booksError(404, "That transaction is not in the queue.", "not_found")
  await db.update(booksBankTxns).set({ status: "excluded", note: note.trim() }).where(eq(booksBankTxns.id, txnId))
  await recordAudit({ companyId, principal, action: "bank.excluded", entity: "bank_txn", entityId: txnId, detail: note.trim() || "Excluded from the queue" })
  return { id: txnId, status: "excluded" as const }
}

export async function reopenTransaction(principal: Principal, companyId: string, txnId: string) {
  await assertBooksCapability(principal, companyId, "books.write")
  const db = await getDb()
  await db.update(booksBankTxns).set({ status: "imported", matchedJournalId: null, accountId: null }).where(and(eq(booksBankTxns.id, txnId), eq(booksBankTxns.companyId, companyId)))
  return { id: txnId, status: "imported" as const }
}

/* ------------------------------------------------------------------ */
/* Reconciliation                                                      */
/* ------------------------------------------------------------------ */

export interface ReconciliationMath {
  /** Balance of the GL account through the end of the statement period. */
  glBalance: number
  /** What the statement says the closing balance was. */
  statementClosing: number
  /** Everything ticked in this run, for the record. */
  cleared: number
  /** Statement lines in the window the books do not know about yet. */
  uncleared: number
  /** Book entries on the account that the statement never showed. */
  outstanding: number
  /** glBalance plus uncleared minus outstanding, which must equal the statement. */
  reconciled: number
  difference: number
  balanced: boolean
}

/**
 * The reconciliation identity, computed the way an accountant does it:
 *
 *   book balance
 *   + statement lines not yet in the books
 *   - book lines not yet on the statement
 *   = the statement's closing balance
 *
 * Each term is read from the database. A statement line that has already been
 * matched or categorized has a journal behind it, so it is inside the book balance
 * and is deliberately *not* counted again as uncleared — that is the double count
 * that makes a reconciliation look balanced when it is not. Nothing is derived
 * from the difference, so a wrong statement cannot absorb its own error.
 */
export async function reconciliationMath(
  companyId: string,
  bankAccountId: string,
  startDate: string,
  endDate: string,
  statementClosing: number,
  clearedIds: string[],
): Promise<ReconciliationMath> {
  const db = await getDb()
  const [bank] = await db.select().from(booksBankAccounts).where(eq(booksBankAccounts.id, bankAccountId))
  if (!bank) throw booksError(404, "That bank account is not linked.", "not_found")
  const glRows = await db.execute<{ net: string | number }>(
    sql.raw(`select coalesce(sum(l.debit - l.credit), 0)::bigint as net
             from bk_journal_lines l join bk_journals j on j.id = l.journal_id
             where j.company_id = '${companyId.replace(/'/g, "''")}'
               and j.status = 'posted' and l.account_id = '${bank.glAccountId.replace(/'/g, "''")}'
               and j.date <= '${endDate.replace(/'/g, "''")}'`),
  )
  const glRecord = ((glRows as unknown as { rows?: { net: string | number }[] }).rows ?? (glRows as unknown as { net: string | number }[]))[0]
  const glBalance = Number(glRecord?.net ?? 0)

  const txns = await db.select().from(booksBankTxns).where(and(eq(booksBankTxns.companyId, companyId), eq(booksBankTxns.bankAccountId, bankAccountId)))
  const inWindow = txns.filter((txn) => txn.date >= startDate && txn.date <= endDate && txn.status !== "excluded")
  const clearedSet = new Set(clearedIds)
  const cleared = inWindow.filter((txn) => clearedSet.has(txn.id)).reduce((sum, txn) => sum + Number(txn.amount), 0)
  // Only a line with no journal behind it is missing from the books.
  const uncleared = inWindow
    .filter((txn) => txn.status === "imported" || !txn.matchedJournalId)
    .reduce((sum, txn) => sum + Number(txn.amount), 0)

  const matched = new Set(txns.map((txn) => txn.matchedJournalId).filter((value): value is string => Boolean(value)))
  const journalRows = await db.execute<{ id: string; net: string | number }>(
    sql.raw(`select j.id, sum(l.debit - l.credit)::bigint as net
             from bk_journals j join bk_journal_lines l on l.journal_id = j.id
             where j.company_id = '${companyId.replace(/'/g, "''")}'
               and j.status = 'posted' and l.account_id = '${bank.glAccountId.replace(/'/g, "''")}'
               and j.date >= '${startDate.replace(/'/g, "''")}' and j.date <= '${endDate.replace(/'/g, "''")}'
             group by j.id`),
  )
  const journalList = ((journalRows as unknown as { rows?: { id: string; net: string | number }[] }).rows ??
    (journalRows as unknown as { id: string; net: string | number }[])) as unknown as { id: string; net: string | number }[]
  const outstanding = (Array.isArray(journalList) ? journalList : [])
    .filter((journal) => !matched.has(journal.id))
    .reduce((sum, journal) => sum + Number(journal.net), 0)

  const reconciled = glBalance + uncleared - outstanding
  return {
    glBalance,
    statementClosing,
    cleared,
    uncleared,
    outstanding,
    reconciled,
    difference: reconciled - statementClosing,
    balanced: reconciled === statementClosing,
  }
}

export async function startReconciliation(
  principal: Principal,
  companyId: string,
  input: { bankAccountId: string; startDate: string; endDate: string; statementOpening?: number; statementClosing: number },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  await getBankAccount(principal, companyId, input.bankAccountId)
  if (input.endDate < input.startDate) throw badRequest("The statement period ends before it starts.")
  const db = await getDb()
  const id = newBooksId("brec")
  await db.insert(booksReconciliations).values({
    id,
    companyId,
    bankAccountId: input.bankAccountId,
    startDate: input.startDate,
    endDate: input.endDate,
    statementOpening: input.statementOpening ?? 0,
    statementClosing: input.statementClosing,
    status: "open",
    completedAt: null,
    completedByName: "",
    clearedCount: 0,
  })
  await recordAudit({ companyId, principal, action: "reconciliation.started", entity: "reconciliation", entityId: id, detail: `${input.startDate} to ${input.endDate}` })
  return getReconciliation(principal, companyId, id)
}

export async function getReconciliation(principal: Principal, companyId: string, reconId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const [row] = await db.select().from(booksReconciliations).where(and(eq(booksReconciliations.id, reconId), eq(booksReconciliations.companyId, companyId)))
  if (!row) throw booksError(404, "That reconciliation is not on these books.", "not_found")
  const cleared = await db.select().from(booksReconCleared).where(eq(booksReconCleared.reconciliationId, reconId))
  const clearedIds = cleared.map((item) => item.bankTxnId)
  const math = await reconciliationMath(companyId, row.bankAccountId, row.startDate, row.endDate, Number(row.statementClosing), clearedIds)
  const txns = await db
    .select()
    .from(booksBankTxns)
    .where(and(eq(booksBankTxns.companyId, companyId), eq(booksBankTxns.bankAccountId, row.bankAccountId)))
    .orderBy(asc(booksBankTxns.date))
  return {
    id: row.id,
    companyId: row.companyId,
    bankAccountId: row.bankAccountId,
    startDate: row.startDate,
    endDate: row.endDate,
    statementOpening: Number(row.statementOpening),
    statementClosing: Number(row.statementClosing),
    status: row.status,
    completedAt: row.completedAt?.toISOString() ?? null,
    completedByName: row.completedByName,
    clearedIds,
    transactions: txns
      .filter((txn) => txn.date >= row.startDate && txn.date <= row.endDate && txn.status !== "excluded")
      .map((txn) => ({
        id: txn.id,
        date: txn.date,
        description: txn.description,
        amount: Number(txn.amount),
        status: txn.status,
        cleared: clearedIds.includes(txn.id),
      })),
    math,
  }
}

export async function setCleared(principal: Principal, companyId: string, reconId: string, txnId: string, cleared: boolean) {
  await assertBooksCapability(principal, companyId, "books.write")
  const recon = await getReconciliation(principal, companyId, reconId)
  if (recon.status === "completed") throw booksError(409, "That reconciliation is finished and locked.", "completed")
  const db = await getDb()
  if (cleared) {
    const exists = await db
      .select()
      .from(booksReconCleared)
      .where(and(eq(booksReconCleared.reconciliationId, reconId), eq(booksReconCleared.bankTxnId, txnId)))
    if (!exists.length) {
      const txn = recon.transactions.find((row) => row.id === txnId)
      await db.insert(booksReconCleared).values({ id: newBooksId("brc"), reconciliationId: reconId, bankTxnId: txnId, amount: txn?.amount ?? 0 })
    }
  } else {
    await db.delete(booksReconCleared).where(and(eq(booksReconCleared.reconciliationId, reconId), eq(booksReconCleared.bankTxnId, txnId)))
  }
  return getReconciliation(principal, companyId, reconId)
}

/**
 * Finish a reconciliation. It only completes when the identity holds, so a
 * statement can never be closed with a difference left in it — the error is
 * reported back with the exact gap instead of being absorbed.
 */
export async function completeReconciliation(principal: Principal, companyId: string, reconId: string) {
  await assertBooksCapability(principal, companyId, "books.write")
  const recon = await getReconciliation(principal, companyId, reconId)
  if (recon.status === "completed") return recon
  if (!recon.math.balanced) {
    throw booksError(
      422,
      `The statement is off by ${recon.math.difference}. Book balance ${recon.math.glBalance} plus uncleared ${recon.math.uncleared} minus outstanding ${recon.math.outstanding} is ${recon.math.reconciled}, not ${recon.math.statementClosing}.`,
      "not_reconciled",
    )
  }
  const db = await getDb()
  await db
    .update(booksReconciliations)
    .set({ status: "completed", completedAt: new Date(), completedByName: principal.name, clearedCount: recon.clearedIds.length })
    .where(eq(booksReconciliations.id, reconId))
  await recordAudit({ companyId, principal, action: "reconciliation.completed", entity: "reconciliation", entityId: reconId, detail: `${recon.startDate} to ${recon.endDate} at ${recon.statementClosing}` })
  return getReconciliation(principal, companyId, reconId)
}

export async function listReconciliations(principal: Principal, companyId: string, bankAccountId?: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const clauses = [eq(booksReconciliations.companyId, companyId)]
  if (bankAccountId) clauses.push(eq(booksReconciliations.bankAccountId, bankAccountId))
  const rows = await db.select().from(booksReconciliations).where(and(...clauses)).orderBy(desc(booksReconciliations.endDate))
  return rows.map((row) => ({
    id: row.id,
    bankAccountId: row.bankAccountId,
    startDate: row.startDate,
    endDate: row.endDate,
    statementOpening: Number(row.statementOpening),
    statementClosing: Number(row.statementClosing),
    status: row.status,
    completedAt: row.completedAt?.toISOString() ?? null,
    completedByName: row.completedByName,
    clearedCount: row.clearedCount,
  }))
}

/* ------------------------------------------------------------------ */
/* Transfers                                                           */
/* ------------------------------------------------------------------ */

/** Money moving between two of the same company's accounts: one debit, one credit, no income. */
export async function recordTransfer(
  principal: Principal,
  companyId: string,
  input: { fromAccountId: string; toAccountId: string; date: string; amount: number; memo?: string },
) {
  await assertBooksCapability(principal, companyId, "books.write")
  if (input.amount <= 0) throw badRequest("A transfer needs an amount above zero.")
  if (input.fromAccountId === input.toAccountId) throw badRequest("A transfer needs two different accounts.")
  await assertAfterClosingDate(companyId, input.date, "A transfer")
  const accounts = await accountsByCode(companyId)
  const from = accounts.find((account) => account.id === input.fromAccountId)
  const to = accounts.find((account) => account.id === input.toAccountId)
  if (!from || !to) throw booksError(422, "Both accounts must be on these books.", "missing_account")
  const db = await getDb()
  const id = newBooksId("btr")
  const posted = await postJournal(principal, {
    companyId,
    date: input.date,
    memo: input.memo?.trim() || `Transfer ${from.name} to ${to.name}`,
    source: "transfer",
    sourceId: id,
    lines: [
      { accountId: to.id, debit: input.amount, memo: `From ${from.name}` },
      { accountId: from.id, credit: input.amount, memo: `To ${to.name}` },
    ],
  })
  await db.insert(booksTransfers).values({
    id,
    companyId,
    fromAccountId: from.id,
    toAccountId: to.id,
    date: input.date,
    amount: input.amount,
    memo: input.memo?.trim() ?? "",
    journalId: posted.id,
  })
  await recordAudit({ companyId, principal, action: "transfer.recorded", entity: "transfer", entityId: id, detail: `${input.amount} from ${from.name} to ${to.name}` })
  return { id, journalId: posted.id }
}

export async function listTransfers(principal: Principal, companyId: string) {
  await assertBooksCompany(principal, companyId)
  const db = await getDb()
  const rows = await db.select().from(booksTransfers).where(eq(booksTransfers.companyId, companyId)).orderBy(desc(booksTransfers.date))
  return rows.map((row) => ({ ...row, amount: Number(row.amount) }))
}

/* ------------------------------------------------------------------ */
/* Queue summary for the home screen                                   */
/* ------------------------------------------------------------------ */

export async function bankQueueSummary(principal: Principal, companyId: string) {
  const queue = await listBankQueue(principal, companyId, { status: ["imported"] })
  const rules = await listBankRules(principal, companyId)
  return {
    waiting: queue.length,
    inflow: queue.filter((row) => row.amount > 0).reduce((sum, row) => sum + row.amount, 0),
    outflow: queue.filter((row) => row.amount < 0).reduce((sum, row) => sum + Math.abs(row.amount), 0),
    rules: rules.length,
    autoRules: rules.filter((rule) => rule.autoApply).length,
  }
}

export { roundHalfUp, periodEnd, periodOf }
