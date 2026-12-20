"use client"

import { useCallback, useMemo, useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Panel, PageHead, Stat, StatStrip, Tag, Empty } from "@/components/terminal/kit"
import { money, pct } from "@/lib/format"
import { api } from "@/lib/ops/client"
import type { NodeRollup, StructureTotals } from "@/lib/hierarchy"
import type { HierarchyEntity, OwnershipEdge } from "@/lib/types"
import { BASIS_LABEL, BASIS_NOTE, readingFor, structureCsv, tableRows, type Basis } from "@/lib/corporate/view"
import { StructureTree, TreeLegend } from "./structure-tree"
import { StructureTable } from "./structure-table"
import { StructureInspector } from "./structure-inspector"
import { StructureEditor } from "./structure-editor"

/**
 * Corporate structure.
 *
 * The screen has one job: show who owns whom, what each part is worth on two
 * bases, and let an owner change the record without ever letting a cycle into it.
 *
 * Everything it renders arrives as props from the server page, already narrowed to
 * the principal. The desk never fetches the tree itself, so a company member's
 * browser has no way to ask for a sibling: the request it would have to make is
 * answered by the same narrowing on the route.
 *
 * The two bases are the whole design. `100% consolidated` is what the group
 * reports; `Owner's Share` is what belongs to the owner. Minority interest is the
 * difference, and it is printed rather than left for the reader to work out.
 */

export interface StructureDeskProps {
  scope: "holdco" | "company"
  narrowed: boolean
  canEdit: boolean
  asOf: string
  entities: HierarchyEntity[]
  edges: OwnershipEdge[]
  rollup: { apexId: string | null; asOf: string; totals: StructureTotals; nodes: NodeRollup[] }
  companies: { id: string; name: string }[]
  issues: { kind: string; message: string }[]
}

type View = "tree" | "table"

