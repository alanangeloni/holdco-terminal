import { capitalEmployed, hurdleRate, ownerEarnings, returnOnCapital } from "./additions"
import { openAsks } from "./capital"
import { statementAt } from "./metrics"
import type { Book, CapitalAsk, Company, Confidence, HoldingCompany, Recommendation } from "./types"

/**
 * The allocation cockpit works entirely off figures the book already has: the ask,
 * the company's closed month, and the holdco hurdle. Nothing here invents a number
 * or re-derives a statement total — it only divides one real figure by another.
 */

export interface AllocationOption {
  ask: CapitalAsk
  company: Company | null
  /** One month of owner earnings for the company the ask is for. */
  monthlyOwnerEarnings: number | null
  /** That month annualised. */
  annualOwnerEarnings: number | null
  /** Owner earnings for a year, per dollar asked for. `null` for attention asks. */
  yieldOnDollar: number | null
  /** Months of owner earnings needed to return the ask. `null` when it cannot. */
  paybackMonths: number | null
  returnOnCapital: number | null
  capitalEmployed: number | null
  /** True, false, or `null` when the company has no closed month to judge. */
  clearsHurdle: boolean | null
  /** 0–100. A reading of the case, not a forecast. */
  conviction: number
}

const CONFIDENCE_BASE: Record<Confidence, number> = { low: 30, medium: 55, high: 80 }
const RECOMMENDATION_SHIFT: Record<Recommendation, number> = { do: 12, soft_yes: 4, park: -12, dont: -25 }

/**
 * Conviction is a reading of how well the ask is evidenced and whether the money
 * is actually there. It is deliberately simple so two people reading the console
 * can point at the same line and disagree about the same thing.
 */
export function convictionFor(input: {
  confidence: Confidence
  recommendation: Recommendation
  clearsHurdle: boolean | null
  amount: number | null
  deployable: number
  stealsFocus: boolean
}) {
  let score = CONFIDENCE_BASE[input.confidence] + RECOMMENDATION_SHIFT[input.recommendation]
  if (input.clearsHurdle === true) score += 8
  if (input.clearsHurdle === false) score -= 10
  if (input.amount !== null) score += input.amount <= input.deployable ? 6 : -14
  if (input.stealsFocus) score -= 8
  return Math.max(0, Math.min(100, Math.round(score)))
}

export function optionFor(book: Book, ask: CapitalAsk): AllocationOption {
  const company = ask.companyId ? book.companies.find((row) => row.id === ask.companyId) ?? null : null
  const statement = company ? statementAt(book.statements, company.id, book.asOf) : undefined
  const monthly = statement ? ownerEarnings(statement) : null
  const annual = monthly === null ? null : monthly * 12
  const amount = ask.kind === "cash" ? ask.cashAmount : null
  const roc = statement ? returnOnCapital(statement) : null
  const hurdle = hurdleRate(book.holdcos.find((holdco) => holdco.id === company?.holdcoId))
  return {
    ask,
    company,
    monthlyOwnerEarnings: monthly,
    annualOwnerEarnings: annual,
    yieldOnDollar: annual !== null && amount !== null && amount > 0 ? annual / amount : null,
    paybackMonths: monthly !== null && amount !== null && amount > 0 && monthly > 0 ? amount / monthly : null,
    returnOnCapital: roc,
    capitalEmployed: statement ? capitalEmployed(statement) : null,
    clearsHurdle: roc === null ? null : roc >= hurdle,
    conviction: convictionFor({
      confidence: ask.confidence,
      recommendation: ask.recommendation,
      clearsHurdle: roc === null ? null : roc >= hurdle,
      amount,
      deployable: book.capital.deployableCash,
      stealsFocus: ask.stealsFocus,
    }),
  }
}

/**
 * Every open ask, strongest conviction first. Cash asks that fit inside dry powder
 * lead, because the console is asking one question: where does the next dollar go?
 */
export function allocationOptions(book: Book): AllocationOption[] {
  return openAsks(book.asks)
    .map((ask) => optionFor(book, ask))
    .sort((left, right) => right.conviction - left.conviction || (left.ask.cashAmount ?? 0) - (right.ask.cashAmount ?? 0))
}

export interface AllocationTotals {
  options: number
  cashAsks: number
  attentionAsks: number
  requested: number
  deployable: number
  /** Requested cash as a share of dry powder. Can exceed 1. */
  coverage: number | null
  aboveHurdle: number
  belowHurdle: number
  unanswered: number
}

export function allocationTotals(book: Book, options: AllocationOption[]): AllocationTotals {
  const cash = options.filter((option) => option.ask.kind === "cash")
  const requested = cash.reduce((sum, option) => sum + (option.ask.cashAmount ?? 0), 0)
  return {
    options: options.length,
    cashAsks: cash.length,
    attentionAsks: options.length - cash.length,
    requested,
    deployable: book.capital.deployableCash,
    coverage: book.capital.deployableCash > 0 ? requested / book.capital.deployableCash : null,
    aboveHurdle: options.filter((option) => option.clearsHurdle === true).length,
    belowHurdle: options.filter((option) => option.clearsHurdle === false).length,
    unanswered: options.filter((option) => option.ask.recommendation === "soft_yes").length,
  }
}

export type AllocAction = "kill" | "park" | "double"

export interface AllocDecision {
  recommendation: Recommendation
  status: "decided" | "parked"
}

/** What each button writes into the existing capital record. */
export function decisionFor(action: AllocAction): AllocDecision {
  if (action === "kill") return { recommendation: "dont", status: "decided" }
  if (action === "park") return { recommendation: "park", status: "parked" }
  return { recommendation: "do", status: "decided" }
}

/**
 * The owner-earnings line for one option, phrased the way the console prints it.
 * Kept out of the component so the same sentence is testable.
 */
export function paybackSentence(option: AllocationOption, formatMoney: (value: number) => string) {
  if (option.ask.kind === "attention") return "Attention only. No cash leaves the door."
  if (option.ask.cashAmount === null) return "No amount set on this ask."
  if (option.monthlyOwnerEarnings === null) return "No closed month to judge this against."
  if (option.monthlyOwnerEarnings <= 0) {
    return `Owner earnings are ${formatMoney(option.monthlyOwnerEarnings)} a month, so the ask does not pay back on its own.`
  }
  if (option.paybackMonths === null) return "No amount set on this ask."
  return `Pays back in ${option.paybackMonths.toFixed(1)} months of owner earnings.`
}

export function hurdleWord(option: AllocationOption, hurdle: number) {
  if (option.clearsHurdle === null) return "no closed month"
  return option.clearsHurdle ? `clears the ${(hurdle * 100).toFixed(0)}% hurdle` : `under the ${(hurdle * 100).toFixed(0)}% hurdle`
}

export function holdcoHurdle(holdco: HoldingCompany | undefined) {
  return hurdleRate(holdco)
}
