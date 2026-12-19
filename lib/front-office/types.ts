/**
 * Domain types for the front-office rating system.
 *
 * Every figure on this desk is derived from a verified event: a piece of work that
 * was shipped, checked, and accepted. There is no hand-entered score anywhere, and
 * the owner's scout override is kept apart from the telemetry so the two can never
 * be confused for one another.
 *
 * Server-only. Nothing in this module is imported by a page a company member can
 * reach; the whole feature is gated in `lib/front-office/access.ts` and again in the
 * page gate and every `/api/ratings/*` route.
 */

/** The five calibration tiers, in the front-office voice the desk uses. */
export type RatingTier = "franchise" | "all-star" | "solid-starter" | "developing" | "watch"

/** Impact tiers an event can carry. Only verified output earns one. */
export type ImpactTier = "S" | "M" | "L" | "XL"

/** The six role-weighted sub-scores. */
export type SubScoreKey = "execution" | "velocity" | "reliability" | "agentLeverage" | "impact" | "consistency"

export const SUB_SCORE_KEYS: SubScoreKey[] = ["execution", "velocity", "reliability", "agentLeverage", "impact", "consistency"]

export const SUB_SCORE_LABEL: Record<SubScoreKey, string> = {
  execution: "Execution",
  velocity: "Velocity",
  reliability: "Reliability",
  agentLeverage: "Agent leverage",
  impact: "Impact",
  consistency: "Consistency",
}

export const SUB_SCORE_NOTE: Record<SubScoreKey, string> = {
  execution: "Verified output as a share of everything attempted.",
  velocity: "Cycle time against the benchmark for the seat's function.",
  reliability: "On-time delivery, discounted by anything that came back for rework.",
  agentLeverage: "How much verified output was shipped with an agent doing the work.",
  impact: "Points earned on verified output, against the target for the function.",
  consistency: "Week-to-week steadiness of verified throughput.",
}

/** The form diagnostic: load against efficiency. */
export type FormState = "hot-streak" | "underutilized" | "in-a-rut" | "coasting"

export const FORM_LABEL: Record<FormState, string> = {
  "hot-streak": "High load, strong output",
  underutilized: "Capacity available",
  "in-a-rut": "Constrained",
  coasting: "Light load, light output",
}

export const FORM_NOTE: Record<FormState, string> = {
  "hot-streak": "Carrying a heavy load and still converting it. Protect the seat.",
  underutilized: "Light load, strong output. There is room here for more.",
  "in-a-rut": "Heavy load, weak conversion. Something in the way, not a lack of effort.",
  coasting: "Light load, light output. Either a quiet seat or an honest conversation.",
}

/** The mid lines the form diagnostic splits on, shared by the engine and the chart. */
export const FORM_SPLIT = { load: 55, efficiency: 65 } as const

/** The role weight profiles. Six weights, one per sub-score, summing to 1. */
export type RoleProfileId = "engineering" | "sales" | "operations" | "finance" | "leadership"

export const ROLE_PROFILE_LABEL: Record<RoleProfileId, string> = {
  engineering: "Engineering",
  sales: "Sales",
  operations: "Operations",
  finance: "Finance",
  leadership: "Leadership",
}

/** The three departments the board rolls up to. */
export type Department = "revenue" | "operations" | "tech-agents"

export const DEPARTMENT_LABEL: Record<Department, string> = {
  revenue: "Revenue",
  operations: "Operations",
  "tech-agents": "Tech & Agents",
}

export const DEPARTMENTS: Department[] = ["revenue", "operations", "tech-agents"]

/** A single verified piece of output. The only input the engine trusts. */
export interface VerifiedEvent {
  id: string
  subjectId: string
  companyId: string | null
  kind: string
  tier: ImpactTier
  /** Points the tier is worth before any cap or clawback. */
  basePoints: number
  /** Points actually awarded after the small-task cap. */
  awarded: number
  /** Points taken back because the work came back for rework. */
  clawback: number
  verified: boolean
  onTime: boolean
  rework: boolean
  agentAssisted: boolean
  cycleHours: number
  occurredAt: string
}

export interface SubScores {
  execution: number
  velocity: number
  reliability: number
  agentLeverage: number
  impact: number
  consistency: number
}

export type BadgeId =
  | "closer"
  | "high-leverage"
  | "zero-rework"
  | "agent-multiplier"
  | "bottleneck"
  | "underutilized"

export const BADGE_LABEL: Record<BadgeId, string> = {
  closer: "Closer",
  "high-leverage": "High leverage",
  "zero-rework": "Zero rework",
  "agent-multiplier": "Agent multiplier",
  bottleneck: "Bottleneck",
  underutilized: "Underutilized",
}

export const BADGE_NOTE: Record<BadgeId, string> = {
  closer: "Closed at least six large pieces on time.",
  "high-leverage": "Agent leverage at 80 or better.",
  "zero-rework": "Eight or more verified pieces and nothing came back.",
  "agent-multiplier": "More than half of verified output was shipped with an agent.",
  bottleneck: "Carrying a full load and still converting below the line.",
  underutilized: "Strong output on a light load, so the seat is underused.",
}

export interface PointsLedger {
  gross: number
  clawback: number
  net: number
  /** Points removed by the small-task cap, so farming is visible rather than silent. */
  capped: number
  solo: { points: number; events: number }
  agent: { points: number; events: number }
}

/** One immutable reading of a subject at one period. */
export interface Snapshot {
  subjectId: string
  period: string
  grain: "week" | "month"
  ovr: number
  subScores: SubScores
}

export interface Rating {
  subjectId: string
  ovr: number
  tier: RatingTier
  subScores: SubScores
  badges: BadgeId[]
  provisional: boolean
  verifiedEvents: number
  attempted: number
  points: PointsLedger
  load: number
  efficiency: number
  form: FormState
  reworkRate: number
  onTimeRate: number
  agentShare: number
}

/** A rating subject: an identity from the people register plus its economics. */
export interface Subject {
  /** The book person id, or the roster id for a seat that has no economics row. */
  id: string
  name: string
  kind: "person" | "agent"
  /** The roster actor id when the register links to one. */
  actorId: string | null
  role: string
  jobTitle: string
  companyIds: string[]
  homeCompanyId: string
  profile: RoleProfileId
  department: Department
  reportsToId: string | null
  annualCost: number | null
  /** Annual cost of the agents that report to this seat. */
  agentSpend: number
  runtime: string
  monthlyRuns: number
}

export function tierFor(ovr: number): RatingTier {
  if (ovr >= 95) return "franchise"
  if (ovr >= 85) return "all-star"
  if (ovr >= 75) return "solid-starter"
  if (ovr >= 65) return "developing"
  return "watch"
}

export const TIER_LABEL: Record<RatingTier, string> = {
  franchise: "Preeminent",
  "all-star": "Outstanding",
  "solid-starter": "Established",
  developing: "Developing",
  watch: "Watch",
}

/** The band each tier covers, so a reader can check the label against the number. */
export const TIER_BAND: Record<RatingTier, string> = {
  franchise: "95–99",
  "all-star": "85–94",
  "solid-starter": "75–84",
  developing: "65–74",
  watch: "below 65",
}
