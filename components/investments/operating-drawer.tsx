"use client"

import { useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { dollars, multiple } from "./kit"
import { FORMULAS, type FormulaKind, type ValuationMethod } from "@/lib/investments/types"
import type { OperatingRow } from "./use-portfolio"

/**
 * The operating-company editor.
 *
 * A slide-out rather than an inline form, because changing a valuation method is a
 * deliberate act with a consequence for the whole NAV: it deserves the room to show
 * what the mark will become before it is saved.
 *
 * The preview is computed here from the same arithmetic the server uses, so the
 * figure in the preview and the figure after saving are the same number.
 */

const METHOD_COPY: Record<ValuationMethod, string> = {
  formula: "Recalculated from the close: ARR, EBITDA, revenue or net assets times a multiple.",
  round: "The post-money of the last priced round, times the holdco's pro-rata ownership.",
  manual: "An explicit mark on a 100% basis. Use it for a day-one incubation or a stale private name.",
}

export function OperatingDrawer({
  row,
  open,
  onOpenChange,
  onSave,
  onDelete,
}: {
  row: OperatingRow | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (patch: Record<string, unknown>) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  const [method, setMethod] = useState<ValuationMethod>(row?.method ?? "formula")
  const [formula, setFormula] = useState<FormulaKind>(row?.formula ?? "arr_multiple")
  const [multipleX, setMultipleX] = useState(((row?.multipleBps ?? 0) / 10_000).toFixed(2))
  const [arr, setArr] = useState(((row?.arrCents ?? 0) / 100).toFixed(0))
  const [ebitda, setEbitda] = useState(((row?.ebitdaCents ?? 0) / 100).toFixed(0))
  const [revenue, setRevenue] = useState(((row?.revenueCents ?? 0) / 100).toFixed(0))
  const [book, setBook] = useState(((row?.bookCents ?? 0) / 100).toFixed(0))
  const [postMoney, setPostMoney] = useState(((row?.postMoneyCents ?? 0) / 100).toFixed(0))
  const [manualMark, setManualMark] = useState(((row?.manualMarkCents ?? 0) / 100).toFixed(0))
  const [note, setNote] = useState(row?.note ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!row) return null

  const ownership = row.ownershipBps / 10_000
  const number = (value: string) => Number(value.replace(/[^0-9.\-]/g, "")) || 0

  const preview = (() => {
    const cash = row.cashCents
    const debt = row.debtCents
    if (method === "round") return Math.round(number(postMoney) * 100)
    if (method === "manual") return Math.round(number(manualMark) * 100)
    if (formula === "book") return Math.round(number(book) * 100)
    const base =
      formula === "arr_multiple"
        ? number(arr) * 100
        : formula === "ebitda_multiple"
          ? number(ebitda) * 100
          : number(revenue) * 100
    return Math.round(base * number(multipleX)) + cash - debt
  })()
  const ownerShare = Math.max(0, Math.round(preview * ownership))

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave({
        method,
        formula,
        multipleBps: Math.round(number(multipleX) * 10_000),
        arrCents: Math.round(number(arr) * 100),
        ebitdaCents: Math.round(number(ebitda) * 100),
        revenueCents: Math.round(number(revenue) * 100),
        bookCents: Math.round(number(book) * 100),
        postMoneyCents: Math.round(number(postMoney) * 100),
        manualMarkCents: Math.round(number(manualMark) * 100),
        note,
      })
      onOpenChange(false)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!onDelete) return
    setBusy(true)
    setError(null)
    try {
      await onDelete()
      onOpenChange(false)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-4 py-3">
          <div className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">Valuation · {row.stage}</div>
          <SheetTitle className="text-base font-medium">{row.name}</SheetTitle>
          <SheetDescription className="text-xs">
            {(row.ownershipBps / 100).toFixed(2)}% owned · current mark {dollars(row.mark.ownerCents)} · {row.description}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <div className="grid gap-3">
            <label className="grid gap-1">
              <span className="text-[10px] tracking-[0.14em] text-amber uppercase">Valuation method</span>
              <Select value={method} onValueChange={(value) => setMethod(value as ValuationMethod)}>
                <SelectTrigger className="w-full font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="formula">Formula mark</SelectItem>
                  <SelectItem value="round">Last priced round</SelectItem>
                  <SelectItem value="manual">Manual / cost mark</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground">{METHOD_COPY[method]}</p>
            </label>

            {method === "formula" ? (
              <>
                <label className="grid gap-1">
                  <span className="text-[10px] tracking-[0.14em] text-amber uppercase">Formula</span>
                  <Select value={formula} onValueChange={(value) => setFormula(value as FormulaKind)}>
                    <SelectTrigger className="w-full font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FORMULAS.map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                {formula !== "book" ? (
                  <Field label="Multiple (×)" value={multipleX} onChange={setMultipleX} hint={`${multiple(Math.round(number(multipleX) * 10_000))}`} />
                ) : null}
                {formula === "arr_multiple" ? <Field label="ARR ($)" value={arr} onChange={setArr} hint="Annual recurring revenue on a 100% basis." /> : null}
                {formula === "ebitda_multiple" ? <Field label="TTM EBITDA ($)" value={ebitda} onChange={setEbitda} hint="Trailing twelve months of operating income." /> : null}
                {formula === "revenue_multiple" ? <Field label="TTM revenue ($)" value={revenue} onChange={setRevenue} hint="Trailing twelve months of revenue." /> : null}
                {formula === "book" ? <Field label="Net assets ($)" value={book} onChange={setBook} hint="Equity on the balance sheet." /> : null}
              </>
            ) : null}

            {method === "round" ? (
              <Field label="Last post-money ($)" value={postMoney} onChange={setPostMoney} hint="On a 100% basis. The owner's share is applied after." />
            ) : null}

            {method === "manual" ? <Field label="Manual mark ($)" value={manualMark} onChange={setManualMark} hint="Equity value on a 100% basis." /> : null}

            <label className="grid gap-1">
              <span className="text-[10px] tracking-[0.14em] text-amber uppercase">Valuation note</span>
              <Input value={note} onChange={(event) => setNote(event.target.value)} className="h-8 font-mono text-xs" placeholder="What this mark rests on" />
            </label>

            <div className="border border-dashed border-border px-2 py-1.5">
              <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Preview</div>
              <div className="mt-1 grid gap-1 font-mono text-[10.5px]">
                <Row label="Equity (100%)" value={dollars(preview)} />
                <Row label="HoldCo share" value={dollars(ownerShare)} />
                <Row label="Ownership" value={`${(row.ownershipBps / 100).toFixed(2)}%`} />
              </div>
              <p className="mt-1 text-[10px] text-muted-foreground">
                The company&rsquo;s own cash is inside the mark and its debt is netted out, so neither is counted again in the cash or debt sleeves.
              </p>
            </div>

            {row.history.length ? (
              <div>
                <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Mark history</div>
                <div className="mt-1 flex flex-col">
                  {row.history.slice(0, 6).map((mark) => (
                    <div key={mark.id} className="flex items-baseline justify-between gap-2 border-b border-border/60 py-0.5 font-mono text-[10px] last:border-b-0">
                      <span className="text-muted-foreground">{mark.at}</span>
                      <span className="tabular-nums">{dollars(mark.valueCents)}</span>
                      <span className="w-14 text-right text-[9px] tracking-wide text-muted-foreground uppercase">{mark.basis}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {error ? <p className="border border-down/40 bg-down/10 px-2 py-1.5 font-mono text-[10.5px] text-down">{error}</p> : null}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
          <div>
            {onDelete ? (
              <Button type="button" size="sm" variant="ghost" className="text-down" onClick={() => void remove()} disabled={busy}>
                Delete
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={() => void save()} disabled={busy}>
              {busy ? "Saving" : "Save mark"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Field({ label, value, onChange, hint }: { label: string; value: string; onChange: (value: string) => void; hint?: string }) {
  return (
    <label className="grid gap-1">
      <span className="text-[10px] tracking-[0.14em] text-amber uppercase">{label}</span>
      <Input value={value} onChange={(event) => onChange(event.target.value)} inputMode="decimal" className="h-8 font-mono text-xs" />
      {hint ? <span className="text-[10px] text-muted-foreground">{hint}</span> : null}
    </label>
  )
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", tone === "up" ? "text-up" : tone === "down" ? "text-down" : "")}>{value}</span>
    </div>
  )
}
