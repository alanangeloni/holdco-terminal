"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { TermHBar, usePalette } from "@/components/charts/charts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { Empty, Num, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { compactMoney, dayLabel, money, pct } from "@/lib/format"
import { LEDGER_KINDS, LEDGER_KIND_LABEL, LEDGER_STATUS_LABEL, LEDGER_STATUSES, type LedgerKind, type LedgerRow, type LedgerStatus } from "@/lib/capital/types"
import { annualInterest, netCashFlow, principalRepaid } from "@/lib/capital/model"
import { Field } from "./kit"

/**
 * The cash sweep, dividend and intercompany ledger.
 *
 * Upstream is money coming home: a sweep of operating cash, a dividend on an
 * interest. Downstream is money going out: a loan the holdco writes, or a capital
 * injection it makes. The table is the record; the drawer is where one entry is
 * created or edited. Every figure in the summary strip is computed from the rows
 * below it, so the strip cannot drift from the ledger.
 */

export interface LedgerFormValues {
  kind: LedgerKind
  direction: "upstream" | "downstream"
  counterparty: string
  companyId: string | null
  principal: number
  rate: number
  balance: number
  status: LedgerStatus
  effectiveDate: string
  note: string
}

const BLANK: LedgerFormValues = {
  kind: "sweep",
  direction: "upstream",
  counterparty: "",
  companyId: null,
  principal: 0,
  rate: 0,
  balance: 0,
  status: "settled",
  effectiveDate: new Date().toISOString().slice(0, 10),
  note: "",
}

export function LedgerPanel({
  ledger,
  companies,
  year,
  onSave,
  onDelete,
}: {
  ledger: LedgerRow[]
  companies: { id: string; name: string }[]
  year: number
  onSave: (values: LedgerFormValues, id?: string) => Promise<void> | void
  onDelete: (id: string) => Promise<void> | void
}) {
  const palette = usePalette()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<LedgerRow | null>(null)
  const [form, setForm] = useState<LedgerFormValues>(BLANK)
  const [busy, setBusy] = useState(false)

  const swept = useMemo(
    () => ledger.filter((row) => row.kind === "sweep" && row.direction === "upstream" && row.status !== "scheduled").reduce((sum, row) => sum + row.principal, 0),
    [ledger],
  )
  const dividends = useMemo(
    () => ledger.filter((row) => row.kind === "dividend" && row.direction === "upstream" && row.status !== "scheduled").reduce((sum, row) => sum + row.principal, 0),
    [ledger],
  )
  const downstream = useMemo(
    () => ledger.filter((row) => row.direction === "downstream" && row.status === "active").reduce((sum, row) => sum + row.balance, 0),
    [ledger],
  )
  const interest = useMemo(
    () => ledger.filter((row) => row.direction === "downstream" && row.status === "active").reduce((sum, row) => sum + annualInterest(row), 0),
    [ledger],
  )

  const flowChart = useMemo(
    () =>
      ledger
        .filter((row) => row.status !== "scheduled")
        .reduce<{ name: string; value: number }[]>((rows, row) => {
          const found = rows.find((entry) => entry.name === LEDGER_KIND_LABEL[row.kind])
          if (found) found.value += row.principal
          else rows.push({ name: LEDGER_KIND_LABEL[row.kind], value: row.principal })
          return rows
        }, [])
        .sort((a, b) => b.value - a.value),
    [ledger],
  )

  const startNew = () => {
    setEditing(null)
    setForm(BLANK)
    setOpen(true)
  }

  const startEdit = (row: LedgerRow) => {
    setEditing(row)
    setForm({
      kind: row.kind,
      direction: row.direction,
      counterparty: row.counterparty,
      companyId: row.companyId,
      principal: row.principal,
      rate: row.rate,
      balance: row.balance,
      status: row.status,
      effectiveDate: row.effectiveDate,
      note: row.note,
    })
    setOpen(true)
  }

  const save = async () => {
    setBusy(true)
    try {
      await onSave(form, editing?.id)
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title="Cash sweeps, dividends & intercompany"
      sub="Upstream is money coming home; downstream is money the holdco has out. Balances and interest are computed from the rows."
      action={
        <Button size="sm" variant="outline" onClick={startNew}>
          New entry
        </Button>
      }
    >
      <div className="grid gap-2">
        <StatStrip className="grid-cols-2 xl:grid-cols-5">
          <Stat label="Swept upstream" value={<span className="font-mono tabular-nums">{compactMoney(swept)}</span>} sub={`settled in ${year}`} />
          <Stat label="Dividends" value={<span className="font-mono tabular-nums">{compactMoney(dividends)}</span>} sub={`distributed in ${year}`} />
          <Stat label="Out downstream" value={<span className="font-mono tabular-nums">{compactMoney(downstream)}</span>} sub="active balances" />
          <Stat label="Interest owed in" value={<span className="font-mono tabular-nums">{compactMoney(interest)}</span>} sub="annual, on the active book" />
          <Stat label="Net flow" value={<Num value={netCashFlow(ledger, year)} signed />} sub="up less down" />
        </StatStrip>

        <div className="grid gap-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="border border-border">
            <TermTable
              rows={ledger}
              empty="No ledger entries yet."
              getKey={(row) => row.id}
              dense
              exportName="capital-ledger"
              search={{ placeholder: "Find a company or a note", keys: (row) => `${row.counterparty} ${row.note} ${row.kind}` }}
              onRow={startEdit}
              columns={[
                { key: "date", header: "Date", render: (row) => <span className="font-mono text-[10px]">{dayLabel(row.effectiveDate)}</span>, sort: (row) => row.effectiveDate },
                {
                  key: "kind",
                  header: "Entry",
                  render: (row) => (
                    <div>
                      <div>{LEDGER_KIND_LABEL[row.kind]}</div>
                      <div className="font-mono text-[9.5px] text-muted-foreground">{row.direction === "upstream" ? "upstream" : "downstream"}</div>
                    </div>
                  ),
                  sort: (row) => row.kind,
                },
                { key: "party", header: "Company", render: (row) => row.counterparty, sort: (row) => row.counterparty },
                {
                  key: "principal",
                  header: "Principal",
                  align: "right",
                  render: (row) => <span className="font-mono tabular-nums">{money(row.principal)}</span>,
                  sort: (row) => row.principal,
                },
                {
                  key: "rate",
                  header: "Rate",
                  align: "right",
                  render: (row) => <span className="font-mono tabular-nums text-muted-foreground">{row.rate > 0 ? pct(row.rate, 2) : "—"}</span>,
                  sort: (row) => row.rate,
                },
                {
                  key: "balance",
                  header: "Balance",
                  align: "right",
                  render: (row) => (
                    <span className={cn("font-mono tabular-nums", row.direction === "downstream" && row.status === "active" ? "text-amber" : "text-muted-foreground")}>
                      {row.direction === "downstream" ? money(row.balance) : "—"}
                    </span>
                  ),
                  sort: (row) => row.balance,
                },
                {
                  key: "interest",
                  header: "Interest / yr",
                  align: "right",
                  render: (row) => <span className="font-mono tabular-nums">{row.rate > 0 && row.direction === "downstream" ? money(annualInterest(row)) : "—"}</span>,
                  sort: (row) => annualInterest(row),
                },
                {
                  key: "status",
                  header: "Status",
                  render: (row) => (
                    <Tag tone={row.status === "settled" ? "up" : row.status === "scheduled" ? "warn" : "neutral"}>{LEDGER_STATUS_LABEL[row.status]}</Tag>
                  ),
                  sort: (row) => row.status,
                },
                {
                  key: "act",
                  header: "",
                  align: "right",
                  csv: false,
                  render: (row) => (
                    <div className="flex justify-end gap-1">
                      <Button size="xs" variant="ghost" onClick={(event) => { event.stopPropagation(); startEdit(row) }}>
                        Edit
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-down"
                        onClick={(event) => {
                          event.stopPropagation()
                          void onDelete(row.id)
                        }}
                      >
                        Del
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          </div>
          <div className="border border-border p-2">
            <div className="mb-1 font-mono text-[10px] tracking-[0.16em] text-amber uppercase">By entry type</div>
            {flowChart.length ? (
              <TermHBar
                data={flowChart.map((row, index) => ({ ...row, color: palette[(index + 1) % palette.length] }))}
                perPointColors
                moneyAxis
                height="h-44"
              />
            ) : (
              <Empty>Nothing has moved yet.</Empty>
            )}
            <div className="mt-1 border-t border-border pt-1 font-mono text-[9.5px] text-muted-foreground">
              A scheduled entry has not moved. A settled sweep has no balance; a loan keeps its own.
            </div>
          </div>
        </div>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border px-4 py-3">
            <SheetTitle className="text-sm">{editing ? "Edit ledger entry" : "New ledger entry"}</SheetTitle>
            <SheetDescription className="font-mono text-[10px] text-muted-foreground">
              A sweep or a dividend comes up. A loan or an injection goes down, with a rate and a balance.
            </SheetDescription>
          </SheetHeader>
          <div className="grid gap-2.5 p-4">
            <Field label="Entry type">
              <Select value={form.kind} onValueChange={(value) => setForm({ ...form, kind: value as LedgerKind })}>
                <SelectTrigger className="h-8 w-full font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEDGER_KINDS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {LEDGER_KIND_LABEL[kind]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Direction">
              <Select
                value={form.direction}
                onValueChange={(value) => setForm({ ...form, direction: value as "upstream" | "downstream" })}
              >
                <SelectTrigger className="h-8 w-full font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="upstream">Upstream — into the holdco</SelectItem>
                  <SelectItem value="downstream">Downstream — out to a company</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Company">
              <Select
                value={form.companyId ?? "none"}
                onValueChange={(value) => {
                  const company = companies.find((row) => row.id === value)
                  setForm({ ...form, companyId: value === "none" ? null : value, counterparty: company?.name ?? form.counterparty })
                }}
              >
                <SelectTrigger className="h-8 w-full font-mono text-xs">
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Not a company</SelectItem>
                  {companies.map((company) => (
                    <SelectItem key={company.id} value={company.id}>
                      {company.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Principal">
                <Input
                  type="number"
                  min={0}
                  value={form.principal}
                  onChange={(event) => setForm({ ...form, principal: Number(event.target.value) || 0 })}
                  className="h-8 font-mono text-xs"
                />
              </Field>
              <Field label="Rate" hint="annual, as a decimal">
                <Input
                  type="number"
                  min={0}
                  max={0.5}
                  step={0.0025}
                  value={form.rate}
                  onChange={(event) => setForm({ ...form, rate: Number(event.target.value) || 0 })}
                  className="h-8 font-mono text-xs"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Balance" hint="loans and injections only">
                <Input
                  type="number"
                  min={0}
                  value={form.balance}
                  onChange={(event) => setForm({ ...form, balance: Number(event.target.value) || 0 })}
                  className="h-8 font-mono text-xs"
                />
              </Field>
              <Field label="Status">
                <Select value={form.status} onValueChange={(value) => setForm({ ...form, status: value as LedgerStatus })}>
                  <SelectTrigger className="h-8 w-full font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEDGER_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {LEDGER_STATUS_LABEL[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="Effective date">
              <Input
                type="date"
                value={form.effectiveDate}
                onChange={(event) => setForm({ ...form, effectiveDate: event.target.value })}
                className="h-8 font-mono text-xs"
              />
            </Field>
            <Field label="Note">
              <Textarea
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                className="min-h-16 text-xs"
                placeholder="Why this money moved"
              />
            </Field>
            {editing && form.direction === "downstream" ? (
              <div className="border border-border bg-background/40 p-2 font-mono text-[10px] text-muted-foreground">
                {money(principalRepaid(editing))} of principal has come back. Annual interest at this balance is{" "}
                {money(form.balance * form.rate)}.
              </div>
            ) : null}
            <div className="flex justify-end gap-2 border-t border-border pt-2">
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void save()}>
                {editing ? "Save entry" : "Add entry"}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </Panel>
  )
}
