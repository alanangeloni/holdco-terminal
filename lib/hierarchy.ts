import { derivePnl, statementAt } from "./metrics"
import type {
  Book,
  ConsolidationMethod,
  CorporateStructure,
  HierarchyEntity,
  HierarchyEntityType,
  HierarchyFinancials,
  OwnershipEdge,
} from "./types"

/**
 * The multi-tier ownership record, and the roll-up over it.
 *
 * This module is pure: it is handed a structure and the book, and it returns
 * numbers. Nothing here writes to a company, a statement, or a ledger. The
 * structure sits on top of the book: it decides who owns whom and what share of
 * each company reaches the apex, and every figure it reports is read from the
 * company's own statement through `statementAt`, the same function the company
 * page uses.
 *
 * Three readings, and the difference between them is the whole point:
 *
 *  1. 100% consolidated. A node's own figures plus, for every child it controls
 *     (more than half), that child's whole consolidated result. A subsidiary is
 *     consolidated line by line at 100%, never at the ownership percentage,
 *     because the group controls all of it and answers for all of it. A 20-50%
 *     holding is carried by the equity method: only the group's share of that
 *     company's net income enters, and none of its revenue, cash or debt. Below
 *     20% the holding sits at cost and contributes nothing.
 *
 *  2. Minority interest (NCI). The slice of a consolidated subsidiary that the
 *     group does not own. It is stripped out of consolidated net income to reach
 *     the figure attributable to the owner. It is computed per level, so a
 *     minority at a sub-holdco and a minority at a subsidiary below it both reach
 *     the apex correctly.
 *
 *  3. Owner's economic share (pro-rata). Each entity's own figures weighted by
 *     its effective ownership from the node. This is the answer to "what actually
 *     belongs to me", and it is computed by walking each entity exactly once, so
 *     it cannot double count.
 *
 * The invariant that ties (1) and (3) together, and that the tests pin: for net
 * income, consolidated minus NCI equals the owner's pro-rata share, at every node
 * and at every depth. If a future edit breaks the consolidation, that identity
 * breaks with it.
 */

/* ------------------------------------------------------------------ */
/* Vocabulary                                                          */
/* ------------------------------------------------------------------ */

export const ENTITY_TYPES: HierarchyEntityType[] = ["APEX_HOLDCO", "SUB_HOLDCO", "OPERATING_CO", "SPV"]

export const CONSOLIDATION_METHODS: ConsolidationMethod[] = ["FULL", "EQUITY_METHOD", "COST"]

export const ENTITY_TYPE_LABEL: Record<HierarchyEntityType, string> = {
  APEX_HOLDCO: "Apex HoldCo",
  SUB_HOLDCO: "Sub-HoldCo",
  OPERATING_CO: "Operating Co",
  SPV: "SPV",
}

export const ENTITY_TYPE_SHORT: Record<HierarchyEntityType, string> = {
  APEX_HOLDCO: "APEX",
  SUB_HOLDCO: "SUB",
  OPERATING_CO: "OPCO",
  SPV: "SPV",
}

export const METHOD_LABEL: Record<ConsolidationMethod, string> = {
  FULL: "Full",
  EQUITY_METHOD: "Equity",
  COST: "Cost",
}

/**
 * The method an edge must use, given its ownership percentage.
 *
 * Majority control consolidates line by line; a significant-influence stake is
 * carried by the equity method; anything smaller is a cost-method investment.
 * Exactly 50% is not control, so it is equity; exactly 20% is significant
 * influence, so it is equity too.
 */
export function methodForPct(ownershipPct: number): ConsolidationMethod {
  if (ownershipPct > 50) return "FULL"
  if (ownershipPct >= 20) return "EQUITY_METHOD"
  return "COST"
}

/** The band a method sits in, as a sentence a reader can act on. */
export const METHOD_BAND: Record<ConsolidationMethod, string> = {
  FULL: "More than 50% - consolidated line by line",
  EQUITY_METHOD: "20-50% - share of net income only",
  COST: "Below 20% - carried at cost",
}

const ZERO: HierarchyFinancials = { revenue: 0, netIncome: 0, cash: 0, debt: 0, receivables: 0 }

export function emptyFinancials(): HierarchyFinancials {
  return { ...ZERO }
}


/* ------------------------------------------------------------------ */
/* The default structure                                               */
/* ------------------------------------------------------------------ */

/**
 * The structure the book ships with.
 *
 * One apex, two sub-holdcos, six operating companies and one SPV, on the six
 * companies the terminal already carries. The percentages are chosen so every
 * branch of the roll-up is exercised:
 *
 *   Northgate Holdings (apex, 100%)
 *   - Northgate Industrial & Commerce Holdings (100%)
 *       Helio Freight            80%  full, 20% minority
 *       Lumen Field Co           70%  full, 30% minority
 *       Vesper & Rye            100%  full
 *   - Northgate Digital & Services Holdings (85% - 15% minority at the sub)
 *       Northglass Systems      100%
 *       Kite & Co               100%
 *       Northgate Media Ventures (SPV, 100%)
 *           Atlas Field Notes    35%  equity method, 29.75% effective
 *
 * Atlas is deliberately the equity-method stake: its revenue never enters a
 * consolidated revenue line, which is the clearest possible test that the
 * roll-up is not just adding everything up.
 */