export function CorporateStructureDesk(props: StructureDeskProps) {
  const { entities, edges, rollup, companies, scope, canEdit, narrowed } = props
  const [basis, setBasis] = useState<Basis>("consolidated")
  const [view, setView] = useState<View>("tree")
  const [selected, setSelected] = useState<string | null>(rollup.apexId)
  // `parentId` is preset when adding under the selected node; `entity` is set only
  // when editing an existing one. Keeping them apart is what stops a new entity from
  // opening with the selected entity's name and ticker already filled in.
  const [editor, setEditor] = useState<{ mode: "add" | "edit"; entity?: HierarchyEntity; parentId?: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const nodes = rollup.nodes
  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])
  const selectedNode = selected ? byId.get(selected) ?? null : null
  const apex = rollup.apexId ? byId.get(rollup.apexId) ?? null : nodes[0] ?? null
  const totals = rollup.totals
  const currency = "USD"

  /** Re-read the structure from the server after a write, so the screen never guesses. */
  const refresh = useCallback(() => {
    setReloadKey((value) => value + 1)
  }, [])

  const write = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true)
      setError(null)
      try {
        await api("/api/corporate/structure", { method: "POST", body: JSON.stringify(body) })
        refresh()
        return true
      } catch (problem) {
        setError((problem as Error).message)
        return false
      } finally {
        setBusy(false)
      }
    },
    [refresh],
  )

  const companyName = useCallback((companyId: string | null) => (companyId ? companies.find((row) => row.id === companyId)?.name ?? null : null), [companies])

  const basisReading = apex ? readingFor(apex, basis) : null
  const rows = useMemo(() => tableRows(edges, nodes, rollup.apexId), [edges, nodes, rollup.apexId])

  const exportCsv = useCallback(() => {
    const blob = new Blob([structureCsv(rows)], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `corporate-structure-${props.asOf}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }, [rows, props.asOf])

  return (
    <div key={reloadKey}>
      <PageHead
        kicker="Corporate"
        title="Corporate structure"
        job="Who owns whom, and what reaches the top."
        lede="A multi-tier ownership record over the same companies the terminal already carries. Nothing here changes a company's own figures; it decides what share of them reaches the apex."
        meta={
          <>
            <span className="text-amber">{scope === "holdco" ? "HOLDCO" : "YOUR COMPANY"}</span>
            <span>{totals.entities} entities</span>
            <span className="text-border">/</span>
            <span>{totals.subHoldcos} sub-holdcos</span>
            <span className="text-border">/</span>
            <span>{totals.operatingCompanies} operating companies</span>
            {narrowed ? <Tag tone="warn">Narrowed to your company</Tag> : null}
            <span className="text-border">/</span>
            <span>close {props.asOf}</span>
          </>
        }
        actions={
          <>
            <BasisToggle basis={basis} onChange={setBasis} />
            {canEdit ? (
              <Button size="sm" onClick={() => setEditor({ mode: "add", parentId: selectedNode?.entityType === "APEX_HOLDCO" || selectedNode?.entityType === "SUB_HOLDCO" ? selectedNode.id : undefined })}>
                + Add entity
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-2 p-2 lg:p-3">
        {narrowed ? (
          <div className="border border-amber/40 bg-amber/[0.06] px-3 py-2 text-xs">
            <span className="font-mono text-[10px] tracking-[0.16em] text-amber uppercase">Company wall</span>
            <p className="mt-0.5 text-muted-foreground">
              This session sees its own operating company and nothing about the rest of the group. Sibling subsidiaries, the sub-holdcos above them and every
              other company&apos;s figures are removed on the server before the page is built, not hidden here.
            </p>
          </div>
        ) : null}

        {props.issues.length ? (
          <div className="border border-down/40 bg-down/[0.06] px-3 py-2 text-xs">
            <span className="font-mono text-[10px] tracking-[0.16em] text-down uppercase">The record does not balance</span>
            <ul className="mt-1 list-inside list-disc text-muted-foreground">
              {props.issues.map((issue) => (
                <li key={`${issue.kind}:${issue.message}`}>{issue.message}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {error ? (
          <div role="alert" className="border border-down/40 bg-down/[0.08] px-3 py-2 font-mono text-[11px] text-down">
            {error}
          </div>
        ) : null}

        <StatStrip>
          <Stat label="Entities" value={String(totals.entities)} sub={`${totals.subHoldcos} sub-holdcos · ${totals.spvs} SPV`} />
          <Stat
            label="Consolidated revenue"
            value={<span className="font-mono tabular-nums">{money(totals.consolidated.revenue, currency)}</span>}
            sub="every controlled entity at 100%"
          />
          <Stat
            label="Owner's revenue"
            value={<span className="font-mono tabular-nums">{money(totals.owner.revenue, currency)}</span>}
            sub={`${pct(totals.consolidated.revenue ? totals.owner.revenue / totals.consolidated.revenue : 0)} of the consolidated line`}
          />
          <Stat
            label="Consolidated net income"
            value={<span className={cn("font-mono tabular-nums", totals.consolidated.netIncome < 0 ? "text-down" : "text-up")}>{money(totals.consolidated.netIncome, currency)}</span>}
            sub="before minority interest"
          />
          <Stat
            label="Minority interest"
            value={<span className="font-mono tabular-nums text-amber">{money(totals.nci, currency)}</span>}
            sub="the slice that belongs to others"
          />
          <Stat
            label="Owner's cash"
            value={<span className="font-mono tabular-nums">{money(totals.owner.cash, currency)}</span>}
            sub={`of ${money(totals.consolidated.cash, currency)} consolidated`}
          />
        </StatStrip>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex border border-border">
              {(["tree", "table"] as View[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={view === option}
                  onClick={() => setView(option)}
                  className={cn(
                    "px-2.5 py-1 font-mono text-[10px] tracking-wider uppercase",
                    view === option ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option === "tree" ? "Tree map" : "Roll-up table"}
                </button>
              ))}
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">{BASIS_NOTE[basis]}</span>
          </div>
          <div className="flex items-center gap-2">
            {view === "table" ? (
              <Button size="xs" variant="outline" onClick={exportCsv}>
                CSV
              </Button>
            ) : null}
            {canEdit && selectedNode ? (
              <Button size="xs" variant="outline" onClick={() => setEditor({ mode: "edit", entity: entities.find((row) => row.id === selectedNode.id) })}>
                Edit node / ownership
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid gap-2 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Panel
            title={view === "tree" ? "Ownership tree" : "Roll-up table"}
            sub={
              view === "tree"
                ? "Click any node to highlight its path from the apex and everything under it."
                : "Direct and effective ownership, both bases side by side, with the minority interest between them."
            }
            bodyClassName="p-0"
            action={
              <span className="font-mono text-[9.5px] tracking-[0.12em] text-muted-foreground uppercase">{BASIS_LABEL[basis]}</span>
            }
          >
            {nodes.length === 0 ? (
              <Empty>No entity is on the record for this session.</Empty>
            ) : view === "tree" ? (
              <>
                <StructureTree nodes={nodes} edges={edges} apexId={rollup.apexId} basis={basis} selected={selected} onSelect={setSelected} />
                <TreeLegend methodLabel />
              </>
            ) : (
              <StructureTable
                rows={rows}
                basis={basis}
                selected={selected}
                onSelect={setSelected}
                companyName={companyName}
                canEdit={canEdit}
                onEdit={(id) => setEditor({ mode: "edit", entity: entities.find((row) => row.id === id) })}
              />
            )}
          </Panel>

          <StructureInspector
            node={selectedNode}
            nodes={nodes}
            edges={edges}
            companyName={companyName}
            onSelect={setSelected}
            narrowed={narrowed}
            canEdit={canEdit}
            onEdit={() => selectedNode && setEditor({ mode: "edit", entity: entities.find((row) => row.id === selectedNode.id) })}
            onArchive={
              canEdit && selectedNode && selectedNode.directPct !== null
                ? async () => {
                    if (!selectedNode) return
                    await write({ action: "archive", id: selectedNode.id })
                  }
                : undefined
            }
          />
        </div>

        {basisReading ? (
          <p className="px-1 font-mono text-[9.5px] text-muted-foreground">
            At the apex under {BASIS_LABEL[basis].toLowerCase()}: revenue {money(basisReading.revenue, currency)}, net income{" "}
            {money(basisReading.netIncome, currency)}, cash {money(basisReading.cash, currency)}. The consolidated reading less minority interest equals the
            owner&apos;s pro-rata share at every node.
          </p>
        ) : null}
      </div>

      {editor ? (
        <StructureEditor
          open
          mode={editor.mode}
          entity={editor.mode === "edit" ? editor.entity : undefined}
          presetParentId={editor.parentId}
          entities={entities}
          edges={edges}
          nodes={nodes}
          canEdit={canEdit}
          busy={busy}
          onOpenChange={(open) => {
            if (!open) setEditor(null)
          }}
          onSubmit={async (body) => {
            const ok = await write(body)
            if (ok) setEditor(null)
            return ok
          }}
        />
      ) : null}
    </div>
  )
}

/** The basis toggle: two buttons, always both visible, always both labelled. */
export function BasisToggle({ basis, onChange }: { basis: Basis; onChange: (basis: Basis) => void }) {
  return (
    <div className="flex border border-border" role="group" aria-label="Basis">
      {(["consolidated", "owner"] as Basis[]).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={basis === option}
          onClick={() => onChange(option)}
          className={cn(
            "px-2.5 py-1 font-mono text-[10px] tracking-wider uppercase",
            basis === option ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {BASIS_LABEL[option]}
        </button>
      ))}
    </div>
  )
}
