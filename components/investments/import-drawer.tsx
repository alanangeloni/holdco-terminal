"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { SegTabs } from "@/components/terminal/kit"
import { cn } from "cn"
import { commitImport, previewImport } from "./use-portfolio"
import { dollars } from "./kit"

/**
 * The CSV import drawer.
 *
 * Two steps, on purpose: paste and preview, then commit. The preview is the server's
 * own parse — the same function the unit tests exercise — so the rows a reader
 * approves are exactly the rows that get written. A row with a problem is listed with
 * its line number, and the commit stays disabled until the file is clean.
 */

interface Issue {
  line: number
  column: string
  message: string
}

interface Preview {
  rows: Record<string, unknown>[]
  issues: Issue[]
  columns: string[]
  total: number
  clean: boolean
}

const SAMPLE: Record<"public" | "venture", string> = {
  public: ["Ticker,Name,Shares,Avg Cost,Mark,Dividend,Custodian,Account", "AAAA,Alpha Corp,1500,100.00,120.00,2.00,First Bank,ACC-1"].join("\n"),
  venture: [
    "Company,Instrument,Stage,Check Size,Ownership,Valuation Cap,Lead Investor,Vintage",
    'Alpha Bio,Priced Equity,Series A,"$1,500,000",3.57%,,Kestrel Ventures,2022',
  ].join("\n"),
}

export function ImportDrawer({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
}) {
  const [kind, setKind] = useState<"public" | "venture">("public")
  const [csv, setCsv] = useState("")
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<number | null>(null)

  const runPreview = async (text = csv) => {
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const body = await previewImport(kind, text)
      setPreview(body.preview)
    } catch (problem) {
      setError((problem as Error).message)
      setPreview(null)
    } finally {
      setBusy(false)
    }
  }

  const commit = async () => {
    setBusy(true)
    setError(null)
    try {
      const body = await commitImport(kind, csv)
      if (body.error) {
        setError(body.error)
        setPreview(body.preview)
        return
      }
      setDone(body.written)
      setPreview(body.preview)
      onImported()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
        <SheetHeader className="border-b border-border px-4 py-3">
          <div className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">Bulk import</div>
          <SheetTitle className="text-base font-medium">Import holdings from CSV</SheetTitle>
          <SheetDescription className="text-xs">
            Paste a file, preview what the parser read, then commit. Nothing is written until the preview is clean.
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <SegTabs
                value={kind}
                onChange={(value) => {
                  setKind(value)
                  setPreview(null)
                  setCsv("")
                  setDone(null)
                }}
                options={[
                  { value: "public", label: "Public equities" },
                  { value: "venture", label: "Angel & venture" },
                ]}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setCsv(SAMPLE[kind])
                  setPreview(null)
                  setDone(null)
                }}
              >
                Load a sample
              </Button>
            </div>

            <label className="grid gap-1">
              <span className="text-[10px] tracking-[0.14em] text-amber uppercase">CSV</span>
              <Textarea
                value={csv}
                onChange={(event) => {
                  setCsv(event.target.value)
                  setPreview(null)
                  setDone(null)
                }}
                placeholder={SAMPLE[kind]}
                className="min-h-32 font-mono text-[11px]"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void runPreview()} disabled={busy || !csv.trim()}>
                {busy ? "Reading" : "Preview"}
              </Button>
              <Button type="button" size="sm" onClick={() => void commit()} disabled={busy || !preview?.clean}>
                {busy ? "Importing" : `Import ${preview?.rows.length ?? 0} rows`}
              </Button>
              {done !== null ? (
                <span className="font-mono text-[10px] text-up">Imported {done} rows. Every row got a mark in the ledger.</span>
              ) : null}
            </div>

            {error ? <p className="border border-down/40 bg-down/10 px-2 py-1.5 font-mono text-[10.5px] text-down">{error}</p> : null}

            {preview ? (
              <div className="border border-border">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1.5">
                  <span className="font-mono text-[10px] tracking-[0.12em] text-amber uppercase">
                    Preview · {preview.total} rows
                  </span>
                  <span className={cn("font-mono text-[10px]", preview.clean ? "text-up" : "text-down")}>
                    {preview.clean ? "Clean — ready to import" : `${preview.issues.length} issue${preview.issues.length === 1 ? "" : "s"}`}
                  </span>
                </div>
                <div className="max-h-64 overflow-auto">
                  <table className="w-full border-collapse text-[10px]">
                    <thead>
                      <tr>
                        {preview.columns.map((column) => (
                          <th key={column} className="sticky top-0 border-b border-border bg-card px-2 py-1 text-left font-medium whitespace-nowrap text-amber uppercase">
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.slice(0, 25).map((row, index) => (
                        <tr key={index} className="border-b border-border/50">
                          {preview.columns.map((column) => (
                            <td key={column} className="px-2 py-0.5 font-mono tabular-nums whitespace-nowrap">
                              {formatCell(row, column)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {preview.rows.length > 25 ? (
                  <p className="border-t border-border px-2 py-1 font-mono text-[9.5px] text-muted-foreground">
                    Showing the first 25 of {preview.rows.length} rows.
                  </p>
                ) : null}
                {preview.issues.length ? (
                  <div className="border-t border-border px-2 py-1.5">
                    <div className="font-mono text-[9px] tracking-[0.12em] text-down uppercase">Issues</div>
                    <ul className="mt-1 grid gap-0.5">
                      {preview.issues.slice(0, 12).map((issue, index) => (
                        <li key={index} className="font-mono text-[10px] text-muted-foreground">
                          line {issue.line} · {issue.column} · {issue.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-2.5">
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** The preview shows the parsed value where it has one, and the raw cell otherwise. */
function formatCell(row: Record<string, unknown>, column: string) {
  const normalised = column.toLowerCase().replace(/[^a-z0-9]/g, "")
  const keys = Object.keys(row)
  const match = keys.find((key) => key.toLowerCase().replace(/[^a-z0-9]/g, "") === normalised)
  const key = match ?? keys.find((candidate) => candidate.toLowerCase().replace(/[^a-z0-9]/g, "").startsWith(normalised.slice(0, 4)))
  if (!key) return ""
  const value = row[key]
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (typeof value !== "number") return String(value ?? "")
  // The parser works in minor units and basis points, so the preview renders them back
  // in the unit a reader typed rather than showing the stored integer.
  if (key.endsWith("Cents")) return dollars(value)
  if (key.endsWith("Bps")) return `${(value / 100).toFixed(2)}%`
  if (key === "sharesMilli") return (value / 1000).toLocaleString("en-US")
  return value.toLocaleString("en-US")
}
