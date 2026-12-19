import { allNavItems } from "./nav"
import type { Book } from "./types"

/**
 * Global search.
 *
 * One index over everything a person might look for: desks, companies, people and
 * agents, customers, invoices, vendors, deals, work, decisions and documents. It is
 * built from the *scoped* book, so a company member searches their own slice and
 * cannot find their way past a wall.
 *
 * Ranking is deliberately plain and predictable — exact, then prefix, then word
 * prefix, then substring, then a fuzzy subsequence — so the same query always
 * returns the same order and a keyboard user's muscle memory is worth something.
 */

/**
 * `ask` is not a record on the book: it is the analyst, offered as a destination for
 * whatever the operator typed. It ranks first when present, because someone who has
 * typed a question wants it answered rather than filed.
 */
export type HitKind = "ask" | "desk" | "company" | "person" | "customer" | "invoice" | "vendor" | "deal" | "work" | "decision" | "document"

export interface SearchHit {
  id: string
  kind: HitKind
  group: string
  code: string
  label: string
  hint: string
  href: string
  haystack: string
}

const CODE: Record<HitKind, string> = {
  ask: "ASK",
  desk: "DESK",
  company: "UNIT",
  person: "PPL",
  customer: "CUS",
  invoice: "INV",
  vendor: "VEN",
  deal: "DEAL",
  work: "WRK",
  decision: "DEC",
  document: "DOC",
}

const GROUP: Record<HitKind, string> = {
  ask: "BI Analyst",
  desk: "Desks",
  company: "Companies",
  person: "People and agents",
  customer: "Customers",
  invoice: "Invoices",
  vendor: "Vendors",
  deal: "Deals",
  work: "Work",
  decision: "Decisions",
  document: "Documents",
}

/** The group a hit is filed under, exported so the rail and the guard agree on it. */
export const GROUP_LABELS = GROUP

function hit(kind: HitKind, id: string, label: string, hint: string, href: string, extra = ""): SearchHit {
  return {
    id: `${kind}:${id}`,
    kind,
    group: GROUP[kind],
    code: CODE[kind],
    label,
    hint,
    href,
    haystack: `${label} ${hint} ${extra}`.toLowerCase(),
  }
}

export function buildSearchIndex(book: Book, holdcoWide: boolean, owner = false): SearchHit[] {
  const rows: SearchHit[] = []

  for (const item of allNavItems({ holdcoWide, owner })) {
    rows.push(hit("desk", item.href, item.label, item.hint ?? item.group, item.href, `${item.code} ${item.group}`))
  }
  for (const company of book.companies) {
    rows.push(hit("company", company.id, company.name, `${company.industry} · ${company.status}`, `/companies/${company.id}`, company.legalName))
  }
  for (const person of book.people) {
    // A linked person opens its roster profile; an unlinked one opens the economics desk.
    const href = person.actorId ? `/operations/team/${person.actorId}` : "/people"
    rows.push(hit("person", person.id, person.name, `${person.role} · ${person.kind}`, href, person.role))
  }
  for (const customer of book.customers) {
    rows.push(hit("customer", customer.id, customer.name, customer.segment, `/companies/${customer.companyId}?tab=receivables`, customer.segment))
  }
  for (const invoice of book.invoices) {
    const customer = book.customers.find((row) => row.id === invoice.customerId)
    rows.push(
      hit(
        "invoice",
        invoice.id,
        invoice.number,
        `${customer?.name ?? "Customer"} · ${invoice.status}`,
        `/companies/${invoice.companyId}?tab=receivables`,
        customer?.name ?? "",
      ),
    )
  }
  for (const vendor of book.vendors) {
    rows.push(hit("vendor", vendor.id, vendor.name, vendor.category, `/companies/${vendor.companyId}?tab=payables`, vendor.category))
  }
  for (const deal of book.deals) {
    rows.push(hit("deal", deal.id, deal.name, `${deal.stage} · ${deal.customerName}`, "/demand", deal.customerName))
  }
  for (const item of book.work) {
    rows.push(hit("work", item.id, item.title, `${item.status} · ${item.notes.slice(0, 50)}`, "/work", item.notes))
  }
  for (const meeting of book.meetings) {
    for (const decision of meeting.decisions) {
      rows.push(hit("decision", decision.id, decision.title, `${decision.status} · ${meeting.title}`, "/meetings", decision.detail))
    }
  }
  for (const document of book.documents) {
    rows.push(hit("document", document.id, document.name, `${document.kind} · ${document.location}`, "/documents", document.note))
  }
  return rows
}

/**
 * 0 exact label, 1 label prefix, 2 the needle starts a word anywhere in the row,
 * 3 the needle is inside a word, 4 a fuzzy subsequence, -1 no match.
 */
export function scoreHit(candidate: SearchHit, query: string): number {
  const needle = query.trim().toLowerCase()
  if (!needle) return 4
  const label = candidate.label.toLowerCase()
  if (label === needle) return 0
  if (label.startsWith(needle)) return 1
  if (candidate.haystack.split(/\s+/).some((word) => word.startsWith(needle))) return 2
  if (candidate.haystack.includes(needle)) return 3
  return isSubsequence(candidate.haystack, needle) ? 4 : -1
}

function isSubsequence(haystack: string, needle: string) {
  if (!needle.length) return true
  let cursor = 0
  for (const char of haystack) {
    if (char === needle[cursor]) cursor += 1
    if (cursor === needle.length) return true
  }
  return false
}

/** Desks first, because the fastest way somewhere is usually a desk. */
const KIND_ORDER: HitKind[] = ["ask", "desk", "company", "person", "decision", "deal", "work", "customer", "invoice", "vendor", "document"]

export interface HitGroup {
  group: string
  hits: SearchHit[]
}

/**
 * The analyst, offered for whatever was typed.
 *
 * "Ask BI: how did margin move" is a destination, not a record: it opens the desk
 * with the question already in the box. The href carries the query so a bookmark or
 * a new tab lands on the same question.
 */
export function askHitFor(query: string): SearchHit | null {
  const question = query.trim()
  if (question.length < 2) return null
  return {
    id: "ask:bi",
    kind: "ask",
    group: GROUP.ask,
    code: CODE.ask,
    label: `Ask BI: ${question}`,
    hint: "a private analyst over your own data",
    href: `/bi?q=${encodeURIComponent(question)}`,
    haystack: `ask bi analyst question ${question}`.toLowerCase(),
  }
}

/**
 * Rank the index, then put any caller-supplied hits first. The palette passes the
 * ask hit in this way, so it stays a result the keyboard can reach without the
 * index having to know about the analyst.
 */
export function searchAll(index: SearchHit[], query: string, limit = 60, leading: SearchHit[] = []): HitGroup[] {
  const scored = index
    .map((candidate) => ({ candidate, score: scoreHit(candidate, query) }))
    .filter((entry) => entry.score >= 0)
    .sort(
      (a, b) =>
        a.score - b.score ||
        KIND_ORDER.indexOf(a.candidate.kind) - KIND_ORDER.indexOf(b.candidate.kind) ||
        a.candidate.label.localeCompare(b.candidate.label),
    )
    .slice(0, limit)
    .map((entry) => entry.candidate)

  const groups: HitGroup[] = []
  const byGroup = new Map<string, SearchHit[]>()
  for (const candidate of [...leading, ...scored]) {
    const list = byGroup.get(candidate.group) ?? []
    list.push(candidate)
    byGroup.set(candidate.group, list)
  }
  for (const [group, hits] of byGroup) groups.push({ group, hits })
  return groups
}
