"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { Panel, Tag } from "@/components/terminal/kit"
import { compactMoney, money, num, pct } from "@/lib/format"
import {
  INCUBATION_LABEL,
  INCUBATION_LIVE,
  INCUBATION_NOTE,
  INCUBATION_STAGES,
  type IncubationRecord,
  type IncubationStage,
} from "@/lib/deals/types"
import { burnReading, canMoveIncubation, runRate } from "@/lib/deals/model"
import { BurnGauge, Field } from "@/components/capital/kit"
import { DragBoard } from "./drag-board"

/**
 * Tab B — the new-build programme.
 *
 * A stage-gated board for new builds. Every new build carries the thing that decides it:
 * the cap it was given against what it has spent, the traction it has earned, and the
 * kill criterion it agreed to be judged by. The burn gauge turns amber past 75% and
 * red past 95%, so a thesis that is running out of room says so before it is asked for
 * more capital.
 *
 * Graduation is a one-click flow that records the spin-out and points at the Books
 * layer, where the company's own set of books is opened. A new build does not open a
 * second kind of company.
 */

export interface IncubationCard extends IncubationRecord {
  burn: ReturnType<typeof burnReading>
  runRate: number
}

export function IncubationLab({
  incubations,
  onMove,
  onSave,
  onDelete,
  onGraduate,
}: {
  incubations: IncubationCard[]
  onMove: (id: string, stage: IncubationStage) => Promise<void> | void
  onSave: (values: Partial<IncubationRecord>, id?: string) => Promise<void> | void
  onDelete: (id: string) => Promise<void> | void
  onGraduate: (id: string) => Promise<void> | void
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const byId = useMemo(() => new Map(incubations.map((row) => [row.id, row])), [incubations])
  const selected = openId ? byId.get(openId) ?? null : null

  const columns = useMemo(
    () =>
      INCUBATION_STAGES.map((stage) => ({
        id: stage,
        label: INCUBATION_LABEL[stage],
        note: INCUBATION_NOTE[stage],
        tone: stage === "sunset" ? ("down" as const) : stage === "spinout" ? ("up" as const) : stage === "first10k" ? ("amber" as const) : ("neutral" as const),
        cards: incubations.filter((row) => row.stage === stage),
      })),
    [incubations],
  )

  const live = incubations.filter((row) => INCUBATION_LIVE.includes(row.stage))
  const deployed = live.reduce((sum, row) => sum + row.spent, 0)
  const caps = live.reduce((sum, row) => sum + row.capitalCap, 0)
  const mrr = live.reduce((sum, row) => sum + row.weeklyMrr, 0)

  return (
    <Panel
      title="New Builds"
      sub={`${live.length} live · ${compactMoney(deployed)} spent of ${compactMoney(caps)} committed · ${compactMoney(mrr)} weekly MRR`}
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setCreating(true)
            setOpenId(null)
          }}
        >
          New build
        </Button>
      }
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 font-mono text-[9.5px] text-muted-foreground">
        <span>Burn is read against the cap: amber past 75%, red past 95%, and a breach is named as one.</span>
        <span>·</span>
        <span>Drag a card one stage at a time, or open it and use the stage control.</span>
      </div>
      <DragBoard
        columns={columns}
        getKey={(row) => row.id}
        canDrop={(key, columnId) => {
          const record = byId.get(key)
          return Boolean(record && canMoveIncubation(record.stage, columnId as IncubationStage))
        }}
        onDrop={(key, columnId) => void onMove(key, columnId as IncubationStage)}
        onOpen={(row) => setOpenId(row.id)}
        renderCard={(row) => <IncubationCardBody record={row} />}
      />

      <IncubationDrawer
        open={Boolean(selected) || creating}
        creating={creating}
        record={selected}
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
        onGraduate={async (id) => {
          await onGraduate(id)
        }}
      />
    </Panel>
  )
}

function IncubationCardBody({ record }: { record: IncubationCard }) {
  return (
    <div className="grid gap-0.5">
      <div className="flex items-start justify-between gap-1">
        <span className="truncate font-medium leading-tight" title={record.name}>
          {record.name}
        </span>
        <Tag tone={record.burn.tone === "breached" || record.burn.tone === "critical" ? "down" : record.burn.tone === "watch" ? "warn" : "up"}>
          {pct(record.burn.ratio, 0)}
        </Tag>
      </div>
      <div className="truncate font-mono text-[9px] text-muted-foreground" title={record.thesis}>
        {record.thesis}
      </div>
      <div className="mt-1">
        <BurnGauge ratio={record.burn.ratio} tone={record.burn.tone} height={4} />
      </div>
      <div className="mt-1 grid grid-cols-2 gap-x-2 font-mono text-[9.5px]">
        <span className="text-muted-foreground">
          Spent <span className="text-foreground">{compactMoney(record.spent)}</span>
        </span>
        <span className="text-muted-foreground">
          Cap <span className="text-foreground">{compactMoney(record.capitalCap)}</span>
        </span>
        <span className="text-muted-foreground">
          MRR/wk <span className="text-foreground">{compactMoney(record.weeklyMrr)}</span>
        </span>
        <span className="text-muted-foreground">
          Users <span className="text-foreground">{num(record.weeklyUsers)}</span>
        </span>
      </div>
      <div className="flex items-center justify-between gap-1 font-mono text-[9px] text-muted-foreground">
        <span className="truncate" title={record.lead}>
          {record.lead}
        </span>
        {record.spunOutCompanyId ? <span className="text-up">spun out</span> : null}
      </div>
    </div>
  )
}

const BLANK: Partial<IncubationRecord> = {
  name: "",
  thesis: "",
  lead: "",
  stage: "concept",
  capitalCap: 250_000,
  spent: 0,
  weeklyMrr: 0,
  weeklyUsers: 0,
  killCriteria: "",
  notes: "",
}

