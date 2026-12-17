/**
 * Domain types for Books, the per-company double-entry accounting suite.
 *
 * Every amount is an integer number of minor units (cents). Every rate is an
 * integer scaled by 1e8 and every tax rate is integer basis points, so a figure
 * never round-trips through a float and a report can be recomputed exactly.
 */

export type AccountType = "asset" | "liability" | "equity" | "revenue" | "cogs" | "expense" | "other_income"
export type NormalBalance = "debit" | "credit"

export type CashFlowCategory = "operating" | "investing" | "financing" | "none"

export type AccountSubtype =
  | "cash"
  | "undeposited"
  | "receivable"
  | "inventory"
  | "prepaid"
  | "fixed_asset"
  | "accumulated_depreciation"
  | "other_asset"
  | "intercompany_receivable"
  /** Revenue earned from an affiliate, which a consolidation eliminates. */
  | "intercompany_income"
  /** Cost incurred with an affiliate, which a consolidation eliminates. */
  | "intercompany_expense"
  | "payable"
  | "sales_tax"
  | "accrued"
  | "payroll_liability"
  | "credit_card"
  | "short_debt"
  | "long_debt"
  | "intercompany_payable"
  | "equity"
  | "retained"
  | "distribution"
  | "income"
  | "cogs"
  | "expense"
  | "depreciation"
  | "interest"
  | "tax"

export type JournalSource =
  | "manual"
  | "opening"
  | "invoice"
  | "payment"
  | "credit_memo"
  | "bill"
  | "bill_payment"
  | "vendor_credit"
  | "expense"
  | "transfer"
  | "depreciation"
  | "inventory"
  | "reversing"
  | "void"
  | "recurring"
  | "payroll"
  | "bank_import"
  /** The year-end entry that rolls profit into retained earnings. */
  | "closing"

export type JournalStatus = "draft" | "posted" | "voided"

export type PeriodStatus = "open" | "closed"

export type DocumentStatus = "draft" | "open" | "partial" | "paid" | "void"

export type EstimateStatus = "draft" | "sent" | "accepted" | "declined" | "converted"

export type BankTxnStatus = "imported" | "matched" | "categorized" | "excluded"

export type ReconciliationStatus = "open" | "completed"

export type ItemKind = "service" | "inventory" | "non_inventory"

export type RecurringKind = "invoice" | "journal" | "bill"

export type RecurringFrequency = "weekly" | "monthly" | "quarterly" | "yearly"

export type BooksRole = "viewer" | "bookkeeper" | "accountant" | "approver"

export const BOOKS_ROLES: BooksRole[] = ["viewer", "bookkeeper", "accountant", "approver"]

export const ROLE_RANK: Record<BooksRole, number> = {
  viewer: 1,
  bookkeeper: 2,
  accountant: 3,
  approver: 4,
}

export const ACCOUNT_TYPES: AccountType[] = ["asset", "liability", "equity", "revenue", "cogs", "expense", "other_income"]

/** Which side of the ledger a type grows on. */
export const NORMAL_BALANCE: Record<AccountType, NormalBalance> = {
  asset: "debit",
  expense: "debit",
  cogs: "debit",
  liability: "credit",
  equity: "credit",
  revenue: "credit",
  other_income: "credit",
}

/** P&L types: their movement is the profit for the period. */
export const PNL_TYPES: AccountType[] = ["revenue", "cogs", "expense", "other_income"]

/**
 * Which part of the cash flow statement a balance-sheet account moves.
 *
 * Accumulated depreciation sits in operating on purpose: its movement is the
 * depreciation add-back, and placing it there makes the indirect statement tie to
 * the change in cash by construction rather than by a plug.
 */
export const CASH_FLOW_BY_SUBTYPE: Record<AccountSubtype, CashFlowCategory> = {
  cash: "none",
  undeposited: "none",
  receivable: "operating",
  inventory: "operating",
  prepaid: "operating",
  fixed_asset: "investing",
  accumulated_depreciation: "operating",
  other_asset: "investing",
  intercompany_receivable: "financing",
  intercompany_income: "operating",
  intercompany_expense: "operating",
  payable: "operating",
  sales_tax: "operating",
  accrued: "operating",
  payroll_liability: "operating",
  credit_card: "operating",
  short_debt: "financing",
  long_debt: "financing",
  intercompany_payable: "financing",
  equity: "financing",
  retained: "financing",
  distribution: "financing",
  income: "operating",
  cogs: "operating",
  expense: "operating",
  depreciation: "operating",
  interest: "operating",
  tax: "operating",
}

export interface BooksCompany {
  id: string
  name: string
  code: string
  legalName: string
  holdcoId: string | null
  parentCompanyId: string | null
  ownershipBps: number
  baseCurrency: string
  fiscalYearEnd: string
  isDemo: boolean
  createdAt: string
}

