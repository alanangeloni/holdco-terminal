export type EntityType = "c-corp" | "s-corp" | "llc" | "ltd" | "lp"
export type CompanyStatus = "operating" | "dormant" | "exited"
export type BusinessModel = "saas" | "services" | "commerce" | "marketplace" | "other"
export type DocStatus = "draft" | "open" | "paid" | "overdue"
export type DealStage = "lead" | "qualified" | "proposal" | "negotiation" | "won" | "lost"
export type AssetCategory = "equity" | "ip" | "real_estate" | "equipment" | "domain" | "inventory" | "other"
export type WorkerKind = "person" | "agent"
export type WorkerStatus = "active" | "inactive"
export type RoleStatus = "open" | "interviewing" | "offer" | "filled"
export type WorkStatus = "backlog" | "doing" | "blocked" | "done"
export type Bottleneck = "cash" | "person" | "vendor" | "machine"
export type KpiKind = "input" | "output"
export type WikiKind = "brief" | "meeting" | "decision" | "sop"
export type KpiDirection = "up" | "down"
export type EventKind = "filing" | "insurance" | "contract" | "license" | "board"
export type EventStatus = "upcoming" | "done" | "overdue"
export type RiskStatus = "open" | "mitigating" | "closed"
export type Platform = "x" | "linkedin" | "instagram" | "youtube"
export type Span = "1M" | "Q" | "3M" | "6M" | "12M" | "ALL"
export type Grain = "day" | "week" | "month"
export type ConsolidationMode = "full" | "weighted"
export type HealthTier = "grow" | "hold" | "fix" | "stop"
export type AskKind = "cash" | "attention"
export type Recommendation = "do" | "dont" | "park" | "soft_yes"
export type AskStatus = "open" | "decided" | "parked"
export type Confidence = "low" | "medium" | "high"
export type IdeaStage = "research" | "weak" | "parked" | "greenlit"

export const PLATFORMS: Platform[] = ["x", "linkedin", "instagram", "youtube"]

export interface Officer {
  name: string
  title: string
}

export interface HoldingCompany {
  id: string
  name: string
  legalName: string
  jurisdiction: string
  entityType: EntityType
  founded: string
  fiscalYearEnd: string
  currency: string
  description: string
  hurdleRate?: number
}

export interface Company {
  id: string
  name: string
  legalName: string
  holdcoId: string | null
  parentCompanyId: string | null
  industry: string
  businessModel: BusinessModel
  status: CompanyStatus
  hq: string
  website: string
  ownershipPct: number
  entityType: EntityType
  founded: string
  description: string
  officers: Officer[]
  health: HealthTier
  marketplace: MarketplaceProfile | null
  moatNote?: string
  bottleneck?: Bottleneck
  productLead?: string
}

export interface MarketplaceProfile {
  liveListings: number
  listingGoal: number
  paidListings: number
  paidListingCash: number
  featuredSlots: number
  featuredFilled: number
  claimsEligible: number | null
  claimsOwned: number | null
}

export interface CapitalSettings {
  deployableCash: number
  priorityCompanyId: string | null
  callNote: string
  callDate: string
}

export interface CapitalAsk {
  id: string
  companyId: string | null
  ideaId: string | null
  title: string
  kind: AskKind
  cashAmount: number | null
  recommendation: Recommendation
  conditions: string
  why: string
  alternatives: string
  confidence: Confidence
  status: AskStatus
  decidedAt: string | null
  stealsFocus: boolean
  focusNote: string
}

export interface Idea {
  id: string
  name: string
  summary: string
  link: string
  stage: IdeaStage
  killReason: string
}

export interface SocialPoint {
  followers: number
  impressions: number
  engagement: number
  posts: number
}