export function seedStructure(): CorporateStructure {
  const entities: HierarchyEntity[] = [
    {
      id: "ent_apex",
      name: "Northgate Holdings",
      code: "NGH",
      entityType: "APEX_HOLDCO",
      jurisdiction: "Delaware C-Corp",
      companyId: null,
      intercompanyNote: "The parent. Holds the two sub-holdcos and signs the group's filings.",
      seeded: true,
    },
    {
      id: "ent_ind",
      name: "Northgate Industrial & Commerce Holdings",
      code: "IND",
      entityType: "SUB_HOLDCO",
      jurisdiction: "Delaware LLC",
      companyId: null,
      intercompanyNote: "Holds freight, field services and retail. Charges a management fee to each operating company.",
      // A pure holding vehicle: its only asset on this record is money it has lent
      // down to its subsidiaries. Nothing here is a company figure.
      financials: { revenue: 0, netIncome: 0, cash: 0, debt: 0, receivables: 250_000 },
      seeded: true,
    },
    {
      id: "ent_dig",
      name: "Northgate Digital & Services Holdings",
      code: "DIG",
      entityType: "SUB_HOLDCO",
      jurisdiction: "Delaware LLC",
      companyId: null,
      intercompanyNote: "Holds software and studio work, and the media ventures vehicle. Apex holds 85%.",
      financials: { revenue: 0, netIncome: 0, cash: 0, debt: 0, receivables: 500_000 },
      seeded: true,
    },
    {
      id: "ent_helio",
      name: "Helio Freight",
      code: "HEL",
      entityType: "OPERATING_CO",
      jurisdiction: "Illinois LLC",
      companyId: "c_helio",
      intercompanyNote: "Pays the Industrial management fee. A 20% minority sits with the Hale Family Trust.",
      seeded: true,
    },
    {
      id: "ent_lumen",
      name: "Lumen Field Co",
      code: "LUM",
      entityType: "OPERATING_CO",
      jurisdiction: "Texas C-Corp",
      companyId: "c_lumen",
      intercompanyNote: "Pays the Industrial management fee. Field Founders hold the 30% minority.",
      seeded: true,
    },
    {
      id: "ent_vesper",
      name: "Vesper & Rye",
      code: "VES",
      entityType: "OPERATING_CO",
      jurisdiction: "Oregon C-Corp",
      companyId: "c_vesper",
      intercompanyNote: "Wholly owned by the Industrial group. Carries the intercompany loan from the sub-holdco.",
      seeded: true,
    },
    {
      id: "ent_northglass",
      name: "Northglass Systems",
      code: "NGL",
      entityType: "OPERATING_CO",
      jurisdiction: "Delaware C-Corp",
      companyId: "c_northglass",
      intercompanyNote: "Wholly owned by the Digital group. The group's largest revenue line.",
      seeded: true,
    },
    {
      id: "ent_kite",
      name: "Kite & Co",
      code: "KIT",
      entityType: "OPERATING_CO",
      jurisdiction: "California LLC",
      companyId: "c_kite",
      intercompanyNote: "Wholly owned by the Digital group. Studio work, with the group as an anchor client.",
      seeded: true,
    },
    {
      id: "ent_nmv",
      name: "Northgate Media Ventures",
      code: "NMV",
      entityType: "SPV",
      jurisdiction: "Delaware LLC",
      companyId: null,
      intercompanyNote: "A single-purpose vehicle holding the group's minority stake in Atlas Field Notes.",
      seeded: true,
    },
    {
      id: "ent_atlas",
      name: "Atlas Field Notes",
      code: "ATL",
      entityType: "OPERATING_CO",
      jurisdiction: "New York C-Corp",
      companyId: "c_atlas",
      intercompanyNote: "A 35% stake held through the SPV. Carried by the equity method, so its revenue stays out of the group's revenue.",
      seeded: true,
    },
  ]

  const edges: OwnershipEdge[] = [
    makeEdge("edg_apex_ind", "ent_apex", "ent_ind", 100, 100, 0, 0, 0),
    makeEdge("edg_apex_dig", "ent_apex", "ent_dig", 85, 100, 0, 180_000, 0),
    makeEdge("edg_ind_helio", "ent_ind", "ent_helio", 80, 80, 96_000, 0, 0),
    makeEdge("edg_ind_lumen", "ent_ind", "ent_lumen", 70, 70, 72_000, 0, 0),
    makeEdge("edg_ind_vesper", "ent_ind", "ent_vesper", 100, 100, 36_000, 0, 250_000),
    makeEdge("edg_dig_ngl", "ent_dig", "ent_northglass", 100, 100, 120_000, 0, 0),
    makeEdge("edg_dig_kite", "ent_dig", "ent_kite", 100, 100, 48_000, 0, 0),
    makeEdge("edg_dig_nmv", "ent_dig", "ent_nmv", 100, 100, 0, 0, 500_000),
    makeEdge("edg_nmv_atlas", "ent_nmv", "ent_atlas", 35, 35, 0, 0, 0),
  ]

  return { entities, edges }
}

