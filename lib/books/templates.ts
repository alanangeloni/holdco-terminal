import type { AccountSubtype, AccountType } from "@/lib/books/types"

/**
 * Chart-of-accounts templates. Every company is seeded from one of these, and
 * every template ends up balanced: cash plus receivables plus fixed assets on one
 * side, payables plus equity on the other, so a new company can open with an
 * opening journal that already balances.
 */

export interface TemplateAccount {
  code: string
  name: string
  type: AccountType
  subtype: AccountSubtype
  description?: string
  isBankAccount?: boolean
}

export interface ChartTemplate {
  slug: string
  name: string
  appliesTo: string
  accounts: TemplateAccount[]
}

const CORE_ASSETS: TemplateAccount[] = [
  { code: "1000", name: "Operating Cash", type: "asset", subtype: "cash", description: "Primary checking account.", isBankAccount: true },
  { code: "1010", name: "Payroll Cash", type: "asset", subtype: "cash", description: "Payroll funding account.", isBankAccount: true },
  { code: "1020", name: "Savings and Reserve", type: "asset", subtype: "cash", description: "Reserve account swept at month end.", isBankAccount: true },
  { code: "1100", name: "Accounts Receivable", type: "asset", subtype: "receivable", description: "Invoiced and unpaid customer balances." },
  { code: "1150", name: "Allowance for Doubtful Accounts", type: "asset", subtype: "receivable", description: "Contra-asset against receivables." },
  { code: "1200", name: "Undeposited Funds", type: "asset", subtype: "undeposited", description: "Payments taken but not yet banked." },
  { code: "1300", name: "Inventory", type: "asset", subtype: "inventory", description: "Goods held for sale at FIFO cost." },
  { code: "1400", name: "Prepaid Expenses", type: "asset", subtype: "prepaid", description: "Paid ahead of the period it belongs to." },
  { code: "1500", name: "Intercompany Receivable", type: "asset", subtype: "intercompany_receivable", description: "Owed from an affiliated company." },
]

const CORE_FIXED: TemplateAccount[] = [
  { code: "1600", name: "Furniture and Equipment", type: "asset", subtype: "fixed_asset", description: "Depreciated straight line." },
  { code: "1610", name: "Vehicles", type: "asset", subtype: "fixed_asset", description: "Fleet and rolling stock." },
  { code: "1620", name: "Leasehold Improvements", type: "asset", subtype: "fixed_asset", description: "Improvements over the lease term." },
  { code: "1690", name: "Accumulated Depreciation", type: "asset", subtype: "accumulated_depreciation", description: "Contra-asset against fixed assets." },
]

const CORE_LIABILITIES: TemplateAccount[] = [
  { code: "2000", name: "Accounts Payable", type: "liability", subtype: "payable", description: "Billed and unpaid vendor balances." },
  { code: "2100", name: "Sales Tax Payable", type: "liability", subtype: "sales_tax", description: "Collected on sales, owed onward." },
  { code: "2200", name: "Accrued Expenses", type: "liability", subtype: "accrued", description: "Incurred and not yet billed." },
  { code: "2300", name: "Payroll Liabilities", type: "liability", subtype: "payroll_liability", description: "Wages, withholding, and employer taxes due." },
  { code: "2400", name: "Credit Card Payable", type: "liability", subtype: "credit_card", description: "Company card balance." },
  { code: "2500", name: "Short-Term Debt", type: "liability", subtype: "short_debt", description: "Due inside twelve months." },
  { code: "2600", name: "Long-Term Debt", type: "liability", subtype: "long_debt", description: "Due beyond twelve months." },
  { code: "2700", name: "Intercompany Payable", type: "liability", subtype: "intercompany_payable", description: "Owed to an affiliated company." },
]

const CORE_EQUITY: TemplateAccount[] = [
  { code: "3000", name: "Owner's Equity", type: "equity", subtype: "equity", description: "Contributed capital." },
  { code: "3100", name: "Retained Earnings", type: "equity", subtype: "retained", description: "Accumulated profit from closed years." },
  { code: "3200", name: "Owner Distributions", type: "equity", subtype: "distribution", description: "Contra-equity: value taken out." },
]

const CORE_REVENUE: TemplateAccount[] = [
  { code: "4000", name: "Sales Revenue", type: "revenue", subtype: "income", description: "Everything invoiced for work delivered." },
  { code: "4100", name: "Service Revenue", type: "revenue", subtype: "income", description: "Recurring and contract service work." },
  { code: "4200", name: "Discounts and Allowances", type: "revenue", subtype: "income", description: "Contra-revenue given to customers." },
  { code: "4900", name: "Other Income", type: "other_income", subtype: "income", description: "Interest earned and incidental income." },
]

const CORE_COGS: TemplateAccount[] = [
  { code: "5000", name: "Cost of Goods Sold", type: "cogs", subtype: "cogs", description: "Direct cost of what was sold." },
  { code: "5100", name: "Direct Labor", type: "cogs", subtype: "cogs", description: "Labor booked against delivery." },
  { code: "5200", name: "Freight and Delivery", type: "cogs", subtype: "cogs", description: "Getting the good to the customer." },
]

