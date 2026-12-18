import { bigint, boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/**
 * Books keeps its own tables, prefixed `bk_`, so the command center's schema and
 * the demo book are untouched. Money is an integer number of minor units; rates
 * are scaled by 1e8; quantities are thousandths — no column ever holds a float.
 */

const money = (name: string) => bigint(name, { mode: "number" })
const stamp = (name: string) => timestamp(name, { withTimezone: true })

export const booksCompanies = pgTable("bk_companies", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  legalName: text("legal_name").notNull().default(""),
  holdcoId: text("holdco_id"),
  parentCompanyId: text("parent_company_id"),
  ownershipBps: integer("ownership_bps").notNull().default(10000),
  baseCurrency: text("base_currency").notNull().default("USD"),
  fiscalYearEnd: text("fiscal_year_end").notNull().default("12-31"),
  isDemo: boolean("is_demo").notNull().default(true),
  createdAt: stamp("created_at").notNull().defaultNow(),
})

export const booksAccounts = pgTable(
  "bk_accounts",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    subtype: text("subtype").notNull(),
    parentId: text("parent_id"),
    description: text("description").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    isBankAccount: boolean("is_bank_account").notNull().default(false),
    currency: text("currency").notNull().default("USD"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_accounts_company").on(table.companyId), index("bk_accounts_code").on(table.companyId, table.code)],
)

export const booksPeriods = pgTable(
  "bk_periods",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    period: text("period").notNull(),
    status: text("status").notNull().default("open"),
    closedAt: stamp("closed_at"),
    closedByActorId: text("closed_by_actor_id"),
    closedByName: text("closed_by_name").notNull().default(""),
    note: text("note").notNull().default(""),
  },
  (table) => [index("bk_periods_company").on(table.companyId, table.period)],
)

export const booksJournals = pgTable(
  "bk_journals",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    date: text("date").notNull(),
    period: text("period").notNull(),
    memo: text("memo").notNull().default(""),
    source: text("source").notNull().default("manual"),
    sourceId: text("source_id"),
    status: text("status").notNull().default("posted"),
    isIntercompany: boolean("is_intercompany").notNull().default(false),
    counterCompanyId: text("counter_company_id"),
    reversesJournalId: text("reverses_journal_id"),
    reversedByJournalId: text("reversed_by_journal_id"),
    recurringId: text("recurring_id"),
    currency: text("currency").notNull().default("USD"),
    rateE8: bigint("rate_e8", { mode: "number" }).notNull().default(100000000),
    createdByActorId: text("created_by_actor_id"),
    createdByName: text("created_by_name").notNull().default(""),
    createdAt: stamp("created_at").notNull().defaultNow(),
    postedAt: stamp("posted_at"),
    voidedAt: stamp("voided_at"),
    voidReason: text("void_reason").notNull().default(""),
  },
  (table) => [
    index("bk_journals_company").on(table.companyId),
    index("bk_journals_period").on(table.companyId, table.period),
    index("bk_journals_date").on(table.companyId, table.date),
  ],
)

export const booksJournalLines = pgTable(
  "bk_journal_lines",
  {
    id: text("id").primaryKey(),
    journalId: text("journal_id").notNull(),
    companyId: text("company_id").notNull(),
    accountId: text("account_id").notNull(),
    debit: money("debit").notNull().default(0),
    credit: money("credit").notNull().default(0),
    memo: text("memo").notNull().default(""),
    customerId: text("customer_id"),
    vendorId: text("vendor_id"),
    itemId: text("item_id"),
    projectId: text("project_id"),
    classId: text("class_id"),
    locationId: text("location_id"),
    tagId: text("tag_id"),
    docDebit: money("doc_debit"),
    docCredit: money("doc_credit"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    index("bk_lines_journal").on(table.journalId),
    index("bk_lines_company_account").on(table.companyId, table.accountId),
  ],
)

export const booksAudit = pgTable(
  "bk_audit",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    actorId: text("actor_id"),
    actorName: text("actor_name").notNull().default(""),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull().default(""),
    detail: text("detail").notNull().default(""),
    /** The record as it stood before the change, and as it stood after it. */
    beforeValue: text("before_value").notNull().default(""),
    afterValue: text("after_value").notNull().default(""),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_audit_company").on(table.companyId, table.createdAt)],
)

export const booksRoles = pgTable(
  "bk_roles",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    companyId: text("company_id").notNull(),
    role: text("role").notNull().default("viewer"),
    grantedByActorId: text("granted_by_actor_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_roles_actor").on(table.actorId), index("bk_roles_company").on(table.companyId)],
)

