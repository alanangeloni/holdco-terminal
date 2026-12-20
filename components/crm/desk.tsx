"use client"

import { useMemo, useState } from "react"
import { useScope } from "@/lib/scope"
import { Button } from "@/components/ui/button"
import { Empty, PageHead, Panel, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { compactMoney, money, pct } from "@/lib/format"
import { OPEN_STAGES, STAGE_LABEL, isOpenStage, type Account, type BoardItem, type Deal, type DealStage } from "@/lib/crm/model"
import { isStaleDeal, type BoardGrouping } from "@/lib/crm/math"
import { AccountsDirectory } from "./accounts"
import { AutomationDesk } from "./automations"
import { OperationsBoard } from "./board"
import { ForecastTab } from "./forecast"
import { InspectorDrawer, type InspectorTarget } from "./inspector"
import { PipelineBoard, QuickAddDeal, type PipelineView } from "./pipeline"
import { CompanyChip, KindPill, Pill } from "./ui"
import { useCrm } from "./use-crm"

/**
 * The CRM desk.
 *
 * Five tabs over one server-narrowed snapshot: the pipeline, the accounts directory,
 * the forecast, the operations board, and the automation desk. The tabs are one
 * component because they share the snapshot and the inspector — a deal opened from
 * the board and the same deal opened from the table must be the same drawer.
 *
 * The company chips at the top are the owner's command view: they narrow the whole
 * desk to one company without changing the wall. A member sees the chip strip too,
 * but only ever their own company's chips, so the control is the same shape for both
 * sessions and the wall is never a missing feature.
 */

type Tab = "pipeline" | "accounts" | "forecast" | "operations" | "automations"

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "pipeline", label: "Pipeline", hint: "Drag a deal across the stages" },
  { id: "accounts", label: "Accounts", hint: "Inline-editable directory" },
  { id: "forecast", label: "Forecast", hint: "Weighted pipeline and the leaderboard" },
  { id: "operations", label: "Team & agents", hint: "Status, accountability and SLA" },
  { id: "automations", label: "Automations", hint: "Trigger, condition, action" },
]