function makeEdge(
  id: string,
  parentId: string,
  childId: string,
  ownershipPct: number,
  votingPct: number,
  managementFeeAnnual: number,
  dividendUpstreamAnnual: number,
  intercompanyLoanBalance: number,
): OwnershipEdge {
  return {
    id,
    parentId,
    childId,
    ownershipPct,
    votingPct,
    consolidationMethod: methodForPct(ownershipPct),
    managementFeeAnnual,
    dividendUpstreamAnnual,
    intercompanyLoanBalance,
  }
}

/* ------------------------------------------------------------------ */
/* Reading the graph                                                   */
/* ------------------------------------------------------------------ */

export class HierarchyError extends Error {
  code: string
  constructor(message: string, code = "invalid_structure") {
    super(message)
    this.code = code
  }
}

function live(structure: CorporateStructure) {
  return {
    entities: structure.entities.filter((entity) => !entity.archived),
    edges: structure.edges.filter((edgeRow) => {
      const parent = structure.entities.find((entity) => entity.id === edgeRow.parentId)
      const child = structure.entities.find((entity) => entity.id === edgeRow.childId)
      return Boolean(parent && child && !parent.archived && !child.archived)
    }),
  }
}

export function entityById(structure: CorporateStructure, id: string | null | undefined) {
  if (!id) return undefined
  return structure.entities.find((entity) => entity.id === id)
}

/** The edges leaving a node, in insertion order, so a tree reads the same every render. */
export function childrenOf(structure: CorporateStructure, id: string) {
  return live(structure).edges.filter((edgeRow) => edgeRow.parentId === id)
}

export function childEntities(structure: CorporateStructure, id: string) {
  return childrenOf(structure, id)
    .map((edgeRow) => ({ edge: edgeRow, entity: entityById(structure, edgeRow.childId) }))
    .filter((row): row is { edge: OwnershipEdge; entity: HierarchyEntity } => Boolean(row.entity))
}

/** The single edge that owns a node, or `undefined` for a root. */
export function parentEdgeOf(structure: CorporateStructure, id: string) {
  return live(structure).edges.find((edgeRow) => edgeRow.childId === id)
}

/** The apex: the one entity nobody owns. Ties are broken by insertion order. */
export function apexId(structure: CorporateStructure): string | null {
  const rows = live(structure)
  const owned = new Set(rows.edges.map((edgeRow) => edgeRow.childId))
  return rows.entities.find((entity) => !owned.has(entity.id))?.id ?? null
}

/** Every node below this one, including itself, in depth-first order. */
export function subtreeIds(structure: CorporateStructure, id: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const walk = (nodeId: string) => {
    if (seen.has(nodeId)) return
    seen.add(nodeId)
    out.push(nodeId)
    for (const edgeRow of childrenOf(structure, nodeId)) walk(edgeRow.childId)
  }
  walk(id)
  return out
}

/** The chain of node ids from the apex down to this node. Empty when it is not under the apex. */
export function pathFromApex(structure: CorporateStructure, id: string): string[] {
  const root = apexId(structure)
  if (!root) return []
  const chain: string[] = []
  const seen = new Set<string>()
  let cursor: string | undefined = id
  while (cursor) {
    if (seen.has(cursor)) return []
    seen.add(cursor)
    chain.unshift(cursor)
    const parent = parentEdgeOf(structure, cursor)
    cursor = parent?.parentId
  }
  return chain[0] === root ? chain : []
}

/** How many ownership steps separate a node from the apex. The apex is tier 0. */
export function tierOf(structure: CorporateStructure, id: string) {
  const path = pathFromApex(structure, id)
  return path.length ? path.length - 1 : 0
}

/**
 * Effective ownership from one node down to another: the product of the direct
 * percentages along the path. A node is 100% of itself.
 */
export function effectiveFrom(structure: CorporateStructure, fromId: string, toId: string): number {
  if (fromId === toId) return 100
  const chain = pathBetween(structure, fromId, toId)
  if (!chain) return 0
  let weight = 1
  for (let index = 0; index < chain.length - 1; index += 1) {
    const edgeRow = parentEdgeOf(structure, chain[index + 1])
    if (!edgeRow) return 0
    weight *= edgeRow.ownershipPct / 100
  }
  return weight * 100
}

/** Effective ownership from the apex, which is what a reader means by "effective %". */
export function effectivePct(structure: CorporateStructure, id: string) {
  const root = apexId(structure)
  if (!root) return 0
  return effectiveFrom(structure, root, id)
}

/** The node ids on the path from `fromId` to `toId`, or `null` when `toId` is not below `fromId`. */
function pathBetween(structure: CorporateStructure, fromId: string, toId: string): string[] | null {
  const seen = new Set<string>()
  const chain: string[] = []
  let cursor: string | undefined = toId
  while (cursor) {
    if (seen.has(cursor)) return null
    seen.add(cursor)
    chain.unshift(cursor)
    if (cursor === fromId) return chain
    cursor = parentEdgeOf(structure, cursor)?.parentId
  }
  return null
}

