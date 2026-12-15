import {
  assertCompany,
  badRequest,
  forbidden,
  isHoldcoWide,
  type Principal,
} from "./access"

/**
 * The edit wall.
 *
 * Every collection a desk can write is declared once, here, with three facts:
 *
 *  1. whether a row belongs to a company, and so sits behind the company wall;
 *  2. which fields a reader may write; and
 *  3. which fields are derived, and therefore may never be written by hand.
 *
 * The browser then asks this module's route to authorise a write before it applies
 * it. That ordering matters: a member cannot reach another company's record by
 * calling the store directly from a console, because the store is only ever
 * updated for a write the server said yes to. The figures still live in the
 * browser, so this is not a database permission — it is the one place that decides
 * whether a write is allowed, and every edit path goes through it.
 */

export type WriteKind = "create" | "update" | "archive"

export interface FieldRule {
  /** The field name on the record. */
  key: string
  /** `text` is trimmed and may be required; `number` must be finite. */
  type: "text" | "number" | "integer" | "date" | "period" | "boolean" | "enum" | "list"
  required?: boolean
  /** Enumerated values, when `type` is `enum`. */
  values?: string[]
  min?: number
  max?: number
  /** A human sentence used as the inline validation message. */
  label: string
  /** The value a brand-new record starts with, so a form never opens out of range. */
  default?: string | number
}

export interface CollectionRule {
  /** The store key, e.g. `work`. */
  collection: string
  /** A noun for the error copy: "a work item". */
  noun: string
  /** A record of this collection belongs to a company, so the wall applies. */
  company: boolean
  /** Fields a reader may write. */
  fields: FieldRule[]
  /**
   * Fields that are computed from other rows. They are read-only everywhere: a
   * derived figure is shown with a link to its inputs instead of an input.
   */
  computed?: string[]
  /** Only a holdco owner or admin may write this collection at all. */
  holdcoOnly?: boolean
}

const text = (key: string, label: string, required = false): FieldRule => ({ key, type: "text", label, required })
const num = (key: string, label: string, extra: Partial<FieldRule> = {}): FieldRule => ({ key, type: "number", label, ...extra })

const date = (key: string, label: string, required = false): FieldRule => ({ key, type: "date", label, required })
const period = (key: string, label: string, required = false): FieldRule => ({ key, type: "period", label, required })
/**
 * An enumerated field.
 *
 * Never required: a partial update sends only what changed, and a create falls back
 * to the applier's own default, so demanding a status on every save would make an
 * edit of one number impossible.
 */
const pick = (key: string, label: string, values: string[]): FieldRule => ({ key, type: "enum", label, values })
const list = (key: string, label: string): FieldRule => ({ key, type: "list", label })

/* ------------------------------------------------------------------ */
/* The registry                                                        */
/* ------------------------------------------------------------------ */

