"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { Input } from "@/components/ui/input"
import { Panel, SegTabs } from "@/components/terminal/kit"
import { compactMoney, money } from "@/lib/format"
import {
  HEALTH_LEVELS,
  LIFECYCLE_LABEL,
  LIFECYCLE_STAGES,
  type Account,
  type Contact,
  type Deal,
  type HealthLevel,
} from "@/lib/crm/model"
import { isAtRiskRenewal } from "@/lib/crm/math"
import type { CrmSeat } from "@/lib/crm/repo"
import { DuePill, HealthPill, KindPill, LifecyclePill, OwnerBadge, Pill } from "./ui"

/**
 * The accounts directory.
 *
 * A dense, colour-coded table that is editable in place: a status pill, a health
 * reading, an ACV or a renewal date is one click from the row, not a modal away.
 * The point of the desk is that the owner can correct a record while reading it.
 *
 * Grouping is a real re-grouping of the same rows — by company, lifecycle or owner
 * — with a subtotal per group, so the same list reads three ways without a second
 * table.
 */

export type AccountGrouping = "company" | "lifecycle" | "owner"

export function AccountsDirectory({
  accounts,
  contacts,
  deals,
  seats,
  companies,
  onOpen,
  onUpdate,
  canEdit,
}: {
  accounts: Account[]
  contacts: Contact[]
  deals: Deal[]
  seats: CrmSeat[]
  companies: { id: string; name: string; code: string }[]
  onOpen: (account: Account) => void
  onUpdate: (id: string, input: Record<string, unknown>) => void
  canEdit: boolean
}) {
  const [grouping, setGrouping] = useState<AccountGrouping>("company")
  const [query, setQuery] = useState("")
  const [editing, setEditing] = useState<{ id: string; field: string } | null>(null)

  const seatFor = useMemo(() => new Map(seats.map((seat) => [seat.actorId, seat])), [seats])
  const companyFor = useMemo(() => new Map(companies.map((company) => [company.id, company])), [companies])
  const contactCount = useMemo(() => {
    const counts = new Map<string, number>()
    for (const contact of contacts) counts.set(contact.accountId, (counts.get(contact.accountId) ?? 0) + 1)
    return counts
  }, [contacts])
  const openValue = useMemo(() => {
    const values = new Map<string, number>()
    for (const deal of deals) {
      if (!deal.accountId) continue
      if (deal.stage === "won" || deal.stage === "lost") continue
      values.set(deal.accountId, (values.get(deal.accountId) ?? 0) + deal.amount)
    }
    return values
  }, [deals])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return accounts
    return accounts.filter((account) =>
      `${account.name} ${account.segment} ${account.industry} ${LIFECYCLE_LABEL[account.lifecycle]} ${seatFor.get(account.ownerActorId ?? "")?.name ?? ""}`
        .toLowerCase()
        .includes(needle),
    )
  }, [accounts, query, seatFor])

  const groups = useMemo(() => {
    const buckets = new Map<string, { label: string; rows: Account[] }>()
    for (const account of filtered) {
      const key =
        grouping === "company" ? account.companyId : grouping === "lifecycle" ? account.lifecycle : (account.ownerActorId ?? "unassigned")
      const label =
        grouping === "company"
          ? (companyFor.get(account.companyId)?.name ?? account.companyId)
          : grouping === "lifecycle"
            ? LIFECYCLE_LABEL[account.lifecycle]
            : (seatFor.get(account.ownerActorId ?? "")?.name ?? "Unassigned")
      const bucket = buckets.get(key) ?? { label, rows: [] }
      bucket.rows.push(account)
      buckets.set(key, bucket)
    }
    return [...buckets.entries()]
      .map(([key, value]) => ({ key, ...value }))
      .sort((left, right) => right.rows.reduce((sum, row) => sum + row.arr, 0) - left.rows.reduce((sum, row) => sum + row.arr, 0))
  }, [filtered, grouping, companyFor, seatFor])

  const cycle = (account: Account, field: string, values: string[]) => {
    const index = values.indexOf(String((account as unknown as Record<string, unknown>)[field] ?? ""))
    const next = values[(index + 1) % values.length]
    onUpdate(account.id, { [field]: next })
  }

  return (
    <Panel
      title="Accounts and contacts"
      sub={`${accounts.length} accounts · ${contacts.length} contacts · grouped by ${grouping}`}
      bodyClassName="p-0"
      action={
        <div className="flex flex-wrap items-center gap-1">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter accounts"
            className="h-6 w-36 text-[10px]"
            aria-label="Filter accounts"
          />
          <SegTabs
            value={grouping}
            onChange={(value) => setGrouping(value)}
            options={[
              { value: "company", label: "Company" },
              { value: "lifecycle", label: "Lifecycle" },
              { value: "owner", label: "Owner" },
            ]}
          />
        </div>
      }
    >
      <div className="max-h-[36rem] overflow-auto">
        <table className="w-full border-collapse text-[11px]">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="text-[9px] tracking-[0.12em] text-amber uppercase">
              <th className="border-b border-border px-2 py-1 text-left font-medium">Account</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Lifecycle</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Health</th>
              <th className="border-b border-border px-2 py-1 text-right font-medium">Score</th>
              <th className="border-b border-border px-2 py-1 text-right font-medium">ACV</th>
              <th className="border-b border-border px-2 py-1 text-right font-medium">ARR</th>
              <th className="border-b border-border px-2 py-1 text-right font-medium">Open</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Renewal</th>
              <th className="border-b border-border px-2 py-1 text-left font-medium">Owner</th>
              <th className="border-b border-border px-2 py-1 text-right font-medium">Contacts</th>
            </tr>
          </thead>
          {groups.map((group) => {
            const arr = group.rows.reduce((sum, row) => sum + row.arr, 0)
            return (
              <tbody key={group.key}>
                <tr className="bg-accent/30">
                  <td colSpan={10} className="border-y border-border px-2 py-1 font-mono text-[9.5px] tracking-[0.12em] text-muted-foreground uppercase">
                    {group.label} <span className="text-amber">· {group.rows.length}</span> · {compactMoney(arr)} ARR
                  </td>
                </tr>
                {group.rows.map((account) => {
                  const seat = seatFor.get(account.ownerActorId ?? "")
                  const risk = isAtRiskRenewal(account)
                  return (
                    <tr key={account.id} className="group border-b border-border/40 hover:bg-accent/20">
                      <td className="max-w-[16rem] px-2 py-1">
                        <button type="button" className="truncate text-left hover:text-amber" onClick={() => onOpen(account)}>
                          {account.name}
                        </button>
                        <div className="truncate font-mono text-[8.5px] text-muted-foreground">{account.segment}</div>
                      </td>
                      <td className="px-2 py-1">
                        {canEdit ? (
                          <LifecyclePill lifecycle={account.lifecycle} onClick={() => cycle(account, "lifecycle", [...LIFECYCLE_STAGES])} />
                        ) : (
                          <LifecyclePill lifecycle={account.lifecycle} />
                        )}
                      </td>
                      <td className="px-2 py-1">
                        {canEdit ? (
                          <HealthPill health={account.health} onClick={() => cycle(account, "health", [...HEALTH_LEVELS])} />
                        ) : (
                          <HealthPill health={account.health} />
                        )}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {editing?.id === account.id && editing.field === "healthScore" && canEdit ? (
                          <InlineNumber
                            value={account.healthScore}
                            onCommit={(value) => {
                              onUpdate(account.id, { healthScore: value })
                              setEditing(null)
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            className={cn(
                              "font-mono tabular-nums",
                              account.healthScore >= 70 ? "text-up" : account.healthScore >= 45 ? "text-amber" : "text-down",
                            )}
                            onClick={() => canEdit && setEditing({ id: account.id, field: "healthScore" })}
                            title={canEdit ? "Click to edit" : undefined}
                          >
                            {account.healthScore}
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {editing?.id === account.id && editing.field === "acv" && canEdit ? (
                          <InlineNumber
                            value={account.acv}
                            onCommit={(value) => {
                              onUpdate(account.id, { acv: value })
                              setEditing(null)
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            className="font-mono tabular-nums"
                            onClick={() => canEdit && setEditing({ id: account.id, field: "acv" })}
                            title={canEdit ? "Click to edit" : undefined}
                          >
                            {compactMoney(account.acv)}
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {editing?.id === account.id && editing.field === "arr" && canEdit ? (
                          <InlineNumber
                            value={account.arr}
                            onCommit={(value) => {
                              onUpdate(account.id, { arr: value })
                              setEditing(null)
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            className="font-mono tabular-nums"
                            onClick={() => canEdit && setEditing({ id: account.id, field: "arr" })}
                            title={canEdit ? "Click to edit" : undefined}
                          >
                            {compactMoney(account.arr)}
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-1 text-right font-mono tabular-nums text-muted-foreground">
                        {openValue.get(account.id) ? compactMoney(openValue.get(account.id) ?? 0) : "—"}
                      </td>
                      <td className="px-2 py-1">
                        {editing?.id === account.id && editing.field === "renewalDate" && canEdit ? (
                          <InlineDate
                            value={account.renewalDate ?? ""}
                            onCommit={(value) => {
                              onUpdate(account.id, { renewalDate: value || null })
                              setEditing(null)
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => canEdit && setEditing({ id: account.id, field: "renewalDate" })}
                            title={canEdit ? "Click to edit" : undefined}
                          >
                            {account.renewalDate ? (
                              <Pill tone={risk ? "down" : "neutral"}>{account.renewalDate.slice(2)}</Pill>
                            ) : (
                              <span className="font-mono text-[9.5px] text-muted-foreground">—</span>
                            )}
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-1">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => {
                              const options = seats.map((row) => row.actorId)
                              const index = options.indexOf(account.ownerActorId ?? "")
                              const next = options[(index + 1) % Math.max(1, options.length)]
                              onUpdate(account.id, { ownerActorId: next })
                            }}
                            title="Click to hand to the next seat"
                          >
                            <OwnerBadge seat={seat} />
                          </button>
                        ) : (
                          <OwnerBadge seat={seat} />
                        )}
                      </td>
                      <td className="px-2 py-1 text-right font-mono text-[9.5px] text-muted-foreground">{contactCount.get(account.id) ?? 0}</td>
                    </tr>
                  )
                })}
              </tbody>
            )
          })}
        </table>
        {filtered.length === 0 ? <p className="px-3 py-6 text-center text-muted-foreground">No account matches that filter.</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-2 py-1 font-mono text-[9px] text-muted-foreground">
        <span>Click a pill, a score or an amount to edit in place.</span>
        <KindPill kind="human" /> <span>person</span>
        <KindPill kind="agent" /> <span>agent</span>
        <HealthPill health={"watch" as HealthLevel} />
        <DuePill dueDate={null} />
      </div>
    </Panel>
  )
}

function InlineNumber({ value, onCommit }: { value: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  return (
    <Input
      autoFocus
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => onCommit(Number(draft) || 0)}
      onKeyDown={(event) => {
        if (event.key === "Enter") onCommit(Number(draft) || 0)
      }}
      className="ml-auto h-5 w-20 text-right font-mono text-[10px]"
      aria-label="Value"
    />
  )
}

function InlineDate({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value)
  return (
    <Input
      autoFocus
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => onCommit(draft)}
      onKeyDown={(event) => {
        if (event.key === "Enter") onCommit(draft)
      }}
      placeholder="2027-01-31"
      className="h-5 w-24 font-mono text-[10px]"
      aria-label="Renewal date"
    />
  )
}

export { money }
