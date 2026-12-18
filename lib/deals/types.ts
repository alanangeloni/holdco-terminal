/**
 * Domain types for the M&A and incubation desk.
 *
 * Two pipelines share this file because they are two halves of one question — what
 * does the holdco buy, and what does it build — and the desk draws both from the same
 * stage-board machinery.
 */

/* ------------------------------------------------------------------ */
/* Acquisition pipeline                                               */
/* ------------------------------------------------------------------ */

export type AcquisitionStage = "sourced" | "screening" | "diligence" | "loi" | "closing" | "integrated" | "passed"

export const ACQUISITION_STAGES: AcquisitionStage[] = ["sourced", "screening", "diligence", "loi", "closing", "integrated", "passed"]

export const ACQUISITION_LABEL: Record<AcquisitionStage, string> = {
  sourced: "Sourced",
  screening: "Screening",
  diligence: "Diligence",
  loi: "LOI",
  closing: "Closing",
  integrated: "Integrated",
  passed: "Passed",
}

/** The stages a live deal can move through, in order. `passed` sits outside the line. */
export const ACQUISITION_LIVE: AcquisitionStage[] = ["sourced", "screening", "diligence", "loi", "closing", "integrated"]

export const ACQUISITION_NOTE: Record<AcquisitionStage, string> = {
  sourced: "A name on a list with a reason it is on the list.",
  screening: "The size, the niche, and the first look at the renewal base.",
  diligence: "The books, the code, the contracts, and the cohort.",
  loi: "A price and a structure, subject to what diligence finds.",
  closing: "Documents out, funds committed, integration staffed.",
  integrated: "On the book, on the scorecard, and answering to the holdco.",
  passed: "Looked at and left alone, with the reason kept.",
}

export type DiligenceKey = "financial" | "tech" | "legal" | "concentration" | "churn"

export const DILIGENCE_KEYS: DiligenceKey[] = ["financial", "tech", "legal", "concentration", "churn"]

export const DILIGENCE_LABEL: Record<DiligenceKey, string> = {
  financial: "Financial",
  tech: "Technology",
  legal: "Legal",
  concentration: "Customer concentration",
  churn: "Churn cohort",
}

export const DILIGENCE_NOTE: Record<DiligenceKey, string> = {
  financial: "Quality of earnings, add-backs, working capital, and the cash that actually arrives.",
  tech: "The code, the architecture, the dependencies, and the one engineer who knows.",
  legal: "Contracts, assignment on change of control, IP, and open claims.",
  concentration: "The top ten accounts as a share of revenue, and what one loss would cost.",
  churn: "Cohorts by signup month, so a blended retention figure cannot hide a leak.",
}

export interface DealRecord {
  id: string
  name: string
  niche: string
  stage: AcquisitionStage
  arr: number
  ebitda: number
  churn: number
  askingPrice: number
  owner: string
  score: number
  /** The structure the underwriter is modelling. */
  sellerFinancingPct: number
  debtPct: number
  interestRate: number
  arrGrowth: number
  marginExpansion: number
  exitMultiple: number
  holdYears: number
  diligence: Record<DiligenceKey, boolean>
  notes: string
  createdAt: string
  updatedAt: string
}

export interface DealInput {
  name: string
  niche: string
  stage: AcquisitionStage
  arr: number
  ebitda: number
  churn: number
  askingPrice: number
  owner: string
  sellerFinancingPct: number
  debtPct: number
  interestRate: number
  arrGrowth: number
  marginExpansion: number
  exitMultiple: number
  holdYears: number
  diligence: Record<DiligenceKey, boolean>
  notes: string
}

/* ------------------------------------------------------------------ */
/* Incubation lab                                                     */
/* ------------------------------------------------------------------ */

export type IncubationStage = "concept" | "validation" | "mvp" | "first10k" | "spinout" | "sunset"

export const INCUBATION_STAGES: IncubationStage[] = ["concept", "validation", "mvp", "first10k", "spinout", "sunset"]

export const INCUBATION_LABEL: Record<IncubationStage, string> = {
  concept: "Concept",
  validation: "Validation",
  mvp: "MVP Build",
  first10k: "First $10k MRR",
  spinout: "Spin-Out Ready",
  sunset: "Sunset",
}

/** The stages a live incubation can move through, in order. `sunset` sits outside. */
export const INCUBATION_LIVE: IncubationStage[] = ["concept", "validation", "mvp", "first10k", "spinout"]

export const INCUBATION_NOTE: Record<IncubationStage, string> = {
  concept: "A thesis, a buyer, and a reason the holdco is the right owner.",
  validation: "Evidence that the buyer exists and will pay, before a line of code.",
  mvp: "The smallest thing that can take money and prove the loop.",
  first10k: "Ten thousand a month of recurring revenue, or the clock runs out.",
  spinout: "A general manager, a price list, and a set of books of its own.",
  sunset: "Stopped on purpose, with the lesson kept.",
}

export interface IncubationRecord {
  id: string
  name: string
  thesis: string
  lead: string
  stage: IncubationStage
  capitalCap: number
  spent: number
  weeklyMrr: number
  weeklyUsers: number
  killCriteria: string
  notes: string
  createdAt: string
  updatedAt: string
  spunOutCompanyId: string | null
}

export interface IncubationInput {
  name: string
  thesis: string
  lead: string
  stage: IncubationStage
  capitalCap: number
  spent: number
  weeklyMrr: number
  weeklyUsers: number
  killCriteria: string
  notes: string
}

/** The burn reading against the cap. */
export type BurnTone = "ok" | "watch" | "critical" | "breached"

export interface BurnReading {
  ratio: number
  tone: BurnTone
  label: string
  remaining: number
}