/* ------------------------------------------------------------------ */
/* Own figures                                                         */
/* ------------------------------------------------------------------ */

/**
 * An entity's own 100% figures at the close.
 *
 * A linked operating company is read from its own statement through the same
 * `statementAt` and `derivePnl` every other desk uses, so the hierarchy can never
 * disagree with the company page. A holding vehicle with no company on the book
 * carries the figures declared on the record.
 */
export function ownFinancials(entity: HierarchyEntity | undefined, book: Book, asOf: string): HierarchyFinancials {
  if (!entity) return emptyFinancials()
  if (entity.companyId) {
    const statement = statementAt(book.statements, entity.companyId, asOf)
    if (statement) {
      return {
        revenue: statement.revenue,
        netIncome: derivePnl(statement).netIncome,
        cash: statement.cash,
        debt: statement.shortDebt + statement.longDebt,
        receivables: statement.ar,
      }
    }
  }
  return { ...(entity.financials ?? ZERO) }
}

/* ------------------------------------------------------------------ */
/* The roll-up                                                         */
/* ------------------------------------------------------------------ */

export interface IntercompanyFlows {
  managementFeeAnnual: number
  dividendUpstreamAnnual: number
  intercompanyLoanBalance: number
}

export interface Eliminations {
  /** Declared management fees on edges wholly inside the subtree. */
  managementFeeAnnual: number
  dividendUpstreamAnnual: number
  /** Intercompany loan balances carried on both ends inside the subtree. */
  intercompanyLoanBalance: number
  /** Edges whose two ends are both inside the subtree, so their flows are internal. */
  internalEdges: number
}

export interface NodeRollup {
  id: string
  name: string
  code: string
  entityType: HierarchyEntityType
  jurisdiction: string
  companyId: string | null
  tier: number
  /** Direct ownership from the immediate parent. `null` at the apex. */
  directPct: number | null
  votingPct: number | null
  method: ConsolidationMethod | null
  /**
   * Effective ownership from the apex.
   *
   * Behind a company wall this is not knowable: the path from the apex runs through
   * entities the session may not read. It is reported as `0` and `effectiveKnown`
   * is false, so a desk prints "outside the wall" rather than a 100% that would be
   * a lie about a holding it cannot see.
   */
  effectivePct: number
  effectiveKnown: boolean
  /** The 100% consolidated reading: this entity plus every controlled entity below it. */
  consolidated: HierarchyFinancials
  /** The part of consolidated net income that belongs to minorities. */
  nci: number
  /** Consolidated net income less minority interest. */
  attributable: number
  /** Each entity's own figures weighted by effective ownership from this node. */
  owner: { revenue: number; netIncome: number; cash: number }
  /** This node's own figures, before any consolidation. */
  own: HierarchyFinancials
  /** Declared flows on the edges leaving this node. */
  flows: IntercompanyFlows
  /** Declared intra-subtree flows, which a full consolidation would eliminate. */
  eliminated: Eliminations
  /** Nodes below this one, not counting itself. */
  descendants: number
  /** Operating companies inside this subtree, at any depth. */
  operatingCompanies: number
}

export interface StructureTotals {
  entities: number
  subHoldcos: number
  operatingCompanies: number
  spvs: number
  consolidated: HierarchyFinancials
  nci: number
  owner: { revenue: number; netIncome: number; cash: number }
}

export interface StructureRollup {
  apexId: string | null
  asOf: string
  nodes: NodeRollup[]
  byId: Map<string, NodeRollup>
  /** The apex node, or `null` for an empty structure. */
  apex: NodeRollup | null
  totals: StructureTotals
}

const round = (value: number) => Math.round(Number.isFinite(value) ? value : 0)

/**
 * The roll-up for every node.
 *
 * `consolidated` is built bottom-up and memoised, so the whole structure costs one
 * pass. The owner's share is a flat pass over each entity in the subtree, counting
 * each one once at its effective ownership. Neither can double count, because each
 * entity's own figures enter a node's consolidated total exactly once.
 */