const CORE_EXPENSES: TemplateAccount[] = [
  { code: "6000", name: "Payroll Expense", type: "expense", subtype: "expense", description: "Salaries and wages." },
  { code: "6010", name: "Contractor Expense", type: "expense", subtype: "expense", description: "Outside labor." },
  { code: "6100", name: "Rent Expense", type: "expense", subtype: "expense", description: "Office, shop, and yard rent." },
  { code: "6200", name: "Utilities", type: "expense", subtype: "expense", description: "Power, water, and connectivity." },
  { code: "6300", name: "Software and Subscriptions", type: "expense", subtype: "expense", description: "Tools billed monthly." },
  { code: "6400", name: "Marketing", type: "expense", subtype: "expense", description: "Demand generation and brand." },
  { code: "6500", name: "Professional Fees", type: "expense", subtype: "expense", description: "Legal, accounting, and advisory." },
  { code: "6600", name: "Insurance", type: "expense", subtype: "expense", description: "Cover on people, property, and work." },
  { code: "6700", name: "Travel", type: "expense", subtype: "expense", description: "Trips taken for the business." },
  { code: "6800", name: "Office and Supplies", type: "expense", subtype: "expense", description: "Consumables and small equipment." },
  { code: "6900", name: "Bank and Merchant Fees", type: "expense", subtype: "expense", description: "Processing and account fees." },
  { code: "6950", name: "Intercompany Expense", type: "expense", subtype: "intercompany_expense", description: "Charged by an affiliate. Eliminated on consolidation." },
  { code: "7000", name: "Depreciation Expense", type: "expense", subtype: "depreciation", description: "Straight-line charge for the period." },
  { code: "7100", name: "Interest Expense", type: "expense", subtype: "interest", description: "Cost of borrowed money." },
  { code: "7200", name: "Income Tax Expense", type: "expense", subtype: "tax", description: "Provision for income tax." },
]

export const CHART_TEMPLATES: ChartTemplate[] = [
  {
    slug: "services",
    name: "Services and consulting",
    appliesTo: "Studios, agencies, and contract firms that bill time and projects.",
    accounts: [
      ...CORE_ASSETS,
      ...CORE_FIXED,
      ...CORE_LIABILITIES,
      ...CORE_EQUITY,
      ...CORE_REVENUE,
      { code: "4110", name: "Retainer Revenue", type: "revenue", subtype: "income", description: "Monthly retainers." },
      { code: "4120", name: "Project Revenue", type: "revenue", subtype: "income", description: "Fixed-fee project work." },
      { code: "4800", name: "Intercompany Revenue", type: "revenue", subtype: "intercompany_income", description: "Charged to an affiliate. Eliminated on consolidation." },
      ...CORE_COGS,
      ...CORE_EXPENSES,
    ],
  },
  {
    slug: "saas",
    name: "Software as a service",
    appliesTo: "Subscription software with recurring revenue and hosting cost.",
    accounts: [
      ...CORE_ASSETS,
      ...CORE_FIXED,
      ...CORE_LIABILITIES,
      ...CORE_EQUITY,
      ...CORE_REVENUE,
      { code: "4800", name: "Intercompany Revenue", type: "revenue", subtype: "intercompany_income", description: "Charged to an affiliate. Eliminated on consolidation." },
      { code: "4010", name: "Subscription Revenue", type: "revenue", subtype: "income", description: "Recurring seats and sites." },
      { code: "4020", name: "Professional Services Revenue", type: "revenue", subtype: "income", description: "Implementation and onboarding." },
      { code: "2410", name: "Deferred Revenue", type: "liability", subtype: "accrued", description: "Billed ahead of delivery." },
      ...CORE_COGS,
      { code: "5300", name: "Hosting and Infrastructure", type: "cogs", subtype: "cogs", description: "Cloud, bandwidth, and support cost." },
      ...CORE_EXPENSES,
    ],
  },
  {
    slug: "commerce",
    name: "Commerce and field operations",
    appliesTo: "Goods, freight, and field work with real inventory and delivery cost.",
    accounts: [
      ...CORE_ASSETS,
      ...CORE_FIXED,
      ...CORE_LIABILITIES,
      ...CORE_EQUITY,
      ...CORE_REVENUE,
      { code: "4800", name: "Intercompany Revenue", type: "revenue", subtype: "intercompany_income", description: "Charged to an affiliate. Eliminated on consolidation." },
      { code: "4300", name: "Shipping Income", type: "revenue", subtype: "income", description: "Charged back to the customer." },
      { code: "1250", name: "Work in Progress", type: "asset", subtype: "inventory", description: "Jobs started and not billed." },
      ...CORE_COGS,
      { code: "5400", name: "Inventory Adjustments", type: "cogs", subtype: "cogs", description: "Shrink and count difference." },
      ...CORE_EXPENSES,
      { code: "6810", name: "Vehicle and Fuel", type: "expense", subtype: "expense", description: "Running the fleet." },
    ],
  },
  {
    slug: "holdco",
    name: "Holding company",
    appliesTo: "A parent that holds operating subsidiaries and lending to them.",
    accounts: [
      ...CORE_ASSETS,
      { code: "1510", name: "Investment in Subsidiaries", type: "asset", subtype: "other_asset", description: "Carried cost of the holdings." },
      { code: "1520", name: "Notes Receivable from Affiliates", type: "asset", subtype: "intercompany_receivable", description: "Loans to the companies." },
      ...CORE_FIXED,
      ...CORE_LIABILITIES,
      ...CORE_EQUITY,
      ...CORE_REVENUE,
      { code: "4800", name: "Management Fee Income", type: "revenue", subtype: "intercompany_income", description: "Charged to the companies. Eliminated on consolidation." },
      { code: "4850", name: "Intercompany Interest Income", type: "other_income", subtype: "income", description: "Charged on affiliate loans." },
      ...CORE_EXPENSES,
    ],
  },
]

export function templateFor(slug: string): ChartTemplate {
  return CHART_TEMPLATES.find((template) => template.slug === slug) ?? CHART_TEMPLATES[0]
}

/**
 * The opening balance a template suggests for a new company. It is deliberately
 * small and balanced: capital in, cash on hand, nothing earned yet.
 */
export const OPENING_TEMPLATE = {
  contributionMinor: 25_000_00,
  description: "Owner contribution to open the books.",
}