function IncubationDrawer({
  open,
  creating,
  record,
  onClose,
  onSave,
  onDelete,
  onGraduate,
}: {
  open: boolean
  creating: boolean
  record: IncubationCard | null
  onClose: () => void
  onSave: (values: Partial<IncubationRecord>, id?: string) => Promise<void> | void
  onDelete: (id: string) => Promise<void> | void
  onGraduate: (id: string) => Promise<void> | void
}) {
  const base = record ?? (BLANK as IncubationCard)
  const [form, setForm] = useState<Partial<IncubationRecord>>(base)
  const [seenKey, setSeenKey] = useState("")
  const key = record?.id ?? "new"
  if (key !== seenKey && open) {
    setSeenKey(key)
    setForm(record ? { ...record } : { ...BLANK })
  }

  const merged = { ...base, ...form } as IncubationRecord
  const burn = burnReading(Number(merged.spent) || 0, Number(merged.capitalCap) || 0)
  const rr = runRate(Number(merged.weeklyMrr) || 0)
  const set = <K extends keyof IncubationRecord>(field: K, value: IncubationRecord[K]) => setForm((current) => ({ ...current, [field]: value }))

  return (
    <Sheet open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b border-border px-4 py-3">
          <SheetTitle className="text-sm">{creating ? "New build" : merged.name || "New build"}</SheetTitle>
          <SheetDescription className="font-mono text-[10px] text-muted-foreground">
            {creating ? "A thesis, a lead, and the criterion that would kill it." : merged.thesis}
          </SheetDescription>
        </SheetHeader>

        <div className="grid gap-3 p-4">
          <div className="grid gap-1.5 border border-border bg-background/40 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] tracking-[0.14em] text-amber uppercase">Burn against the cap</span>
              <Tag tone={burn.tone === "breached" || burn.tone === "critical" ? "down" : burn.tone === "watch" ? "warn" : "up"}>{burn.label}</Tag>
            </div>
            <BurnGauge ratio={burn.ratio} tone={burn.tone} height={8} />
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[10px]">
              <Reading label="Cap" value={money(Number(merged.capitalCap) || 0)} />
              <Reading label="Spent" value={money(Number(merged.spent) || 0)} />
              <Reading label="Remaining" value={money(burn.remaining)} tone={burn.remaining >= 0 ? undefined : "down"} />
              <Reading label="Annual run rate" value={compactMoney(rr)} />
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="New build name">
              <Input value={String(form.name ?? "")} onChange={(event) => set("name", event.target.value)} className="h-8 font-mono text-xs" placeholder="Yield Ledger" />
            </Field>
            <Field label="Lead">
              <Input value={String(form.lead ?? "")} onChange={(event) => set("lead", event.target.value)} className="h-8 font-mono text-xs" placeholder="Who owns the thesis" />
            </Field>
          </div>

          <Field label="Thesis">
            <Textarea value={String(form.thesis ?? "")} onChange={(event) => set("thesis", event.target.value)} className="min-h-16 text-xs" placeholder="The buyer, the pain, and why this holdco is the right owner" />
          </Field>

          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Stage">
              <Select value={String(form.stage ?? "concept")} onValueChange={(value) => set("stage", value as IncubationStage)}>
                <SelectTrigger className="h-8 w-full font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INCUBATION_STAGES.map((stage) => (
                    <SelectItem key={stage} value={stage}>
                      {INCUBATION_LABEL[stage]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Capital cap">
              <Input type="number" min={0} step={25_000} value={Number(form.capitalCap ?? 0)} onChange={(event) => set("capitalCap", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Spent to date">
              <Input type="number" min={0} step={5_000} value={Number(form.spent ?? 0)} onChange={(event) => set("spent", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Weekly MRR">
              <Input type="number" min={0} step={100} value={Number(form.weeklyMrr ?? 0)} onChange={(event) => set("weeklyMrr", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Weekly users">
              <Input type="number" min={0} step={10} value={Number(form.weeklyUsers ?? 0)} onChange={(event) => set("weeklyUsers", Number(event.target.value) || 0)} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Annual run rate" hint="from weekly MRR">
              <div className="flex h-8 items-center border border-border bg-background/40 px-2 font-mono text-xs tabular-nums">{compactMoney(rr)}</div>
            </Field>
          </div>

          <Field label="Kill criteria">
            <Textarea value={String(form.killCriteria ?? "")} onChange={(event) => set("killCriteria", event.target.value)} className="min-h-14 text-xs" placeholder="The test that ends this thesis, agreed before it started" />
          </Field>

          <Field label="Notes">
            <Textarea value={String(form.notes ?? "")} onChange={(event) => set("notes", event.target.value)} className="min-h-14 text-xs" />
          </Field>

          {record?.spunOutCompanyId ? (
            <div className="border border-up/40 bg-up/[0.06] px-2 py-1.5 font-mono text-[10px] text-up">
              Spun out and recorded as {record.spunOutCompanyId}. Open the Books desk to give {record.name} its own chart of accounts.
            </div>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-2">
            {!creating && record ? (
              <Button size="sm" variant="ghost" className="mr-auto text-down" onClick={() => void onDelete(record.id)}>
                Remove
              </Button>
            ) : null}
            {!creating && record && record.stage !== "sunset" ? (
              <Button
                size="sm"
                variant="outline"
                className={cn(record.spunOutCompanyId ? "border-up/50 text-up" : "")}
                onClick={() => void onGraduate(record.id)}
              >
                {record.spunOutCompanyId ? "Re-record spin-out" : "Graduate to operating company"}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void onSave(form, record?.id)}>
              {creating ? "Add thesis" : "Save thesis"}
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
