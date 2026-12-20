"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { cn } from "cn"
import { PageHead } from "@/components/terminal/kit"
import { PageTree } from "@/components/work/page-tree"
import { BlockEditor, docSummary } from "@/components/work/block-editor"
import { useDocEditor, useWorkspace } from "@/lib/ops/workspace-client"
import { TEMPLATES, docOutline, parseDoc, serializeDoc } from "@/lib/ops/doc"
import { DOC_KIND_LABEL, type DocRecord } from "@/lib/ops/types"

/**
 * Live Block Docs.
 *
 * A fast page tree on the left, a block editor on the right, and starter
 * templates on the empty state. The page body is the serialized block list, so a
 * save is one write of text and a page written before this pass still opens.
 *
 * The editor holds the blocks locally and writes on an explicit save (or on
 * Ctrl+S), because a block editor that PATCHes on every keystroke is a block
 * editor that loses a page to a dropped connection.
 */

export function WikiWorkspace({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const workspace = useWorkspace()
  const payload = workspace.payload
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [kind, setKind] = useState<"all" | DocRecord["kind"]>("all")
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState("")
  const [newTemplate, setNewTemplate] = useState<string>("blank")
  const [newKind, setNewKind] = useState<DocRecord["kind"]>("brief")
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState(false)

  const docs = useMemo(() => {
    const scoped = companyId ? workspace.docs.filter((doc) => doc.companyId === companyId) : workspace.docs
    return scoped
  }, [companyId, workspace.docs])

  // The first page opens by itself, so a reader lands on a document rather than a
  // list of titles. `activeId` is the id the tree highlights, and `selected` falls
  // back to the first page when nothing has been chosen yet.
  const activeId = selectedId ?? docs[0]?.id ?? null
  const selected = docs.find((doc) => doc.id === activeId) ?? docs[0] ?? null
  const editor = useDocEditor(selected)

  const save = useCallback(async () => {
    if (!selected || !editor.dirty) return
    setSaving(true)
    await workspace.saveDoc(selected.id, { body: serializeDoc(editor.doc) })
    editor.reset(serializeDoc(editor.doc))
    setSaving(false)
    setFlash(true)
    window.setTimeout(() => setFlash(false), 700)
  }, [editor, selected, workspace])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault()
        void save()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [save])

  const create = useCallback(async () => {
    const title = newTitle.trim() || TEMPLATES.find((template) => template.id === newTemplate)?.name || "Untitled page"
    const template = TEMPLATES.find((entry) => entry.id === newTemplate)
    const doc = template ? template.build({ companyId: companyId ?? null, title }) : { blocks: [] }
    const body = template ? serializeDoc(doc) : "# " + title + "\n\n"
    const created = await workspace.createDoc({
      title,
      body,
      companyId: companyId ?? null,
      kind: template?.kind ?? newKind,
      template: template?.id ?? "",
    })
    if (created) {
      setSelectedId(created.id)
      setCreating(false)
      setNewTitle("")
      setNewTemplate("blank")
    }
  }, [companyId, newKind, newTemplate, newTitle, workspace])

  const outline = useMemo(() => (selected ? docOutline(parseDoc(selected.body)) : []), [selected])

  if (workspace.loading && !payload) {
    return (
      <div className="grid gap-2 p-3">
        <p className="font-mono text-[10px] text-muted-foreground">Reading the pages…</p>
      </div>
    )
  }

  return (
    <div className={cn(embedded ? "" : "")}>
      {embedded ? null : (
        <PageHead
          kicker="Corporate"
          title="Wiki"
          job="Live block docs, so a memo reads the ledger instead of quoting it."
          lede="Type / for a block. A KPI strip, a board slice and a metric badge all read the same data the desks do, which is why a memo here cannot go stale."
          meta={
            <>
              <span>{docs.length} pages</span>
              <span>{docs.filter((doc) => doc.pinned).length} pinned</span>
              <span>Ctrl S saves</span>
            </>
          }
          actions={
            <button type="button" onClick={() => setCreating(true)} className="border border-amber/60 bg-amber/10 px-2.5 py-1.5 font-mono text-[10px] tracking-[0.14em] text-amber uppercase hover:bg-amber/20">
              New page
            </button>
          }
        />
      )}

      <div className={cn("grid gap-2 lg:grid-cols-[17rem_1fr]", embedded ? "" : "p-2 lg:p-3")}>
        <PageTree
          docs={docs}
          selectedId={selected?.id ?? null}
          onSelect={(doc) => setSelectedId(doc.id)}
          search={search}
          onSearch={setSearch}
          kind={kind}
          onKind={setKind}
          onNew={() => setCreating(true)}
        />

        <div className="grid gap-2 self-start">
          {creating ? (
            <div className="border border-amber/40 bg-card p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] tracking-[0.16em] text-amber uppercase">New page</span>
                <button type="button" onClick={() => setCreating(false)} className="font-mono text-[9px] text-muted-foreground uppercase hover:text-foreground">
                  cancel
                </button>
              </div>
              <div className="mt-1.5 grid gap-1.5">
                <input
                  autoFocus
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void create()
                    if (event.key === "Escape") setCreating(false)
                  }}
                  placeholder="Page title, then Enter"
                  aria-label="New page title"
                  className="h-8 border border-border bg-background px-2 text-sm outline-none focus:border-amber"
                />
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    aria-pressed={newTemplate === "blank"}
                    onClick={() => setNewTemplate("blank")}
                    className={cn("border px-2 py-1 text-left font-mono text-[9px] tracking-[0.08em] uppercase", newTemplate === "blank" ? "border-amber bg-amber/10 text-amber" : "border-border text-muted-foreground hover:text-foreground")}
                  >
                    Blank
                  </button>
                  {TEMPLATES.map((template) => (
                    <button
                      key={template.id}
                      type="button"
                      aria-pressed={newTemplate === template.id}
                      onClick={() => setNewTemplate(template.id)}
                      title={template.hint}
                      className={cn("border px-2 py-1 text-left font-mono text-[9px] tracking-[0.08em] uppercase", newTemplate === template.id ? "border-amber bg-amber/10 text-amber" : "border-border text-muted-foreground hover:text-foreground")}
                    >
                      {template.name}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={newKind}
                    onChange={(event) => setNewKind(event.target.value as DocRecord["kind"])}
                    aria-label="Page kind"
                    className="h-7 border border-border bg-background px-1.5 font-mono text-[10px] text-muted-foreground outline-none focus:border-amber"
                  >
                    {(Object.keys(DOC_KIND_LABEL) as DocRecord["kind"][]).map((entry) => (
                      <option key={entry} value={entry}>
                        {DOC_KIND_LABEL[entry]}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={() => void create()} className="border border-amber bg-amber px-2 py-1 font-mono text-[9px] tracking-[0.12em] text-primary-foreground uppercase">
                    create
                  </button>
                  <span className="ml-auto font-mono text-[9px] text-muted-foreground">
                    {TEMPLATES.find((template) => template.id === newTemplate)?.hint ?? "An empty page"}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          {selected ? (
            <article className={cn("border border-border bg-card", flash ? "wr-flash" : "")}>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2.5 py-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="border border-amber/50 px-1 py-px font-mono text-[9px] tracking-[0.1em] text-amber uppercase">{DOC_KIND_LABEL[selected.kind]}</span>
                  <input
                    value={selected.title}
                    onChange={(event) => void workspace.saveDoc(selected.id, { title: event.target.value })}
                    aria-label="Page title"
                    className="min-w-0 flex-1 border-0 bg-transparent text-sm font-medium outline-none focus:text-amber"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void workspace.saveDoc(selected.id, { pinned: !selected.pinned })}
                    className={cn("border px-1.5 py-0.5 font-mono text-[9px] uppercase", selected.pinned ? "border-amber text-amber" : "border-border text-muted-foreground hover:text-foreground")}
                  >
                    {selected.pinned ? "pinned" : "pin"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={!editor.dirty || saving}
                    className={cn(
                      "border px-2 py-0.5 font-mono text-[9px] tracking-[0.12em] uppercase",
                      editor.dirty ? "border-up/60 bg-up/10 text-up hover:bg-up/20" : "border-border text-muted-foreground",
                    )}
                  >
                    {saving ? "saving…" : editor.dirty ? "save" : "saved"}
                  </button>
                  <button type="button" onClick={() => void workspace.archiveDoc(selected.id, true)} className="border border-border px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground uppercase hover:border-down hover:text-down">
                    archive
                  </button>
                </div>
              </header>

              <div className="grid gap-2 lg:grid-cols-[1fr_13rem]">
                <div className="min-w-0 p-2.5">
                  <BlockEditor
                    doc={editor.doc}
                    onChange={editor.change}
                    payload={payload}
                    companyId={selected.companyId}
                    companies={payload?.companies ?? []}
                  />
                </div>
                <aside className="border-t border-border p-2 lg:border-t-0 lg:border-l">
                  <div className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">Outline</div>
                  {outline.length === 0 ? <p className="mt-1 font-mono text-[9.5px] text-muted-foreground">Add a heading to build an outline.</p> : null}
                  <ul className="mt-1 grid gap-0.5">
                    {outline.map((entry) => (
                      <li key={entry.id} style={{ paddingLeft: `${(entry.level - 1) * 0.5}rem` }} className="truncate font-mono text-[9.5px] text-muted-foreground">
                        {entry.text}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 border-t border-border pt-1.5">
                    <div className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">Page</div>
                    <p className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">{docSummary(editor.doc)}</p>
                    <p className="font-mono text-[9.5px] text-muted-foreground">updated {selected.updatedAt.slice(0, 10)}</p>
                    {selected.template ? <p className="font-mono text-[9.5px] text-muted-foreground">from {selected.template}</p> : null}
                  </div>
                  <div className="mt-2 border-t border-border pt-1.5">
                    <div className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">Live blocks</div>
                    <p className="mt-0.5 font-mono text-[9px] leading-relaxed text-muted-foreground">
                      /kpi reads the company&apos;s closed month. /board reads the task lanes. /metric reads one figure inline.
                    </p>
                  </div>
                </aside>
              </div>
            </article>
          ) : (
            <div className="border border-border bg-card p-4">
              <p className="text-sm text-muted-foreground">No page selected. Create one, or start from a template.</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {TEMPLATES.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => {
                      setNewTemplate(template.id)
                      setNewTitle(template.name)
                      setCreating(true)
                    }}
                    className="border border-border px-2 py-1 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase hover:border-amber hover:text-amber"
                  >
                    {template.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
