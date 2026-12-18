"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { compactMoney, money, pct } from "@/lib/format"
import {
  ACTIVITY_KINDS,
  ACTIVITY_LABEL,
  HEALTH_LABEL,
  LIFECYCLE_LABEL,
  STAGE_LABEL,
  STAGE_TONE,
  WORK_STATUS_LABEL,
  type Account,
  type ActivityEntry,
  type ActivityKind,
  type BoardItem,
  type Contact,
  type Deal,
} from "@/lib/crm/model"
import { isStaleDeal, probabilityOf, staleDays, weightedValue } from "@/lib/crm/math"
import type { CrmSeat } from "@/lib/crm/repo"
import { CompanyChip, DuePill, HealthPill, KindPill, LifecyclePill, OwnerBadge, Pill, ProgressBar, StagePill, TONE_STYLE, ageLabel } from "./ui"

/**
 * The slide-out inspector.
 *
 * One drawer for an account, a deal or a board item, because they are three views of
 * the same relationship: an account's timeline is the deals and notes logged against
 * it, and a deal's timeline is its own entries plus the account's. The quick-log
 * composer is one click from the top, because the point of a drawer is that a person
 * can log a call without leaving the pipeline.
 */

export type InspectorTarget =
  | { kind: "account"; id: string }
  | { kind: "deal"; id: string }
  | { kind: "item"; id: string }
  | null

