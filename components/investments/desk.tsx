"use client"

import { useCallback, useMemo, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Empty, PageHead, Panel, SegTabs, Tag } from "@/components/terminal/kit"
import { cn } from "cn"
import { OverviewTab } from "./overview-tab"
import { OperatingSleeve, PublicSleeve, VentureSleeve, MarkForm } from "./sleeves"
import { OperatingDrawer } from "./operating-drawer"
import { HoldingDrawer, type HoldingKind } from "./holding-drawer"
import { ImportDrawer } from "./import-drawer"
import { KpiStrip, KpiCard, compactDollars, dollars, signedPercent, toneClass } from "./kit"
import {
  deleteHolding,
  markPublicHolding,
  markVentureHolding,
  recordSnapshot,
  savePublicHolding,
  saveVentureHolding,
  updateOperatingMethod,
  useOperating,
  usePortfolio,
  usePublic,
  useVenture,
  type OperatingRow,
  type PublicRow,
  type VentureRow,
} from "./use-portfolio"
import { SLEEVES, type SleeveId } from "@/lib/investments/types"

/**
 * The portfolio desk.
 *
 * One shell, five views. The overview is the reference layout; the three sleeves are
 * the detail behind it, each with its own CRUD; and a mark-history view reads the
 * ledger. Every write refetches the reading, so the KPI strip, the hero chart and the
 * sleeve tables are always drawn from the same server answer.
 *
 * The whole desk is holdco-only. The page gate refuses a company member before this
 * component mounts, and every endpoint behind it answers `403` to the same session,
 * so nothing here is the wall — it is only what the wall lets through.
 */

type View = "overview" | SleeveId | "marks"

const VIEW_TABS: { value: View; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "operating", label: "Controlled Companies" },
  { value: "public", label: "Public Equities" },
  { value: "venture", label: "Angel & venture" },
  { value: "funds", label: "Fund Investments" },
  { value: "real_assets", label: "Real assets" },
  { value: "cash", label: "Cash & debt" },
  { value: "marks", label: "Mark ledger" },
]

