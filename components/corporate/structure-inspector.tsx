"use client"

import Link from "next/link"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Empty, Panel, Tag } from "@/components/terminal/kit"
import { money, pct } from "@/lib/format"
import { ENTITY_TYPE_LABEL, METHOD_BAND, METHOD_LABEL, type NodeRollup } from "@/lib/hierarchy"
import type { OwnershipEdge } from "@/lib/types"
import { childrenOfNode, healthOf, HEALTH_CLASS, HEALTH_LABEL, parentOfNode, TYPE_COLOR } from "@/lib/corporate/view"

/**
 * The node inspector.
 *
 * One node, in the order a reader asks about it: what it is, what the group owns
 * of it, what it reports, what actually belongs to the owner, and what flows
 * between it and its parent. Then the two things a reader wants to do next: open
 * the company, and change the record.
 *
 * The subtree roll-up prints the 100% consolidated figure, HoldCo's share and
 * the minority interest in that order, because the third is the difference between
 * the first two and a reader should not have to subtract.
 */
export function StructureInspector({
  node,
  nodes,
  edges,
  companyName,
  onSelect,
  narrowed,
  canEdit,
  onEdit,
  onArchive,
}: {
  node: NodeRollup | null
  nodes: NodeRollup[]
  edges: OwnershipEdge[]
  companyName: (companyId: string | null) => string | null
  onSelect: (id: string) => void
  narrowed?: boolean
  canEdit: boolean
  onEdit: () => void
  onArchive?: () => void
}) {
  if (!node) {
    return (
      <Panel title="Node inspector" sub="Select a node on the tree or in the table.">
        <Empty>Nothing is selected.</Empty>
      </Panel>
    )
  }
  const parent = parentOfNode(edges, nodes, node.id)
  const children = childrenOfNode(edges, nodes, node.id)
  const health = healthOf(node)
  const company = companyName(node.companyId)

  return (
    <div className="flex flex-col gap-2">
      <Panel
        title="Node inspector"
        sub={`${ENTITY_TYPE_LABEL[node.entityType]} · ${node.jurisdiction}`}
        bodyClassName="p-0"
        action={<Tag tone={health === "up" ? "up" : health === "warn" ? "warn" : "down"}>{health === "up" ? "Funded" : health === "warn" ? "Watch" : "Loss"}</Tag>}
      >
        <div className="border-b border-border px-2.5 py-2">
          <div className="flex items-center gap-2">
            <span className="size-2 shrink-0" style={{ background: TYPE_COLOR[node.entityType] }} />
            <span className="truncate text-sm font-medium">{node.name}</span>
            <span className="ml-auto font-mono text-[10px] text-amber">{node.code}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
            <span className={cn("size-1.5 rounded-full", HEALTH_CLASS[health])} title={HEALTH_LABEL[health]} />
            <span>Tier {node.tier}</span>
            <span className="text-border">/</span>
            <span>{node.descendants} below</span>
            <span className="text-border">/</span>
            <span>{node.operatingCompanies} operating</span>
          </div>
          {parent ? (
            <button type="button" className="mt-1 font-mono text-[10px] text-muted-foreground hover:text-amber" onClick={() => onSelect(parent.edge.parentId)}>
              Owned by {parent.parent?.name ?? "a parent"} · {formatPct(parent.edge.ownershipPct)} direct
            </button>
          ) : narrowed ? (
            <div className="mt-1 font-mono text-[10px] text-muted-foreground">
              Your operating company. The group above it is outside this session&apos;s wall.
            </div>
          ) : (
            <div className="mt-1 font-mono text-[10px] text-amber">The apex. Nobody owns this entity.</div>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-px bg-border">
          <Cell label="Direct %" value={node.directPct === null ? "—" : formatPct(node.directPct)} hint="Owned by the immediate parent" />
          <Cell
            label="Effective %"
            value={node.effectiveKnown ? formatPct(node.effectivePct) : "outside the wall"}
            hint={node.effectiveKnown ? "Multiplied down from the apex" : "The path from the apex is not readable by this session"}
          />
          <Cell label="Voting %" value={node.votingPct === null ? "—" : formatPct(node.votingPct)} hint="Voting rights on the same edge" />
          <Cell
            label="Method"
            value={node.method ? METHOD_LABEL[node.method] : "—"}
            hint={node.method ? METHOD_BAND[node.method] : undefined}
            tone={node.method === "EQUITY_METHOD" ? "warn" : undefined}
          />
        </dl>

        <div className="border-t border-border px-2.5 py-2">
          <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Subtree financial roll-up</div>
          <div className="mt-1 grid gap-1">
            <Line label="100% consolidated revenue" value={money(node.consolidated.revenue)} />
            <Line label="100% consolidated net income" value={money(node.consolidated.netIncome)} tone={node.consolidated.netIncome < 0 ? "down" : "up"} />
            <Line label="100% consolidated cash" value={money(node.consolidated.cash)} />
            <Line label="Minority interest" value={node.nci === 0 ? "—" : money(node.nci)} tone={node.nci !== 0 ? "warn" : undefined} />
            <Line label="Attributable to the group" value={money(node.attributable)} tone={node.attributable < 0 ? "down" : "up"} />
            <div className="my-1 border-t border-dashed border-border" />
            <Line label="HoldCo's share of revenue" value={money(node.owner.revenue)} />
            <Line label="HoldCo's share of net income" value={money(node.owner.netIncome)} tone={node.owner.netIncome < 0 ? "down" : "up"} />
            <Line label="HoldCo's share of cash" value={money(node.owner.cash)} />
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {node.consolidated.netIncome === 0
              ? "No result at this node to split."
              : `The holdco holds ${pct(node.effectivePct / 100)} of the result, and ${money(node.nci)} of the consolidated net income belongs to minorities.`}
          </p>
        </div>
      </Panel>

      <Panel title="Intercompany flows" sub="Memo only. A full consolidation eliminates these; no company figure moves." bodyClassName="p-0">
        <div className="grid grid-cols-2 gap-px bg-border">
          <Cell label="Management fee" value={money(node.flows.managementFeeAnnual)} hint="Annual fee charged down the edges leaving this node" />
          <Cell label="Dividend up" value={money(node.flows.dividendUpstreamAnnual)} hint="Annual dividend declared up the edges leaving this node" />
          <Cell label="Intercompany loan" value={money(node.flows.intercompanyLoanBalance)} hint="Loan balance carried down the edges leaving this node" />
          <Cell
            label="Eliminated here"
            value={money(node.eliminated.managementFeeAnnual + node.eliminated.dividendUpstreamAnnual + node.eliminated.intercompanyLoanBalance)}
            hint={`${node.eliminated.internalEdges} edges have both ends inside this subtree`}
            tone={node.eliminated.internalEdges ? "warn" : undefined}
          />
        </div>
        <p className="px-2.5 py-1.5 text-[10px] text-muted-foreground">
          {node.eliminated.internalEdges
            ? `${node.eliminated.internalEdges} edges sit wholly inside this subtree, so their flows are internal and eliminate on consolidation.`
            : "No edge has both ends inside this subtree, so nothing here eliminates."}
        </p>
      </Panel>

      {children.length ? (
        <Panel title="Direct holdings" sub="What this entity owns, and on what method." bodyClassName="p-0">
          {children.map(({ edge, child }) => (
            <button
              key={child.id}
              type="button"
              onClick={() => onSelect(child.id)}
              className="flex w-full items-center justify-between gap-2 border-b border-border/70 px-2.5 py-1.5 text-left text-xs last:border-b-0 hover:bg-muted"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="size-1.5 shrink-0" style={{ background: TYPE_COLOR[child.entityType] }} />
                <span className="truncate">{child.name}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
                {formatPct(edge.ownershipPct)}
                <span className={edge.consolidationMethod === "FULL" ? "text-foreground" : edge.consolidationMethod === "EQUITY_METHOD" ? "text-amber" : ""}>
                  {METHOD_LABEL[edge.consolidationMethod]}
                </span>
              </span>
            </button>
          ))}
        </Panel>
      ) : null}

      {company ? (
        <Panel title="In the portfolio" sub="This entity holds a company the terminal already carries." bodyClassName="p-2">
          <div className="grid gap-1.5">
            <span className="truncate text-xs">{company}</span>
            <div className="flex flex-wrap gap-1">
              <Link
                href={`/companies/${node.companyId}`}
                className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase hover:border-amber hover:text-amber"
              >
                Overview
              </Link>
              <Link
                href={`/books/c/${node.companyId}`}
                className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase hover:border-amber hover:text-amber"
              >
                Books
              </Link>
              <Link
                href={`/bi?q=${encodeURIComponent(`How did ${company} close, and what changed?`)}`}
                className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase hover:border-amber hover:text-amber"
              >
                Ask BI
              </Link>
            </div>
          </div>
        </Panel>
      ) : null}

      {canEdit ? (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" onClick={onEdit}>
            Edit node / ownership
          </Button>
          {onArchive && node.directPct !== null ? (
            <Button size="sm" variant="ghost" className="text-down" onClick={onArchive}>
              Archive
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function Cell({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" | "down" | "up" }) {
  return (
    <div className="bg-card px-2.5 py-1.5" title={hint}>
      <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">{label}</div>
      <div
        className={cn(
          "mt-0.5 font-mono text-[12px] tabular-nums",
          tone === "warn" ? "text-amber" : tone === "down" ? "text-down" : tone === "up" ? "text-up" : "",
        )}
      >
        {value}
      </div>
    </div>
  )
}

function Line({ label, value, tone }: { label: string; value: string; tone?: "warn" | "down" | "up" }) {
  return (
    <div className="flex items-baseline justify-between gap-2 font-mono text-[10.5px]">
      <span className="min-w-0 truncate text-muted-foreground">{label}</span>
      <span className={cn("shrink-0 tabular-nums", tone === "warn" ? "text-amber" : tone === "down" ? "text-down" : tone === "up" ? "text-up" : "")}>{value}</span>
    </div>
  )
}

function formatPct(value: number) {
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(2)}%`
}
