"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Panel } from "@/components/terminal/kit"
import { compactMoney, money, pct } from "@/lib/format"
import {
  DEAL_STAGES,
  OPEN_STAGES,
  STAGE_LABEL,
  STAGE_PROBABILITY,
  STAGE_TONE,
  isOpenStage,
  type Account,
  type Deal,
  type DealStage,
} from "@/lib/crm/model"
import { isStaleDeal, staleDays, weightedValue } from "@/lib/crm/math"
import type { CrmSeat } from "@/lib/crm/repo"
import { CompanyChip, DuePill, HealthPill, OwnerBadge, Pill, ProgressBar, TONE_STYLE, ageLabel } from "./ui"

/**
 * The pipeline board.
 *
 * Two views over one set of rows: a drag-and-drop board and a dense table. The drop
 * is a real write — `onMove` posts the new stage and the server answers with the row
 * — so a card cannot sit in a column the database does not agree with.
 *
 * Column headers carry the three figures the owner asked for: the count, the raw
 * value, and the weighted value at the stage's probability. The weighted column is
 * the one that matters: it is what the pipeline is actually worth.
 */

export type PipelineView = "board" | "table"

const STAGE_COLUMNS: DealStage[] = [...OPEN_STAGES, "won", "lost"]

export function PipelineBoard({
  deals,
  accounts,
  seats,
  companies,
  view,
  onOpen,
  onMove,
  onQuickAdd,
  canEdit,
}: {
  deals: Deal[]
  accounts: Account[]
  seats: CrmSeat[]
  companies: { id: string; name: string; code: string }[]
  view: PipelineView
  onOpen: (deal: Deal) => void
  onMove: (id: string, stage: DealStage) => void
  onQuickAdd: (stage: DealStage) => void
  canEdit: boolean
}) {
  const seatFor = useMemo(() => new Map(seats.map((seat) => [seat.actorId, seat])), [seats])
  const companyFor = useMemo(() => new Map(companies.map((company) => [company.id, company])), [companies])
  const accountFor = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts])
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<DealStage | null>(null)

  const byStage = useMemo(() => {
    const map = new Map<DealStage, Deal[]>()
    for (const stage of STAGE_COLUMNS) map.set(stage, [])
    for (const deal of deals) map.get(deal.stage)?.push(deal)
    // A stale card sorts to the top of its column, because that is the one the owner
    // needs to see without scrolling.
    for (const rows of map.values()) rows.sort((left, right) => Number(isStaleDeal(right)) - Number(isStaleDeal(left)) || right.amount - left.amount)
    return map
  }, [deals])

  const header = (stage: DealStage) => {
    const rows = byStage.get(stage) ?? []
    const value = rows.reduce((sum, deal) => sum + Math.max(0, deal.amount), 0)
    const weighted = rows.reduce((sum, deal) => sum + weightedValue(deal), 0)
    const tone = STAGE_TONE[stage]
    return (
      <div className="border-b border-border px-2 py-1.5" style={{ borderTop: `2px solid ${TONE_STYLE[tone].color}` }}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-[10px] tracking-[0.14em] uppercase" style={{ color: TONE_STYLE[tone].color }}>
            {STAGE_LABEL[stage]}
          </span>
          <span className="font-mono text-[9.5px] text-muted-foreground">{rows.length}</span>
        </div>
        <div className="mt-0.5 flex items-baseline justify-between gap-2 font-mono text-[10px]">
          <span className="tabular-nums">{compactMoney(value)}</span>
          <span className="tabular-nums text-muted-foreground" title="Weighted by stage probability">
            {compactMoney(weighted)} w
          </span>
        </div>
        <div className="mt-0.5 font-mono text-[8.5px] tracking-[0.1em] text-muted-foreground uppercase">
          {pct(STAGE_PROBABILITY[stage], 0)} probability
        </div>
      </div>
    )
  }

  if (view === "table") {
    return <PipelineTable deals={deals} seatFor={seatFor} companyFor={companyFor} accountFor={accountFor} onOpen={onOpen} />
  }

  return (
    <div className="grid gap-1.5 xl:grid-cols-7" role="list" aria-label="Deal pipeline">
      {STAGE_COLUMNS.map((stage) => {
        const rows = byStage.get(stage) ?? []
        const isOver = over === stage
        return (
          <section
            key={stage}
            role="listitem"
            aria-label={STAGE_LABEL[stage]}
            className={cn("flex min-h-[12rem] min-w-0 flex-col border border-border bg-card", isOver && "border-amber")}
            onDragOver={(event) => {
              if (!canEdit) return
              event.preventDefault()
              setOver(stage)
            }}
            onDragLeave={() => setOver((current) => (current === stage ? null : current))}
            onDrop={(event) => {
              event.preventDefault()
              setOver(null)
              const id = event.dataTransfer.getData("text/crm-deal") || dragging
              setDragging(null)
              if (!canEdit || !id) return
              const deal = deals.find((row) => row.id === id)
              if (!deal || deal.stage === stage) return
              onMove(id, stage)
            }}
          >
            {header(stage)}
            <div className="flex-1 space-y-1 p-1">
              {rows.map((deal) => (
                <DealCard
                  key={deal.id}
                  deal={deal}
                  seat={seatFor.get(deal.ownerActorId ?? "")}
                  company={companyFor.get(deal.companyId)}
                  account={deal.accountId ? accountFor.get(deal.accountId) : undefined}
                  draggable={canEdit}
                  onDragStart={() => setDragging(deal.id)}
                  onOpen={() => onOpen(deal)}
                />
              ))}
              {rows.length === 0 ? (
                <p className="px-1 py-3 text-center font-mono text-[9.5px] text-muted-foreground">No deals</p>
              ) : null}
            </div>
            {canEdit ? (
              <button
                type="button"
                onClick={() => onQuickAdd(stage)}
                className="border-t border-border px-2 py-1 text-left font-mono text-[9.5px] tracking-[0.1em] text-muted-foreground uppercase hover:text-amber"
              >
                + Quick add deal
              </button>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}

function DealCard({
  deal,
  seat,
  company,
  account,
  draggable,
  onDragStart,
  onOpen,
}: {
  deal: Deal
  seat: CrmSeat | undefined
  company: { id: string; name: string; code: string } | undefined
  account: Account | undefined
  draggable: boolean
  onDragStart: () => void
  onOpen: () => void
}) {
  const stale = isStaleDeal(deal)
  const probability = Math.round((deal.probability || STAGE_PROBABILITY[deal.stage]) * 100)
  return (
    <article
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/crm-deal", deal.id)
        event.dataTransfer.effectAllowed = "move"
        onDragStart()
      }}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onOpen()
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`${deal.accountName} · ${deal.name}`}
      className={cn(
        "cursor-grab border border-border/70 bg-background/60 p-1.5 transition-colors hover:border-amber/60 active:cursor-grabbing",
        stale && "border-down/50",
      )}
    >
      <div className="flex items-start justify-between gap-1">
        <span className="min-w-0 flex-1 truncate text-[11px] leading-tight">{deal.accountName}</span>
        <span className="shrink-0 font-mono text-[10px] tabular-nums">{compactMoney(deal.amount)}</span>
      </div>
      <div className="truncate font-mono text-[9.5px] text-muted-foreground">{deal.name}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {company ? (
          <span className="font-mono text-[8.5px] tracking-[0.1em] text-muted-foreground uppercase" title={company.name}>
            {company.code}
          </span>
        ) : null}
        <Pill tone={stale ? "down" : "neutral"} title={`${probability}% probability`}>
          {probability}%
        </Pill>
        {stale ? (
          <Pill tone="down" title="Untouched past the stale threshold">
            Stale {staleDays(deal)}d
          </Pill>
        ) : null}
      </div>
      {account ? (
        <div className="mt-1">
          <ProgressBar value={account.healthScore} tone={account.health === "healthy" ? "up" : account.health === "watch" ? "warn" : "down"} />
        </div>
      ) : null}
      <div className="mt-1 flex items-center justify-between gap-1">
        <OwnerBadge seat={seat} compact />
        {isOpenStage(deal.stage) ? (
          <DuePill dueDate={deal.expectedClose} />
        ) : (
          <Pill tone={deal.stage === "won" ? "up" : "down"}>{deal.closedAt ? `closed ${ageLabel(deal.closedAt)}` : STAGE_LABEL[deal.stage]}</Pill>
        )}
      </div>
      {deal.nextStep ? (
        <div className="mt-1 truncate font-mono text-[9px] text-muted-foreground" title={deal.nextStep}>
          → {deal.nextStep}
        </div>
      ) : null}
      <div className="mt-0.5 font-mono text-[8.5px] text-muted-foreground/70">touched {ageLabel(deal.touchedAt)}</div>
    </article>
  )
}

function PipelineTable({
  deals,
  seatFor,
  companyFor,
  accountFor,
  onOpen,
}: {
  deals: Deal[]
  seatFor: Map<string, CrmSeat>
  companyFor: Map<string, { id: string; name: string; code: string }>
  accountFor: Map<string, Account>
  onOpen: (deal: Deal) => void
}) {
  const sorted = [...deals].sort((left, right) => {
    const order = DEAL_STAGES.indexOf(left.stage) - DEAL_STAGES.indexOf(right.stage)
    return order || right.amount - left.amount
  })
  return (
    <Panel title="Every deal" sub={`${deals.length} lines · sorted by stage, then value`} bodyClassName="p-0">
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full border-collapse text-[11px]">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="text-[9px] tracking-[0.12em] text-amber uppercase">
              <th className="border-b border-border px-2 py-1 text-left font-medium">Account</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Deal</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Stage</th>
              <th className="border-b border-border px-2 py-1 text-right font-medium">Value</th>
              <th className="border-b border-border px-2 py-1 text-right font-medium">Weighted</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Owner</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Close</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Touched</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((deal) => {
              const stale = isStaleDeal(deal)
              const company = companyFor.get(deal.companyId)
              const account = deal.accountId ? accountFor.get(deal.accountId) : undefined
              return (
                <tr
                  key={deal.id}
                  className="cursor-pointer border-b border-border/40 hover:bg-accent/40"
                  onClick={() => onOpen(deal)}
                >
                  <td className="px-2 py-1">
                    <div className="flex items-center gap-1">
                      <span className="truncate">{deal.accountName}</span>
                      {company ? <span className="font-mono text-[8.5px] text-muted-foreground">{company.code}</span> : null}
                      {account ? <HealthPill health={account.health} /> : null}
                    </div>
                  </td>
                  <td className="max-w-[14rem] truncate px-2 py-1 text-muted-foreground">{deal.name}</td>
                  <td className="px-2 py-1">
                    <Pill tone={STAGE_TONE[deal.stage]}>{STAGE_LABEL[deal.stage]}</Pill>
                  </td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{money(deal.amount)}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums text-muted-foreground">{money(weightedValue(deal))}</td>
                  <td className="px-2 py-1">
                    <OwnerBadge seat={seatFor.get(deal.ownerActorId ?? "")} />
                  </td>
                  <td className="px-2 py-1">
                    {isOpenStage(deal.stage) ? <DuePill dueDate={deal.expectedClose} /> : <Pill tone={deal.stage === "won" ? "up" : "down"}>{STAGE_LABEL[deal.stage]}</Pill>}
                  </td>
                  <td className="px-2 py-1 font-mono text-[9.5px] text-muted-foreground">
                    {stale ? <span className="text-down">{ageLabel(deal.touchedAt)}</span> : ageLabel(deal.touchedAt)}
                  </td>
                </tr>
              )
            })}
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-2 py-6 text-center text-muted-foreground">
                  No deals in this scope.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

/** The inline quick-add that sits under every column. */
export function QuickAddDeal({
  stage,
  companies,
  seats,
  accounts,
  defaultCompanyId,
  onClose,
  onSubmit,
}: {
  stage: DealStage
  companies: { id: string; name: string; code: string }[]
  seats: CrmSeat[]
  accounts: Account[]
  defaultCompanyId: string | null
  onClose: () => void
  onSubmit: (input: Record<string, unknown>) => void
}) {
  const [name, setName] = useState("")
  const [accountName, setAccountName] = useState("")
  const [amount, setAmount] = useState("")
  const [companyId, setCompanyId] = useState(defaultCompanyId ?? companies[0]?.id ?? "")
  const [owner, setOwner] = useState("")
  const [close, setClose] = useState("")

  const submit = () => {
    if (!name.trim() || !accountName.trim()) return
    onSubmit({
      companyId,
      name: name.trim(),
      accountName: accountName.trim(),
      stage,
      amount: Number(amount) || 0,
      ownerActorId: owner || undefined,
      expectedClose: close || null,
    })
    onClose()
  }

  return (
    <div className="border border-amber/40 bg-card p-2">
      <div className="mb-1 font-mono text-[9.5px] tracking-[0.12em] text-amber uppercase">New deal · {STAGE_LABEL[stage]}</div>
      <div className="grid gap-1">
        <Input value={accountName} onChange={(event) => setAccountName(event.target.value)} placeholder="Account" className="h-6 text-[11px]" aria-label="Account" />
        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Deal name" className="h-6 text-[11px]" aria-label="Deal name" />
        <div className="flex gap-1">
          <Input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Value" inputMode="numeric" className="h-6 flex-1 font-mono text-[11px]" aria-label="Value" />
          <Input value={close} onChange={(event) => setClose(event.target.value)} placeholder="Close" className="h-6 w-20 font-mono text-[11px]" aria-label="Expected close" />
        </div>
        <select value={companyId} onChange={(event) => setCompanyId(event.target.value)} className="h-6 border border-border bg-background px-1 font-mono text-[10px]" aria-label="Company">
          {companies.map((company) => (
            <option key={company.id} value={company.id}>
              {company.code} · {company.name}
            </option>
          ))}
        </select>
        <select value={owner} onChange={(event) => setOwner(event.target.value)} className="h-6 border border-border bg-background px-1 font-mono text-[10px]" aria-label="Owner">
          <option value="">Me</option>
          {seats.map((seat) => (
            <option key={seat.actorId} value={seat.actorId}>
              {seat.kind === "agent" ? "◆" : "●"} {seat.name}
            </option>
          ))}
        </select>
        <div className="flex gap-1">
          <Button size="xs" onClick={submit} disabled={!name.trim() || !accountName.trim()}>
            Add
          </Button>
          <Button size="xs" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
      {accounts.length ? <div className="mt-1 font-mono text-[8.5px] text-muted-foreground">{accounts.length} known accounts</div> : null}
    </div>
  )
}

export { CompanyChip, isOpenStage }
