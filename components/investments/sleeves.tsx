"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Panel, Tag, TermTable, Empty, Num, SegTabs } from "@/components/terminal/kit"
import { cn } from "cn"
import { MarkBadge, Reading, bpsPercent, dollars, multiple, toneClass } from "./kit"
import { InlineSpark } from "./charts"
import type { OperatingRow, PublicRow, VentureRow, VenturePayload } from "./use-portfolio"
import { VENTURE_INSTRUMENTS, VENTURE_STAGES, VENTURE_STATUSES, type VentureInstrument, type VentureStage } from "@/lib/investments/types"
import { pct } from "@/lib/format"

/* ------------------------------------------------------------------ */
/* Private equity: controlled companies                                */
/* ------------------------------------------------------------------ */

/**
 * The operating and incubated sleeve.
 *
 * Every company shows the method that produced its mark, the live inputs behind it,
 * the enterprise value those inputs imply, and the holdco's own share of NAV. The
 * editor is a drawer rather than an inline field so a method change can be previewed
 * against the whole mark before it is saved.
 */
export function OperatingSleeve({
  rows,
  loading,
  onEdit,
}: {
  rows: OperatingRow[]
  loading: boolean
  onEdit: (row: OperatingRow) => void
}) {
  if (loading) return <Empty>Reading the controlled companies…</Empty>
  if (!rows.length) return <Empty>No controlled companies on the portfolio yet.</Empty>
  const totalOwner = rows.reduce((sum, row) => sum + row.mark.ownerCents, 0)
  const totalInvested = rows.reduce((sum, row) => sum + row.investedCents, 0)

  return (
    <div className="grid gap-2">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="HoldCo's Share of NAV" value={dollars(totalOwner)} hint="The holdco's pro-rata share of every controlled-company mark." />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="Invested capital" value={dollars(totalInvested)} />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading
            label="Implied multiple"
            value={totalInvested ? multiple(Math.round((totalOwner / totalInvested) * 10_000)) : "—"}
            tone={totalOwner >= totalInvested ? "up" : "down"}
          />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="Companies" value={`${rows.length}`} hint={`${rows.filter((row) => row.stage === "incubating").length} incubating`} />
        </div>
      </div>

      <Panel
        title="Private Equity · Controlled Companies"
        sub="The mark method, the inputs behind it, the enterprise value it implies, and HoldCo's share."
        bodyClassName="p-0"
      >
        <TermTable
          rows={rows}
          empty="No companies."
          getKey={(row) => row.id}
          dense
          onRow={(row) => onEdit(row)}
          columns={[
            {
              key: "name",
              header: "Company",
              render: (row) => (
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{row.name}</span>
                  {row.stage === "incubating" ? <Tag tone="warn">Incubating</Tag> : null}
                </span>
              ),
            },
            { key: "own", header: "Owned", align: "right", render: (row) => <span className="font-mono tabular-nums">{(row.ownershipBps / 100).toFixed(2)}%</span> },
            {
              key: "method",
              header: "Method",
              render: (row) => <MarkBadge basis={row.mark.basis} at={row.markedAt} title={row.description} />,
            },
            { key: "ev", header: "Enterprise value", align: "right", render: (row) => <Num value={row.mark.enterpriseValueCents / 100} /> },
            { key: "equity", header: "Equity (100%)", align: "right", render: (row) => <Num value={row.mark.equityValueCents / 100} /> },
            { key: "owner", header: "HoldCo's Share", align: "right", render: (row) => <Num value={row.mark.ownerCents / 100} /> },
            {
              key: "gl",
              header: "G/L",
              align: "right",
              render: (row) => {
                const gain = row.mark.ownerCents - row.investedCents
                return <span className={cn("font-mono tabular-nums", toneClass(gain))}>{dollars(gain)}</span>
              },
            },
            {
              key: "act",
              header: "",
              align: "right",
              csv: false,
              render: (row) => (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={(event) => {
                    event.stopPropagation()
                    onEdit(row)
                  }}
                >
                  Edit
                </Button>
              ),
            },
          ]}
        />
      </Panel>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Public equities                                                     */
/* ------------------------------------------------------------------ */

export function PublicSleeve({
  rows,
  loading,
  onEdit,
  onMark,
  onImport,
}: {
  rows: PublicRow[]
  loading: boolean
  onEdit: (row: PublicRow) => void
  onMark: (row: PublicRow) => void
  onImport: () => void
}) {
  if (loading) return <Empty>Reading the public book…</Empty>
  const total = rows.reduce((sum, row) => sum + row.marketValueCents, 0)
  const cost = rows.reduce((sum, row) => sum + row.costCents, 0)
  const income = rows.reduce((sum, row) => sum + row.annualIncomeCents, 0)
  const gain = total - cost

  return (
    <div className="grid gap-2">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="Market value" value={dollars(total)} />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="Cost basis" value={dollars(cost)} />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="Unrealised" value={dollars(gain)} tone={gain >= 0 ? "up" : "down"} hint={cost ? pct(gain / cost, 2) : undefined} />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="Annual income" value={dollars(income)} />
        </div>
      </div>

      <Panel
        title="Public equities & liquid"
        sub="Every holding with its mark date and source. Marks are stored, never simulated."
        action={
          <div className="flex flex-wrap items-center gap-1">
            <Button size="xs" variant="outline" onClick={onImport}>
              Import CSV
            </Button>
            <Button size="xs" variant="outline" onClick={() => onEdit({ id: "", ticker: "", name: "", sharesMilli: 0, avgCostCents: 0, markCents: 0, markAt: "", markSource: "", dividendPerShareCents: 0, custodian: "", account: "", liquidity: "t1", marketValueCents: 0, costCents: 0, gainCents: 0, gainPct: null, annualIncomeCents: 0, weightBps: 0 })}>
              Add holding
            </Button>
          </div>
        }
        bodyClassName="p-0"
      >
        <TermTable
          rows={rows}
          empty="No public holdings yet. Import a file or add one."
          getKey={(row) => row.id}
          dense
          onRow={(row) => onEdit(row)}
          columns={[
            { key: "ticker", header: "Ticker", render: (row) => <span className="font-mono text-amber">{row.ticker}</span> },
            { key: "name", header: "Name", render: (row) => <span className="truncate">{row.name}</span> },
            { key: "shares", header: "Shares", align: "right", render: (row) => <span className="font-mono tabular-nums">{(row.sharesMilli / 1000).toLocaleString("en-US")}</span> },
            { key: "avg", header: "Avg cost", align: "right", render: (row) => <Num value={row.avgCostCents / 100} /> },
            { key: "mark", header: "Mark", align: "right", render: (row) => <Num value={row.markCents / 100} /> },
            { key: "markAt", header: "As of", render: (row) => <span className="font-mono text-[10px] text-muted-foreground">{row.markAt}</span> },
            { key: "mv", header: "Market value", align: "right", render: (row) => <Num value={row.marketValueCents / 100} /> },
            {
              key: "gl",
              header: "G/L",
              align: "right",
              render: (row) => (
                <span className={cn("font-mono tabular-nums", toneClass(row.gainCents))}>
                  {dollars(row.gainCents)}
                  <span className="ml-1 text-[9px] text-muted-foreground">{row.gainPct === null ? "" : pct(row.gainPct, 1)}</span>
                </span>
              ),
            },
            { key: "w", header: "Weight", align: "right", render: (row) => <span className="font-mono text-[10px] text-muted-foreground">{bpsPercent(row.weightBps, 1)}</span> },
            { key: "div", header: "Income", align: "right", render: (row) => <Num value={row.annualIncomeCents / 100} /> },
            { key: "cust", header: "Custodian", render: (row) => <span className="text-[10px] text-muted-foreground">{row.custodian}</span> },
            { key: "liq", header: "Liquidity", render: (row) => <Tag tone="neutral">{row.liquidity.toUpperCase()}</Tag> },
            {
              key: "act",
              header: "",
              align: "right",
              csv: false,
              render: (row) => (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={(event) => {
                    event.stopPropagation()
                    onMark(row)
                  }}
                >
                  Mark
                </Button>
              ),
            },
          ]}
        />
      </Panel>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Angel & venture                                                     */
/* ------------------------------------------------------------------ */

/**
 * The angel and venture sleeve.
 *
 * Real venture fields, a stage breakdown, a vintage breakdown, and the fund metrics a
 * reader actually asks for: MOIC, DPI, RVPI and TVPI. Each holding's own multiple is
 * computed from its check and its mark, so a single row can be read without the ledger.
 */
export function VentureSleeve({
  payload,
  loading,
  onEdit,
  onMark,
  onImport,
}: {
  payload: VenturePayload | null
  loading: boolean
  onEdit: (row: VentureRow) => void
  onMark: (row: VentureRow) => void
  onImport: () => void
}) {
  const [stage, setStage] = useState<"all" | VentureStage>("all")
  const [instrument, setInstrument] = useState<"all" | VentureInstrument>("all")

  if (loading || !payload) return <Empty>Reading the venture holdings…</Empty>
  const { metrics } = payload
  const rows = payload.rows.filter(
    (row) => (stage === "all" || row.stage === stage) && (instrument === "all" || row.instrument === instrument),
  )

  return (
    <div className="grid gap-2">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="Deployed" value={dollars(metrics.deployedCents)} hint={`${payload.rows.length} companies`} />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="Marked value" value={dollars(metrics.markedCents)} />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading label="MOIC" value={multiple(metrics.moic === null ? null : Math.round(metrics.moic * 10_000))} tone={metrics.moic !== null && metrics.moic >= 1 ? "up" : "down"} />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading
            label="DPI / RVPI"
            value={`${metrics.dpi === null ? "—" : metrics.dpi.toFixed(2)} / ${metrics.rvpi === null ? "—" : metrics.rvpi.toFixed(2)}`}
            hint="Cash returned over invested, and unrealised value over invested."
          />
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <Reading
            label="TVPI"
            value={metrics.tvpi === null ? "—" : `${metrics.tvpi.toFixed(2)}×`}
            tone={metrics.tvpi !== null && metrics.tvpi >= 1 ? "up" : "down"}
            hint="DPI plus RVPI: total value over invested capital."
          />
        </div>
      </div>

      <div className="grid gap-2 xl:grid-cols-3">
        <Panel title="By stage" sub="Marked value and count, per stage.">
          <Breakdown rows={payload.byStage.map((row) => ({ label: VENTURE_STAGES.find((s) => s.id === row.key)?.label ?? row.key, valueCents: row.valueCents, count: row.count }))} />
        </Panel>
        <Panel title="By vintage" sub="Marked value and count, by year of first check.">
          <Breakdown rows={payload.byVintage.map((row) => ({ label: String(row.key), valueCents: row.valueCents, count: row.count }))} />
        </Panel>
        <Panel title="By instrument" sub="How the capital is held.">
          <Breakdown rows={payload.byInstrument.map((row) => ({ label: VENTURE_INSTRUMENTS.find((s) => s.id === row.key)?.label ?? row.key, valueCents: row.valueCents, count: row.count }))} />
        </Panel>
      </div>

      <Panel
        title="Angel & venture portfolio"
        sub={`${payload.rows.length} companies · ${metrics.active} active · ${metrics.exited} exited · ${metrics.writtenOff} written off`}
        action={
          <div className="flex flex-wrap items-center gap-1">
            <Button size="xs" variant="outline" onClick={onImport}>
              Import CSV
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                onEdit({
                  id: "",
                  name: "",
                  instrument: "safe",
                  stage: "seed",
                  status: "active",
                  checkSizeCents: 0,
                  postMoneyCents: 0,
                  valuationCapCents: 0,
                  ownershipBps: 0,
                  proRataRights: false,
                  currentMarkCents: 0,
                  exitProceedsCents: 0,
                  leadInvestor: "",
                  vintageYear: new Date().getUTCFullYear(),
                  notes: "",
                  markedAt: "",
                  markBasis: "manual",
                  valueCents: 0,
                  moic: null,
                  history: [],
                })
              }
            >
              Add company
            </Button>
          </div>
        }
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1.5">
          <SegTabs
            value={stage}
            onChange={(value) => setStage(value)}
            options={[{ value: "all" as const, label: "All stages" }, ...VENTURE_STAGES.map((s) => ({ value: s.id, label: s.label }))]}
          />
          <SegTabs
            value={instrument}
            onChange={(value) => setInstrument(value)}
            options={[{ value: "all" as const, label: "All instruments" }, ...VENTURE_INSTRUMENTS.map((s) => ({ value: s.id, label: s.label }))]}
          />
        </div>
        <TermTable
          rows={rows}
          empty="No companies in this filter."
          getKey={(row) => row.id}
          dense
          onRow={(row) => onEdit(row)}
          maxHeight={520}
          columns={[
            {
              key: "name",
              header: "Company",
              render: (row) => (
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{row.name}</span>
                  {row.status !== "active" ? <Tag tone={row.status === "exited" ? "up" : "down"}>{row.status.replace("_", " ")}</Tag> : null}
                </span>
              ),
            },
            { key: "inst", header: "Instrument", render: (row) => <span className="text-[10px] text-muted-foreground">{VENTURE_INSTRUMENTS.find((s) => s.id === row.instrument)?.label ?? row.instrument}</span> },
            { key: "stage", header: "Stage", render: (row) => <span className="text-[10px] text-muted-foreground">{VENTURE_STAGES.find((s) => s.id === row.stage)?.label ?? row.stage}</span> },
            { key: "check", header: "Check", align: "right", render: (row) => <Num value={row.checkSizeCents / 100} /> },
            { key: "own", header: "Owned", align: "right", render: (row) => <span className="font-mono tabular-nums">{(row.ownershipBps / 100).toFixed(2)}%</span> },
            { key: "mark", header: "Mark", align: "right", render: (row) => <Num value={row.valueCents / 100} /> },
            {
              key: "moic",
              header: "MOIC",
              align: "right",
              render: (row) => <span className={cn("font-mono tabular-nums", row.moic !== null ? toneClass(row.moic - 1) : "")}>{row.moic === null ? "—" : `${row.moic.toFixed(2)}×`}</span>,
            },
            { key: "basis", header: "Basis", render: (row) => <MarkBadge basis={row.markBasis} at={row.markedAt} /> },
            { key: "lead", header: "Lead", render: (row) => <span className="truncate text-[10px] text-muted-foreground">{row.leadInvestor}</span> },
            { key: "vintage", header: "Vintage", align: "right", render: (row) => <span className="font-mono text-[10px]">{row.vintageYear}</span> },
            {
              key: "act",
              header: "",
              align: "right",
              csv: false,
              render: (row) => (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={(event) => {
                    event.stopPropagation()
                    onMark(row)
                  }}
                >
                  Mark
                </Button>
              ),
            },
          ]}
        />
      </Panel>
    </div>
  )
}

function Breakdown({ rows }: { rows: { label: string; valueCents: number; count: number }[] }) {
  const max = Math.max(...rows.map((row) => row.valueCents), 1)
  return (
    <div className="flex flex-col gap-1">
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2">
          <span className="truncate text-[10.5px] text-muted-foreground">{row.label}</span>
          <span className="relative h-2 bg-border/60">
            <span className="absolute inset-y-0 left-0 bg-amber/70" style={{ width: `${(row.valueCents / max) * 100}%` }} />
          </span>
          <span className="text-right font-mono text-[10px] tabular-nums">
            {dollars(row.valueCents)}
            <span className="ml-1 text-muted-foreground">{row.count}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

/** The mark-only form, shared by the public and venture sleeves. */
export function MarkForm({
  open,
  title,
  current,
  onClose,
  onSubmit,
  note,
}: {
  open: boolean
  title: string
  current: number
  onClose: () => void
  onSubmit: (valueCents: number, note: string) => Promise<void>
  note?: string
}) {
  const [value, setValue] = useState((current / 100).toFixed(2))
  const [text, setText] = useState(note ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!open) return null
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSubmit(Math.round((Number(value.replace(/[^0-9.\-]/g, "")) || 0) * 100), text)
      onClose()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-background/70 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm border border-border bg-card">
        <div className="border-b border-border px-3 py-2">
          <div className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">Record a mark</div>
          <div className="mt-0.5 text-sm">{title}</div>
        </div>
        <div className="grid gap-2 px-3 py-2.5">
          <label className="grid gap-1">
            <span className="text-[10px] tracking-[0.14em] text-amber uppercase">New mark ($)</span>
            <input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              inputMode="decimal"
              className="h-8 border border-border bg-transparent px-2 font-mono text-xs"
            />
          </label>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-[0.14em] text-amber uppercase">Note</span>
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="h-8 border border-border bg-transparent px-2 font-mono text-xs"
              placeholder="What this mark rests on"
            />
          </label>
          {error ? <p className="border border-down/40 bg-down/10 px-2 py-1 font-mono text-[10px] text-down">{error}</p> : null}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-3 py-2">
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={busy}>
            {busy ? "Saving" : "Record mark"}
          </Button>
        </div>
      </div>
    </div>
  )
}

export { Link, InlineSpark, VENTURE_STATUSES }