export function rollUp(
  structure: CorporateStructure,
  book: Book,
  asOf = book.asOf,
  options: { effectiveKnown?: boolean } = {},
): StructureRollup {
  const effectiveKnown = options.effectiveKnown !== false
  const rows = live(structure)
  const root = apexId(structure)
  const core = new Map<string, { consolidated: HierarchyFinancials; nci: number }>()
  const visiting = new Set<string>()

  function compute(id: string): { consolidated: HierarchyFinancials; nci: number } {
    const cached = core.get(id)
    if (cached) return cached
    // A cycle would otherwise recurse forever. The validators refuse one, but a
    // structure that reached the store by another route must not hang the desk.
    if (visiting.has(id)) return { consolidated: emptyFinancials(), nci: 0 }
    visiting.add(id)
    const entity = rows.entities.find((row) => row.id === id)
    const total = ownFinancials(entity, book, asOf)
    let nci = 0
    for (const edgeRow of rows.edges.filter((row) => row.parentId === id)) {
      const child = compute(edgeRow.childId)
      const share = edgeRow.ownershipPct / 100
      if (edgeRow.consolidationMethod === "FULL") {
        total.revenue += child.consolidated.revenue
        total.netIncome += child.consolidated.netIncome
        total.cash += child.consolidated.cash
        total.debt += child.consolidated.debt
        total.receivables += child.consolidated.receivables
        // The minority's slice of the child's attributable result, plus its slice of
        // any minority already inside that child. Nested minorities therefore reach
        // the apex in one figure.
        nci += (1 - share) * child.consolidated.netIncome + share * child.nci
      } else if (edgeRow.consolidationMethod === "EQUITY_METHOD") {
        // The equity method carries a share of the investee's earnings and nothing
        // else: no revenue, no cash, no debt, and no minority interest, because the
        // investee is not consolidated in the first place.
        total.netIncome += share * child.consolidated.netIncome
      }
    }
    visiting.delete(id)
    const result = {
      consolidated: {
        revenue: round(total.revenue),
        netIncome: round(total.netIncome),
        cash: round(total.cash),
        debt: round(total.debt),
        receivables: round(total.receivables),
      },
      nci: round(nci),
    }
    core.set(id, result)
    return result
  }

  const nodes: NodeRollup[] = []
  for (const entity of rows.entities) {
    const own = ownFinancials(entity, book, asOf)
    const parentEdge = parentEdgeOf(structure, entity.id)
    const ids = subtreeIds(structure, entity.id)
    const inside = new Set(ids)
    // The owner's economic share: each entity in the subtree, counted once, at its
    // effective ownership from this node. No consolidation, so no double counting.
    let ownerRevenue = 0
    let ownerNetIncome = 0
    let ownerCash = 0
    for (const id of ids) {
      const share = effectiveFrom(structure, entity.id, id) / 100
      const figures = ownFinancials(rows.entities.find((row) => row.id === id), book, asOf)
      ownerRevenue += figures.revenue * share
      ownerNetIncome += figures.netIncome * share
      ownerCash += figures.cash * share
    }
    // Only flows whose two ends are both inside this subtree are internal to it. A
    // fee charged to a company outside the subtree is real third-party revenue and
    // must survive the elimination.
    const internalEdges = rows.edges.filter((row) => inside.has(row.parentId) && inside.has(row.childId))
    const flows = childrenOf(structure, entity.id).reduce<IntercompanyFlows>(
      (acc, row) => ({
        managementFeeAnnual: acc.managementFeeAnnual + row.managementFeeAnnual,
        dividendUpstreamAnnual: acc.dividendUpstreamAnnual + row.dividendUpstreamAnnual,
        intercompanyLoanBalance: acc.intercompanyLoanBalance + row.intercompanyLoanBalance,
      }),
      { managementFeeAnnual: 0, dividendUpstreamAnnual: 0, intercompanyLoanBalance: 0 },
    )
    const eliminated: Eliminations = {
      managementFeeAnnual: internalEdges.reduce((sum, row) => sum + row.managementFeeAnnual, 0),
      dividendUpstreamAnnual: internalEdges.reduce((sum, row) => sum + row.dividendUpstreamAnnual, 0),
      intercompanyLoanBalance: internalEdges.reduce((sum, row) => sum + row.intercompanyLoanBalance, 0),
      internalEdges: internalEdges.length,
    }
    const result = compute(entity.id)
    nodes.push({
      id: entity.id,
      name: entity.name,
      code: entity.code,
      entityType: entity.entityType,
      jurisdiction: entity.jurisdiction,
      companyId: entity.companyId,
      tier: tierOf(structure, entity.id),
      directPct: parentEdge ? parentEdge.ownershipPct : null,
      votingPct: parentEdge ? parentEdge.votingPct : null,
      method: parentEdge ? parentEdge.consolidationMethod : null,
      effectivePct: effectiveKnown ? effectivePct(structure, entity.id) : 0,
      effectiveKnown,
      consolidated: result.consolidated,
      nci: result.nci,
      attributable: round(result.consolidated.netIncome - result.nci),
      owner: { revenue: round(ownerRevenue), netIncome: round(ownerNetIncome), cash: round(ownerCash) },
      own,
      flows,
      eliminated,
      descendants: ids.length - 1,
      operatingCompanies: ids.filter((id) => rows.entities.find((row) => row.id === id)?.entityType === "OPERATING_CO").length,
    })
  }

  const byId = new Map(nodes.map((node) => [node.id, node]))
  const apex = root ? byId.get(root) ?? null : null
  return {
    apexId: root,
    asOf,
    nodes,
    byId,
    apex,
    totals: {
      entities: nodes.length,
      subHoldcos: nodes.filter((node) => node.entityType === "SUB_HOLDCO").length,
      operatingCompanies: nodes.filter((node) => node.entityType === "OPERATING_CO").length,
      spvs: nodes.filter((node) => node.entityType === "SPV").length,
      consolidated: apex?.consolidated ?? emptyFinancials(),
      nci: apex?.nci ?? 0,
      owner: apex?.owner ?? { revenue: 0, netIncome: 0, cash: 0 },
    },
  }
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export type StructureIssueKind =
  | "cycle"
  | "self_parent"
  | "duplicate_parent"
  | "missing_entity"
  | "orphan"
  | "bad_pct"
  | "duplicate_code"

export interface StructureIssue {
  kind: StructureIssueKind
  message: string
  entityId?: string
}

/**
 * Everything wrong with a structure, as sentences.
 *
 * Four rules, and each one exists because breaking it makes the roll-up
 * meaningless rather than merely untidy:
 *
 *  - no cycles, so a walk terminates;
 *  - one owner per entity, so effective ownership is a single number;
 *  - every entity reachable from the apex, so no subtree is silently stranded;
 *  - ownership inside 0-100, so a share is a share.
 */
export function validateStructure(structure: CorporateStructure): StructureIssue[] {
  const issues: StructureIssue[] = []
  const byId = new Map(structure.entities.map((entity) => [entity.id, entity]))
  const liveEntities = structure.entities.filter((entity) => !entity.archived)
  const liveEdges = structure.edges.filter((row) => !byId.get(row.parentId)?.archived && !byId.get(row.childId)?.archived)

  for (const edgeRow of liveEdges) {
    if (!byId.has(edgeRow.parentId)) {
      issues.push({ kind: "missing_entity", message: "An edge points at a parent that is not on the record.", entityId: edgeRow.parentId })
    }
    if (!byId.has(edgeRow.childId)) {
      issues.push({ kind: "missing_entity", message: "An edge points at an entity that is not on the record.", entityId: edgeRow.childId })
    }
    if (edgeRow.parentId === edgeRow.childId) {
      issues.push({ kind: "self_parent", message: `${byId.get(edgeRow.childId)?.name ?? "An entity"} cannot own itself.`, entityId: edgeRow.childId })
    }
    for (const pct of [edgeRow.ownershipPct, edgeRow.votingPct]) {
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        issues.push({ kind: "bad_pct", message: "Ownership and voting must sit between 0% and 100%.", entityId: edgeRow.childId })
        break
      }
    }
  }

  const parents = new Map<string, string[]>()
  for (const edgeRow of liveEdges) {
    parents.set(edgeRow.childId, [...(parents.get(edgeRow.childId) ?? []), edgeRow.parentId])
  }
  for (const [childId, owners] of parents) {
    if (owners.length > 1) {
      issues.push({
        kind: "duplicate_parent",
        message: `${byId.get(childId)?.name ?? "An entity"} is owned by more than one entity. A tree needs a single owner.`,
        entityId: childId,
      })
    }
  }

  const codes = new Map<string, number>()
  for (const entity of liveEntities) codes.set(entity.code.toUpperCase(), (codes.get(entity.code.toUpperCase()) ?? 0) + 1)
  for (const [code, count] of codes) {
    if (count > 1) issues.push({ kind: "duplicate_code", message: `The ticker ${code} is used by more than one entity.` })
  }

  // Reachability from the apex, and cycle detection in the same walk.
  const roots = liveEntities.filter((entity) => !parents.has(entity.id))
  if (roots.length === 0 && liveEntities.length > 0) {
    issues.push({ kind: "cycle", message: "Every entity is owned by another, so the structure has no apex." })
  }
  for (const root of roots.slice(1)) {
    issues.push({ kind: "orphan", message: `${root.name} is not under the apex, so its figures reach no one.`, entityId: root.id })
  }
  const seen = new Set<string>()
  const walk = (id: string, stack: Set<string>) => {
    if (stack.has(id)) {
      issues.push({ kind: "cycle", message: `${byId.get(id)?.name ?? "An entity"} sits in an ownership cycle.`, entityId: id })
      return
    }
    if (seen.has(id)) return
    seen.add(id)
    const next = new Set(stack)
    next.add(id)
    for (const edgeRow of liveEdges.filter((row) => row.parentId === id)) walk(edgeRow.childId, next)
  }
  for (const root of roots) walk(root.id, new Set())
  for (const entity of liveEntities) {
    if (!seen.has(entity.id)) {
      issues.push({ kind: "orphan", message: `${entity.name} is not reachable from the apex.`, entityId: entity.id })
    }
  }
  return issues
}