export interface MonthlyStatement {
  id: string
  companyId: string
  period: string
  revenue: number
  cogs: number
  payroll: number
  marketing: number
  ga: number
  otherOpex: number
  interest: number
  tax: number
  cash: number
  ar: number
  inventory: number
  otherAssets: number
  fixedAssets: number
  intangibles: number
  ap: number
  accrued: number
  shortDebt: number
  longDebt: number
  equity: number
  cfo: number
  cfi: number
  cff: number
  budgetRevenue: number
  budgetCogs: number
  budgetPayroll: number
  budgetMarketing: number
  budgetGa: number
  budgetOtherOpex: number
  budgetInterest: number
  budgetTax: number
  sessions: number
  users: number
  pageviews: number
  bounceRate: number
  conversions: number
  channelOrganic: number
  channelPaid: number
  channelDirect: number
  channelReferral: number
  channelSocial: number
  social: Record<Platform, SocialPoint>
  depreciation?: number
  maintenanceCapex?: number
}

export interface ProductMonth {
  period: string
  revenue: number
}

export interface ProductLine {
  id: string
  companyId: string
  name: string
  monthly: ProductMonth[]
  user?: string
  problem?: string
  bet?: string
  killCriterion?: string
  price?: number
  retention?: number
}

export interface Customer {
  id: string
  archived?: boolean
  companyId: string
  name: string
  segment: string
  since: string
}

export interface Invoice {
  id: string
  archived?: boolean
  companyId: string
  customerId: string
  number: string
  issue: string
  due: string
  amount: number
  status: DocStatus
}

export interface Vendor {
  id: string
  archived?: boolean
  companyId: string
  name: string
  category: string
}

export interface Bill {
  id: string
  archived?: boolean
  companyId: string
  vendorId: string
  number: string
  issue: string
  due: string
  amount: number
  status: DocStatus
  category: string
}

export interface Deal {
  id: string
  archived?: boolean
  companyId: string
  name: string
  customerName: string
  stage: DealStage
  amount: number
  expectedClose: string
  ownerId: string | null
  probability?: number
}

export interface BankAccount {
  id: string
  companyId: string
  institution: string
  mask: string
  balance: number
  currency: string
}

export interface DebtFacility {
  id: string
  companyId: string
  lender: string
  principal: number
  rate: number
  maturity: string
  outstanding: number
  covenantName?: string
  covenantLimit?: number
  covenantActual?: number
}

export interface IntercompanyLoan {
  id: string
  lenderCompanyId: string
  borrowerCompanyId: string
  balance: number
  rate: number
}

export interface Asset {
  id: string
  archived?: boolean
  companyId: string
  name: string
  category: AssetCategory
  bookValue: number
  acquired: string
  location: string
  notes: string
}

export interface PersonOrAgent {
  id: string
  archived?: boolean
  name: string
  kind: WorkerKind
  role: string
  status: WorkerStatus
  reportsToId: string | null
  annualCost: number
  homeCompanyId: string
  runtime: string
  monthlyRuns: number
  /**
   * The roster actor this book record belongs to, when the name matched exactly
   * and unambiguously. `null` means unresolved: the identity lives on the roster
   * and this record carries only the economics. See `lib/people-link.ts`.
   */
  actorId?: string | null
}

export interface Allocation {
  id: string
  personId: string
  companyId: string
  percent: number
}

export interface OpenRole {
  id: string
  archived?: boolean
  companyId: string
  title: string
  status: RoleStatus
}

export interface WorkItem {
  id: string
  /** Set by the archive action. Archived rows stay on the book and leave the list. */
  archived?: boolean
  companyId: string
  assigneeId: string | null
  status: WorkStatus
  title: string
  notes: string
  due: string | null
  dependsOnId?: string | null
  doneNote?: string
  nextNote?: string
  stuckNote?: string
  priority?: number
}

export interface WikiPage {
  id: string
  companyId: string
  kind: WikiKind
  title: string
  body: string
  updated: string
  reversible?: boolean
  reviewDate?: string
}

export interface Kpi {
  id: string
  archived?: boolean
  companyId: string
  name: string
  unit: string
  target: number
  actual: number
  direction: KpiDirection
  kind?: KpiKind
}

export interface Objective {
  id: string
  archived?: boolean
  companyId: string
  quarter: string
  title: string
  ownerId: string | null
  progress: number
  keyResults: string[]
}

export interface CorporateEvent {
  id: string
  companyId: string
  kind: EventKind
  title: string
  due: string
  status: EventStatus
}