export interface BookAccount {
  id: string
  companyId: string
  code: string
  name: string
  type: AccountType
  subtype: AccountSubtype
  parentId: string | null
  description: string
  isActive: boolean
  isBankAccount: boolean
  currency: string
  createdAt: string
}

export interface JournalLine {
  id: string
  journalId: string
  companyId: string
  accountId: string
  debit: number
  credit: number
  memo: string
  customerId: string | null
  vendorId: string | null
  itemId: string | null
  projectId: string | null
  classId: string | null
  locationId: string | null
  tagId: string | null
  /** The same line in the document currency, when the document is not in base currency. */
  docDebit: number | null
  docCredit: number | null
}

export interface Journal {
  id: string
  companyId: string
  number: string
  date: string
  period: string
  memo: string
  source: JournalSource
  sourceId: string | null
  status: JournalStatus
  isIntercompany: boolean
  counterCompanyId: string | null
  reversesJournalId: string | null
  reversedByJournalId: string | null
  recurringId: string | null
  currency: string
  rateE8: number
  createdByActorId: string | null
  createdByName: string
  createdAt: string
  postedAt: string | null
  voidedAt: string | null
  voidReason: string
}

export interface JournalWithLines extends Journal {
  lines: JournalLine[]
}

export interface BookPeriod {
  id: string
  companyId: string
  period: string
  status: PeriodStatus
  closedAt: string | null
  closedByActorId: string | null
  closedByName: string
  note: string
}

export interface AuditEntry {
  id: string
  companyId: string
  actorId: string | null
  actorName: string
  action: string
  entity: string
  entityId: string
  detail: string
  createdAt: string
}

export interface Customer {
  id: string
  companyId: string
  name: string
  email: string
  phone: string
  billingAddress: string
  termsDays: number
  currency: string
  notes: string
  isActive: boolean
  createdAt: string
}

export interface Item {
  id: string
  companyId: string
  name: string
  sku: string
  kind: ItemKind
  description: string
  salesPrice: number
  purchasePrice: number
  incomeAccountId: string | null
  expenseAccountId: string | null
  inventoryAssetAccountId: string | null
  taxable: boolean
  trackInventory: boolean
  qtyOnHandMilli: number
  reorderPointMilli: number
  isActive: boolean
}

export interface DocumentLine {
  id: string
  documentId: string
  itemId: string | null
  description: string
  qtyMilli: number
  unitPrice: number
  amount: number
  taxRateId: string | null
  taxAmount: number
  accountId: string | null
  classId: string | null
  locationId: string | null
  projectId: string | null
  sortOrder: number
}

export interface Invoice {
  id: string
  companyId: string
  number: string
  customerId: string
  issueDate: string
  dueDate: string
  termsDays: number
  currency: string
  rateE8: number
  subtotal: number
  taxTotal: number
  total: number
  amountPaid: number
  creditTotal: number
  status: DocumentStatus
  memo: string
  poNumber: string
  projectId: string | null
  estimateId: string | null
  journalId: string | null
  createdAt: string
  voidedAt: string | null
}

export interface InvoiceWithLines extends Invoice {
  lines: DocumentLine[]
}

export interface Estimate {
  id: string
  companyId: string
  number: string
  customerId: string
  issueDate: string
  expiryDate: string
  currency: string
  subtotal: number
  taxTotal: number
  total: number
  status: EstimateStatus
  memo: string
  convertedInvoiceId: string | null
  createdAt: string
}

export interface Payment {
  id: string
  companyId: string
  number: string
  customerId: string
  date: string
  method: string
  reference: string
  amount: number
  applied: number
  depositAccountId: string
  currency: string
  rateE8: number
  memo: string
  journalId: string | null
  createdAt: string
  voidedAt: string | null
}

export interface PaymentApplication {
  id: string
  paymentId: string
  invoiceId: string
  amount: number
}

export interface CreditMemo {
  id: string
  companyId: string
  number: string
  customerId: string
  date: string
  amount: number
  applied: number
  reason: string
  journalId: string | null
  status: DocumentStatus
  createdAt: string
}

export interface Vendor {
  id: string
  companyId: string
  name: string
  email: string
  phone: string
  address: string
  termsDays: number
  currency: string
  defaultExpenseAccountId: string | null
  is1099: boolean
  taxIdLast4: string
  notes: string
  isActive: boolean
  createdAt: string
}

export interface Bill {
  id: string
  companyId: string
  number: string
  vendorId: string
  issueDate: string
  dueDate: string
  termsDays: number
  currency: string
  rateE8: number
  subtotal: number
  taxTotal: number
  total: number
  amountPaid: number
  creditTotal: number
  status: DocumentStatus
  memo: string
  purchaseOrderId: string | null
  is1099: boolean
  journalId: string | null
  createdAt: string
  voidedAt: string | null
}

export interface BillWithLines extends Bill {
  lines: DocumentLine[]
}

export interface BillPayment {
  id: string
  companyId: string
  number: string
  vendorId: string
  date: string
  method: string
  reference: string
  amount: number
  paidFromAccountId: string
  journalId: string | null
  createdAt: string
  voidedAt: string | null
}