export const EDITABLE: Record<string, CollectionRule> = {
  companies: {
    collection: "companies",
    noun: "a company",
    company: false,
    // A company profile is the identity of a legal entity, so it is a holdco
    // owner's write: a member can read it, not rename it.
    holdcoOnly: true,
    fields: [
      text("name", "Name", true),
      text("legalName", "Legal name"),
      text("industry", "Industry"),
      pick("status", "Status", ["operating", "dormant", "exited"]),
      pick("health", "Health", ["grow", "hold", "fix", "stop"]),
      pick("businessModel", "Model", ["saas", "services", "commerce", "marketplace", "other"]),
      pick("entityType", "Entity", ["c-corp", "s-corp", "llc", "ltd", "lp"]),
      num("ownershipPct", "Ownership %", { min: 0, max: 100 }),
      text("hq", "HQ"),
      text("website", "Website"),
      text("founded", "Founded"),
      text("description", "Description"),
      text("moatNote", "Why customers stay"),
      text("productLead", "Product lead"),
      list("officers", "Officers"),
    ],
  },
  work: {
    collection: "work",
    noun: "a work item",
    company: true,
    fields: [
      text("title", "Title", true),
      text("assigneeId", "Assignee"),
      pick("status", "Status", ["backlog", "doing", "blocked", "done"]),
      date("due", "Due"),
      text("notes", "Notes"),
      num("priority", "Priority", { min: 0, max: 5 }),
      text("doneNote", "Done"),
      text("nextNote", "Next"),
      text("stuckNote", "Stuck"),
    ],
  },
  objectives: {
    collection: "objectives",
    noun: "a goal",
    company: true,
    fields: [
      text("title", "Title", true),
      text("quarter", "Quarter", true),
      text("ownerId", "Owner"),
      // Progress is the reader's own record of where a goal has got to, so it is an
      // input; the average across goals is computed and lives on the Goals desk.
      num("progress", "Progress", { min: 0, max: 1 }),
      list("keyResults", "Key results"),
    ],
  },
  kpis: {
    collection: "kpis",
    noun: "a KPI",
    company: true,
    fields: [
      text("name", "Name", true),
      text("unit", "Unit"),
      num("target", "Target"),
      num("actual", "Actual"),
      pick("direction", "Better when", ["up", "down"]),
      pick("kind", "Kind", ["input", "output"]),
    ],
    // The gap to target is the thing a reader must not be able to invent: it is
    // computed from actual and target on every read.
    computed: ["gap"],
  },
  kpiDefs: {
    collection: "kpiDefs",
    noun: "a KPI definition",
    company: true,
    fields: [
      text("name", "KPI", true),
      text("definition", "Definition", true),
      text("source", "Source", true),
      num("alertAt", "Alert at", { min: 0, max: 1 }),
      text("ownerId", "Owner"),
    ],
  },
  meetings: {
    collection: "meetings",
    noun: "a meeting",
    company: true,
    fields: [
      text("title", "Title", true),
      pick("kind", "Kind", ["board", "operating", "one-on-one", "capital", "customer"]),
      date("at", "Held on"),
      list("attendees", "Attendees"),
      text("notes", "Notes"),
    ],
  },
  documents: {
    collection: "documents",
    noun: "a document",
    company: true,
    fields: [
      text("name", "Name", true),
      pick("kind", "Kind", ["contract", "board", "financials", "policy", "legal", "other"]),
      text("location", "Location", true),
      text("note", "Note"),
    ],
  },
  routines: {
    collection: "routines",
    noun: "a routine",
    company: true,
    fields: [
      text("title", "Title", true),
      pick("cadence", "Cadence", ["daily", "weekly", "monthly", "quarterly"]),
      text("ownerId", "Owner"),
      date("nextDue", "Next due"),
      list("steps", "Steps"),
    ],
  },
  candidates: {
    collection: "candidates",
    noun: "a candidate",
    company: false,
    fields: [
      text("name", "Name", true),
      text("roleId", "Role", true),
      pick("stage", "Stage", ["sourced", "screen", "interview", "offer", "hired", "passed"]),
      text("source", "Source"),
      text("note", "Note"),
    ],
  },
  roles: {
    collection: "roles",
    noun: "a role",
    company: true,
    fields: [text("title", "Title", true), pick("status", "Status", ["open", "interviewing", "offer", "filled"])],
  },
  deals: {
    collection: "deals",
    noun: "a deal",
    company: true,
    fields: [
      text("name", "Name", true),
      text("customerName", "Customer"),
      pick("stage", "Stage", ["lead", "qualified", "proposal", "negotiation", "won", "lost"]),
      num("amount", "Amount"),
      date("expectedClose", "Expected close"),
      text("ownerId", "Owner"),
      num("probability", "Probability", { min: 0, max: 1 }),
    ],
  },
  allocations: {
    collection: "allocations",
    noun: "an allocation",
    company: true,
    fields: [text("personId", "Person", true), num("percent", "Percent", { min: 0, max: 100 })],
  },
  people: {
    collection: "people",
    noun: "a person or agent",
    company: true,
    fields: [
      text("name", "Name", true),
      pick("kind", "Kind", ["person", "agent"]),
      text("role", "Role"),
      pick("status", "Status", ["active", "inactive"]),
      num("annualCost", "Annual cost", { min: 0 }),
      text("reportsToId", "Reports to"),
    ],
  },
  scenarios: {
    collection: "scenarios",
    noun: "a scenario",
    company: false,
    holdcoOnly: true,
    fields: [
      text("name", "Name", true),
      text("note", "Note"),
      num("revenueDelta", "Revenue change", { min: -1, max: 1, default: 0 }),
      num("costDelta", "Cost change", { min: -1, max: 1, default: 0 }),
      num("horizon", "Horizon", { type: "integer", min: 1, max: 36, default: 12 }),
    ],
  },
  customers: {
    collection: "customers",
    noun: "a customer",
    company: true,
    fields: [text("name", "Name", true), text("segment", "Segment"), date("since", "Customer since")],
  },
  vendors: {
    collection: "vendors",
    noun: "a vendor",
    company: true,
    fields: [text("name", "Name", true), text("category", "Category")],
  },
  invoices: {
    collection: "invoices",
    noun: "an invoice",
    company: true,
    fields: [
      text("number", "Number", true),
      pick("status", "Status", ["draft", "open", "paid", "overdue"]),
      num("amount", "Amount"),
      date("issue", "Issued"),
      date("due", "Due"),
      text("customerId", "Customer", true),
    ],
    // Aging is derived from the due date and the as-of month, never typed.
    computed: ["aging", "daysLate"],
  },
  bills: {
    collection: "bills",
    noun: "a bill",
    company: true,
    fields: [
      text("number", "Number", true),
      text("category", "Category"),
      pick("status", "Status", ["draft", "open", "paid", "overdue"]),
      num("amount", "Amount"),
      date("issue", "Issued"),
      date("due", "Due"),
      text("vendorId", "Vendor", true),
    ],
    computed: ["aging"],
  },
  assets: {
    collection: "assets",
    noun: "an asset",
    company: true,
    fields: [
      text("name", "Name", true),
      pick("category", "Category", ["equity", "ip", "real_estate", "equipment", "domain", "inventory", "other"]),
      num("bookValue", "Book value"),
      date("acquired", "Acquired"),
      text("location", "Location"),
      text("notes", "Notes"),
    ],
  },
  risks: {
    collection: "risks",
    noun: "a risk",
    company: true,
    fields: [
      text("title", "Title", true),
      num("severity", "Severity", { type: "integer", min: 1, max: 5 }),
      num("likelihood", "Likelihood", { type: "integer", min: 1, max: 5 }),
      text("ownerId", "Owner"),
      text("mitigation", "Mitigation"),
      pick("status", "Status", ["open", "mitigating", "closed"]),
    ],
  },
  events: {
    collection: "events",
    noun: "a corporate date",
    company: true,
    fields: [
      text("title", "Title", true),
      pick("kind", "Kind", ["filing", "insurance", "contract", "license", "board"]),
      date("due", "Due"),
      pick("status", "Status", ["upcoming", "done", "overdue"]),
    ],
  },
  pages: {
    collection: "pages",
    noun: "a page",
    company: true,
    fields: [
      text("title", "Title", true),
      pick("kind", "Kind", ["brief", "meeting", "decision", "sop"]),
      text("body", "Body"),
      date("reviewDate", "Review date"),
    ],
  },
  statements: {
    collection: "statements",
    noun: "a statement month",
    company: true,
    fields: [period("period", "Period", true), num("revenue", "Revenue"), num("cogs", "COGS")],
    // Equity is a plug, gross margin is a ratio, and net income is the P&L result:
    // all three are computed, so none of them is an input.
    computed: ["equity", "grossMargin", "netIncome", "operatingIncome"],
  },
  savedViews: {
    collection: "savedViews",
    noun: "a saved view",
    company: false,
    fields: [text("name", "Name", true), text("href", "Desk", true), text("query", "Query")],
  },
}