export const booksCustomers = pgTable(
  "bk_customers",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull().default(""),
    phone: text("phone").notNull().default(""),
    billingAddress: text("billing_address").notNull().default(""),
    termsDays: integer("terms_days").notNull().default(30),
    currency: text("currency").notNull().default("USD"),
    notes: text("notes").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_customers_company").on(table.companyId)],
)

export const booksItems = pgTable(
  "bk_items",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    sku: text("sku").notNull().default(""),
    kind: text("kind").notNull().default("service"),
    description: text("description").notNull().default(""),
    salesPrice: money("sales_price").notNull().default(0),
    purchasePrice: money("purchase_price").notNull().default(0),
    incomeAccountId: text("income_account_id"),
    expenseAccountId: text("expense_account_id"),
    inventoryAssetAccountId: text("inventory_asset_account_id"),
    taxable: boolean("taxable").notNull().default(true),
    trackInventory: boolean("track_inventory").notNull().default(false),
    qtyOnHandMilli: bigint("qty_on_hand_milli", { mode: "number" }).notNull().default(0),
    reorderPointMilli: bigint("reorder_point_milli", { mode: "number" }).notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [index("bk_items_company").on(table.companyId)],
)

/** One line shape shared by invoices, bills, and estimates; `docKind` separates them. */
export const booksDocLines = pgTable(
  "bk_doc_lines",
  {
    id: text("id").primaryKey(),
    docKind: text("doc_kind").notNull(),
    docId: text("doc_id").notNull(),
    companyId: text("company_id").notNull(),
    itemId: text("item_id"),
    description: text("description").notNull().default(""),
    qtyMilli: bigint("qty_milli", { mode: "number" }).notNull().default(1000),
    unitPrice: money("unit_price").notNull().default(0),
    amount: money("amount").notNull().default(0),
    taxRateId: text("tax_rate_id"),
    taxAmount: money("tax_amount").notNull().default(0),
    accountId: text("account_id"),
    classId: text("class_id"),
    locationId: text("location_id"),
    projectId: text("project_id"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [index("bk_doc_lines_doc").on(table.docKind, table.docId)],
)

export const booksInvoices = pgTable(
  "bk_invoices",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    customerId: text("customer_id").notNull(),
    issueDate: text("issue_date").notNull(),
    dueDate: text("due_date").notNull(),
    termsDays: integer("terms_days").notNull().default(30),
    currency: text("currency").notNull().default("USD"),
    rateE8: bigint("rate_e8", { mode: "number" }).notNull().default(100000000),
    subtotal: money("subtotal").notNull().default(0),
    taxTotal: money("tax_total").notNull().default(0),
    total: money("total").notNull().default(0),
    amountPaid: money("amount_paid").notNull().default(0),
    creditTotal: money("credit_total").notNull().default(0),
    status: text("status").notNull().default("draft"),
    memo: text("memo").notNull().default(""),
    poNumber: text("po_number").notNull().default(""),
    projectId: text("project_id"),
    estimateId: text("estimate_id"),
    journalId: text("journal_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    voidedAt: stamp("voided_at"),
  },
  (table) => [index("bk_invoices_company").on(table.companyId), index("bk_invoices_customer").on(table.customerId)],
)

export const booksEstimates = pgTable(
  "bk_estimates",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    customerId: text("customer_id").notNull(),
    issueDate: text("issue_date").notNull(),
    expiryDate: text("expiry_date").notNull(),
    currency: text("currency").notNull().default("USD"),
    subtotal: money("subtotal").notNull().default(0),
    taxTotal: money("tax_total").notNull().default(0),
    total: money("total").notNull().default(0),
    status: text("status").notNull().default("draft"),
    memo: text("memo").notNull().default(""),
    convertedInvoiceId: text("converted_invoice_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_estimates_company").on(table.companyId)],
)

export const booksPayments = pgTable(
  "bk_payments",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    customerId: text("customer_id").notNull(),
    date: text("date").notNull(),
    method: text("method").notNull().default("check"),
    reference: text("reference").notNull().default(""),
    amount: money("amount").notNull().default(0),
    applied: money("applied").notNull().default(0),
    depositAccountId: text("deposit_account_id").notNull(),
    currency: text("currency").notNull().default("USD"),
    rateE8: bigint("rate_e8", { mode: "number" }).notNull().default(100000000),
    memo: text("memo").notNull().default(""),
    journalId: text("journal_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    voidedAt: stamp("voided_at"),
  },
  (table) => [index("bk_payments_company").on(table.companyId)],
)

export const booksPaymentApps = pgTable(
  "bk_payment_apps",
  {
    id: text("id").primaryKey(),
    paymentId: text("payment_id").notNull(),
    invoiceId: text("invoice_id").notNull(),
    amount: money("amount").notNull().default(0),
  },
  (table) => [index("bk_payment_apps_payment").on(table.paymentId), index("bk_payment_apps_invoice").on(table.invoiceId)],
)

export const booksCreditMemos = pgTable(
  "bk_credit_memos",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    customerId: text("customer_id").notNull(),
    date: text("date").notNull(),
    amount: money("amount").notNull().default(0),
    applied: money("applied").notNull().default(0),
    reason: text("reason").notNull().default(""),
    journalId: text("journal_id"),
    status: text("status").notNull().default("open"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_credit_memos_company").on(table.companyId)],
)

export const booksVendors = pgTable(
  "bk_vendors",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull().default(""),
    phone: text("phone").notNull().default(""),
    address: text("address").notNull().default(""),
    termsDays: integer("terms_days").notNull().default(30),
    currency: text("currency").notNull().default("USD"),
    defaultExpenseAccountId: text("default_expense_account_id"),
    is1099: boolean("is_1099").notNull().default(false),
    taxIdLast4: text("tax_id_last4").notNull().default(""),
    notes: text("notes").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_vendors_company").on(table.companyId)],
)

export const booksBills = pgTable(
  "bk_bills",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    vendorId: text("vendor_id").notNull(),
    issueDate: text("issue_date").notNull(),
    dueDate: text("due_date").notNull(),
    termsDays: integer("terms_days").notNull().default(30),
    currency: text("currency").notNull().default("USD"),
    rateE8: bigint("rate_e8", { mode: "number" }).notNull().default(100000000),
    subtotal: money("subtotal").notNull().default(0),
    taxTotal: money("tax_total").notNull().default(0),
    total: money("total").notNull().default(0),
    amountPaid: money("amount_paid").notNull().default(0),
    creditTotal: money("credit_total").notNull().default(0),
    status: text("status").notNull().default("draft"),
    memo: text("memo").notNull().default(""),
    purchaseOrderId: text("purchase_order_id"),
    is1099: boolean("is_1099").notNull().default(false),
    journalId: text("journal_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    voidedAt: stamp("voided_at"),
  },
  (table) => [index("bk_bills_company").on(table.companyId), index("bk_bills_vendor").on(table.vendorId)],
)

export const booksBillPayments = pgTable(
  "bk_bill_payments",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    vendorId: text("vendor_id").notNull(),
    date: text("date").notNull(),
    method: text("method").notNull().default("ach"),
    reference: text("reference").notNull().default(""),
    amount: money("amount").notNull().default(0),
    paidFromAccountId: text("paid_from_account_id").notNull(),
    journalId: text("journal_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    voidedAt: stamp("voided_at"),
  },
  (table) => [index("bk_bill_payments_company").on(table.companyId)],
)

export const booksBillPaymentApps = pgTable(
  "bk_bill_payment_apps",
  {
    id: text("id").primaryKey(),
    billPaymentId: text("bill_payment_id").notNull(),
    billId: text("bill_id").notNull(),
    amount: money("amount").notNull().default(0),
  },
  (table) => [index("bk_bill_payment_apps_payment").on(table.billPaymentId)],
)

export const booksExpenses = pgTable(
  "bk_expenses",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    vendorId: text("vendor_id"),
    date: text("date").notNull(),
    amount: money("amount").notNull().default(0),
    taxAmount: money("tax_amount").notNull().default(0),
    accountId: text("account_id").notNull(),
    paidFromAccountId: text("paid_from_account_id").notNull(),
    paymentMethod: text("payment_method").notNull().default("card"),
    memo: text("memo").notNull().default(""),
    receiptName: text("receipt_name").notNull().default(""),
    receiptPath: text("receipt_path").notNull().default(""),
    receiptBytes: integer("receipt_bytes").notNull().default(0),
    isBillable: boolean("is_billable").notNull().default(false),
    customerId: text("customer_id"),
    is1099: boolean("is_1099").notNull().default(false),
    journalId: text("journal_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    voidedAt: stamp("voided_at"),
  },
  (table) => [index("bk_expenses_company").on(table.companyId)],
)

export const booksPurchaseOrders = pgTable(
  "bk_purchase_orders",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    vendorId: text("vendor_id").notNull(),
    issueDate: text("issue_date").notNull(),
    expectedDate: text("expected_date").notNull(),
    status: text("status").notNull().default("draft"),
    subtotal: money("subtotal").notNull().default(0),
    taxTotal: money("tax_total").notNull().default(0),
    total: money("total").notNull().default(0),
    memo: text("memo").notNull().default(""),
    billId: text("bill_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_purchase_orders_company").on(table.companyId)],
)

export const booksBankAccounts = pgTable(
  "bk_bank_accounts",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    institution: text("institution").notNull().default(""),
    mask: text("mask").notNull().default(""),
    currency: text("currency").notNull().default("USD"),
    glAccountId: text("gl_account_id").notNull(),
    openedOn: text("opened_on").notNull(),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [index("bk_bank_accounts_company").on(table.companyId)],
)

export const booksBankTxns = pgTable(
  "bk_bank_txns",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    bankAccountId: text("bank_account_id").notNull(),
    date: text("date").notNull(),
    description: text("description").notNull().default(""),
    payee: text("payee").notNull().default(""),
    amount: money("amount").notNull().default(0),
    externalId: text("external_id").notNull().default(""),
    status: text("status").notNull().default("imported"),
    matchedJournalId: text("matched_journal_id"),
    ruleId: text("rule_id"),
    accountId: text("account_id"),
    importedAt: stamp("imported_at").notNull().defaultNow(),
    note: text("note").notNull().default(""),
  },
  (table) => [
    index("bk_bank_txns_company").on(table.companyId, table.bankAccountId),
    index("bk_bank_txns_status").on(table.companyId, table.status),
  ],
)

