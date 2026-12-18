"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { dollars } from "./kit"
import {
  LIQUIDITY_BUCKETS,
  VENTURE_INSTRUMENTS,
  VENTURE_STAGES,
  VENTURE_STATUSES,
  type LiquidityBucket,
} from "@/lib/investments/types"
import type { PublicRow, VentureRow } from "./use-portfolio"

/**
 * The holding editor, for both liquid and venture rows.
 *
 * One sheet with two shapes rather than two near-identical sheets: the fields differ,
 * the mechanics do not. It edits the row's own facts — shares, cost, instrument,
 * stage, check — and leaves the *mark* to the mark form, so a correction to a share
 * count can never be mistaken for a revaluation.
 */

export type HoldingKind = "public" | "venture"

export function HoldingDrawer({
  kind,
  row,
  open,
  onOpenChange,
  onSave,
  onDelete,
}: {
  kind: HoldingKind
  row: PublicRow | VentureRow | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (values: Record<string, unknown>) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        {kind === "public" ? (
          <PublicBody row={row as PublicRow | null} onSave={onSave} onDelete={onDelete} onOpenChange={onOpenChange} />
        ) : (
          <VentureBody row={row as VentureRow | null} onSave={onSave} onDelete={onDelete} onOpenChange={onOpenChange} />
        )}
      </SheetContent>
    </Sheet>
  )
}

function Footer({ busy, onCancel, onSave, onDelete }: { busy: boolean; onCancel: () => void; onSave: () => void; onDelete?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
      <div>{onDelete ? <Button type="button" size="sm" variant="ghost" className="text-down" onClick={onDelete} disabled={busy}>Delete</Button> : null}</div>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="sm" onClick={onSave} disabled={busy}>
          {busy ? "Saving" : "Save"}
        </Button>
      </div>
    </div>
  )
}

function PublicBody({
  row,
  onSave,
  onDelete,
  onOpenChange,
}: {
  row: PublicRow | null
  onSave: (values: Record<string, unknown>) => Promise<void>
  onDelete?: () => Promise<void>
  onOpenChange: (open: boolean) => void
}) {
  const [ticker, setTicker] = useState(row?.ticker ?? "")
  const [name, setName] = useState(row?.name ?? "")
  const [shares, setShares] = useState((((row?.sharesMilli ?? 0) / 1000) || 0).toString())
  const [avgCost, setAvgCost] = useState(((row?.avgCostCents ?? 0) / 100).toFixed(2))
  const [dividend, setDividend] = useState(((row?.dividendPerShareCents ?? 0) / 100).toFixed(2))
  const [custodian, setCustodian] = useState(row?.custodian ?? "")
  const [account, setAccount] = useState(row?.account ?? "")
  const [liquidity, setLiquidity] = useState<LiquidityBucket>(row?.liquidity ?? "t1")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave({
        id: row?.id,
        ticker,
        name: name || ticker,
        sharesMilli: Math.round((Number(shares.replace(/[^0-9.\-]/g, "")) || 0) * 1000),
        avgCostCents: Math.round((Number(avgCost.replace(/[^0-9.\-]/g, "")) || 0) * 100),
        dividendPerShareCents: Math.round((Number(dividend.replace(/[^0-9.\-]/g, "")) || 0) * 100),
        custodian,
        account,
        liquidity,
      })
      onOpenChange(false)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SheetHeader className="border-b border-border px-4 py-3">
        <div className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">Public equities · {row ? "edit" : "new"}</div>
        <SheetTitle className="text-base font-medium">{row ? `${row.ticker} · ${row.name}` : "New public holding"}</SheetTitle>
        <SheetDescription className="text-xs">
          {row ? `Marked ${dollars(row.markCents)} on ${row.markAt} · ${row.markSource}` : "Shares, cost and income. The mark itself is set from the public sleeve."}
        </SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-2">
            <Text label="Ticker" value={ticker} onChange={setTicker} />
            <Text label="Name" value={name} onChange={setName} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Text label="Shares" value={shares} onChange={setShares} />
            <Text label="Average cost ($)" value={avgCost} onChange={setAvgCost} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Text label="Dividend / share ($)" value={dividend} onChange={setDividend} />
            <label className="grid gap-1">
              <span className="text-[10px] tracking-[0.14em] text-amber uppercase">Liquidity</span>
              <Select value={liquidity} onValueChange={(value) => setLiquidity(value as LiquidityBucket)}>
                <SelectTrigger className="w-full font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LIQUIDITY_BUCKETS.map((bucket) => (
                    <SelectItem key={bucket.id} value={bucket.id}>
                      {bucket.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Text label="Custodian" value={custodian} onChange={setCustodian} />
            <Text label="Account" value={account} onChange={setAccount} />
          </div>
          {error ? <p className="border border-down/40 bg-down/10 px-2 py-1.5 font-mono text-[10.5px] text-down">{error}</p> : null}
        </div>
      </div>
      <Footer busy={busy} onCancel={() => onOpenChange(false)} onSave={() => void save()} onDelete={onDelete ? () => void onDelete() : undefined} />
    </>
  )
}

