import { capitalEmployed, ownerEarnings } from "@/lib/additions"
import { derivePnl, statementAt } from "@/lib/metrics"
import type { Book, BusinessModel, Company, MonthlyStatement } from "@/lib/types"
import type { OperatorRow } from "./types"

/**
 * Turn the demo book into the standardised operator rows the scorecard ranks.
 *
 * This is the one place a book statement becomes a scorecard line, so the desk and
 * the route cannot disagree about what a company's ARR is. Every figure is derived
 * from a real closed month; where the book has no answer (headcount, churn) the value
 * comes from the company's own recorded profile rather than an invented number.
 *
 * Every operating company with a closed month and a profile is scored, because a
 * league table with two rows is not a league table. The row carries its business
 * model, so a reader can see that retention and CAC payback are native readings for a
 * software company and a considered estimate for a contract business — the desk says
 * which is which rather than quietly mixing them.
 */

/**
 * The per-company operating profile the scorecard needs and the book does not carry.
 *
 * These are seed facts, the same kind of seeded fact as a company's officer list:
 * they describe the business, and the desk prints them as recorded readings. The
 * revenue, earnings and capital figures beside them come from the closed month.
 */
export interface OperatorProfile {
  companyId: string
  yoyGrowth: number
  nrr: number
  cacPaybackMonths: number
  monthlyChurn: number
  headcount: number
  fcfConversion: number
}

export const OPERATOR_PROFILES: OperatorProfile[] = [
  {
    companyId: "c_northglass",
    yoyGrowth: 0.184,
    nrr: 1.14,
    cacPaybackMonths: 13.5,
    monthlyChurn: 0.009,
    headcount: 19,
    fcfConversion: 0.74,
  },
  {
    companyId: "c_helio",
    yoyGrowth: 0.062,
    nrr: 1.02,
    cacPaybackMonths: 22.4,
    monthlyChurn: 0.019,
    headcount: 34,
    fcfConversion: 0.42,
  },
  {
    companyId: "c_vesper",
    yoyGrowth: 0.031,
    nrr: 0.97,
    cacPaybackMonths: 27.8,
    monthlyChurn: 0.028,
    headcount: 26,
    fcfConversion: 0.28,
  },
  {
    companyId: "c_lumen",
    yoyGrowth: 0.094,
    nrr: 1.06,
    cacPaybackMonths: 17.2,
    monthlyChurn: 0.014,
    headcount: 22,
    fcfConversion: 0.56,
  },
  {
    companyId: "c_atlas",
    yoyGrowth: 0.121,
    nrr: 1.09,
    cacPaybackMonths: 15.6,
    monthlyChurn: 0.011,
    headcount: 11,
    fcfConversion: 0.61,
  },
  {
    companyId: "c_kite",
    yoyGrowth: 0.044,
    nrr: 1.01,
    cacPaybackMonths: 24.9,
    monthlyChurn: 0.022,
    headcount: 14,
    fcfConversion: 0.39,
  },
]

/** The model a company runs, carried so the desk can say what kind of reading it is. */
const MODEL_LABEL: Record<BusinessModel, string> = {
  saas: "Subscription software",
  marketplace: "Marketplace",
  services: "Recurring services",
  commerce: "Commerce",
  other: "Other",
}

export function modelLabel(model: BusinessModel) {
  return MODEL_LABEL[model] ?? "Other"
}

/** True when retention and CAC payback are native readings for this model. */
export function isSubscriptionModel(model: BusinessModel) {
  return model === "saas" || model === "marketplace"
}

export function profileFor(companyId: string) {
  return OPERATOR_PROFILES.find((row) => row.companyId === companyId) ?? null
}

/** Three-letter code from a company name, the same shape the rest of the app uses. */
export function codeFrom(name: string) {
  const letters = name.replace(/[^a-zA-Z]/g, "").toUpperCase()
  return (letters.slice(0, 3) || "OPR").padEnd(3, "X")
}

/** Annual recurring revenue from one closed month, annualised. */
export function arrOf(statement: MonthlyStatement) {
  return statement.revenue * 12
}

/** Free cash flow from one closed month, annualised. */
export function fcfOf(statement: MonthlyStatement) {
  const pnl = derivePnl(statement)
  const maintenance = statement.maintenanceCapex ?? 0
  return (pnl.netIncome + (statement.depreciation ?? 0) - maintenance) * 12
}

/** The operator row for one company on a closed month. `null` when the book has no reading. */
export function operatorRow(company: Company, statement: MonthlyStatement | undefined, profile: OperatorProfile | undefined | null): OperatorRow | null {
  if (!statement || !profile) return null
  const pnl = derivePnl(statement)
  const annualFcf = fcfOf(statement)
  const arr = arrOf(statement)
  return {
    id: company.id,
    companyId: company.id,
    name: company.name,
    code: codeFrom(company.name),
    model: company.businessModel,
    subscriptionModel: isSubscriptionModel(company.businessModel),
    arr,
    yoyGrowth: profile.yoyGrowth,
    nrr: profile.nrr,
    grossMargin: pnl.grossMargin,
    cacPaybackMonths: profile.cacPaybackMonths,
    monthlyChurn: profile.monthlyChurn,
    headcount: profile.headcount,
    fcfMargin: arr > 0 ? annualFcf / arr : 0,
    fcfConversion: profile.fcfConversion,
    ownerEarnings: ownerEarnings(statement) * 12,
    capitalEmployed: capitalEmployed(statement),
    source: "book",
  }
}

/** Every operating company the scorecard can score, from the book as of a close. */
export function operatorsFromBook(book: Book, asOf = book.asOf): OperatorRow[] {
  const rows: OperatorRow[] = []
  for (const company of book.companies) {
    const statement = statementAt(book.statements, company.id, asOf)
    const row = operatorRow(company, statement, profileFor(company.id))
    if (row) rows.push(row)
  }
  return rows
}

/**
 * Owner earnings and capital for every company on the book, including the ones the
 * scorecard cannot rank. The pool's ROIC uses this wider set, because the holdco's
 * capital is employed in all of them whether or not they run on subscriptions.
 */
export function poolCompaniesFromBook(book: Book, asOf = book.asOf) {
  return book.companies.map((company) => {
    const statement = statementAt(book.statements, company.id, asOf)
    return {
      company,
      ownerEarnings: statement ? ownerEarnings(statement) * 12 : 0,
      capitalEmployed: statement ? capitalEmployed(statement) : 0,
    }
  })
}
