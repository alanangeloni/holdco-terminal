"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import type { DocRecord } from "@/lib/ops/types"
import { DOC_KIND_LABEL } from "@/lib/ops/types"

/**
 * The page tree.
 *
 * A nested tree, not a flat list: a page can sit under another page, and the
 * tree keeps that shape. Search flattens it into a result list so a deep page is
 * one keystroke away rather than three clicks down.
 *
 * The counts beside each page are real: the words in its body and whether it
 * carries a live block, so a reader can tell a stub from a finished memo without
 * opening it.
 */

export interface PageTreeProps {
  docs: DocRecord[]
  selectedId: string | null
  onSelect: (doc: DocRecord) => void
  search: string
  onSearch: (value: string) => void
  kind: "all" | DocRecord["kind"]
  onKind: (kind: "all" | DocRecord["kind"]) => void
  onNew: () => void
}

interface TreeNode {
  doc: DocRecord
  children: TreeNode[]
}

function buildTree(docs: DocRecord[]): TreeNode[] {
  const byId = new Map<string, TreeNode>()
  for (const doc of docs) byId.set(doc.id, { doc, children: [] })
  const roots: TreeNode[] = []
  for (const node of byId.values()) {
    const parent = node.doc.parentId ? byId.get(node.doc.parentId) : null
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort((left, right) => Number(right.doc.pinned) - Number(left.doc.pinned) || right.doc.updatedAt.localeCompare(left.doc.updatedAt))
    for (const node of nodes) sort(node.children)
  }
  sort(roots)
  return roots
}

export function PageTree({ docs, selectedId, onSelect, search, onSearch, kind, onKind, onNew }: PageTreeProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return docs.filter((doc) => {
      if (kind !== "all" && doc.kind !== kind) return false
      if (!needle) return true
      return `${doc.title} ${doc.body}`.toLowerCase().includes(needle)
    })
  }, [docs, kind, search])
  const tree = useMemo(() => buildTree(filtered), [filtered])
  const searching = Boolean(search.trim())

  return (
    <div className="grid gap-2 self-start">
      <div className="border border-border bg-card">
        <header className="flex items-center justify-between gap-2 border-b border-border px-2 py-1.5">
          <h2 className="text-[10px] tracking-[0.16em] text-amber uppercase">Pages</h2>
          <button type="button" onClick={onNew} className="border border-amber/60 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-amber uppercase hover:bg-amber/10">
            new
          </button>
        </header>
        <div className="border-b border-border p-1.5">
          <input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Search every page"
            aria-label="Search pages"
            className="h-7 w-full border border-border bg-background px-2 font-mono text-[11px] outline-none focus:border-amber"
          />
          <div className="mt-1 flex flex-wrap gap-1">
            <Chip on={kind === "all"} onClick={() => onKind("all")} label="All" />
            {(Object.keys(DOC_KIND_LABEL) as DocRecord["kind"][]).map((entry) => (
              <Chip key={entry} on={kind === entry} onClick={() => onKind(entry)} label={DOC_KIND_LABEL[entry]} />
            ))}
          </div>
        </div>
        <div className="max-h-[62vh] overflow-y-auto">
          {tree.length === 0 ? <p className="px-2 py-3 font-mono text-[10px] text-muted-foreground">No pages in this filter.</p> : null}
          {searching ? (
            filtered.map((doc) => <PageButton key={doc.id} doc={doc} selected={doc.id === selectedId} onSelect={onSelect} depth={0} />)
          ) : (
            <TreeNodes nodes={tree} selectedId={selectedId} onSelect={onSelect} collapsed={collapsed} onToggle={(id) => setCollapsed((current) => {
              const next = new Set(current)
              if (next.has(id)) next.delete(id)
              else next.add(id)
              return next
            })} depth={0} />
          )}
        </div>
      </div>
    </div>
  )
}

function TreeNodes({
  nodes,
  selectedId,
  onSelect,
  collapsed,
  onToggle,
  depth,
}: {
  nodes: TreeNode[]
  selectedId: string | null
  onSelect: (doc: DocRecord) => void
  collapsed: Set<string>
  onToggle: (id: string) => void
  depth: number
}) {
  return (
    <>
      {nodes.map((node) => {
        const open = !collapsed.has(node.doc.id)
        return (
          <div key={node.doc.id}>
            <div className="flex items-center">
              {node.children.length > 0 ? (
                <button type="button" onClick={() => onToggle(node.doc.id)} aria-label={open ? "Collapse" : "Expand"} className="w-4 shrink-0 font-mono text-[8px] text-muted-foreground hover:text-amber">
                  {open ? "▾" : "▸"}
                </button>
              ) : (
                <span className="w-4 shrink-0" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <PageButton doc={node.doc} selected={node.doc.id === selectedId} onSelect={onSelect} depth={depth} />
              </div>
            </div>
            {open && node.children.length > 0 ? <TreeNodes nodes={node.children} selectedId={selectedId} onSelect={onSelect} collapsed={collapsed} onToggle={onToggle} depth={depth + 1} /> : null}
          </div>
        )
      })}
    </>
  )
}

function PageButton({ doc, selected, onSelect, depth }: { doc: DocRecord; selected: boolean; onSelect: (doc: DocRecord) => void; depth: number }) {
  const live = doc.body.includes("```kpi") || doc.body.includes("```board") || doc.body.includes("```metric")
  return (
    <button
      type="button"
      onClick={() => onSelect(doc)}
      aria-current={selected}
      style={{ paddingLeft: `${0.4 + depth * 0.5}rem` }}
      className={cn("block w-full border-b border-border/60 py-1 pr-2 text-left last:border-b-0", selected ? "bg-amber/10 text-amber" : "hover:bg-muted")}
    >
      <div className="flex items-center gap-1">
        {doc.pinned ? <span className="shrink-0 font-mono text-[8px] text-amber" aria-label="Pinned">★</span> : null}
        <span className="min-w-0 flex-1 truncate text-[11.5px]">{doc.title}</span>
        {live ? <span className="shrink-0 border border-up/40 px-0.5 font-mono text-[7.5px] text-up uppercase">live</span> : null}
      </div>
      <div className="truncate font-mono text-[9px] text-muted-foreground">
        {DOC_KIND_LABEL[doc.kind]} · {doc.updatedAt.slice(0, 10)}
      </div>
    </button>
  )
}

function Chip({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] uppercase", on ? "border-amber bg-amber/10 text-amber" : "border-border text-muted-foreground hover:text-foreground")}
    >
      {label}
    </button>
  )
}
