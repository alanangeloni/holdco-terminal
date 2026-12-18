"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { Meter, Panel, Tag, TermTable } from "@/components/terminal/kit"
import { compactMoney, money, pct } from "@/lib/format"
import {
  ACQUISITION_LABEL,
  ACQUISITION_LIVE,
  ACQUISITION_NOTE,
  ACQUISITION_STAGES,
  DILIGENCE_KEYS,
  DILIGENCE_LABEL,
  DILIGENCE_NOTE,
  type AcquisitionStage,
  type DealRecord,
  type DiligenceKey,
} from "@/lib/deals/types"
import { canMoveAcquisition, dealScore, diligenceProgress, underwrite, underwritingVerdict } from "@/lib/deals/model"
import { gradeFor } from "@/lib/capital/model"
import { Field, GradeBadge, Verdict } from "@/components/capital/kit"
import { DragBoard } from "./drag-board"

/**
 * Tab A — the niche SaaS acquisition pipeline.
 *
 * A drag-and-drop kanban over the seven stages, with a table view of the same rows.
 * Every card carries the readings an acquisition committee wants before it opens the
 * drawer: the niche, ARR, EBITDA, churn, the asking price and the multiple it implies,
 * the owner, and the deal score.
 *
 * The drawer is the underwriting desk for one target: a live calculator on the
 * structure (price, seller paper, debt, interest, growth, margin, exit), the diligence
 * checklist with its progress bar, and the notes. Every figure in the drawer is
 * computed by the same model the route uses, so what a reader drags is what the
 * server would have written.
 */

export interface DealCard extends DealRecord {
  progress: ReturnType<typeof diligenceProgress>
}

