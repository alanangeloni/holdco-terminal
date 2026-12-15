"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { Empty, FilterChip, PageHead, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { monthLabel, todayISO } from "@/lib/format"
import { useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"
import type { DocumentKind } from "@/lib/types"
import { live } from "@/lib/archive"

const KINDS: DocumentKind[] = ["contract", "board", "financials", "policy", "legal", "other"]

const KIND_TONE: Record<DocumentKind, "up" | "info" | "warn" | "neutral" | "down"> = {
  contract: "up",
  board: "warn",
  financials: "info",
  policy: "neutral",
  legal: "down",
  other: "neutral",
}

/**
 * The data room.
 *
 * A per-company index of where each document lives. It stores the reference, the
 * kind, who filed it and when — not the file itself. Nothing is uploaded and
 * nothing is fetched, so there is no second copy of a document to fall out of date
 * and no storage to keep in sync.
 */
export function DocumentsDesk() {
  const book = useScopedBook()
  const addDocument = usePortfolio((state) => state.addDocument)
  const deleteDocument = usePortfolio((state) => state.deleteDocument)
  const [kind, setKind] = useState<DocumentKind | "all">("all")
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
  const [location, setLocation] = useState("")
  const [note, setNote] = useState("")
  const [companyId, setCompanyId] = useState(book.companies[0]?.id ?? "")
  const [newKind, setNewKind] = useState<DocumentKind>("contract")
  const [sheet, setSheet] = useState<{ record: Record<string, unknown> | null } | null>(null)

  const docs = useMemo(
    () =>
      [...live(book.documents)]
        .filter((row) => kind === "all" || row.kind === kind)
        .sort((a, b) => b.added.localeCompare(a.added)),
    [book.documents, kind],
  )
  const byCompany = useMemo(() => {
    const map = new Map<string, number>()
    for (const doc of book.documents) map.set(doc.companyId, (map.get(doc.companyId) ?? 0) + 1)
    return map
  }, [book.documents])

  const submit = () => {
    if (!name.trim() || !location.trim()) return
    addDocument({
      companyId,
      name: name.trim(),
      kind: newKind,
      location: location.trim(),
      added: todayISO(),
      addedBy: "Operator",
      note: note.trim(),
    })
    setName("")
    setLocation("")
    setNote("")
    setAdding(false)
  }

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="Data room"
        job="Where each company's documents live, filed by kind."
        lede="A reference, not the file: the room records what exists, where it sits, who filed it and when. Nothing is uploaded."
        meta={
          <>
            <span>{book.documents.length} documents</span>
            <span>·</span>
            <span>{byCompany.size} companies</span>
            <span>·</span>
            <span>{KINDS.length} kinds</span>
          </>
        }
        actions={
          <span className="flex items-center gap-1.5">
            <EditButton collection="documents" label="File a document" size="sm" variant="outline" onClick={() => setSheet({ record: null })} />
            <Button size="sm" onClick={() => setAdding((value) => !value)}>
              {adding ? "Cancel" : "Quick file"}
            </Button>
          </span>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Documents" value={String(book.documents.length)} sub="on the register" />
          <Stat label="Companies" value={String(byCompany.size)} sub="with a room" />
          <Stat label="Contracts" value={String(book.documents.filter((row) => row.kind === "contract").length)} sub="the largest pile" />
          <Stat label="Legal" value={String(book.documents.filter((row) => row.kind === "legal").length)} sub="leases and certificates" />
          <Stat label="Board" value={String(book.documents.filter((row) => row.kind === "board").length)} sub="packs and minutes" />
          <Stat label="Added this close" value={String(book.documents.filter((row) => row.added.startsWith(book.asOf)).length)} sub={monthLabel(book.asOf)} />
        </StatStrip>

        {adding ? (
          <Panel title="File a document" sub="The location is where the file already lives.">
            <div className="grid gap-2">
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Document name" className="text-xs" />
              <Input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Where it lives, e.g. Drive / contracts / agreement.pdf" className="text-xs" />
              <div className="flex flex-wrap gap-2">
                <select
                  value={companyId}
                  onChange={(event) => setCompanyId(event.target.value)}
                  className="h-8 border border-border bg-background px-2 font-mono text-xs"
                  aria-label="Company"
                >
                  {book.companies.map((company) => (
                    <option key={company.id} value={company.id}>
                      {company.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newKind}
                  onChange={(event) => setNewKind(event.target.value as DocumentKind)}
                  className="h-8 border border-border bg-background px-2 font-mono text-xs"
                  aria-label="Kind"
                >
                  {KINDS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
                <Button size="sm" onClick={submit}>
                  File it
                </Button>
              </div>
              <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="A note, if it needs one" className="text-xs" />
            </div>
          </Panel>
        ) : null}

        <div className="flex flex-wrap items-center gap-1">
          <FilterChip on={kind === "all"} onClick={() => setKind("all")} label="All" />
          {KINDS.map((value) => (
            <FilterChip key={value} on={kind === value} onClick={() => setKind(value)} label={value} />
          ))}
        </div>

        <Panel title={`Documents · ${docs.length}`} sub="Newest first." bodyClassName="p-0">
          {docs.length === 0 ? (
            <Empty>Nothing filed in this filter. File the first document above.</Empty>
          ) : (
            <ul>
              {docs.map((doc) => (
                <li key={doc.id} className="border-b border-border/60 px-2 py-1.5 last:border-b-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Tag tone={KIND_TONE[doc.kind]}>{doc.kind}</Tag>
                        <span className="truncate text-xs">{doc.name}</span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[9.5px] text-muted-foreground">
                        {book.companies.find((company) => company.id === doc.companyId)?.name} · {doc.location} · filed {doc.added} by {doc.addedBy}
                      </div>
                      {doc.note ? <p className="mt-0.5 text-[10.5px] text-muted-foreground">{doc.note}</p> : null}
                    </div>
                    <span className="flex shrink-0 items-center gap-1">
                      <EditButton collection="documents" companyId={doc.companyId} label="Edit" onClick={() => setSheet({ record: { ...doc } })} />
                      <Button size="xs" variant="ghost" className="text-down" onClick={() => deleteDocument(doc.id)}>
                        Remove
                      </Button>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {sheet ? (
          <RecordSheet
            open
            onOpenChange={() => setSheet(null)}
            collection="documents"
            record={sheet.record}
            companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
            singular="document"
            description="The room records where a file already lives. It never stores the file, so it can never serve a stale copy."
            order={["name", "kind", "location", "note"]}
          />
        ) : null}

        <p className="font-mono text-[9.5px] text-muted-foreground">
          The room holds references only. A file that moves needs its location updated here; the room never keeps a copy, so it can never
          serve a stale one.
        </p>
      </div>
    </div>
  )
}