/**
 * The collections whose rows carry an archive flag.
 *
 * Archiving is the default way to retire a row: it keeps the record, keeps every
 * calculation that reads it unchanged, and hides it from the desk's own list. A
 * collection that is not here is one where "archive" would have no meaning — a
 * statement month, an invoice, a company profile — and so has no archive action.
 */
export const ARCHIVABLE = new Set([
  "work",
  "objectives",
  "kpis",
  "kpiDefs",
  "routines",
  "candidates",
  "roles",
  "deals",
  "customers",
  "vendors",
  "assets",
  "risks",
  "documents",
  "people",
  "invoices",
  "bills",
])

/** The collections a member may never write, whatever their company. */
export const HOLDCO_ONLY_COLLECTIONS = Object.values(EDITABLE)
  .filter((rule) => rule.holdcoOnly)
  .map((rule) => rule.collection)

export function ruleFor(collection: string): CollectionRule {
  const rule = EDITABLE[collection]
  if (!rule) throw badRequest(`There is no editable “${collection}” collection.`)
  return rule
}

/* ------------------------------------------------------------------ */
/* The wall                                                            */
/* ------------------------------------------------------------------ */

export interface WriteRequest {
  collection: string
  /** The row's company. Required for a company-scoped collection. */
  companyId?: string | null
  kind: WriteKind
  /** The row id, for an update or an archive. */
  id?: string | null
}

/**
 * Decide whether this principal may make this write.
 *
 * Owners and admins write anywhere. A member writes only inside a company they
 * belong to, and only to the collections their role covers — which is every
 * operating collection but not the company profile, the cap table or a scenario.
 * An agent token is a member: it can only touch the company on its own token.
 */
