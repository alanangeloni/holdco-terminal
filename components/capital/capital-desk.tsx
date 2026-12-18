"use client"

import { useCallback, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Empty, PageHead, Panel } from "@/components/terminal/kit"
import { api, useOpsData } from "@/lib/ops/client"
import { usePortfolio } from "@/lib/store"
import { compactMoney, pct } from "@/lib/format"
import type { BucketId, LedgerRow, OperatorRow, OperatorScore, PoolSummary } from "@/lib/capital/types"
import { OPS_COMPANIES } from "@/lib/ops/companies"
import { CapitalHud, HurdleEditor } from "./hud"
import { DeploymentSimulator } from "./simulator"
import { LedgerPanel, type LedgerFormValues } from "./ledger"
import { Scorecard } from "./scorecard"
import { AskCockpit } from "./ask-cockpit"

/**
 * The capital allocation desk.
 *
 * The holdco's answer to one question: where does the next dollar go, and what does
 * it return? Three surfaces over the same server payload —
 *
 *   1. the pool HUD: dry powder, the weighted ROIC, the spread over the hurdle, the
 *      cash swept this year, and the grade that summarises the four;
 *   2. the deployment simulator: model a cheque into any bucket and see IRR, ROIC,
 *      payback and the five-year NAV impact against the holdco's own hurdles;
 *   3. the ledger and the scorecard: what has already moved, and how the operating
 *      companies are performing on one standard set of readings.
 *
 * Everything is server-backed through `/api/capital/*`, which refuses anyone who is
 * not a holdco owner or admin. The page itself is gated the same way, so a member
 * never reaches this component.
 */

interface CapitalPayload {
  pool: { deployableCash: number; targetRoic: number; targetIrr: number; updatedAt: string }
  summary: PoolSummary
  operators: (OperatorRow & OperatorScore)[]
  ledger: LedgerRow[]
  ledgerTotals: {
    sweptYtd: number
    dividendsYtd: number
    downstreamOutstanding: number
    interestIncome: number
    netCashFlow: number
    activeLoans: number
    scheduled: number
  }
  asOf: string
}

export function CapitalDesk() {
  const capital = useOpsData<CapitalPayload>("/api/capital", "capital")
  const [editingHurdles, setEditingHurdles] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const deployableCash = usePortfolio((state) => state.capital.deployableCash)
  const updateCapital = usePortfolio((state) => state.updateCapital)

  const payload = capital.data
  const refresh = capital.refresh

  const saveHurdles = useCallback(
    async (values: { targetRoic: number; targetIrr: number; deployableCash: number }) => {
      await api("/api/capital", { method: "POST", body: JSON.stringify({ action: "pool", ...values }) })
      // The browser book's dry powder is the same figure on the Command desk; keep the
      // two in step rather than letting the desks disagree about the pool.
      updateCapital({ deployableCash: values.deployableCash })
      setEditingHurdles(false)
      setNotice("Hurdles saved.")
      refresh()
    },
    [refresh, updateCapital],
  )

  const saveLedger = useCallback(
    async (values: LedgerFormValues, id?: string) => {
      if (id) {
        await api(`/api/capital/ledger?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(values) })
        setNotice("Ledger entry updated.")
      } else {
        await api("/api/capital/ledger", { method: "POST", body: JSON.stringify(values) })
        setNotice("Ledger entry added.")
      }
      refresh()
    },
    [refresh],
  )

  const deleteLedger = useCallback(
    async (id: string) => {
      await api(`/api/capital/ledger?id=${encodeURIComponent(id)}`, { method: "DELETE" })
      setNotice("Ledger entry removed.")
      refresh()
    },
    [refresh],
  )

  const modelDeployment = useCallback(
    async (bucket: BucketId) => {
      const result = await api<{ verdict: { beats: boolean } }>("/api/capital", {
        method: "POST",
        body: JSON.stringify({ action: "simulate", bucket, amount: payload?.pool.deployableCash ?? 0 }),
      })
      setNotice(result.verdict.beats ? "That deployment clears both hurdles at the full pool." : "That deployment falls short of a hurdle at the full pool.")
    },
    [payload?.pool.deployableCash],
  )

  const operators = useMemo(() => payload?.operators ?? [], [payload?.operators])
  const year = payload ? Number(payload.asOf.slice(0, 4)) : new Date().getFullYear()

  if (capital.error) {
    return (
      <div>
        <PageHead kicker="Capital allocation" title="Capital" job="Where the next dollar goes." />
        <div className="p-3">
          <Panel title="Not available">
            <Empty>{capital.error}</Empty>
          </Panel>
        </div>
      </div>
    )
  }

  if (!payload) {
    return (
      <div>
        <PageHead kicker="Capital allocation" title="Capital" job="Where the next dollar goes." />
        <div className="p-3">
          <Panel title="Reading the pool">
            <Empty>Reading the capital pool and the operating scorecard.</Empty>
          </Panel>
        </div>
      </div>
    )
  }

  return (
    <div>
      <PageHead
        kicker="Capital allocation & ROIC desk"
        title="Capital"
        job="Deploy free cash flow into the return that earns it, and hold every operating company to one standard."
        lede="The pool, the simulator, the ledger and the scorecard read one server payload. Every verdict is computed against the holdco's own hurdles, not a rule of thumb."
        meta={
          <>
            <span>Close {payload.asOf}</span>
            <span>·</span>
            <span>{compactMoney(payload.pool.deployableCash)} deployable</span>
            <span>·</span>
            <span>
              hurdle {pct(payload.pool.targetRoic, 0)} ROIC / {pct(payload.pool.targetIrr, 0)} IRR
            </span>
            <span>·</span>
            <span>{operators.length} operators scored</span>
          </>
        }
        actions={
          <Button size="sm" variant="outline" onClick={() => setEditingHurdles((value) => !value)}>
            {editingHurdles ? "Close hurdles" : "Set hurdles"}
          </Button>
        }
      />

      <div className="grid gap-2 p-2 lg:p-3">
        {notice ? (
          <div className="flex items-center justify-between gap-3 border border-amber/40 bg-amber/[0.06] px-2.5 py-1.5">
            <span className="font-mono text-[10px] tracking-wider text-amber uppercase">{notice}</span>
            <button type="button" className="font-mono text-[10px] text-muted-foreground uppercase hover:text-foreground" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        {editingHurdles ? (
          <HurdleEditor
            targetRoic={payload.pool.targetRoic}
            targetIrr={payload.pool.targetIrr}
            deployableCash={payload.pool.deployableCash}
            onSave={(values) => void saveHurdles(values)}
            onCancel={() => setEditingHurdles(false)}
          />
        ) : null}

        <CapitalHud summary={payload.summary} onEditHurdles={() => setEditingHurdles(true)} />

        <DeploymentSimulator
          deployableCash={payload.pool.deployableCash}
          targetIrr={payload.pool.targetIrr}
          targetRoic={payload.pool.targetRoic}
          onCommit={(bucket) => void modelDeployment(bucket)}
        />

        <LedgerPanel
          ledger={payload.ledger}
          companies={OPS_COMPANIES.map((company) => ({ id: company.id, name: company.name }))}
          year={year}
          onSave={saveLedger}
          onDelete={deleteLedger}
        />

        <Scorecard operators={operators} />

        <AskCockpit />

        <div className="flex flex-wrap items-center gap-2 font-mono text-[9.5px] text-muted-foreground">
          <span>Dry powder on the Command desk: {compactMoney(deployableCash)}.</span>
          <span>·</span>
          <span>The pool is a holdco figure. The desk, its routes and its page refuse a company member.</span>
        </div>
      </div>
    </div>
  )
}