export function CrmDesk() {
  const scope = useScope()
  const crm = useCrm()
  const [tab, setTab] = useState<Tab>("pipeline")
  const [view, setView] = useState<PipelineView>("board")
  const [target, setTarget] = useState<InspectorTarget>(null)
  const [grouping, setGrouping] = useState<BoardGrouping>("company")
  const [quickAdd, setQuickAdd] = useState<DealStage | null>(null)

  const snapshot = crm.snapshot
  // The fallbacks are memoised so a hook that depends on them does not re-run on
  // every render while the snapshot is still loading.
  const accounts = useMemo(() => snapshot?.accounts ?? [], [snapshot])
  const deals = useMemo(() => snapshot?.deals ?? [], [snapshot])
  const board = useMemo(() => snapshot?.board ?? [], [snapshot])
  const companies = useMemo(() => snapshot?.companies ?? [], [snapshot])
  const seats = useMemo(() => snapshot?.seats ?? [], [snapshot])
  const metrics = snapshot?.metrics

  const openDeals = useMemo(() => deals.filter((deal) => isOpenStage(deal.stage)), [deals])
  const stale = useMemo(() => deals.filter((deal) => isStaleDeal(deal)), [deals])
  const wonMtd = useMemo(() => {
    const month = new Date().toISOString().slice(0, 7)
    return deals
      .filter((deal) => deal.stage === "won" && (deal.closedAt ?? deal.updatedAt).slice(0, 7) === month)
      .reduce((sum, deal) => sum + deal.amount, 0)
  }, [deals])

  if (crm.error && !snapshot) {
    return (
      <div className="p-3">
        <Panel title="CRM unavailable">
          <p className="text-sm text-muted-foreground">{crm.error}</p>
          <Button size="sm" className="mt-2" onClick={crm.refresh}>
            Try again
          </Button>
        </Panel>
      </div>
    )
  }

  if (!snapshot || !metrics) {
    return (
      <div className="grid gap-2 p-3">
        <div className="h-6 w-48 animate-pulse bg-border" />
        <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="h-14 animate-pulse border border-border bg-card" />
          ))}
        </div>
        <div className="h-64 animate-pulse border border-border bg-card" />
      </div>
    )
  }

  const companyChips = companies.length ? companies : []
  const scopedLabel = crm.focus ? (companies.find((company) => company.id === crm.focus)?.name ?? crm.focus) : snapshot.holdcoWide ? "All companies" : "Your company"

  const onOpenDeal = (deal: Deal) => setTarget({ kind: "deal", id: deal.id })
  const onOpenAccount = (account: Account) => setTarget({ kind: "account", id: account.id })
  const onOpenItem = (item: BoardItem) => setTarget({ kind: "item", id: item.id })

  return (
    <div>
      <PageHead
        kicker={snapshot.holdcoWide ? "Cross-company command" : "Company desk"}
        title="CRM, team and agent operations"
        job="Every pipeline, every account, every teammate and every agent — and the rules that keep them moving."
        lede="Drag a deal across the stages, edit an account in its row, or run a rule and watch it write to the log. A company member sees only their own company; the HoldCo owner sees the whole group."
        meta={
          <>
            <span>{scopedLabel}</span>
            <span>·</span>
            <span>{accounts.length} accounts</span>
            <span>·</span>
            <span>{openDeals.length} open deals</span>
            <span>·</span>
            <span className={stale.length ? "text-down" : undefined}>{stale.length} stale</span>
            <span>·</span>
            <span>{snapshot.rules.length} rules</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-1">
            <CompanyChip name="All companies" code="All" active={crm.focus === null} onClick={() => crm.setFocus(null)} />
            {companyChips.map((company) => (
              <CompanyChip
                key={company.id}
                name={company.name}
                code={company.code}
                active={crm.focus === company.id}
                onClick={() => crm.setFocus(crm.focus === company.id ? null : company.id)}
              />
            ))}
          </div>
        }
      />

      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Open pipeline" value={<span className="font-mono tabular-nums">{compactMoney(metrics.totals.openValue)}</span>} sub={`${metrics.totals.openCount} lines`} />
          <Stat
            label="Weighted"
            value={<span className="font-mono tabular-nums text-amber">{compactMoney(metrics.totals.weightedValue)}</span>}
            sub={metrics.totals.openValue ? `${pct(metrics.totals.weightedValue / metrics.totals.openValue, 0)} of raw` : "—"}
          />
          <Stat label="Won this month" value={<span className="font-mono tabular-nums text-up">{compactMoney(wonMtd)}</span>} sub={`${metrics.totals.wonCount} won all told`} />
          <Stat label="Stale deals" value={<span className={`font-mono tabular-nums ${stale.length ? "text-down" : ""}`}>{stale.length}</span>} sub="untouched past 14 days" />
          <Stat label="Blocked items" value={<span className={`font-mono tabular-nums ${metrics.blockedItems ? "text-down" : ""}`}>{metrics.blockedItems}</span>} sub={`${metrics.overdueItems} overdue`} />
          <Stat
            label="SLA breaches"
            value={<span className={`font-mono tabular-nums ${metrics.capacity.filter((row) => row.slaHealth === "breach").length ? "text-down" : "text-up"}`}>{metrics.capacity.filter((row) => row.slaHealth === "breach").length}</span>}
            sub={`${seats.filter((seat) => seat.kind === "agent").length} agents on the roster`}
          />
        </StatStrip>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <nav className="flex flex-wrap border border-border" aria-label="CRM tabs">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                aria-pressed={tab === entry.id}
                title={entry.hint}
                onClick={() => setTab(entry.id)}
                className={`px-2.5 py-1 font-mono text-[10px] tracking-[0.1em] uppercase ${
                  tab === entry.id ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {entry.label}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            {tab === "pipeline" ? (
              <div className="flex border border-border">
                <button
                  type="button"
                  aria-pressed={view === "board"}
                  onClick={() => setView("board")}
                  className={`px-2 py-1 font-mono text-[10px] tracking-wider uppercase ${view === "board" ? "bg-amber text-primary-foreground" : "text-muted-foreground"}`}
                >
                  Board
                </button>
                <button
                  type="button"
                  aria-pressed={view === "table"}
                  onClick={() => setView("table")}
                  className={`px-2 py-1 font-mono text-[10px] tracking-wider uppercase ${view === "table" ? "bg-amber text-primary-foreground" : "text-muted-foreground"}`}
                >
                  Table
                </button>
              </div>
            ) : null}
            {crm.busy ? <Tag tone="warn">Writing</Tag> : null}
            <Button size="xs" variant="outline" onClick={crm.refresh}>
              Refresh
            </Button>
          </div>
        </div>

        {crm.error ? (
          <div className="border border-down/50 bg-down/5 px-2 py-1 font-mono text-[10px] text-down">{crm.error}</div>
        ) : null}

        {tab === "pipeline" ? (
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[9px] text-muted-foreground">
              <span>Stages: {OPEN_STAGES.map((stage) => STAGE_LABEL[stage]).join(" → ")} → Closed Won / Lost</span>
              <span className="text-amber">w = weighted at stage probability</span>
            </div>
            {quickAdd ? (
              <QuickAddDeal
                stage={quickAdd}
                companies={companies}
                seats={seats}
                accounts={accounts}
                defaultCompanyId={crm.focus}
                onClose={() => setQuickAdd(null)}
                onSubmit={(input) => crm.createDeal(input)}
              />
            ) : null}
            <PipelineBoard
              deals={deals}
              accounts={accounts}
              seats={seats}
              companies={companies}
              view={view}
              onOpen={onOpenDeal}
              onMove={(id, stage) => crm.moveDeal(id, stage)}
              onQuickAdd={(stage) => setQuickAdd(stage)}
              canEdit
            />
          </div>
        ) : null}

        {tab === "accounts" ? (
          <AccountsDirectory
            accounts={accounts}
            contacts={snapshot.contacts}
            deals={deals}
            seats={seats}
            companies={companies}
            onOpen={onOpenAccount}
            onUpdate={(id, input) => crm.updateAccount(id, input)}
            canEdit
          />
        ) : null}

        {tab === "forecast" ? <ForecastTab metrics={metrics} accounts={accounts} deals={deals} /> : null}

        {tab === "operations" ? (
          <OperationsBoard
            board={board}
            seats={seats}
            companies={companies}
            capacity={metrics.capacity}
            grouping={grouping}
            onGrouping={setGrouping}
            onOpen={onOpenItem}
            onUpdate={(id, input) => crm.updateBoardItem(id, input)}
            onReassign={(id, ownerActorId) => crm.reassign(id, ownerActorId)}
            onEscalate={(id, flag) => crm.escalate(id, flag)}
            canEdit
          />
        ) : null}

        {tab === "automations" ? (
          <AutomationDesk
            rules={snapshot.rules}
            runs={snapshot.runs}
            seats={seats}
            companies={companies}
            holdcoWide={snapshot.holdcoWide}
            onToggle={(rule, active) => crm.updateRule(rule.id, { active })}
            onRun={(id) => crm.runRule(id)}
            onRunAll={() => crm.runAllRules()}
            onCreate={(input) => crm.createRule(input)}
            onDelete={(id) => crm.deleteRule(id)}
            busy={crm.busy}
            canEdit
          />
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-1 font-mono text-[9px] text-muted-foreground">
          <KindPill kind="human" /> person
          <KindPill kind="agent" /> agent
          <Pill tone="up">On Track</Pill>
          <Pill tone="warn">In Progress</Pill>
          <Pill tone="violet">Needs Review</Pill>
          <Pill tone="orange">Waiting</Pill>
          <Pill tone="pink">At Risk</Pill>
          <Pill tone="down">Blocked</Pill>
          <span>·</span>
          <span>{money(metrics.totals.weightedValue)} weighted across {companies.length} companies</span>
        </div>

        {scope.signedIn === false ? (
          <Empty>You are reading the demo book. Switch user to see the company wall from the other side.</Empty>
        ) : null}
      </div>

      <InspectorDrawer
        target={target}
        accounts={accounts}
        deals={deals}
        contacts={snapshot.contacts}
        activity={snapshot.activity}
        board={board}
        seats={seats}
        companies={companies}
        onClose={() => setTarget(null)}
        onLogActivity={(input) => crm.logActivity(input)}
        onUpdateDeal={(id, input) => crm.updateDeal(id, input)}
        onUpdateItem={(id, input) => crm.updateBoardItem(id, input)}
        onOpenDeal={(deal) => setTarget({ kind: "deal", id: deal.id })}
        canEdit
      />
    </div>
  )
}