export function assertCanWrite(principal: Principal, request: WriteRequest) {
  const rule = ruleFor(request.collection)
  if (rule.holdcoOnly) {
    if (!isHoldcoWide(principal)) {
      throw forbidden(`${rule.noun} is a holdco owner's write.`)
    }
  }
  if (rule.collection === "companies" && request.kind !== "update") {
    if (!isHoldcoWide(principal)) throw forbidden("Only a holdco owner can add or archive a company.")
  }
  if (!rule.company) {
    // Holdco-level rows belong to the whole book, so a member may not create one.
    if (!isHoldcoWide(principal) && request.kind !== "update") {
      throw forbidden(`Only a holdco owner or admin can change ${rule.noun}.`)
    }
    return
  }
  const companyId = request.companyId ?? null
  assertCompany(principal, companyId)
  if (!companyId) throw badRequest(`Choose the company this record belongs to.`)
}

/** Whether a principal may write this collection on this company, for the UI to ask. */
export function canWrite(principal: Principal, collection: string, companyId?: string | null) {
  try {
    assertCanWrite(principal, { collection, companyId, kind: "update" })
    return true
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export interface ValidationIssue {
  field: string
  message: string
}

export interface ValidatedWrite {
  values: Record<string, unknown>
  issues: ValidationIssue[]
}

const PERIOD = /^\d{4}-\d{2}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Check a record against its rule.
 *
 * Only declared fields are read, so a request cannot smuggle in a computed field
 * or an unknown one: anything not in the rule's `fields` is dropped rather than
 * trusted. An issue is returned per field with a sentence a form can print beside
 * the input that caused it.
 */
export function validateWrite(
  rule: CollectionRule,
  input: Record<string, unknown>,
  options: { partial?: boolean } = {},
): ValidatedWrite {
  const values: Record<string, unknown> = {}
  const issues: ValidationIssue[] = []
  for (const field of rule.fields) {
    const present = Object.prototype.hasOwnProperty.call(input, field.key)
    const raw = input[field.key]
    if (!present || raw === null || raw === undefined || raw === "") {
      // A partial update sends only what changed, so a required field is only
      // required when the record is being created.
      if (field.required && !options.partial) issues.push({ field: field.key, message: `${field.label} is required.` })
      continue
    }
    switch (field.type) {
      case "text": {
        const value = String(raw).trim()
        if (field.required && !value) issues.push({ field: field.key, message: `${field.label} is required.` })
        else if (value.length > 500) issues.push({ field: field.key, message: `${field.label} is too long.` })
        else values[field.key] = value
        break
      }
      case "list": {
        const value = Array.isArray(raw) ? raw.map((entry) => String(entry).trim()).filter(Boolean) : []
        values[field.key] = value
        break
      }
      case "number":
      case "integer": {
        const value = typeof raw === "number" ? raw : Number(String(raw).replace(/[,$%\s]/g, ""))
        if (!Number.isFinite(value)) issues.push({ field: field.key, message: `${field.label} must be a number.` })
        else if (field.type === "integer" && !Number.isInteger(value)) issues.push({ field: field.key, message: `${field.label} must be a whole number.` })
        else if (field.min !== undefined && value < field.min) issues.push({ field: field.key, message: `${field.label} cannot be below ${field.min}.` })
        else if (field.max !== undefined && value > field.max) issues.push({ field: field.key, message: `${field.label} cannot be above ${field.max}.` })
        else values[field.key] = value
        break
      }
      case "enum": {
        const value = String(raw)
        if (!field.values?.includes(value)) issues.push({ field: field.key, message: `Choose one of: ${field.values?.join(", ")}.` })
        else values[field.key] = value
        break
      }
      case "date": {
        const value = String(raw)
        if (!DAY.test(value)) issues.push({ field: field.key, message: `${field.label} must be a date.` })
        else values[field.key] = value
        break
      }
      case "period": {
        const value = String(raw)
        if (!PERIOD.test(value)) issues.push({ field: field.key, message: `${field.label} must be a month.` })
        else values[field.key] = value
        break
      }
      case "boolean": {
        values[field.key] = raw === true || raw === "true" || raw === 1 || raw === "1"
        break
      }
    }
  }
  return { values, issues }
}

/**
 * A written value that this collection computes is refused even if a caller sends
 * it directly: the field is not in `fields`, so it is dropped, and this is the
 * check the tests use to prove it.
 */
export function refusedComputed(rule: CollectionRule, input: Record<string, unknown>) {
  return (rule.computed ?? []).filter((field) => Object.prototype.hasOwnProperty.call(input, field))
}