function VentureBody({
  row,
  onSave,
  onDelete,
  onOpenChange,
}: {
  row: VentureRow | null
  onSave: (values: Record<string, unknown>) => Promise<void>
  onDelete?: () => Promise<void>
  onOpenChange: (open: boolean) => void
}) {
  const [name, setName] = useState(row?.name ?? "")
  const [instrument, setInstrument] = useState(row?.instrument ?? "safe")
  const [stage, setStage] = useState(row?.stage ?? "seed")
  const [status, setStatus] = useState(row?.status ?? "active")
  const [check, setCheck] = useState(((row?.checkSizeCents ?? 0) / 100).toFixed(0))
  const [ownership, setOwnership] = useState(((row?.ownershipBps ?? 0) / 100).toFixed(2))
  const [cap, setCap] = useState(((row?.valuationCapCents ?? 0) / 100).toFixed(0))
  const [postMoney, setPostMoney] = useState(((row?.postMoneyCents ?? 0) / 100).toFixed(0))
  const [proRata, setProRata] = useState(row?.proRataRights ?? false)
  const [lead, setLead] = useState(row?.leadInvestor ?? "")
  const [vintage, setVintage] = useState(String(row?.vintageYear ?? new Date().getUTCFullYear()))
  const [notes, setNotes] = useState(row?.notes ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave({
        id: row?.id,
        name,
        instrument,
        stage,
        status,
        checkSizeCents: Math.round((Number(check.replace(/[^0-9.\-]/g, "")) || 0) * 100),
        ownershipBps: Math.round((Number(ownership.replace(/[^0-9.\-]/g, "")) || 0) * 100),
        valuationCapCents: Math.round((Number(cap.replace(/[^0-9.\-]/g, "")) || 0) * 100),
        postMoneyCents: Math.round((Number(postMoney.replace(/[^0-9.\-]/g, "")) || 0) * 100),
        proRataRights: proRata,
        leadInvestor: lead,
        vintageYear: Number(vintage.replace(/[^0-9]/g, "")) || new Date().getUTCFullYear(),
        notes,
      })
      onOpenChange(false)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SheetHeader className="border-b border-border px-4 py-3">
        <div className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">Angel & venture · {row ? "edit" : "new"}</div>
        <SheetTitle className="text-base font-medium">{row ? row.name : "New venture holding"}</SheetTitle>
        <SheetDescription className="text-xs">
          {row ? `Marked ${dollars(row.currentMarkCents)} · ${row.markBasis} · ${row.markedAt}` : "The real venture fields: instrument, stage, check, cap, ownership."}
        </SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div className="grid gap-3">
          <Text label="Company" value={name} onChange={setName} />
          <div className="grid grid-cols-2 gap-2">
            <Picker label="Instrument" value={instrument} onChange={(value) => setInstrument(value as typeof instrument)} options={VENTURE_INSTRUMENTS} />
            <Picker label="Stage" value={stage} onChange={(value) => setStage(value as typeof stage)} options={VENTURE_STAGES} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Picker label="Status" value={status} onChange={(value) => setStatus(value as typeof status)} options={VENTURE_STATUSES} />
            <Text label="Vintage" value={vintage} onChange={setVintage} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Text label="Check size ($)" value={check} onChange={setCheck} />
            <Text label="Ownership (%)" value={ownership} onChange={setOwnership} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Text label="Valuation cap ($)" value={cap} onChange={setCap} />
            <Text label="Post-money ($)" value={postMoney} onChange={setPostMoney} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Text label="Lead investor" value={lead} onChange={setLead} />
            <label className="grid gap-1">
              <span className="text-[10px] tracking-[0.14em] text-amber uppercase">Pro-rata rights</span>
              <button
                type="button"
                onClick={() => setProRata((value) => !value)}
                aria-pressed={proRata}
                className={`h-8 border px-2 font-mono text-[10px] tracking-wider uppercase ${proRata ? "border-amber bg-amber/10 text-amber" : "border-border text-muted-foreground"}`}
              >
                {proRata ? "Yes" : "No"}
              </button>
            </label>
          </div>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-[0.14em] text-amber uppercase">Notes</span>
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="min-h-16 font-mono text-xs" />
          </label>
          {error ? <p className="border border-down/40 bg-down/10 px-2 py-1.5 font-mono text-[10.5px] text-down">{error}</p> : null}
        </div>
      </div>
      <Footer busy={busy} onCancel={() => onOpenChange(false)} onSave={() => void save()} onDelete={onDelete ? () => void onDelete() : undefined} />
    </>
  )
}

function Text({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-1">
      <span className="text-[10px] tracking-[0.14em] text-amber uppercase">{label}</span>
      <Input value={value} onChange={(event) => onChange(event.target.value)} className="h-8 font-mono text-xs" />
    </label>
  )
}

function Picker<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: T
  onChange: (value: T) => void
  options: { id: T; label: string }[]
}) {
  return (
    <label className="grid gap-1">
      <span className="text-[10px] tracking-[0.14em] text-amber uppercase">{label}</span>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger className="w-full font-mono text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  )
}