export function InvestmentsDesk() {
  const portfolio = usePortfolio()
  const [nonce, setNonce] = useState(0)
  const operating = useOperating(nonce)
  const publicBook = usePublic(nonce)
  const venture = useVenture(nonce)
  const [view, setView] = useState<View>("overview")
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [operatingRow, setOperatingRow] = useState<OperatingRow | null>(null)
  const [holding, setHolding] = useState<{ kind: HoldingKind; row: PublicRow | VentureRow | null } | null>(null)
  const [marking, setMarking] = useState<{ kind: HoldingKind; row: PublicRow | VentureRow } | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const refresh = useCallback(() => {
    portfolio.refresh()
    setNonce((value) => value + 1)
  }, [portfolio])

  const record = async () => {
    setRecording(true)
    setError(null)
    try {
      await recordSnapshot()
      refresh()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setRecording(false)
    }
  }

  if (portfolio.loading) {
    return (
      <div className="grid gap-2 p-3">
        <div className="font-mono text-[10px] tracking-[0.18em] text-amber uppercase">Loading portfolio</div>
      </div>
    )
  }
  if (portfolio.error || !portfolio.data) {
    return (
      <div className="p-3">
        <Panel title="Portfolio unavailable">
          <Empty>{portfolio.error ?? "The portfolio could not be read."}</Empty>
        </Panel>
      </div>
    )
  }

  const data = portfolio.data
  const roll = data.rollUp

  return (
    <div>
      <PageHead
        kicker="Portfolio"
        title="Portfolio & Total HoldCo NAV"
        job="Read the whole portfolio at one mark: controlled operating companies, public equities, venture and angel, fund investments, real assets, and the debt behind them."
        lede="Total HoldCo NAV rolls up every sleeve at the holdco's own share. Each figure is a stored mark with a date and a basis — nothing here is a simulated tick."
        meta={
          <>
            <span>{roll.positions.length} positions</span>
            <span>·</span>
            <span>{data.counts.marks} marks in the ledger</span>
            <span>·</span>
            <span>{data.series.length} NAV snapshots</span>
            <span>·</span>
            <span>{dollars(roll.assetsCents)} assets</span>
          </>
        }
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
              Import CSV
            </Button>
            <Button size="sm" onClick={record} disabled={recording}>
              {recording ? "Recording" : "Record today's mark"}
            </Button>
          </>
        }
      />

      <div className="grid gap-2 p-2 lg:p-3">
        {error ? (
          <p className="border border-down/40 bg-down/10 px-2 py-1.5 font-mono text-[10.5px] text-down">{error}</p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegTabs value={view} onChange={setView} options={VIEW_TABS} />
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-foreground">
            <span>NAV {dollars(roll.navCents)}</span>
            <span className={cn("tabular-nums", toneClass(roll.navCents - roll.assetsCents + roll.debtCents))}>
              {signedPercent(roll.assetsCents ? roll.navCents / roll.assetsCents - 1 : null)}
            </span>
          </div>
        </div>

        {view === "overview" ? (
          <OverviewTab
            data={data}
            onSleeve={(sleeve) => setView(sleeve)}
            onRecord={record}
            recording={recording}
            onMarkDate={() => setView("marks")}
          />
        ) : null}

        {view === "operating" ? (
          <OperatingSleeve rows={operating.data?.rows ?? []} loading={operating.loading} onEdit={setOperatingRow} />
        ) : null}

        {view === "public" ? (
          <PublicSleeve
            rows={publicBook.data?.rows ?? []}
            loading={publicBook.loading}
            onEdit={(row) => setHolding({ kind: "public", row })}
            onMark={(row) => setMarking({ kind: "public", row })}
            onImport={() => setImportOpen(true)}
          />
        ) : null}

        {view === "venture" ? (
          <VentureSleeve
            payload={venture.data}
            loading={venture.loading}
            onEdit={(row) => setHolding({ kind: "venture", row })}
            onMark={(row) => setMarking({ kind: "venture", row })}
            onImport={() => setImportOpen(true)}
          />
        ) : null}

        {view === "funds" ? <FundsView data={data} /> : null}
        {view === "real_assets" ? <RealAssetsView data={data} /> : null}
        {view === "cash" ? <CashView data={data} /> : null}
        {view === "marks" ? <MarksView data={data} /> : null}
      </div>

      <OperatingDrawer
        key={operatingRow?.id ?? "none"}
        row={operatingRow}
        open={Boolean(operatingRow)}
        onOpenChange={(open) => {
          if (!open) setOperatingRow(null)
        }}
        onSave={async (patch) => {
          if (!operatingRow) return
          await updateOperatingMethod(operatingRow.id, patch)
          refresh()
        }}
        onDelete={
          operatingRow
            ? async () => {
                await deleteHolding("operating", operatingRow.id)
                setOperatingRow(null)
                refresh()
              }
            : undefined
        }
      />

      <HoldingDrawer
        key={`${holding?.kind ?? "none"}:${holding?.row?.id ?? "new"}`}
        kind={holding?.kind ?? "public"}
        row={holding?.row ?? null}
        open={Boolean(holding)}
        onOpenChange={(open) => {
          if (!open) setHolding(null)
        }}
        onSave={async (values) => {
          if (!holding) return
          if (holding.kind === "public") await savePublicHolding(values)
          else await saveVentureHolding(values)
          refresh()
        }}
        onDelete={
          holding?.row?.id
            ? async () => {
                await deleteHolding(holding.kind, holding.row!.id)
                setHolding(null)
                refresh()
              }
            : undefined
        }
      />

      {marking ? (
        <MarkForm
          open
          title={marking.kind === "public" ? `${(marking.row as PublicRow).ticker} · ${marking.row.name}` : marking.row.name}
          current={marking.kind === "public" ? (marking.row as PublicRow).markCents : (marking.row as VentureRow).currentMarkCents}
          note={marking.kind === "venture" ? (marking.row as VentureRow).notes : undefined}
          onClose={() => setMarking(null)}
          onSubmit={async (valueCents, note) => {
            if (marking.kind === "public") await markPublicHolding(marking.row.id, { markCents: valueCents, note })
            else await markVentureHolding(marking.row.id, { currentMarkCents: valueCents, note })
            refresh()
          }}
        />
      ) : null}

      <ImportDrawer open={importOpen} onOpenChange={setImportOpen} onImported={refresh} />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The smaller sleeves                                                 */
/* ------------------------------------------------------------------ */

function FundsView({ data }: { data: ReturnType<typeof usePortfolio>["data"] & object }) {
  const funds = data.rollUp.positions.filter((row) => row.sleeve === "funds")
  const called = funds.reduce((sum, row) => sum + (row.costCents ?? 0), 0)
  const nav = funds.reduce((sum, row) => sum + row.valueCents, 0)
  return (
    <div className="grid gap-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="border border-border bg-card px-2.5 py-1.5">
          <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Called capital</div>
          <div className="font-mono text-[13px] tabular-nums">{dollars(called)}</div>
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Reported NAV</div>
          <div className="font-mono text-[13px] tabular-nums">{dollars(nav)}</div>
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">TVPI on called</div>
          <div className={cn("font-mono text-[13px] tabular-nums", toneClass(nav - called))}>{called ? `${(nav / called).toFixed(2)}×` : "—"}</div>
        </div>
      </div>
      <Panel title="Fund Investments (LP Stakes)" sub="Carried at the manager's reported net asset value." bodyClassName="p-0">
        {funds.length === 0 ? (
          <Empty>No fund positions.</Empty>
        ) : (
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr>
                {["Fund", "Detail", "Value", "Cost", "Basis", "As of"].map((header, index) => (
                  <th key={header} className={cn("border-b border-border px-2 py-1 text-[9px] tracking-[0.1em] text-amber uppercase", index >= 2 && index <= 3 ? "text-right" : "text-left")}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {funds.map((row) => (
                <tr key={row.id} className="border-b border-border/50">
                  <td className="px-2 py-1">{row.name}</td>
                  <td className="px-2 py-1 text-[10px] text-muted-foreground">{row.detail}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{dollars(row.valueCents)}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums text-muted-foreground">{dollars(row.costCents)}</td>
                  <td className="px-2 py-1 text-[10px] uppercase">{row.basis}</td>
                  <td className="px-2 py-1 font-mono text-[10px] text-muted-foreground">{row.markedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  )
}

function RealAssetsView({ data }: { data: ReturnType<typeof usePortfolio>["data"] & object }) {
  const assets = data.rollUp.positions.filter((row) => row.sleeve === "real_assets")
  const total = assets.reduce((sum, row) => sum + row.valueCents, 0)
  return (
    <div className="grid gap-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="border border-border bg-card px-2.5 py-1.5">
          <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Real assets & fixed income</div>
          <div className="font-mono text-[13px] tabular-nums">{dollars(total)}</div>
        </div>
        <div className="border border-border bg-card px-2.5 py-1.5">
          <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Positions</div>
          <div className="font-mono text-[13px] tabular-nums">{assets.length}</div>
        </div>
      </div>
      <Panel title="Real assets & fixed income" sub="Appraised or amortised values, with their own liquidity bucket." bodyClassName="p-0">
        {assets.length === 0 ? (
          <Empty>No real-asset positions.</Empty>
        ) : (
          <table className="w-full border-collapse text-[11px]">
            <tbody>
              {assets.map((row) => (
                <tr key={row.id} className="border-b border-border/50">
                  <td className="px-2 py-1">{row.name}</td>
                  <td className="px-2 py-1 text-[10px] text-muted-foreground">{row.detail}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{dollars(row.valueCents)}</td>
                  <td className="px-2 py-1 text-right font-mono text-[10px] uppercase text-muted-foreground">{row.liquidity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  )
}

function CashView({ data }: { data: ReturnType<typeof usePortfolio>["data"] & object }) {
  const roll = data.rollUp
  const cash = roll.positions.filter((row) => row.sleeve === "cash")
  return (
    <div className="grid gap-2 xl:grid-cols-2">
      <Panel title="HoldCo cash" sub="Only the holdco's own cash. Company cash is inside its operating mark." bodyClassName="p-0">
        {cash.length === 0 ? (
          <Empty>No cash accounts.</Empty>
        ) : (
          <table className="w-full border-collapse text-[11px]">
            <tbody>
              {cash.map((row) => (
                <tr key={row.id} className="border-b border-border/50">
                  <td className="px-2 py-1">{row.name}</td>
                  <td className="px-2 py-1 text-[10px] text-muted-foreground">{row.detail}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{dollars(row.valueCents)}</td>
                  <td className="px-2 py-1 text-right font-mono text-[10px] uppercase text-muted-foreground">{row.liquidity}</td>
                </tr>
              ))}
              <tr className="bg-foreground/[0.03]">
                <td className="px-2 py-1 font-medium" colSpan={2}>
                  Total cash
                </td>
                <td className="px-2 py-1 text-right font-mono font-medium tabular-nums">{dollars(roll.cashCents)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        )}
      </Panel>
      <Panel title="Debt & liabilities" sub={`Leverage ${(roll.leverageBps / 100).toFixed(1)}% of assets. Cover ${roll.liquidCoverBps === null ? "n/a" : `${(roll.liquidCoverBps / 10_000).toFixed(2)}×`}.`}>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Total debt</div>
            <div className="font-mono text-[13px] text-down tabular-nums">{dollars(roll.debtCents)}</div>
          </div>
          <div>
            <div className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Liquid assets, net of HoldCo debt</div>
            <div className="font-mono text-[13px] tabular-nums">{dollars(roll.liquidAssetsNetOfDebtCents)}</div>
          </div>
        </div>
        <p className="mt-2 border-t border-border pt-1.5 text-[10px] text-muted-foreground">
          An operating company&rsquo;s debt is netted out inside its mark, so it never appears here a second time.
        </p>
      </Panel>
    </div>
  )
}

/**
 * The mark ledger.
 *
 * The full record of what was believed and when: every mark, every basis, every
 * actor. This is the answer to "why is NAV that number", and it is the same table the
 * hero chart is drawn from.
 */
function MarksView({ data }: { data: ReturnType<typeof usePortfolio>["data"] & object }) {
  const [filter, setFilter] = useState<"all" | "operating" | "public" | "venture" | "fund" | "real_asset">("all")
  const rows = useMemo(() => data.ledger.filter((mark) => filter === "all" || mark.holdingKind === filter), [data.ledger, filter])
  return (
    <div className="grid gap-2">
      <Panel
        title="NAV snapshots"
        sub="One persisted row per recorded day. The hero chart reads this series and nothing else."
        bodyClassName="p-0"
      >
        <div className="max-h-64 overflow-auto">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr>
                {["Date", "NAV", "Assets", "Debt", "Cash", "Liquid", "Source"].map((header, index) => (
                  <th
                    key={header}
                    className={cn(
                      "sticky top-0 border-b border-border bg-card px-2 py-1 text-[9px] tracking-[0.1em] text-amber uppercase",
                      index >= 1 && index <= 4 ? "text-right" : "text-left",
                    )}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...data.snapshots].reverse().map((point) => (
                <tr key={point.date} className="border-b border-border/50">
                  <td className="px-2 py-0.5 font-mono text-[10px]">{point.date}</td>
                  <td className="px-2 py-0.5 text-right font-mono tabular-nums">{dollars(point.navCents)}</td>
                  <td className="px-2 py-0.5 text-right font-mono text-[10px] tabular-nums text-muted-foreground">{dollars(point.assetsCents)}</td>
                  <td className="px-2 py-0.5 text-right font-mono text-[10px] tabular-nums text-muted-foreground">{dollars(point.debtCents)}</td>
                  <td className="px-2 py-0.5 text-right font-mono text-[10px] tabular-nums text-muted-foreground">{dollars(point.cashCents)}</td>
                  <td className="px-2 py-0.5 text-right font-mono text-[10px] tabular-nums text-muted-foreground">{dollars(point.liquidCents)}</td>
                  <td className="px-2 py-0.5 font-mono text-[9px] uppercase text-muted-foreground">{point.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Valuation marks" sub="Every mark on every holding, newest first. Append-only: a mark is never rewritten." bodyClassName="p-0">
        <div className="border-b border-border px-2 py-1.5">
          <SegTabs
            value={filter}
            onChange={(value) => setFilter(value)}
            options={[
              { value: "all" as const, label: "All" },
              { value: "operating" as const, label: "Operating" },
              { value: "public" as const, label: "Public" },
              { value: "venture" as const, label: "Venture" },
              { value: "fund" as const, label: "Funds" },
              { value: "real_asset" as const, label: "Real assets" },
            ]}
          />
        </div>
        <div className="max-h-96 overflow-auto">
          {rows.length === 0 ? (
            <Empty>No marks in this filter.</Empty>
          ) : (
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr>
                  {["Date", "Kind", "Holding", "Basis", "Value", "Actor"].map((header, index) => (
                    <th
                      key={header}
                      className={cn(
                        "sticky top-0 border-b border-border bg-card px-2 py-1 text-[9px] tracking-[0.1em] text-amber uppercase",
                        index === 4 ? "text-right" : "text-left",
                      )}
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 200).map((mark) => (
                  <tr key={mark.id} className="border-b border-border/50">
                    <td className="px-2 py-0.5 font-mono text-[10px]">{mark.at}</td>
                    <td className="px-2 py-0.5 text-[10px] text-muted-foreground">{mark.holdingKind}</td>
                    <td className="px-2 py-0.5 font-mono text-[10px]">{mark.holdingId}</td>
                    <td className="px-2 py-0.5 text-[10px] uppercase">{mark.basis}</td>
                    <td className="px-2 py-0.5 text-right font-mono tabular-nums">{dollars(mark.valueCents)}</td>
                    <td className="px-2 py-0.5 text-[10px] text-muted-foreground">{mark.actorName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Panel>
    </div>
  )
}

export { KpiStrip, KpiCard, compactDollars, Link, Tag, SLEEVES }