export const booksBankRules = pgTable(
  "bk_bank_rules",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    priority: integer("priority").notNull().default(100),
    conditions: text("conditions").notNull().default("[]"),
    actions: text("actions").notNull().default("{}"),
    autoApply: boolean("auto_apply").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    timesApplied: integer("times_applied").notNull().default(0),
  },
  (table) => [index("bk_bank_rules_company").on(table.companyId)],
)

export const booksReconciliations = pgTable(
  "bk_reconciliations",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    bankAccountId: text("bank_account_id").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    statementOpening: money("statement_opening").notNull().default(0),
    statementClosing: money("statement_closing").notNull().default(0),
    status: text("status").notNull().default("open"),
    completedAt: stamp("completed_at"),
    completedByName: text("completed_by_name").notNull().default(""),
    clearedCount: integer("cleared_count").notNull().default(0),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_recon_company").on(table.companyId, table.bankAccountId)],
)

/** Which transactions a reconciliation has ticked. Kept apart so a completed run is immutable. */
export const booksReconCleared = pgTable(
  "bk_recon_cleared",
  {
    id: text("id").primaryKey(),
    reconciliationId: text("reconciliation_id").notNull(),
    bankTxnId: text("bank_txn_id").notNull(),
    amount: money("amount").notNull().default(0),
  },
  (table) => [index("bk_recon_cleared_recon").on(table.reconciliationId)],
)

