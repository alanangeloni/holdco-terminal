"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ReportPreview } from "@/components/reports/preview"
import { buildFacts } from "@/lib/reports/facts"
import { buildReport } from "@/lib/reports/build"
import { TEMPLATES, DEFAULT_MULTIPLES } from "@/lib/reports/templates"
import { fmtPeriodLong } from "@/lib/reports/format"
import type { ReportDoc, ReportTemplateId } from "@/lib/reports/types"
import { useScopedBook } from "@/lib/scope"

/**
 * The Reports & Dossiers studio.
 *
 * A dark financial-terminal room with the controls on the left and a live,
 * print-style preview on the right. The preview is built from the same book the
 * desks read and rendered by the same document model the PDF endpoint renders, so a
 * reviewer inspects exactly the page the download will contain.
 *
 * The scope list is settled on the server (`availableScopes`) and passed in, so a
 * company member is offered only their own company and never the holdco rollup. The
 * download itself is refused by the server if the scope is outside the wall.
 */

export interface StudioScope {
  holdcoWide: boolean
  holdco: { id: string; name: string; legalName: string } | null
  companies: { id: string; name: string; legalName: string; industry: string; holdcoId: string | null; ownershipPct: number }[]
}

export interface GeneratedReport {
  id: string
  template: ReportTemplateId
  templateName: string
  scope: string
  scopeLabel: string
  period: string
  fileBase: string
  at: string
  bytes: number
}

const HISTORY_KEY = "holdco-report-history-v1"