/** True when making `parentId` own `childId` would close a loop. */
export function wouldCycle(structure: CorporateStructure, parentId: string, childId: string) {
  if (parentId === childId) return true
  // Re-parenting `childId` under `parentId` is a cycle exactly when `parentId` is
  // already somewhere below `childId`.
  return subtreeIds(structure, childId).includes(parentId)
}

/* ------------------------------------------------------------------ */
/* Edits, as pure functions                                            */
/* ------------------------------------------------------------------ */

export interface EntityDraft {
  name: string
  code: string
  entityType: HierarchyEntityType
  jurisdiction: string
  companyId?: string | null
  intercompanyNote?: string
  parentId: string
  ownershipPct: number
  votingPct: number
}

export interface OwnershipDraft {
  ownershipPct: number
  votingPct: number
  jurisdiction?: string
  name?: string
  intercompanyNote?: string
  /** A new parent, when the entity is being moved. */
  parentId?: string
}

function assertPct(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new HierarchyError(`${label} must be between 0% and 100%.`, "bad_pct")
  }
}

function uniqueCode(structure: CorporateStructure, code: string, exceptId?: string) {
  const wanted = code.trim().toUpperCase()
  if (!wanted) throw new HierarchyError("An entity needs a short ticker.", "bad_code")
  if (!/^[A-Z0-9]{2,6}$/.test(wanted)) throw new HierarchyError("A ticker is 2 to 6 letters or digits.", "bad_code")
  const clash = structure.entities.some((entity) => !entity.archived && entity.id !== exceptId && entity.code.toUpperCase() === wanted)
  if (clash) throw new HierarchyError(`The ticker ${wanted} is already in use.`, "duplicate_code")
  return wanted
}