export const booksTransfers = pgTable(
  "bk_transfers",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    fromAccountId: text("from_account_id").notNull(),
    toAccountId: text("to_account_id").notNull(),
    date: text("date").notNull(),
    amount: money("amount").notNull().default(0),
    memo: text("memo").notNull().default(""),
    journalId: text("journal_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_transfers_company").on(table.companyId)],
)

export const booksBudgets = pgTable(
  "bk_budgets",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    period: text("period").notNull(),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_budgets_company").on(table.companyId, table.period)],
)

export const booksBudgetLines = pgTable(
  "bk_budget_lines",
  {
    id: text("id").primaryKey(),
    budgetId: text("budget_id").notNull(),
    accountId: text("account_id").notNull(),
    amount: money("amount").notNull().default(0),
    note: text("note").notNull().default(""),
  },
  (table) => [index("bk_budget_lines_budget").on(table.budgetId)],
)

export const booksDimensions = pgTable(
  "bk_dimensions",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    code: text("code").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [index("bk_dimensions_company").on(table.companyId, table.kind)],
)

export const booksTaxRates = pgTable(
  "bk_tax_rates",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    bps: integer("bps").notNull().default(0),
    isDefault: boolean("is_default").notNull().default(false),
    liabilityAccountId: text("liability_account_id"),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [index("bk_tax_rates_company").on(table.companyId)],
)