export function ReportsStudio({ scopes, initialScope }: { scopes: StudioScope; initialScope?: string }) {
  const book = useScopedBook()
  const [template, setTemplate] = useState<ReportTemplateId>("equity-research")
  const [scope, setScope] = useState(initialScope ?? (scopes.holdco ? "holdco" : scopes.companies[0]?.id ?? ""))
  const periods = useMemo(
    () => [...new Set(book.statements.map((statement) => statement.period))].sort().reverse(),
    [book.statements],
  )
  const [period, setPeriod] = useState(book.asOf)
  const [recipient, setRecipient] = useState("")
  const [note, setNote] = useState("")
  const [minMultiple, setMinMultiple] = useState(DEFAULT_MULTIPLES.min)
  const [maxMultiple, setMaxMultiple] = useState(DEFAULT_MULTIPLES.max)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<GeneratedReport[]>([])
  const [lastBytes, setLastBytes] = useState<Record<string, Uint8Array>>({})
  const downloadedRef = useRef(false)

  const spec = TEMPLATES.find((row) => row.id === template) ?? TEMPLATES[0]
  const effectivePeriod = periods.includes(period) ? period : (periods[0] ?? book.asOf)

  // The preview is built on the client from the scoped book, so it updates as the
  // controls move without a round trip. The download still goes through the server.
  const doc: ReportDoc = useMemo(() => {
    const facts = buildFacts(book, scope || "holdco", effectivePeriod)
    return buildReport(facts, {
      template,
      scope: scope || "holdco",
      period: effectivePeriod,
      recipient: recipient.trim() || null,
      note: note.trim() || null,
      multiples: { min: minMultiple, max: maxMultiple },
    })
  }, [book, scope, template, effectivePeriod, recipient, note, minMultiple, maxMultiple])

  useEffect(() => {
    // A deferred read, so the first paint is the empty state and the restored list
    // lands on the next tick rather than in the middle of the render commit.
    const id = window.setTimeout(() => {
      try {
        const raw = sessionStorage.getItem(HISTORY_KEY)
        if (raw) setHistory(JSON.parse(raw) as GeneratedReport[])
      } catch {
        // Private mode: the history simply starts empty.
      }
    }, 0)
    return () => window.clearTimeout(id)
  }, [])

  const persist = useCallback((next: GeneratedReport[]) => {
    setHistory(next)
    try {
      sessionStorage.setItem(HISTORY_KEY, JSON.stringify(next))
    } catch {
      // Private mode: the list still holds for this visit.
    }
  }, [])

  const download = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch("/api/reports/pdf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          template,
          scope,
          period: effectivePeriod,
          recipient: recipient.trim() || undefined,
          note: note.trim() || undefined,
          multiples: spec.usesMultiples ? { min: minMultiple, max: maxMultiple } : undefined,
        }),
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string }
        throw new Error(body.error ?? `The report could not be generated (${response.status}).`)
      }
      const blob = await response.blob()
      const filename = `${doc.meta.fileBase}.pdf`
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4_000)
      const bytes = new Uint8Array(await blob.arrayBuffer())
      setLastBytes((current) => ({ ...current, [doc.meta.fileBase]: bytes }))
      const entry: GeneratedReport = {
        id: `${doc.meta.fileBase}-${Date.now()}`,
        template,
        templateName: doc.meta.templateName,
        scope,
        scopeLabel: doc.meta.scopeLabel,
        period: effectivePeriod,
        fileBase: doc.meta.fileBase,
        at: new Date().toISOString(),
        bytes: blob.size,
      }
      persist([entry, ...history.filter((row) => row.fileBase !== entry.fileBase)].slice(0, 8))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The report could not be generated.")
    } finally {
      setBusy(false)
    }
  }, [template, scope, effectivePeriod, recipient, note, spec.usesMultiples, minMultiple, maxMultiple, doc.meta.fileBase, doc.meta.templateName, doc.meta.scopeLabel, history, persist])

  // A link from a company page can ask the studio to generate on arrival. The work is
  // deferred a tick so the download starts after the first paint, not inside the
  // effect body that triggered it.
  useEffect(() => {
    if (downloadedRef.current) return
    const params = new URLSearchParams(window.location.search)
    if (params.get("download") !== "1") return
    downloadedRef.current = true
    const id = window.setTimeout(() => void download(), 0)
    return () => window.clearTimeout(id)
  }, [download])

  const reDownload = useCallback((entry: GeneratedReport) => {
    const bytes = lastBytes[entry.fileBase]
    if (!bytes) {
      setTemplate(entry.template)
      setScope(entry.scope)
      setPeriod(entry.period)
      void download()
      return
    }
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }))
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `${entry.fileBase}.pdf`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4_000)
  }, [lastBytes, download])

  const scopeOptions = useMemo(
    () => [
      ...(scopes.holdco ? [{ id: "holdco", name: scopes.holdco.name, note: "HoldCo-wide" }] : []),
      ...scopes.companies.map((company) => ({
        id: company.id,
        name: company.name,
        note: company.holdcoId ? `${company.ownershipPct}% owned` : "Standalone",
      })),
    ],
    [scopes],
  )

  return (
    <div className="grid gap-2 p-2 lg:p-3">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-2">
        <div className="min-w-0">
          <div className="text-[10px] tracking-[0.18em] text-amber uppercase">Reports &amp; dossiers</div>
          <h1 className="text-lg font-medium tracking-tight">Institutional report studio</h1>
          <p className="max-w-2xl text-xs text-muted-foreground">
            One click, one grounded file. Every figure is read from the live book at the close; the preview beside the controls is the
            exact page the PDF contains.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">
            {doc.pages.length} pages · {spec.code}
          </span>
          <Button size="sm" onClick={download} disabled={busy}>
            {busy ? "Building PDF…" : "Download PDF"}
          </Button>
        </div>
      </div>

      {error ? (
        <div className="border border-down/50 bg-down/10 px-2.5 py-2 text-xs text-down">{error}</div>
      ) : null}

      <div className="grid gap-2 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="grid content-start gap-2">
          <section className="border border-border bg-card">
            <header className="flex items-center justify-between border-b border-border px-2.5 py-1.5">
              <h2 className="text-[11px] tracking-[0.16em] text-amber uppercase">Report template</h2>
              <span className="font-mono text-[10px] text-muted-foreground">{TEMPLATES.length} institutional formats</span>
            </header>
            <div className="grid gap-px bg-border">
              {TEMPLATES.map((row) => {
                const on = row.id === template
                return (
                  <button
                    key={row.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setTemplate(row.id)}
                    className={cn(
                      "grid gap-1 px-2.5 py-2 text-left transition-colors",
                      on ? "bg-amber/10" : "bg-card hover:bg-muted",
                    )}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("text-xs font-medium", on ? "text-amber" : "text-foreground")}>{row.name}</span>
                      <span className="font-mono text-[9.5px] text-muted-foreground">{row.pageCount} pp</span>
                    </span>
                    <span className="text-[10.5px] leading-snug text-muted-foreground">{row.tagline}</span>
                    <span className="font-mono text-[9px] tracking-wide text-muted-foreground/80">{row.audience}</span>
                    {on ? (
                      <span className="mt-0.5 grid gap-0.5 border-l border-amber/50 pl-2">
                        {row.contents.map((line) => (
                          <span key={line} className="text-[9.5px] leading-snug text-muted-foreground">
                            · {line}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </section>

          <section className="border border-border bg-card">
            <header className="border-b border-border px-2.5 py-1.5">
              <h2 className="text-[11px] tracking-[0.16em] text-amber uppercase">Scope and period</h2>
            </header>
            <div className="grid gap-2 p-2.5">
              <label className="grid gap-1">
                <span className="font-mono text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">Scope</span>
                <select
                  value={scope}
                  onChange={(event) => setScope(event.target.value)}
                  className="h-8 border border-border bg-background px-2 font-mono text-xs"
                  aria-label="Report scope"
                >
                  {scopeOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name} · {option.note}
                    </option>
                  ))}
                </select>
              </label>
              {!scopes.holdcoWide ? (
                <p className="border border-amber/40 bg-amber/5 px-2 py-1.5 font-mono text-[9.5px] leading-snug text-amber">
                  Company scope only. This account can generate a report about its own company and nothing wider; the server refuses any
                  other scope.
                </p>
              ) : null}
              <label className="grid gap-1">
                <span className="font-mono text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">Period / as-of close</span>
                <select
                  value={effectivePeriod}
                  onChange={(event) => setPeriod(event.target.value)}
                  className="h-8 border border-border bg-background px-2 font-mono text-xs"
                  aria-label="Report period"
                >
                  {(periods.length ? periods : [book.asOf]).map((option) => (
                    <option key={option} value={option}>
                      {fmtPeriodLong(option)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                <span className="font-mono text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">Recipient / cover note</span>
                <Input
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                  placeholder={spec.defaultRecipient}
                  className="h-8 font-mono text-xs"
                  aria-label="Report recipient"
                />
              </label>
              <label className="grid gap-1">
                <span className="font-mono text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">Custom cover line (optional)</span>
                <Input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Q4 board distribution · strictly private"
                  className="h-8 font-mono text-xs"
                  aria-label="Report cover note"
                />
              </label>
              {spec.usesMultiples ? (
                <div className="grid gap-1">
                  <span className="font-mono text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">
                    Valuation multiple range
                  </span>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <Input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="40"
                      value={minMultiple}
                      onChange={(event) => setMinMultiple(Number(event.target.value) || 0.5)}
                      className="h-8 font-mono text-xs"
                      aria-label="Minimum multiple"
                    />
                    <span className="font-mono text-xs text-muted-foreground">to</span>
                    <Input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="40"
                      value={maxMultiple}
                      onChange={(event) => setMaxMultiple(Number(event.target.value) || 0.5)}
                      className="h-8 font-mono text-xs"
                      aria-label="Maximum multiple"
                    />
                  </div>
                  <span className="font-mono text-[9px] text-muted-foreground">
                    Owner earnings × {minMultiple.toFixed(1)}x–{maxMultiple.toFixed(1)}x. The grid prints the base case plus the
                    trailing year&apos;s margin extremes.
                  </span>
                </div>
              ) : (
                <p className="font-mono text-[9px] leading-snug text-muted-foreground">
                  This template is a reporting file, not a valuation, so the multiple range does not apply.
                </p>
              )}
            </div>
          </section>

          <section className="border border-border bg-card">
            <header className="flex items-center justify-between border-b border-border px-2.5 py-1.5">
              <h2 className="text-[11px] tracking-[0.16em] text-amber uppercase">Generated this session</h2>
              <span className="font-mono text-[10px] text-muted-foreground">{history.length}</span>
            </header>
            {history.length === 0 ? (
              <p className="px-2.5 py-3 text-xs text-muted-foreground">
                Nothing generated yet. Press Download PDF and the file lands here for a one-click re-download.
              </p>
            ) : (
              <div className="grid gap-px bg-border">
                {history.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-2 bg-card px-2.5 py-1.5">
                    <span className="min-w-0">
                      <span className="block truncate text-[11px]">{entry.templateName}</span>
                      <span className="block truncate font-mono text-[9.5px] text-muted-foreground">
                        {entry.scopeLabel} · {entry.period} · {(entry.bytes / 1024).toFixed(0)} KB
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => reDownload(entry)}
                      className="shrink-0 border border-border px-2 py-1 font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase hover:border-amber/50 hover:text-amber"
                    >
                      Re-download
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <p className="px-1 font-mono text-[9px] leading-snug text-muted-foreground">
            Files are generated server-side from the live book. A report never carries an internal rating, a scout read, or a company
            outside the session&apos;s wall.{" "}
            <Link href="/alerts" className="text-amber hover:underline">
              Open alerts
            </Link>{" "}
            behind the risk page.
          </p>
        </div>

        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border border-border bg-card px-2.5 py-1.5">
            <span className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
              <span className="inline-block size-1.5 rounded-full bg-up" />
              Live print preview · {doc.meta.scopeLabel} · {doc.meta.periodLabel}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">
              {doc.meta.fileBase}.pdf
            </span>
          </div>
          <div className="max-h-[calc(100vh-11rem)] overflow-auto border border-border bg-[#0b0f14] p-3">
            <ReportPreview doc={doc} />
          </div>
        </div>
      </div>
    </div>
  )
}
