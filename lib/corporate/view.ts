import type { NodeRollup, StructureTotals } from "@/lib/hierarchy"
import type { HierarchyEntity, HierarchyEntityType, OwnershipEdge } from "@/lib/types"

/**
 * The shape the screen renders, and the small derivations it needs.
 *
 * Everything here is plain data so it can cross the server/client boundary
 * unchanged. The roll-up's `byId` map is rebuilt on the client from `nodes`,
 * because a `Map` does not survive serialisation and a silently empty one would
 * make every lookup return `undefined`.
 */

export type Basis = "consolidated" | "owner"

export const BASIS_LABEL: Record<Basis, string> = {
  consolidated: "100% Consolidated",
  owner: "Owner's Share (Pro-Rata)",
}

export const BASIS_SHORT: Record<Basis, string> = {
  consolidated: "100%",
  owner: "Owner",
}

export const BASIS_NOTE: Record<Basis, string> = {
  consolidated:
    "Each controlled entity at 100%, with minority interest shown separately. An equity-method stake contributes only its share of net income.",
  owner:
    "Each entity's own figures weighted by effective ownership from the node. This is the slice that belongs to the owner, with no double counting.",
}

export interface StructureView {
  scope: "holdco" | "company"
  narrowed: boolean
  canEdit: boolean
  asOf: string
  apexId: string | null
  entities: HierarchyEntity[]
  edges: OwnershipEdge[]
  nodes: NodeRollup[]
  totals: StructureTotals
  companies: { id: string; name: string }[]
  issues: { kind: string; message: string }[]
}

/** A figure for one node under one basis. */
export interface Reading {
  revenue: number
  netIncome: number
  cash: number
  debt: number
  receivables: number
  /** Minority interest, consolidated basis only. Zero under the owner's share. */
  nci: number
}

export function readingFor(node: NodeRollup, basis: Basis): Reading {
  if (basis === "consolidated") {
    return {
      revenue: node.consolidated.revenue,
      netIncome: node.consolidated.netIncome,
      cash: node.consolidated.cash,
      debt: node.consolidated.debt,
      receivables: node.consolidated.receivables,
      nci: node.nci,
    }
  }
  return {
    revenue: node.owner.revenue,
    netIncome: node.owner.netIncome,
    cash: node.owner.cash,
    // The pro-rata view has no group balance sheet to strip, so debt and
    // receivables are the entity's own at its effective share, and there is no
    // minority interest because nothing is being consolidated.
    debt: Math.round(node.own.debt * (node.effectivePct / 100)),
    receivables: Math.round(node.own.receivables * (node.effectivePct / 100)),
    nci: 0,
  }
}

/** The apex reading under a basis, for the KPI strip. */
export function apexReading(nodes: NodeRollup[], totals: StructureTotals, basis: Basis): Reading {
  const apex = nodes.find((node) => node.directPct === null) ?? nodes[0]
  if (!apex) {
    return { revenue: 0, netIncome: 0, cash: 0, debt: 0, receivables: 0, nci: 0 }
  }
  void totals
  return readingFor(apex, basis)
}

/** Health of a node, as the terminal's three-colour dot. */
export type NodeHealth = "up" | "warn" | "down"

/**
 * A status dot, derived from the figures rather than stored.
 *
 * A node that lost money is red. A node that made money but carries more debt than
 * cash, or whose minority interest is a large share of its result, is amber. A
 * clean, profitable node is green. Nothing here is a judgement about the business:
 * it is a reading of the two numbers on the card.
 */
export function healthOf(node: NodeRollup): NodeHealth {
  if (node.consolidated.netIncome < 0) return "down"
  const debtHeavy = node.consolidated.debt > node.consolidated.cash
  const nciHeavy = node.consolidated.netIncome > 0 && node.nci / node.consolidated.netIncome > 0.25
  return debtHeavy || nciHeavy ? "warn" : "up"
}

export const HEALTH_LABEL: Record<NodeHealth, string> = {
  up: "Profitable and funded",
  warn: "Watch: leverage or a large minority",
  down: "Loss-making at the close",
}

export const HEALTH_CLASS: Record<NodeHealth, string> = {
  up: "bg-up",
  warn: "bg-amber",
  down: "bg-down",
}

/** A categorical hue per entity type. Never red, green or blue. */
export const TYPE_COLOR: Record<HierarchyEntityType, string> = {
  APEX_HOLDCO: "var(--cat-1)",
  SUB_HOLDCO: "var(--cat-2)",
  OPERATING_CO: "var(--cat-3)",
  SPV: "var(--cat-4)",
}

/**
 * Which nodes are on the selected node's path from the apex, and which are in its
 * subtree. A click highlights both, so a reader can see what feeds a number and
 * what a number feeds.
 */
export interface Highlight {
  path: Set<string>
  subtree: Set<string>
  /** The selected node itself, for the ring. */
  selected: string | null
}