/** A stable, readable id for a new entity, derived from its ticker. */
export function newEntityId(code: string) {
  return `ent_${code.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6)}_${Math.random().toString(36).slice(2, 7)}`
}

/** Add an entity under a parent. Returns a new structure; the input is untouched. */
export function addEntity(structure: CorporateStructure, draft: EntityDraft): CorporateStructure {
  const parent = entityById(structure, draft.parentId)
  if (!parent || parent.archived) throw new HierarchyError("Choose a parent that is on the record.", "missing_parent")
  if (!draft.name.trim()) throw new HierarchyError("An entity needs a name.", "bad_name")
  assertPct(draft.ownershipPct, "Ownership")
  assertPct(draft.votingPct, "Voting")
  // One apex. A second top company would be a second tree, which the roll-up does
  // not pretend to model.
  if (!ENTITY_TYPES.includes(draft.entityType)) throw new HierarchyError("Choose a known entity type.", "bad_type")
  if (draft.entityType === "APEX_HOLDCO") throw new HierarchyError("There is already an apex holding company.", "duplicate_apex")
  const code = uniqueCode(structure, draft.code)
  const id = newEntityId(code)
  const entity: HierarchyEntity = {
    id,
    name: draft.name.trim(),
    code,
    entityType: draft.entityType,
    jurisdiction: draft.jurisdiction.trim() || "Delaware LLC",
    companyId: draft.companyId ?? null,
    intercompanyNote: draft.intercompanyNote ?? "",
  }
  const ownership: OwnershipEdge = {
    id: `edg_${parent.id}_${id}`,
    parentId: parent.id,
    childId: id,
    ownershipPct: draft.ownershipPct,
    votingPct: draft.votingPct,
    consolidationMethod: methodForPct(draft.ownershipPct),
    managementFeeAnnual: 0,
    dividendUpstreamAnnual: 0,
    intercompanyLoanBalance: 0,
  }
  return { entities: [...structure.entities, entity], edges: [...structure.edges, ownership] }
}

/**
 * Edit an entity's identity and its ownership edge in one step.
 *
 * The parent may change, and that is where a cycle can appear: moving a sub-holdco
 * under one of its own subsidiaries would make the tree a loop, so it is refused
 * before anything is written.
 */
export function updateEntity(structure: CorporateStructure, entityId: string, draft: OwnershipDraft): CorporateStructure {
  const entity = entityById(structure, entityId)
  if (!entity || entity.archived) throw new HierarchyError("That entity is not on the record.", "missing_entity")
  assertPct(draft.ownershipPct, "Ownership")
  assertPct(draft.votingPct, "Voting")
  const edgeRow = parentEdgeOf(structure, entityId)
  if (!edgeRow) throw new HierarchyError("The apex has no owner to edit.", "apex_owner")

  const nextParentId = draft.parentId ?? edgeRow.parentId
  const parent = entityById(structure, nextParentId)
  if (!parent || parent.archived) throw new HierarchyError("Choose a parent that is on the record.", "missing_parent")
  if (wouldCycle(structure, nextParentId, entityId)) {
    throw new HierarchyError(`${parent.name} sits below ${entity.name}, so that move would create a cycle.`, "cycle")
  }
  const nextEntities = structure.entities.map((row) =>
    row.id === entityId
      ? {
          ...row,
          name: draft.name?.trim() || row.name,
          jurisdiction: draft.jurisdiction?.trim() || row.jurisdiction,
          intercompanyNote: draft.intercompanyNote ?? row.intercompanyNote,
        }
      : row,
  )
  const nextEdges = structure.edges.map((row) =>
    row.id === edgeRow.id
      ? {
          ...row,
          parentId: nextParentId,
          ownershipPct: draft.ownershipPct,
          votingPct: draft.votingPct,
          consolidationMethod: methodForPct(draft.ownershipPct),
        }
      : row,
  )
  const next = { entities: nextEntities, edges: nextEdges }
  const issues = validateStructure(next).filter((issue) => issue.kind === "cycle" || issue.kind === "orphan")
  if (issues.length) throw new HierarchyError(issues[0].message, issues[0].kind)
  return next
}

/**
 * Archive an entity.
 *
 * A seeded entity is never archived: the structure the book ships with is the
 * record of the group as it stands, and removing a seeded operating company would
 * silently change every roll-up above it. An entity a reader added can be
 * archived, and archiving it takes its whole subtree out of the live tree with
 * it, which is why the whole subtree is refused when any seeded entity sits in it.
 */
