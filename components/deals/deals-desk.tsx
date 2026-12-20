"use client"

import { useCallback, useState } from "react"
import { PageHead, Panel, SegTabs, Stat, StatStrip, Empty } from "@/components/terminal/kit"
import { api, useOpsData } from "@/lib/ops/client"
import { compactMoney, pct } from "@/lib/format"
import { ACQUISITION_LIVE, INCUBATION_LIVE, type AcquisitionStage, type DealRecord, type DiligenceKey, type IncubationRecord, type IncubationStage } from "@/lib/deals/types"
import { DealBoard, type DealCard } from "./deal-board"
import { IncubationLab, type IncubationCard } from "./incubation-lab"

/**
 * The M&A pipeline and new-builds desk.
 *
 * Two tabs over one server payload: the acquisition pipeline and the new-build programme.
 * Both are holdco-level books, so the page is gated on the server and every
 * `/api/deals/*` route refuses a company member before reading a row.
 *
 * The tabs are `Deal flow` and `New Builds` rather than letters, because the rail already
 * carries `M&A` as the desk's own code and a second letter would be one too many.
 */

interface DealsPayload {
  deals: DealCard[]
  incubations: IncubationCard[]
}

interface CapitalHurdles {
  pool: { deployableCash: number; targetRoic: number; targetIrr: number }
}

type Tab = "acquisitions" | "incubations"