export function DealBoard({
  deals,
  targetIrr,
  targetRoic,
  onMove,
  onSave,
  onDelete,
  onDiligence,
}: {
  deals: DealCard[]
  targetIrr: number
  targetRoic: number
  onMove: (id: string, stage: AcquisitionStage) => Promise<void> | void
  onSave: (values: Partial<DealRecord>, id?: string) => Promise<void> | void
  onDelete: (id: string) => Promise<void> | void
  onDiligence: (id: string, key: DiligenceKey, done: boolean) => Promise<void> | void
}) {
  const [view, setView] = useState<"board" | "table">("board")
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const byId = useMemo(() => new Map(deals.map((deal) => [deal.id, deal])), [deals])
  const selected = openId ? byId.get(openId) ?? null : null

  const columns = useMemo(
    () =>
      ACQUISITION_STAGES.map((stage) => ({
        id: stage,
        label: ACQUISITION_LABEL[stage],
        note: ACQUISITION_NOTE[stage],
        tone: stage === "passed" ? ("down" as const) : stage === "integrated" ? ("up" as const) : stage === "loi" || stage === "closing" ? ("amber" as const) : ("neutral" as const),
        cards: deals.filter((deal) => deal.stage === stage),
      })),
    [deals],
  )

  const live = deals.filter((deal) => ACQUISITION_LIVE.includes(deal.stage))
  const pipelineValue = live.reduce((sum, deal) => sum + deal.askingPrice, 0)
  const weightedArr = live.reduce((sum, deal) => sum + deal.arr, 0)

  return (
    <Panel
      title="Niche SaaS acquisition pipeline"
      sub={`${live.length} live · ${compactMoney(pipelineValue)} of asking price · ${compactMoney(weightedArr)} of ARR under review`}
      action={
        <div className="flex items-center gap-1">
          <div className="flex border border-border">
            {(["board", "table"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setView(option)}
                aria-pressed={view === option}
                className={cn(
                  "px-2 py-1 font-mono text-[9.5px] tracking-[0.1em] uppercase",
                  view === option ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setCreating(true)
              setOpenId(null)
            }}
          >
            New target
          </Button>
        </div>
      }
    >
      {view === "board" ? (
        <DragBoard
          columns={columns}
          getKey={(deal) => deal.id}
          canDrop={(key, columnId) => {
            const deal = byId.get(key)
            return Boolean(deal && canMoveAcquisition(deal.stage, columnId as AcquisitionStage))
          }}
          onDrop={(key, columnId) => void onMove(key, columnId as AcquisitionStage)}
          onOpen={(deal) => setOpenId(deal.id)}
          renderCard={(deal) => <DealCardBody deal={deal} />}
        />
      ) : (
        <div className="border border-border">
          <TermTable
            rows={deals}
            empty="No targets on the pipeline."
            getKey={(deal) => deal.id}
            dense
            exportName="acquisition-pipeline"
            onRow={(deal) => setOpenId(deal.id)}
            search={{ placeholder: "Find a target, a niche or an owner", keys: (deal) => `${deal.name} ${deal.niche} ${deal.owner}` }}
            columns={[
              { key: "name", header: "Target", render: (deal) => <span className="truncate">{deal.name}</span>, sort: (deal) => deal.name },
              { key: "niche", header: "Niche", render: (deal) => <span className="text-muted-foreground">{deal.niche}</span> },
              { key: "stage", header: "Stage", render: (deal) => <Tag tone={deal.stage === "passed" ? "down" : deal.stage === "integrated" ? "up" : "neutral"}>{ACQUISITION_LABEL[deal.stage]}</Tag>, sort: (deal) => deal.stage },
              { key: "arr", header: "ARR", align: "right", render: (deal) => <span className="font-mono tabular-nums">{compactMoney(deal.arr)}</span>, sort: (deal) => deal.arr },
              { key: "ebitda", header: "EBITDA", align: "right", render: (deal) => <span className="font-mono tabular-nums">{compactMoney(deal.ebitda)}</span>, sort: (deal) => deal.ebitda },
              { key: "churn", header: "Churn", align: "right", render: (deal) => <span className="font-mono tabular-nums">{pct(deal.churn, 2)}</span>, sort: (deal) => deal.churn },
              { key: "price", header: "Asking", align: "right", render: (deal) => <span className="font-mono tabular-nums">{compactMoney(deal.askingPrice)}</span>, sort: (deal) => deal.askingPrice },
              {
                key: "mult",
                header: "EBITDA x",
                align: "right",
                render: (deal) => <span className="font-mono tabular-nums">{deal.ebitda > 0 ? `${(deal.askingPrice / deal.ebitda).toFixed(1)}x` : "—"}</span>,
                sort: (deal) => (deal.ebitda > 0 ? deal.askingPrice / deal.ebitda : 0),
              },
              { key: "owner", header: "Owner", render: (deal) => deal.owner },
              { key: "score", header: "Deal score", align: "right", render: (deal) => <GradeBadge grade={gradeFor(deal.score)} score={deal.score} />, sort: (deal) => deal.score },
            ]}
          />
        </div>
      )}

      <DealDrawer
        open={Boolean(selected) || creating}
        creating={creating}
        deal={selected}
        targetIrr={targetIrr}
        targetRoic={targetRoic}
        onClose={() => {
          setOpenId(null)
          setCreating(false)
        }}
        onSave={async (values, id) => {
          await onSave(values, id)
          if (!id) setCreating(false)
        }}
        onDelete={async (id) => {
          await onDelete(id)
          setOpenId(null)
        }}
        onDiligence={onDiligence}
      />
    </Panel>
  )
}

function DealCardBody({ deal }: { deal: DealCard }) {
  const ebitdaMultiple = deal.ebitda > 0 ? deal.askingPrice / deal.ebitda : null
  const arrMultiple = deal.arr > 0 ? deal.askingPrice / deal.arr : null
  return (
    <div className="grid gap-0.5">
      <div className="flex items-start justify-between gap-1">
        <span className="truncate font-medium leading-tight" title={deal.name}>
          {deal.name}
        </span>
        <GradeBadge grade={gradeFor(deal.score)} score={deal.score} size="sm" />
      </div>
      <div className="truncate font-mono text-[9px] text-muted-foreground" title={deal.niche}>
        {deal.niche}
      </div>
      <div className="mt-0.5 grid grid-cols-2 gap-x-2 font-mono text-[9.5px]">
        <span className="text-muted-foreground">
          ARR <span className="text-foreground">{compactMoney(deal.arr)}</span>
        </span>
        <span className="text-muted-foreground">
          EBITDA <span className="text-foreground">{compactMoney(deal.ebitda)}</span>
        </span>
        <span className="text-muted-foreground">
          Churn <span className="text-foreground">{pct(deal.churn, 2)}</span>
        </span>
        <span className="text-muted-foreground">
          Ask <span className="text-foreground">{compactMoney(deal.askingPrice)}</span>
        </span>
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[9px] text-muted-foreground">
        <span>
          {ebitdaMultiple === null ? "—" : `${ebitdaMultiple.toFixed(1)}x EBITDA`}
          {arrMultiple === null ? "" : ` · ${arrMultiple.toFixed(2)}x ARR`}
        </span>
        <span className="truncate" title={deal.owner}>
          {deal.owner}
        </span>
      </div>
      <div className="mt-1">
        <Meter value={deal.progress.ratio * 100} tone={deal.progress.ratio === 1 ? "up" : "warn"} height={3} title={`${deal.progress.done} of ${deal.progress.total} diligence lines`} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The drawer                                                         */
/* ------------------------------------------------------------------ */

const BLANK_DEAL: Partial<DealRecord> = {
  name: "",
  niche: "",
  stage: "sourced",
  arr: 0,
  ebitda: 0,
  churn: 0.015,
  askingPrice: 0,
  owner: "",
  sellerFinancingPct: 0.15,
  debtPct: 0.45,
  interestRate: 0.0875,
  arrGrowth: 0.1,
  marginExpansion: 0.01,
  exitMultiple: 6,
  holdYears: 5,
  diligence: { financial: false, tech: false, legal: false, concentration: false, churn: false },
  notes: "",
}

function DealDrawer({
  open,
  creating,
  deal,
  targetIrr,
  targetRoic,
  onClose,
  onSave,
  onDelete,
  onDiligence,
}: {
  open: boolean
  creating: boolean
  deal: DealCard | null
  targetIrr: number
  targetRoic: number
  onClose: () => void
  onSave: (values: Partial<DealRecord>, id?: string) => Promise<void> | void
  onDelete: (id: string) => Promise<void> | void
  onDiligence: (id: string, key: DiligenceKey, done: boolean) => Promise<void> | void
}) {
  const base = deal ?? (BLANK_DEAL as DealCard)
  const [form, setForm] = useState<Partial<DealRecord>>(base)
  const [seenKey, setSeenKey] = useState<string>("")
  const key = deal?.id ?? "new"
  if (key !== seenKey && open) {
    setSeenKey(key)
    setForm(deal ? { ...deal } : { ...BLANK_DEAL })
  }

  const merged = { ...base, ...form } as DealRecord
  const reading = underwrite(merged)
  const verdict = underwritingVerdict(reading, targetIrr, targetRoic)
  const progress = diligenceProgress(merged)
  const score = dealScore(merged)

  const set = <K extends keyof DealRecord>(field: K, value: DealRecord[K]) => setForm((current) => ({ ...current, [field]: value }))

  return (
    <Sheet open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b border-border px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <SheetTitle className="text-sm">{creating ? "New acquisition target" : merged.name || "Target"}</SheetTitle>
              <SheetDescription className="font-mono text-[10px] text-muted-foreground">
                {creating ? "Sourced is the right place to start. The price can be argued once it is on the board." : merged.niche}
              </SheetDescription>
            </div>
            <GradeBadge grade={gradeFor(score)} score={score} size="lg" />
          </div>
        </SheetHeader>

        <div className="grid gap-3 p-4">
          {!creating ? (
            <div className="grid gap-1.5 border border-border bg-background/40 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] tracking-[0.14em] text-amber uppercase">Acquisition payback & IRR</span>
                <Verdict beats={verdict.beats} />
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[10px] sm:grid-cols-4">
                <Reading label="Equity cheque" value={money(reading.equity)} />
                <Reading label="Cash-on-cash" value={`${reading.cashOnCash.toFixed(2)}x`} tone={reading.cashOnCash >= 1 ? "up" : "down"} />
                <Reading label="IRR" value={reading.irr === null ? "—" : pct(reading.irr, 1)} tone={verdict.irrPass ? "up" : "down"} />
                <Reading label="Payback" value={reading.paybackYears === null ? "—" : `${reading.paybackYears.toFixed(1)}y`} />
                <Reading label="Entry EBITDA x" value={`${reading.entryMultiple.toFixed(1)}x`} />
                <Reading label="Entry ARR x" value={`${reading.entryArrMultiple.toFixed(2)}x`} />
                <Reading label="Exit proceeds" value={compactMoney(reading.exitProceeds)} />
                <Reading label="Annual interest" value={compactMoney(reading.annualInterest)} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-1 font-mono text-[9px] text-muted-foreground">
                <span>
                  IRR hurdle <span className={verdict.irrPass ? "text-up" : "text-down"}>{pct(targetIrr, 0)}</span>
                </span>
                <span>
                  ROIC hurdle <span className={verdict.roicPass ? "text-up" : "text-down"}>{pct(targetRoic, 0)}</span>
                </span>
                <span>Both must clear, or the deal fails.</span>
              </div>
            </div>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Target name">
              <Input value={String(form.name ?? "")} onChange={(event) => set("name", event.target.value)} className="h-8 font-mono text-xs" placeholder="Meridian Queue" />
            </Field>
            <Field label="Niche / vertical">
              <Input value={String(form.niche ?? "")} onChange={(event) => set("niche", event.target.value)} className="h-8 font-mono text-xs" placeholder="Scheduling for dental groups" />
            </Field>
            <Field label="Owner">
              <Input value={String(form.owner ?? "")} onChange={(event) => set("owner", event.target.value)} className="h-8 font-mono text-xs" placeholder="Who carries it" />
            </Field>
            <Field label="Stage">
              <Select value={String(form.stage ?? "sourced")} onValueChange={(value) => set("stage", value as AcquisitionStage)}>
                <SelectTrigger className="h-8 w-full font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACQUISITION_STAGES.map((stage) => (
                    <SelectItem key={stage} value={stage}>
                      {ACQUISITION_LABEL[stage]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="ARR">
              <Input type="number" min={0} value={Number(form.arr ?? 0)} onChange={(event) => set("arr", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="EBITDA / SDE">
              <Input type="number" min={0} value={Number(form.ebitda ?? 0)} onChange={(event) => set("ebitda", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Churn" hint="monthly, decimal">
              <Input type="number" min={0} max={0.2} step={0.001} value={Number(form.churn ?? 0)} onChange={(event) => set("churn", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Asking price">
              <Input type="number" min={0} step={25_000} value={Number(form.askingPrice ?? 0)} onChange={(event) => set("askingPrice", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Seller financing" hint="share of price">
              <Input type="number" min={0} max={1} step={0.05} value={Number(form.sellerFinancingPct ?? 0)} onChange={(event) => set("sellerFinancingPct", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Debt" hint="share of price">
              <Input type="number" min={0} max={1} step={0.05} value={Number(form.debtPct ?? 0)} onChange={(event) => set("debtPct", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
          </div>

          <div className="grid gap-2 sm:grid-cols-4">
            <Field label="Interest rate">
              <Input type="number" min={0} max={0.4} step={0.0025} value={Number(form.interestRate ?? 0)} onChange={(event) => set("interestRate", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="ARR growth">
              <Input type="number" min={-0.5} max={1} step={0.005} value={Number(form.arrGrowth ?? 0)} onChange={(event) => set("arrGrowth", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Margin expansion">
              <Input type="number" min={-0.2} max={0.5} step={0.005} value={Number(form.marginExpansion ?? 0)} onChange={(event) => set("marginExpansion", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Exit multiple">
              <Input type="number" min={0.5} max={20} step={0.5} value={Number(form.exitMultiple ?? 6)} onChange={(event) => set("exitMultiple", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
          </div>

          {!creating ? (
            <div className="grid gap-1.5 border border-border p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] tracking-[0.14em] text-amber uppercase">Diligence checklist</span>
                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                  {progress.done}/{progress.total}
                </span>
              </div>
              <Meter value={progress.ratio * 100} tone={progress.ratio === 1 ? "up" : "warn"} />
              <div className="grid gap-1">
                {DILIGENCE_KEYS.map((key) => (
                  <label key={key} className="flex items-start gap-2 border border-border/60 px-1.5 py-1" title={DILIGENCE_NOTE[key]}>
                    <input
                      type="checkbox"
                      checked={Boolean(merged.diligence?.[key])}
                      onChange={(event) => {
                        if (deal) void onDiligence(deal.id, key, event.target.checked)
                        else set("diligence", { ...(merged.diligence ?? {}), [key]: event.target.checked })
                      }}
                      className="mt-0.5 accent-amber"
                    />
                    <span className="grid gap-0">
                      <span className="text-[11px]">{DILIGENCE_LABEL[key]}</span>
                      <span className="font-mono text-[9px] text-muted-foreground">{DILIGENCE_NOTE[key]}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          <Field label="Notes">
            <Textarea value={String(form.notes ?? "")} onChange={(event) => set("notes", event.target.value)} className="min-h-20 text-xs" placeholder="The one thing that decides this deal" />
          </Field>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-2">
            {!creating && deal ? (
              <Button size="sm" variant="ghost" className="mr-auto text-down" onClick={() => void onDelete(deal.id)}>
                Remove
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void onSave(form, deal?.id)}>
              {creating ? "Add to pipeline" : "Save target"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Reading({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", tone === "up" ? "text-up" : tone === "down" ? "text-down" : "")}>{value}</span>
    </div>
  )
}