export const booksFxRates = pgTable(
  "bk_fx_rates",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    currency: text("currency").notNull(),
    rateE8: bigint("rate_e8", { mode: "number" }).notNull(),
    asOf: text("as_of").notNull(),
  },
  (table) => [index("bk_fx_company").on(table.companyId, table.currency)],
)

export const booksFixedAssets = pgTable(
  "bk_fixed_assets",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    code: text("code").notNull().default(""),
    acquiredOn: text("acquired_on").notNull(),
    cost: money("cost").notNull().default(0),
    salvage: money("salvage").notNull().default(0),
    lifeMonths: integer("life_months").notNull().default(60),
    assetAccountId: text("asset_account_id").notNull(),
    accumAccountId: text("accum_account_id").notNull(),
    expenseAccountId: text("expense_account_id").notNull(),
    disposedOn: text("disposed_on"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_fixed_assets_company").on(table.companyId)],
)

export const booksDepreciation = pgTable(
  "bk_depreciation",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    assetId: text("asset_id").notNull(),
    period: text("period").notNull(),
    amount: money("amount").notNull().default(0),
    journalId: text("journal_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_depr_company").on(table.companyId, table.period)],
)

export const booksProjects = pgTable(
  "bk_projects",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    name: text("name").notNull(),
    customerId: text("customer_id"),
    status: text("status").notNull().default("active"),
    startDate: text("start_date").notNull().default(""),
    endDate: text("end_date").notNull().default(""),
    budgetAmount: money("budget_amount").notNull().default(0),
    memo: text("memo").notNull().default(""),
  },
  (table) => [index("bk_projects_company").on(table.companyId)],
)

export const booksTimeEntries = pgTable(
  "bk_time_entries",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    projectId: text("project_id"),
    actorId: text("actor_id").notNull().default(""),
    personName: text("person_name").notNull().default(""),
    date: text("date").notNull(),
    minutes: integer("minutes").notNull().default(0),
    rateCents: money("rate_cents").notNull().default(0),
    billable: boolean("billable").notNull().default(true),
    invoicedInvoiceId: text("invoiced_invoice_id"),
    memo: text("memo").notNull().default(""),
  },
  (table) => [index("bk_time_company").on(table.companyId), index("bk_time_project").on(table.projectId)],
)

export const booksInventoryLayers = pgTable(
  "bk_inventory_layers",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    itemId: text("item_id").notNull(),
    acquiredOn: text("acquired_on").notNull(),
    qtyMilli: bigint("qty_milli", { mode: "number" }).notNull().default(0),
    remainingMilli: bigint("remaining_milli", { mode: "number" }).notNull().default(0),
    unitCost: money("unit_cost").notNull().default(0),
  },
  (table) => [index("bk_inv_layers_item").on(table.companyId, table.itemId)],
)