export function archiveEntity(structure: CorporateStructure, entityId: string): CorporateStructure {
  const entity = entityById(structure, entityId)
  if (!entity || entity.archived) throw new HierarchyError("That entity is not on the record.", "missing_entity")
  if (entity.entityType === "APEX_HOLDCO") throw new HierarchyError("The apex holding company cannot be archived.", "apex_archive")
  const subtree = subtreeIds(structure, entityId).map((id) => entityById(structure, id))
  if (subtree.some((row) => row?.seeded)) {
    throw new HierarchyError(`${entity.name} holds a seeded entity, so it is part of the record.`, "seeded_archive")
  }
  const removed = new Set(subtreeIds(structure, entityId))
  return {
    entities: structure.entities.map((row) => (removed.has(row.id) ? { ...row, archived: true } : row)),
    edges: structure.edges.filter((row) => !removed.has(row.parentId) && !removed.has(row.childId)),
  }
}

/** Update the declared intercompany flows on one edge. Memo only: no company figure moves. */
export function updateFlows(structure: CorporateStructure, edgeId: string, flows: Partial<IntercompanyFlows>): CorporateStructure {
  const edgeRow = structure.edges.find((row) => row.id === edgeId)
  if (!edgeRow) throw new HierarchyError("That ownership edge is not on the record.", "missing_edge")
  for (const value of Object.values(flows)) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new HierarchyError("An intercompany flow cannot be negative.", "bad_flow")
    }
  }
  return {
    entities: structure.entities,
    edges: structure.edges.map((row) => (row.id === edgeId ? { ...row, ...flows } : row)),
  }
}

/* ------------------------------------------------------------------ */
/* The wall, over the structure                                        */
/* ------------------------------------------------------------------ */

export interface NarrowStructure {
  /** `holdco` sees the whole tree; `company` sees one node and nothing about the rest. */
  scope: "holdco" | "company"
  entities: HierarchyEntity[]
  edges: OwnershipEdge[]
  apexId: string | null
  /** True when a wider structure exists but is outside this session's wall. */
  narrowed: boolean
}

/**
 * The structure a principal may read.
 *
 * An owner or an admin gets the whole tree. A company member gets exactly one node
 * (their own operating company) and no edges at all, so there is no parent name, no
 * sibling, no other sub-holdco, and no other company's figures in the payload. That
 * is the same shape the company wall takes everywhere else in the app: rows are
 * removed before a number is computed, not hidden after.
 *
 * The narrowing runs on the server and both the route and the page call it. Hiding
 * a branch in the browser would not be a wall.
 */
export function narrowStructure(
  structure: CorporateStructure,
  scope: { holdcoWide: boolean; companyIds: string[] },
): NarrowStructure {
  const root = apexId(structure)
  if (scope.holdcoWide) {
    const rows = live(structure)
    return { scope: "holdco", entities: rows.entities, edges: rows.edges, apexId: root, narrowed: false }
  }
  const allowed = new Set(scope.companyIds)
  const mine = live(structure).entities.filter((entity) => entity.companyId && allowed.has(entity.companyId))
  return {
    scope: "company",
    entities: mine,
    // No edges: an edge would name a parent, and the parent is outside the wall.
    edges: [],
    apexId: mine.length === 1 ? mine[0].id : null,
    narrowed: true,
  }
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

export interface LayoutNode {
  id: string
  tier: number
  /** Column within the tier, left to right. May be fractional, for a centred parent. */
  column: number
  /** Every column the drawing has, so a card can be scaled to its own slot. */
  columns: number
}

export interface TreeLayout {
  tiers: number
  nodes: Map<string, LayoutNode>
  /** Nodes in drawing order: top tier first, left to right. */
  order: string[]
}

/**
 * A top-down layout: one row per tier, one column per leaf slot.
 *
 * A parent is centred over its children, which is what makes a tree read as a tree
 * rather than as a list of rows. Leaves take the next column in order and an
 * internal node takes the mean of its children, so two sub-holdcos with three
 * subsidiaries each come out as two clean fans.
 */
export function treeLayout(structure: CorporateStructure, rootId: string | null): TreeLayout {
  const nodes = new Map<string, LayoutNode>()
  const order: string[] = []
  if (!rootId) return { tiers: 0, nodes, order }
  let leafCursor = 0
  let deepest = 0

  const walk = (id: string, tier: number): number => {
    deepest = Math.max(deepest, tier)
    const children = childrenOf(structure, id).map((row) => row.childId)
    let column: number
    if (!children.length) {
      column = leafCursor
      leafCursor += 1
    } else {
      const childColumns = children.map((childId) => walk(childId, tier + 1))
      column = (childColumns[0] + childColumns[childColumns.length - 1]) / 2
    }
    nodes.set(id, { id, tier, column, columns: 0 })
    order.push(id)
    return column
  }

  walk(rootId, 0)
  const total = Math.max(1, leafCursor)
  for (const node of nodes.values()) node.columns = total
  order.sort((a, b) => {
    const left = nodes.get(a)!
    const right = nodes.get(b)!
    return left.tier - right.tier || left.column - right.column
  })
  return { tiers: deepest + 1, nodes, order }
}