export interface BillPaymentApplication {
  id: string
  billPaymentId: string
  billId: string
  amount: number
}

export interface Expense {
  id: string
  companyId: string
  vendorId: string | null
  date: string
  amount: number
  taxAmount: number
  accountId: string
  paidFromAccountId: string
  paymentMethod: string
  memo: string
  receiptName: string
  receiptPath: string
  receiptBytes: number
  isBillable: boolean
  customerId: string | null
  is1099: boolean
  journalId: string | null
  createdAt: string
  voidedAt: string | null
}

export interface PurchaseOrder {
  id: string
  companyId: string
  number: string
  vendorId: string
  issueDate: string
  expectedDate: string
  status: "draft" | "sent" | "received" | "closed" | "void"
  subtotal: number
  taxTotal: number
  total: number
  memo: string
  billId: string | null
  createdAt: string
}

export interface BankAccount {
  id: string
  companyId: string
  name: string
  institution: string
  mask: string
  currency: string
  glAccountId: string
  openedOn: string
  isActive: boolean
}

export interface BankTransaction {
  id: string
  companyId: string
  bankAccountId: string
  date: string
  description: string
  payee: string
  amount: number
  externalId: string
  status: BankTxnStatus
  matchedJournalId: string | null
  ruleId: string | null
  accountId: string | null
  importedAt: string
  note: string
}

export interface BankRuleCondition {
  field: "description" | "payee" | "amount"
  op: "contains" | "equals" | "gt" | "lt" | "between"
  value: string
}

export interface BankRuleAction {
  accountId?: string
  vendorId?: string
  customerId?: string
  memo?: string
  classId?: string
}

export interface BankRule {
  id: string
  companyId: string
  name: string
  priority: number
  conditions: BankRuleCondition[]
  actions: BankRuleAction
  autoApply: boolean
  isActive: boolean
  timesApplied: number
}

export interface Reconciliation {
  id: string
  companyId: string
  bankAccountId: string
  startDate: string
  endDate: string
  statementOpening: number
  statementClosing: number
  status: ReconciliationStatus
  completedAt: string | null
  completedByName: string
  clearedCount: number
  createdAt: string
}

export interface Transfer {
  id: string
  companyId: string
  fromAccountId: string
  toAccountId: string
  date: string
  amount: number
  memo: string
  journalId: string | null
  createdAt: string
}

export interface Budget {
  id: string
  companyId: string
  name: string
  period: string
  createdAt: string
}

export interface BudgetLine {
  id: string
  budgetId: string
  accountId: string
  amount: number
  note: string
}

export interface Dimension {
  id: string
  companyId: string
  kind: "class" | "location" | "tag"
  name: string
  code: string
  isActive: boolean
}

export interface TaxRate {
  id: string
  companyId: string
  name: string
  bps: number
  isDefault: boolean
  liabilityAccountId: string | null
  isActive: boolean
}

export interface FxRate {
  id: string
  companyId: string
  currency: string
  rateE8: number
  asOf: string
}

export interface FixedAsset {
  id: string
  companyId: string
  name: string
  code: string
  acquiredOn: string
  cost: number
  salvage: number
  lifeMonths: number
  assetAccountId: string
  accumAccountId: string
  expenseAccountId: string
  disposedOn: string | null
  createdAt: string
}

export interface DepreciationRun {
  id: string
  companyId: string
  assetId: string
  period: string
  amount: number
  journalId: string | null
  createdAt: string
}

export interface Project {
  id: string
  companyId: string
  name: string
  customerId: string | null
  status: "active" | "closed"
  startDate: string
  endDate: string
  budgetAmount: number
  memo: string
}

export interface TimeEntry {
  id: string
  companyId: string
  projectId: string | null
  actorId: string
  personName: string
  date: string
  minutes: number
  rateCents: number
  billable: boolean
  invoicedInvoiceId: string | null
  memo: string
}

export interface InventoryLayer {
  id: string
  companyId: string
  itemId: string
  acquiredOn: string
  qtyMilli: number
  remainingMilli: number
  unitCost: number
}

export interface InventoryMovement {
  id: string
  companyId: string
  itemId: string
  date: string
  kind: "in" | "out"
  qtyMilli: number
  unitCost: number
  amount: number
  source: string
  sourceId: string | null
  createdAt: string
}

export interface RecurringTemplate {
  id: string
  companyId: string
  kind: RecurringKind
  name: string
  frequency: RecurringFrequency
  intervalCount: number
  nextDate: string
  lastRunDate: string | null
  endDate: string | null
  autoPost: boolean
  isActive: boolean
  payload: string
  createdAt: string
}

export interface BookRoleGrant {
  id: string
  actorId: string
  companyId: string
  role: BooksRole
  grantedByActorId: string | null
  createdAt: string
}

export interface BooksFeature {
  slug: string
  title: string
  status: "built" | "partial" | "stub"
  note: string
}