export function DealsDesk() {
  const deals = useOpsData<DealsPayload>("/api/deals", "deals")
  const capital = useOpsData<CapitalHurdles>("/api/capital", "deals-hurdles")
  const [tab, setTab] = useState<Tab>("acquisitions")
  const [notice, setNotice] = useState<string | null>(null)

  const payload = deals.data
  const refresh = deals.refresh
  const targetIrr = capital.data?.pool.targetIrr ?? 0.25
  const targetRoic = capital.data?.pool.targetRoic ?? 0.2

  const notify = useCallback((message: string) => {
    setNotice(message)
    refresh()
  }, [refresh])

  const moveDeal = useCallback(
    async (id: string, stage: AcquisitionStage) => {
      await api(`/api/deals?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ action: "move", stage }) })
      notify("Target moved.")
    },
    [notify],
  )

  const saveDeal = useCallback(
    async (values: Partial<DealRecord>, id?: string) => {
      if (id) await api(`/api/deals?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(values) })
      else await api("/api/deals", { method: "POST", body: JSON.stringify(values) })
      notify(id ? "Target saved." : "Target added to the pipeline.")
    },
    [notify],
  )

  const deleteDeal = useCallback(
    async (id: string) => {
      await api(`/api/deals?id=${encodeURIComponent(id)}`, { method: "DELETE" })
      notify("Target removed.")
    },
    [notify],
  )

  const setDiligence = useCallback(
    async (id: string, key: DiligenceKey, done: boolean) => {
      await api(`/api/deals?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ action: "diligence", key, done }) })
      notify(`${done ? "Ticked" : "Cleared"} a diligence line.`)
    },
    [notify],
  )

  const moveIncubation = useCallback(
    async (id: string, stage: IncubationStage) => {
      await api(`/api/deals/incubations?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ action: "move", stage }) })
      notify("Thesis moved.")
    },
    [notify],
  )

  const saveIncubation = useCallback(
    async (values: Partial<IncubationRecord>, id?: string) => {
      if (id) await api(`/api/deals/incubations?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(values) })
      else await api("/api/deals/incubations", { method: "POST", body: JSON.stringify(values) })
      notify(id ? "Thesis saved." : "Thesis added to the lab.")
    },
    [notify],
  )

  const deleteIncubation = useCallback(
    async (id: string) => {
      await api(`/api/deals/incubations?id=${encodeURIComponent(id)}`, { method: "DELETE" })
      notify("Thesis removed.")
    },
    [notify],
  )

  const graduate = useCallback(
    async (id: string) => {
      const result = await api<{ companyId: string; companyName: string }>(`/api/deals/incubations?id=${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "graduate" }),
      })
      notify(`Graduated ${result.companyName}. The spin-out is recorded as ${result.companyId}; open the Books desk to give it its own chart of accounts.`)
    },
    [notify],
  )

  if (deals.error) {
    return (
      <div>
        <PageHead kicker="M&A Pipeline & New Builds" title="M&A Pipeline & New Builds" job="What the holdco acquires, and what it builds." />
        <div className="p-3">
          <Panel title="Not available">
            <Empty>{deals.error}</Empty>
          </Panel>
        </div>
      </div>
    )
  }

  if (!payload) {
    return (
      <div>
        <PageHead kicker="M&A Pipeline & New Builds" title="M&A Pipeline & New Builds" job="What the holdco acquires, and what it builds." />
        <div className="p-3">
          <Panel title="Reading the pipeline">
            <Empty>Reading the acquisition pipeline and the new-build programme.</Empty>
          </Panel>
        </div>
      </div>
    )
  }

  const live = payload.deals.filter((deal) => ACQUISITION_LIVE.includes(deal.stage))
  const inDiligence = payload.deals.filter((deal) => deal.stage === "diligence" || deal.stage === "loi" || deal.stage === "closing")
  const pipelineValue = live.reduce((sum, deal) => sum + deal.askingPrice, 0)
  const liveTheses = payload.incubations.filter((row) => INCUBATION_LIVE.includes(row.stage))
  const studioSpent = liveTheses.reduce((sum, row) => sum + row.spent, 0)
  const studioCap = liveTheses.reduce((sum, row) => sum + row.capitalCap, 0)
  const graduated = payload.incubations.filter((row) => row.spunOutCompanyId).length

  return (
    <div>
      <PageHead
        kicker="M&A pipeline & new builds"
        title="M&A Pipeline & New Builds"
        job="A niche software pipeline with a price discipline, and a new-build programme that earns its next stage."
        lede="Both tabs read one server payload and are held to the same hurdle rates the capital desk uses. Drag a card one stage at a time; the rule is enforced on the server as well."
        meta={
          <>
            <span>{live.length} live targets</span>
            <span>·</span>
            <span>{compactMoney(pipelineValue)} asking</span>
            <span>·</span>
            <span>{liveTheses.length} live theses</span>
            <span>·</span>
            <span>
              hurdle {pct(targetRoic, 0)} ROIC / {pct(targetIrr, 0)} IRR
            </span>
          </>
        }
        actions={<SegTabs options={[{ value: "acquisitions", label: "Deal flow", count: payload.deals.length }, { value: "incubations", label: "New Builds", count: payload.incubations.length }]} value={tab} onChange={setTab} />}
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

        <StatStrip className="grid-cols-2 xl:grid-cols-6">
          <Stat label="Live targets" value={String(live.length)} sub={`${payload.deals.filter((deal) => deal.stage === "passed").length} passed`} />
          <Stat label="In diligence or beyond" value={String(inDiligence.length)} sub="diligence, LOI, closing" />
          <Stat label="Asking price" value={<span className="font-mono tabular-nums">{compactMoney(pipelineValue)}</span>} sub="across the live pipeline" />
          <Stat label="Live theses" value={String(liveTheses.length)} sub={`${payload.incubations.filter((row) => row.stage === "sunset").length} sunset`} />
          <Stat label="New-Build Capital" value={<span className="font-mono tabular-nums">{compactMoney(studioSpent)}</span>} sub={`of ${compactMoney(studioCap)} committed`} />
          <Stat label="Graduated" value={String(graduated)} sub="spun out to operating companies" />
        </StatStrip>

        {tab === "acquisitions" ? (
          <DealBoard
            deals={payload.deals}
            targetIrr={targetIrr}
            targetRoic={targetRoic}
            onMove={moveDeal}
            onSave={saveDeal}
            onDelete={deleteDeal}
            onDiligence={setDiligence}
          />
        ) : (
          <IncubationLab
            incubations={payload.incubations}
            onMove={moveIncubation}
            onSave={saveIncubation}
            onDelete={deleteIncubation}
            onGraduate={graduate}
          />
        )}

        <div className="flex flex-wrap items-center gap-2 font-mono text-[9.5px] text-muted-foreground">
          <span>The pipeline and the new-build programme are holdco books.</span>
          <span>·</span>
          <span>Every route behind this desk answers 403 to a company member, and the page refuses them before it renders.</span>
        </div>
      </div>
    </div>
  )
}