export function highlightFor(edges: OwnershipEdge[], nodes: NodeRollup[], selected: string | null): Highlight {
  if (!selected) return { path: new Set(), subtree: new Set(), selected: null }
  const parentOf = new Map(edges.map((edge) => [edge.childId, edge.parentId]))
  const path = new Set<string>([selected])
  let cursor: string | undefined = parentOf.get(selected)
  const guard = new Set<string>([selected])
  while (cursor && !guard.has(cursor)) {
    guard.add(cursor)
    path.add(cursor)
    cursor = parentOf.get(cursor)
  }
  const childrenOf = new Map<string, string[]>()
  for (const edge of edges) childrenOf.set(edge.parentId, [...(childrenOf.get(edge.parentId) ?? []), edge.childId])
  const subtree = new Set<string>()
  const walk = (id: string) => {
    if (subtree.has(id)) return
    subtree.add(id)
    for (const child of childrenOf.get(id) ?? []) walk(child)
  }
  walk(selected)
  void nodes
  return { path, subtree, selected }
}

/**
 * The rows of the roll-up table, in the order a reader reads a tree: depth first,
 * each child directly under its parent, indented by tier.
 */
export interface TableRow {
  node: NodeRollup
  depth: number
  /** True when this node is the last child of its parent, for the tree glyph. */
  last: boolean
}

export function tableRows(edges: OwnershipEdge[], nodes: NodeRollup[], apexId: string | null): TableRow[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const children = new Map<string, string[]>()
  for (const edge of edges) children.set(edge.parentId, [...(children.get(edge.parentId) ?? []), edge.childId])
  const rows: TableRow[] = []
  const seen = new Set<string>()
  const walk = (id: string, depth: number, last: boolean) => {
    if (seen.has(id)) return
    const node = byId.get(id)
    if (!node) return
    seen.add(id)
    rows.push({ node, depth, last })
    const kids = (children.get(id) ?? []).filter((childId) => byId.has(childId))
    kids.forEach((childId, index) => walk(childId, depth + 1, index === kids.length - 1))
  }
  if (apexId) walk(apexId, 0, true)
  // A node outside the apex's tree is still a row: an orphan is a data problem a
  // reader should be able to see rather than a row that quietly vanishes.
  for (const node of nodes) if (!seen.has(node.id)) rows.push({ node, depth: 0, last: true })
  return rows
}

/** The direct edge into a node, for the inspector's "owned by" line. */
export function parentOfNode(edges: OwnershipEdge[], nodes: NodeRollup[], id: string) {
  const edge = edges.find((row) => row.childId === id)
  if (!edge) return null
  return { edge, parent: nodes.find((node) => node.id === edge.parentId) ?? null }
}

/** The edges leaving a node, for the inspector's children list. */
export function childrenOfNode(edges: OwnershipEdge[], nodes: NodeRollup[], id: string) {
  return edges
    .filter((row) => row.parentId === id)
    .map((edge) => ({ edge, child: nodes.find((node) => node.id === edge.childId) ?? null }))
    .filter((row): row is { edge: OwnershipEdge; child: NodeRollup } => Boolean(row.child))
}

/** The companies a node may be moved under: every holdco that is not in its own subtree. */
export function parentChoices(entities: HierarchyEntity[], edges: OwnershipEdge[], id: string) {
  const own = new Set<string>([id])
  const children = new Map<string, string[]>()
  for (const edge of edges) children.set(edge.parentId, [...(children.get(edge.parentId) ?? []), edge.childId])
  const walk = (nodeId: string) => {
    for (const child of children.get(nodeId) ?? []) {
      if (own.has(child)) continue
      own.add(child)
      walk(child)
    }
  }
  walk(id)
  return entities.filter(
    (entity) => !own.has(entity.id) && !entity.archived && (entity.entityType === "APEX_HOLDCO" || entity.entityType === "SUB_HOLDCO"),
  )
}

/** The CSV a reader can export from the table, with both bases side by side. */
export function structureCsv(rows: TableRow[]): string {
  const header = [
    "Tier",
    "Entity",
    "Code",
    "Type",
    "Jurisdiction",
    "Direct %",
    "Effective %",
    "Voting %",
    "Method",
    "Consolidated revenue",
    "Consolidated net income",
    "Consolidated cash",
    "Minority interest",
    "Owner revenue",
    "Owner net income",
    "Owner cash",
  ]
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value)
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const lines = rows.map(({ node }) =>
    [
      node.tier,
      node.name,
      node.code,
      node.entityType,
      node.jurisdiction,
      node.directPct ?? "",
      node.effectivePct.toFixed(2),
      node.votingPct ?? "",
      node.method ?? "",
      node.consolidated.revenue,
      node.consolidated.netIncome,
      node.consolidated.cash,
      node.nci,
      node.owner.revenue,
      node.owner.netIncome,
      node.owner.cash,
    ]
      .map(escape)
      .join(","),
  )
  return [header.join(","), ...lines].join("\n")
}