export interface Risk {
  id: string
  archived?: boolean
  companyId: string
  title: string
  severity: number
  likelihood: number
  ownerId: string | null
  mitigation: string
  status: RiskStatus
  loss?: number
  limit?: number
}

export interface CapTableEntry {
  id: string
  companyId: string
  holder: string
  shareClass: string
  shares: number
  percent: number
}

export interface SocialPost {
  id: string
  companyId: string
  platform: Platform
  title: string
  published: string
  impressions: number
  engagement: number
}

export interface ActivityEvent {
  id: string
  at: string
  message: string
  replyToId?: string | null
}

export interface CostLine {
  id: string
  companyId: string
  period: string
  name: string
  unitCost: number
  volume: number
}

export interface CloseMemo {
  id: string
  period: string
  changed: string
  doing: string
  notDoing: string
  signedBy: string
  signedAt: string | null
}

export interface CloseCheck {
  id: string
  period: string
  label: string
  done: boolean
  owner: string
}

/* ------------------------------------------------------------------ */
/* Additive collections                                               */
/*                                                                    */
/* Everything below is new in this pass. Nothing here replaces, or    */
/* recomputes, a figure or a collection the book already carried.     */
/* ------------------------------------------------------------------ */

export type MeetingKind = "board" | "operating" | "one-on-one" | "capital" | "customer"
export type DecisionStatus = "proposed" | "decided" | "reversed"

export interface MeetingDecision {
  id: string
  title: string
  detail: string
  ownerId: string | null
  due: string | null
  status: DecisionStatus
}

export interface Meeting {
  id: string
  companyId: string
  kind: MeetingKind
  title: string
  /** The date the meeting was held. */
  at: string
  attendees: string[]
  notes: string
  decisions: MeetingDecision[]
}

export type DocumentKind = "contract" | "board" | "financials" | "policy" | "legal" | "other"

export interface DataRoomFile {
  id: string
  archived?: boolean
  companyId: string
  name: string
  kind: DocumentKind
  /** Where the file lives. A reference, not the file itself. */
  location: string
  added: string
  addedBy: string
  note: string
}

export interface KpiDefinition {
  id: string
  archived?: boolean
  companyId: string
  /** The KPI row this definition governs, matched by name within the company. */
  name: string
  definition: string
  /** Where the number comes from, in words. */
  source: string
  /** Off-target by more than this fraction raises an alert. `null` disables it. */
  alertAt: number | null
  ownerId: string | null
}

export type BudgetCategory =
  | "revenue"
  | "cogs"
  | "payroll"
  | "marketing"
  | "ga"
  | "otherOpex"
  | "interest"
  | "tax"

export interface BudgetLine {
  id: string
  companyId: string
  period: string
  category: BudgetCategory
  amount: number
  note: string
}

export interface Scenario {
  id: string
  name: string
  note: string
  /** Revenue change per month, as a fraction. */
  revenueDelta: number
  /** Cost change per month, as a fraction of total cost. */
  costDelta: number
  /** Months to project. */
  horizon: number
}

export interface DealTouch {
  id: string
  dealId: string
  at: string
  kind: "call" | "email" | "demo" | "proposal" | "note"
  note: string
}

export type CandidateStage = "sourced" | "screen" | "interview" | "offer" | "hired" | "passed"

export interface Candidate {
  id: string
  archived?: boolean
  roleId: string
  name: string
  stage: CandidateStage
  source: string
  updated: string
  note: string
}

export type Cadence = "daily" | "weekly" | "monthly" | "quarterly"

export interface Routine {
  id: string
  archived?: boolean
  companyId: string
  title: string
  cadence: Cadence
  ownerId: string | null
  nextDue: string
  lastDone: string | null
  steps: string[]
  /** The close check this routine keeps, when it keeps one. */
  checkId: string | null
}

export type AuditKind = "create" | "update" | "delete" | "reset" | "import" | "undo"

export interface AuditEntry {
  id: string
  at: string
  actor: string
  kind: AuditKind
  /** The store action that wrote, e.g. `addWork`. */
  action: string
  /** A human sentence naming what happened. */
  summary: string
  /** The row id, so the log can name a row that still exists. */
  rowId: string | null
}