export const booksInventoryMoves = pgTable(
  "bk_inventory_moves",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    itemId: text("item_id").notNull(),
    date: text("date").notNull(),
    kind: text("kind").notNull(),
    qtyMilli: bigint("qty_milli", { mode: "number" }).notNull().default(0),
    unitCost: money("unit_cost").notNull().default(0),
    amount: money("amount").notNull().default(0),
    source: text("source").notNull().default("manual"),
    sourceId: text("source_id"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_inv_moves_item").on(table.companyId, table.itemId)],
)

export const booksRecurring = pgTable(
  "bk_recurring",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    frequency: text("frequency").notNull().default("monthly"),
    intervalCount: integer("interval_count").notNull().default(1),
    nextDate: text("next_date").notNull(),
    lastRunDate: text("last_run_date"),
    endDate: text("end_date"),
    autoPost: boolean("auto_post").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    payload: text("payload").notNull().default("{}"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_recurring_company").on(table.companyId)],
)

/** The lines a single bank transaction was split across, balanced to the cent. */
export const booksBankTxnSplits = pgTable(
  "bk_bank_txn_splits",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    txnId: text("txn_id").notNull(),
    accountId: text("account_id").notNull(),
    amount: money("amount").notNull().default(0),
    memo: text("memo").notNull().default(""),
    classId: text("class_id"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [index("bk_bank_txn_splits_txn").on(table.txnId)],
)

/** A vendor credit: the mirror of a customer credit memo, applied against bills. */
export const booksVendorCredits = pgTable(
  "bk_vendor_credits",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    number: text("number").notNull(),
    vendorId: text("vendor_id").notNull(),
    date: text("date").notNull(),
    amount: money("amount").notNull().default(0),
    applied: money("applied").notNull().default(0),
    reason: text("reason").notNull().default(""),
    journalId: text("journal_id"),
    status: text("status").notNull().default("open"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_vendor_credits_company").on(table.companyId), index("bk_vendor_credits_vendor").on(table.vendorId)],
)

export const booksVendorCreditApps = pgTable(
  "bk_vendor_credit_apps",
  {
    id: text("id").primaryKey(),
    creditId: text("credit_id").notNull(),
    billId: text("bill_id").notNull(),
    amount: money("amount").notNull().default(0),
  },
  (table) => [index("bk_vendor_credit_apps_credit").on(table.creditId)],
)

/** One balanced payroll register entry: gross, withholdings, employer tax, net pay. */
export const booksPayrollRuns = pgTable(
  "bk_payroll_runs",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    date: text("date").notNull(),
    period: text("period").notNull(),
    memo: text("memo").notNull().default(""),
    gross: money("gross").notNull().default(0),
    employeeTax: money("employee_tax").notNull().default(0),
    employerTax: money("employer_tax").notNull().default(0),
    net: money("net").notNull().default(0),
    headcount: integer("headcount").notNull().default(0),
    lines: text("lines").notNull().default("[]"),
    journalId: text("journal_id"),
    createdByName: text("created_by_name").notNull().default(""),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bk_payroll_runs_company").on(table.companyId, table.period)],
)

/**
 * The closing date: the last day a company's books may be changed. A row exists
 * only when a lock is set, so a company with no row is open all the way back.
 */
export const booksPeriodLocks = pgTable("bk_period_locks", {
  companyId: text("company_id").primaryKey(),
  closingDate: text("closing_date").notNull(),
  note: text("note").notNull().default(""),
  lockedAt: stamp("locked_at").notNull().defaultNow(),
  lockedByActorId: text("locked_by_actor_id"),
  lockedByName: text("locked_by_name").notNull().default(""),
  unlockedAt: stamp("unlocked_at"),
  unlockedByName: text("unlocked_by_name").notNull().default(""),
  unlockReason: text("unlock_reason").notNull().default(""),
})

/** The receipt inbox: metadata for a receipt that has not been matched to a cost yet. */
export const booksReceipts = pgTable(
  "bk_receipts",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    vendorId: text("vendor_id"),
    date: text("date").notNull(),
    amount: money("amount").notNull().default(0),
    taxAmount: money("tax_amount").notNull().default(0),
    memo: text("memo").notNull().default(""),
    fileName: text("file_name").notNull().default(""),
    filePath: text("file_path").notNull().default(""),
    fileBytes: integer("file_bytes").notNull().default(0),
    status: text("status").notNull().default("unmatched"),
    matchedEntity: text("matched_entity"),
    matchedId: text("matched_id"),
    notes: text("notes").notNull().default(""),
    createdAt: stamp("created_at").notNull().defaultNow(),
    matchedAt: stamp("matched_at"),
  },
  (table) => [index("bk_receipts_company").on(table.companyId, table.status)],
)

export const booksMeta = pgTable("bk_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
})