export function InspectorDrawer({
  target,
  accounts,
  deals,
  contacts,
  activity,
  board,
  seats,
  companies,
  onClose,
  onLogActivity,
  onUpdateDeal,
  onUpdateItem,
  onOpenDeal,
  canEdit,
}: {
  target: InspectorTarget
  accounts: Account[]
  deals: Deal[]
  contacts: Contact[]
  activity: ActivityEntry[]
  board: BoardItem[]
  seats: CrmSeat[]
  companies: { id: string; name: string; code: string }[]
  onClose: () => void
  onLogActivity: (input: Record<string, unknown>) => void
  onUpdateDeal: (id: string, input: Record<string, unknown>) => void
  onUpdateItem: (id: string, input: Record<string, unknown>) => void
  onOpenDeal: (deal: Deal) => void
  canEdit: boolean
}) {
  const seatFor = useMemo(() => new Map(seats.map((seat) => [seat.actorId, seat])), [seats])
  const companyFor = useMemo(() => new Map(companies.map((company) => [company.id, company])), [companies])
  const accountFor = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts])

  const account = target?.kind === "account" ? accounts.find((row) => row.id === target.id) ?? null : null
  const deal = target?.kind === "deal" ? deals.find((row) => row.id === target.id) ?? null : null
  const item = target?.kind === "item" ? board.find((row) => row.id === target.id) ?? null : null

  /** The account a deal or an item hangs off, so one drawer can show both sides. */
  const linkedAccount = account ?? (deal?.accountId ? accountFor.get(deal.accountId) ?? null : null)
  const companyId = account?.companyId ?? deal?.companyId ?? item?.companyId ?? null
  const company = companyId ? companyFor.get(companyId) : undefined

  const dealRows = useMemo(() => {
    if (deal) return [deal]
    if (linkedAccount) return deals.filter((row) => row.accountId === linkedAccount.id)
    return []
  }, [deal, linkedAccount, deals])

  const accountIds = new Set<string>([...(linkedAccount ? [linkedAccount.id] : []), ...dealRows.map((row) => row.accountId).filter((id): id is string => Boolean(id))])
  const dealIds = new Set(dealRows.map((row) => row.id))
  const timeline = useMemo(
    () =>
      activity
        .filter((entry) => (entry.dealId && dealIds.has(entry.dealId)) || (entry.accountId && accountIds.has(entry.accountId)))
        .sort((left, right) => Date.parse(right.at) - Date.parse(left.at)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activity, deal?.id, linkedAccount?.id],
  )
  const relatedTasks = useMemo(
    () =>
      board.filter((row) => {
        if (item) return row.id === item.id
        if (!linkedAccount) return false
        // A board item is linked when it names the account or the company and the
        // account's owner, which is the shape a check-in task is opened with.
        const text = `${row.title} ${row.detail}`.toLowerCase()
        return text.includes(linkedAccount.name.toLowerCase())
      }),
    [board, item, linkedAccount],
  )
  const accountContacts = linkedAccount ? contacts.filter((row) => row.accountId === linkedAccount.id) : []

  const title = account?.name ?? deal?.accountName ?? item?.title ?? "Inspector"
  const open = Boolean(target)

  return (
    <Sheet open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        <SheetHeader className="border-b border-border">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">
              {account ? "Account" : deal ? "Deal" : item ? "Board item" : ""}
            </span>
            {company ? <CompanyChip name={company.name} code={company.code} /> : null}
          </div>
          <SheetTitle className="text-base leading-tight">{title}</SheetTitle>
          <div className="flex flex-wrap items-center gap-1.5">
            {account ? (
              <>
                <LifecyclePill lifecycle={account.lifecycle} />
                <HealthPill health={account.health} />
                <Pill tone="neutral">Score {account.healthScore}</Pill>
              </>
            ) : null}
            {deal ? (
              <>
                <StagePill stage={deal.stage} />
                <Pill tone="neutral">{pct(probabilityOf(deal), 0)}</Pill>
                <Pill tone="neutral">{money(deal.amount)}</Pill>
                {isStaleDeal(deal) ? <Pill tone="down">Stale {staleDays(deal)}d</Pill> : null}
              </>
            ) : null}
            {item ? (
              <>
                <Pill tone={item.status === "blocked" ? "down" : item.status === "done" ? "up" : "warn"}>{WORK_STATUS_LABEL[item.status]}</Pill>
                <Pill tone={item.priority === "critical" ? "down" : item.priority === "high" ? "orange" : "neutral"}>{item.priority}</Pill>
                <DuePill dueDate={item.dueDate} status={item.status} />
              </>
            ) : null}
          </div>
        </SheetHeader>

        <div className="grid gap-3 p-3">
          {account ? (
            <div className="grid grid-cols-2 gap-2 border border-border p-2 text-[11px] sm:grid-cols-3">
              <Figure label="ACV" value={money(account.acv)} />
              <Figure label="ARR" value={money(account.arr)} />
              <Figure label="Renewal" value={account.renewalDate ?? "—"} />
              <Figure label="Segment" value={account.segment || "—"} />
              <Figure label="Industry" value={account.industry || "—"} />
              <div>
                <div className="font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Owner</div>
                <OwnerBadge seat={seatFor.get(account.ownerActorId ?? "")} />
              </div>
              {account.notes ? <p className="col-span-full text-[11px] text-muted-foreground">{account.notes}</p> : null}
            </div>
          ) : null}

          {deal ? (
            <div className="grid grid-cols-2 gap-2 border border-border p-2 text-[11px] sm:grid-cols-3">
              <Figure label="Weighted" value={money(weightedValue(deal))} />
              <Figure label="Close" value={deal.expectedClose ?? "—"} />
              <Figure label="Touched" value={ageLabel(deal.touchedAt)} />
              <div>
                <div className="font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Owner</div>
                <OwnerBadge seat={seatFor.get(deal.ownerActorId ?? "")} />
              </div>
              <div className="col-span-2">
                <div className="font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">Next step</div>
                {canEdit ? (
                  <NextStepInput deal={deal} onSave={(nextStep) => onUpdateDeal(deal.id, { nextStep })} />
                ) : (
                  <span>{deal.nextStep || "—"}</span>
                )}
              </div>
            </div>
          ) : null}

          {item ? (
            <div className="grid gap-2 border border-border p-2 text-[11px]">
              <div>
                <div className="mb-1 flex items-center justify-between font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">
                  <span>Progress</span>
                  <span>{item.progress}%</span>
                </div>
                <ProgressBar value={item.progress} tone={item.status === "blocked" ? "down" : item.status === "done" ? "up" : "warn"} height={5} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <OwnerBadge seat={seatFor.get(item.ownerActorId ?? "")} />
                {item.blockedSince ? <Pill tone="down">blocked {ageLabel(item.blockedSince)}</Pill> : null}
                {item.escalatedAt ? <Pill tone="orange">escalated</Pill> : null}
              </div>
              {item.detail ? <p className="text-muted-foreground">{item.detail}</p> : null}
            </div>
          ) : null}

          {dealRows.length ? (
            <section>
              <SectionHead>Deals</SectionHead>
              <div className="grid gap-1">
                {dealRows.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => onOpenDeal(row)}
                    className="flex items-center justify-between gap-2 border border-border px-2 py-1 text-left hover:border-amber/60"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[11px]">{row.name}</span>
                      <span className="font-mono text-[9px] text-muted-foreground">
                        {STAGE_LABEL[row.stage]} · {compactMoney(row.amount)}
                      </span>
                    </span>
                    <Pill tone={STAGE_TONE[row.stage]}>{pct(probabilityOf(row), 0)}</Pill>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {accountContacts.length ? (
            <section>
              <SectionHead>Contacts</SectionHead>
              <div className="grid gap-1">
                {accountContacts.map((contact) => (
                  <div key={contact.id} className="border border-border px-2 py-1 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{contact.name}</span>
                      <Pill tone="neutral">{contact.role}</Pill>
                    </div>
                    <div className="truncate font-mono text-[9px] text-muted-foreground">
                      {contact.title} · {contact.email}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section>
            <SectionHead>
              Activity timeline <span className="text-muted-foreground">({timeline.length})</span>
            </SectionHead>
            {canEdit ? (
              <QuickLog
                dealId={deal?.id ?? null}
                accountId={linkedAccount?.id ?? null}
                onSubmit={(input) => onLogActivity({ ...input, dealId: deal?.id ?? null, accountId: linkedAccount?.id ?? null })}
              />
            ) : null}
            <ol className="mt-2 grid gap-1">
              {timeline.map((entry) => (
                <li key={entry.id} className="border-l-2 pl-2" style={{ borderColor: TONE_STYLE[activityTone(entry.kind)].color }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9px] tracking-[0.1em] uppercase" style={{ color: TONE_STYLE[activityTone(entry.kind)].color }}>
                      {ACTIVITY_LABEL[entry.kind]}
                    </span>
                    <span className="font-mono text-[9px] text-muted-foreground">{ageLabel(entry.at)}</span>
                  </div>
                  <div className="text-[11px]">{entry.subject || entry.body.slice(0, 60)}</div>
                  {entry.subject && entry.body ? <div className="text-[10px] text-muted-foreground">{entry.body}</div> : null}
                  <div className="font-mono text-[8.5px] text-muted-foreground">
                    {seatFor.get(entry.actorActorId ?? "")?.name ?? "System"}
                    {seatFor.get(entry.actorActorId ?? "")?.kind === "agent" ? <KindPill kind="agent" /> : null}
                  </div>
                </li>
              ))}
              {timeline.length === 0 ? <li className="py-2 text-[11px] text-muted-foreground">No activity logged yet.</li> : null}
            </ol>
          </section>

          {relatedTasks.length ? (
            <section>
              <SectionHead>Linked tasks</SectionHead>
              <div className="grid gap-1">
                {relatedTasks.map((row) => (
                  <div key={row.id} className="flex items-center justify-between gap-2 border border-border px-2 py-1 text-[11px]">
                    <span className="min-w-0 truncate">{row.title}</span>
                    <Pill tone={row.status === "blocked" ? "down" : row.status === "done" ? "up" : "warn"}>{WORK_STATUS_LABEL[row.status]}</Pill>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {item && canEdit ? (
            <section className="flex flex-wrap gap-1">
              <Button size="xs" variant="outline" onClick={() => onUpdateItem(item.id, { progress: Math.min(100, item.progress + 25) })}>
                +25%
              </Button>
              <Button size="xs" variant="outline" onClick={() => onUpdateItem(item.id, { status: "done", progress: 100 })}>
                Mark done
              </Button>
              <Button size="xs" variant="outline" onClick={() => onUpdateItem(item.id, { status: "blocked" })}>
                Block
              </Button>
            </section>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">{label}</div>
      <div className="font-mono tabular-nums">{value}</div>
    </div>
  )
}

function SectionHead({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-1 font-mono text-[9.5px] tracking-[0.16em] text-amber uppercase">{children}</h3>
}

function NextStepInput({ deal, onSave }: { deal: Deal; onSave: (value: string) => void }) {
  const [value, setValue] = useState(deal.nextStep)
  return (
    <div className="flex gap-1">
      <Input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => value !== deal.nextStep && onSave(value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onSave(value)
        }}
        className="h-6 text-[11px]"
        aria-label="Next step"
      />
    </div>
  )
}

function QuickLog({
  dealId,
  accountId,
  onSubmit,
}: {
  dealId: string | null
  accountId: string | null
  onSubmit: (input: Record<string, unknown>) => void
}) {
  const [kind, setKind] = useState<ActivityKind>("call")
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const submit = () => {
    if (!subject.trim() && !body.trim()) return
    onSubmit({ kind, subject: subject.trim(), body: body.trim() })
    setSubject("")
    setBody("")
  }
  return (
    <div className="border border-border p-1.5">
      <div className="mb-1 flex flex-wrap gap-1">
        {ACTIVITY_KINDS.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setKind(value)}
            aria-pressed={kind === value}
            className={`border px-1.5 py-px font-mono text-[9px] tracking-[0.1em] uppercase ${
              kind === value ? "border-amber bg-amber text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {ACTIVITY_LABEL[value]}
          </button>
        ))}
      </div>
      <Input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="What happened" className="mb-1 h-6 text-[11px]" aria-label="Subject" />
      <Textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Detail (optional)" className="mb-1 min-h-12 text-[11px]" aria-label="Detail" />
      <div className="flex items-center justify-between">
        <span className="font-mono text-[8.5px] text-muted-foreground">{dealId ? "Touches the deal" : accountId ? "Account only" : "Pick a record"}</span>
        <Button size="xs" onClick={submit} disabled={!subject.trim() && !body.trim()}>
          Log
        </Button>
      </div>
    </div>
  )
}

function activityTone(kind: ActivityKind) {
  if (kind === "agent") return "violet" as const
  if (kind === "demo") return "orange" as const
  if (kind === "email") return "neutral" as const
  if (kind === "call") return "warn" as const
  return "neutral" as const
}

export { HEALTH_LABEL, LIFECYCLE_LABEL }