export interface NotificationRead {
  id: string
  at: string
}

export interface SavedView {
  id: string
  /** The desk the view belongs to, e.g. `/work`. */
  href: string
  name: string
  /** Query-string state, applied on click. */
  query: string
  at: string
}

export interface Book {
  holdcos: HoldingCompany[]
  companies: Company[]
  statements: MonthlyStatement[]
  productLines: ProductLine[]
  customers: Customer[]
  invoices: Invoice[]
  vendors: Vendor[]
  bills: Bill[]
  deals: Deal[]
  bankAccounts: BankAccount[]
  debt: DebtFacility[]
  loans: IntercompanyLoan[]
  assets: Asset[]
  people: PersonOrAgent[]
  allocations: Allocation[]
  roles: OpenRole[]
  work: WorkItem[]
  pages: WikiPage[]
  kpis: Kpi[]
  objectives: Objective[]
  events: CorporateEvent[]
  risks: Risk[]
  capTable: CapTableEntry[]
  posts: SocialPost[]
  activity: ActivityEvent[]
  capital: CapitalSettings
  asks: CapitalAsk[]
  ideas: Idea[]
  costLines: CostLine[]
  memos: CloseMemo[]
  checks: CloseCheck[]
  meetings: Meeting[]
  documents: DataRoomFile[]
  kpiDefs: KpiDefinition[]
  budgets: BudgetLine[]
  scenarios: Scenario[]
  dealTouches: DealTouch[]
  candidates: Candidate[]
  routines: Routine[]
  auditLog: AuditEntry[]
  notificationReads: NotificationRead[]
  savedViews: SavedView[]
  asOf: string
}

export const SEED_AS_OF = "2026-09"

/* ------------------------------------------------------------------ */
/* Corporate structure                                                */
/*                                                                    */
/* A multi-tier ownership overlay on the book. It carries the         */
/* ownership record only: no company's statements, ledger, or seeded  */
/* figure is changed by anything in here.                             */
/* ------------------------------------------------------------------ */

export type HierarchyEntityType = "APEX_HOLDCO" | "SUB_HOLDCO" | "OPERATING_CO" | "SPV"

/**
 * How a parent accounts for a child.
 *
 * Derived from the direct ownership percentage, never typed independently:
 * a majority stake is consolidated line by line, a 20–50% stake is carried by
 * the equity method, and anything below 20% sits at cost.
 */
export type ConsolidationMethod = "FULL" | "EQUITY_METHOD" | "COST"

/** The five figures the roll-up carries for every entity. */
export interface HierarchyFinancials {
  revenue: number
  netIncome: number
  cash: number
  debt: number
  receivables: number
}

export interface HierarchyEntity {
  id: string
  name: string
  /** A short ticker, as a terminal would print it: NGH, IND, NGL. */
  code: string
  entityType: HierarchyEntityType
  jurisdiction: string
  /** The operating company this entity holds, when it holds one on the book. */
  companyId: string | null
  intercompanyNote: string
  /**
   * The entity's own figures when it has no company on the book — a holding
   * vehicle with a bank account, for instance. A linked company always wins.
   */
  financials?: HierarchyFinancials
  /** Seeded entities are never archived; a reader may re-parent them, not delete them. */
  seeded?: boolean
  archived?: boolean
}

export interface OwnershipEdge {
  id: string
  parentId: string
  childId: string
  /** Direct ownership, 0–100. */
  ownershipPct: number
  /** Voting rights, 0–100. May exceed the economic interest. */
  votingPct: number
  consolidationMethod: ConsolidationMethod
  /** Annual management fee charged down this edge. Memo, eliminated on consolidation. */
  managementFeeAnnual: number
  /** Annual dividend declared up this edge. Memo, eliminated on consolidation. */
  dividendUpstreamAnnual: number
  /** An intercompany loan balance carried down this edge. Memo. */
  intercompanyLoanBalance: number
}

export interface CorporateStructure {
  entities: HierarchyEntity[]
  edges: OwnershipEdge[]
}
