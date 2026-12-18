"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Panel } from "@/components/terminal/kit"
import {
  ACTIONS,
  ACTION_LABEL,
  HEALTH_LEVELS,
  HEALTH_LABEL,
  PRIORITIES,
  STAGE_LABEL,
  TRIGGERS,
  TRIGGER_LABEL,
  WORK_STATUSES,
  WORK_STATUS_LABEL,
  isStage,
  type ActionKind,
  type AutomationRule,
  type AutomationRun,
  type TriggerKind,
} from "@/lib/crm/model"
import { describeRule } from "@/lib/crm/math"
import type { CrmSeat } from "@/lib/crm/repo"
import { Pill, ageLabel } from "./ui"

/**
 * The automation desk.
 *
 * A rule is a trigger, a condition and an action, and the desk shows all three in
 * one line so a reader never has to open it to know what it does. The run button is
 * real: it evaluates the rule against the caller's own narrowed snapshot, writes a
 * timestamped line for every match, and applies the action the rule names. The log
 * below is what proves the rule fired.
 */

const CONDITION_OPTIONS: Record<TriggerKind, { value: string; label: string }[]> = {
  deal_stage: Object.entries(STAGE_LABEL).map(([value, label]) => ({ value, label })),
  deal_stale: Object.entries(STAGE_LABEL).map(([value, label]) => ({ value, label })),
  board_blocked: WORK_STATUSES.map((status) => ({ value: status, label: WORK_STATUS_LABEL[status] })),
  account_health: HEALTH_LEVELS.map((level) => ({ value: level, label: HEALTH_LABEL[level] })),
}

export function AutomationDesk({
  rules,
  runs,
  seats,
  companies,
  holdcoWide,
  onToggle,
  onRun,
  onRunAll,
  onCreate,
  onDelete,
  busy,
  canEdit,
}: {
  rules: AutomationRule[]
  runs: AutomationRun[]
  seats: CrmSeat[]
  companies: { id: string; name: string; code: string }[]
  holdcoWide: boolean
  onToggle: (rule: AutomationRule, active: boolean) => void
  onRun: (id: string) => void
  onRunAll: () => void
  onCreate: (input: Record<string, unknown>) => void
  onDelete: (id: string) => void
  busy: boolean
  canEdit: boolean
}) {
  const [builder, setBuilder] = useState(false)
  const companyFor = useMemo(() => new Map(companies.map((company) => [company.id, company])), [companies])

  const active = rules.filter((rule) => rule.active).length
  const recent = runs.slice(0, 40)
  const fired = runs.filter((run) => run.result === "fired").length

  return (
    <div className="grid gap-2">
      <div className="grid gap-2 xl:grid-cols-[1.6fr_1fr]">
        <Panel
          title="Rules"
          sub={`${rules.length} rules · ${active} active · ${holdcoWide ? "the owner's cross-company view" : "your company's rules"}`}
          bodyClassName="p-0"
          action={
            <div className="flex items-center gap-1">
              <Button size="xs" variant="outline" onClick={onRunAll} disabled={busy || !canEdit}>
                Run all
              </Button>
              <Button size="xs" onClick={() => setBuilder((open) => !open)} disabled={!canEdit}>
                + New rule
              </Button>
            </div>
          }
        >
          {builder ? (
            <RuleBuilder
              companies={companies}
              holdcoWide={holdcoWide}
              onCancel={() => setBuilder(false)}
              onCreate={(input) => {
                onCreate(input)
                setBuilder(false)
              }}
            />
          ) : null}
          <div className="grid gap-px bg-border">
            {rules.map((rule) => {
              const company = rule.companyId ? companyFor.get(rule.companyId) : undefined
              const lastRun = runs.find((run) => run.ruleId === rule.id)
              return (
                <div key={rule.id} className="bg-card p-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="truncate text-[11.5px]">{rule.name}</span>
                        <Pill tone={rule.active ? "up" : "neutral"}>{rule.active ? "Active" : "Paused"}</Pill>
                        {company ? (
                          <Pill tone="neutral" title={company.name}>
                            {company.code}
                          </Pill>
                        ) : (
                          <Pill tone="violet">Holdco</Pill>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">{describeRule(rule)}</div>
                      {rule.actionNote ? <div className="mt-0.5 text-[10px] text-muted-foreground">{rule.actionNote}</div> : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex gap-1">
                        <Button size="xs" variant="outline" onClick={() => onRun(rule.id)} disabled={busy || !canEdit}>
                          Run
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => onToggle(rule, !rule.active)} disabled={!canEdit}>
                          {rule.active ? "Pause" : "Resume"}
                        </Button>
                        <Button size="xs" variant="ghost" className="text-down" onClick={() => onDelete(rule.id)} disabled={!canEdit}>
                          Delete
                        </Button>
                      </div>
                      <span className="font-mono text-[8.5px] text-muted-foreground">
                        {lastRun ? `last run ${ageLabel(lastRun.firedAt)}` : "never run"}
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
            {rules.length === 0 ? <p className="bg-card px-3 py-6 text-center text-muted-foreground">No rules on this desk yet.</p> : null}
          </div>
        </Panel>

        <Panel title="Automation run log" sub={`${runs.length} entries · ${fired} fired`} bodyClassName="p-0">
          <div className="max-h-[36rem] overflow-auto">
            <ol className="divide-y divide-border/50">
              {recent.map((run) => (
                <li key={run.id} className="px-2 py-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[9px] tracking-[0.1em] uppercase text-muted-foreground">{run.ruleName}</span>
                    <Pill tone={run.result === "fired" ? "up" : run.result === "error" ? "down" : "neutral"}>{run.result}</Pill>
                  </div>
                  <div className="text-[10.5px]">{run.targetLabel || "No target"}</div>
                  <div className="text-[10px] text-muted-foreground">{run.summary}</div>
                  <div className="font-mono text-[8.5px] text-muted-foreground">
                    {new Date(run.firedAt).toISOString().slice(0, 16).replace("T", " ")} · {ageLabel(run.firedAt)}
                  </div>
                </li>
              ))}
              {recent.length === 0 ? <li className="px-3 py-6 text-center text-muted-foreground">Nothing has run yet.</li> : null}
            </ol>
          </div>
        </Panel>
      </div>

      <Panel title="What the seeded rules do" sub="The four the desk ships with, stated in one line each.">
        <div className="grid gap-1 text-[11px]">
          <p>
            <span className="text-amber">Won deal →</span> creates the onboarding work item and logs the revenue alert against the company.
          </p>
          <p>
            <span className="text-amber">Blocked past 48h →</span> flags the item for CEO escalation, which the accountability strip then counts.
          </p>
          <p>
            <span className="text-amber">Proposal sitting over 7 days →</span> marks the deal stale and notifies its owner; the card grows a stale badge.
          </p>
          <p>
            <span className="text-amber">Account drops to At Risk →</span> opens an executive check-in task against the account owner.
          </p>
          <p className="font-mono text-[9px] text-muted-foreground">
            {seats.length} seats are read by these rules. A rule only ever sees the rows the session may read.
          </p>
        </div>
      </Panel>
    </div>
  )
}

function RuleBuilder({
  companies,
  holdcoWide,
  onCancel,
  onCreate,
}: {
  companies: { id: string; name: string; code: string }[]
  holdcoWide: boolean
  onCancel: () => void
  onCreate: (input: Record<string, unknown>) => void
}) {
  const [name, setName] = useState("")
  const [trigger, setTrigger] = useState<TriggerKind>("deal_stage")
  const [condition, setCondition] = useState("won")
  const [threshold, setThreshold] = useState("0")
  const [action, setAction] = useState<ActionKind>("create_task")
  const [note, setNote] = useState("")
  const [companyId, setCompanyId] = useState(holdcoWide ? "" : (companies[0]?.id ?? ""))

  const options = CONDITION_OPTIONS[trigger]
  const conditionIsStage = trigger === "deal_stage" || trigger === "deal_stale"
  const conditionValue = conditionIsStage && isStage(condition) ? condition : condition || options[0]?.value || ""

  const submit = () => {
    if (!name.trim()) return
    onCreate({
      name: name.trim(),
      trigger,
      condition: conditionValue,
      thresholdDays: Number(threshold) || 0,
      action,
      actionNote: note.trim(),
      companyId: companyId || null,
    })
  }

  return (
    <div className="border-b border-amber/40 bg-background/60 p-2">
      <div className="mb-1 font-mono text-[9.5px] tracking-[0.12em] text-amber uppercase">New rule</div>
      <div className="grid gap-1 sm:grid-cols-2">
        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Rule name" className="h-7 text-[11px]" aria-label="Rule name" />
        <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="What the action writes (optional)" className="h-7 text-[11px]" aria-label="Action note" />
        <label className="flex items-center gap-1 font-mono text-[9px] text-muted-foreground uppercase">
          Trigger
          <select
            value={trigger}
            onChange={(event) => {
              const next = event.target.value as TriggerKind
              setTrigger(next)
              setCondition(CONDITION_OPTIONS[next][0].value)
            }}
            className="h-7 flex-1 border border-border bg-background px-1 font-mono text-[10px] text-foreground"
          >
            {TRIGGERS.map((value) => (
              <option key={value} value={value}>
                {TRIGGER_LABEL[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 font-mono text-[9px] text-muted-foreground uppercase">
          Condition
          <select
            value={conditionValue}
            onChange={(event) => setCondition(event.target.value)}
            className="h-7 flex-1 border border-border bg-background px-1 font-mono text-[10px] text-foreground"
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 font-mono text-[9px] text-muted-foreground uppercase">
          Days
          <Input value={threshold} onChange={(event) => setThreshold(event.target.value)} inputMode="numeric" className="h-7 flex-1 font-mono text-[10px]" aria-label="Threshold days" />
        </label>
        <label className="flex items-center gap-1 font-mono text-[9px] text-muted-foreground uppercase">
          Action
          <select
            value={action}
            onChange={(event) => setAction(event.target.value as ActionKind)}
            className="h-7 flex-1 border border-border bg-background px-1 font-mono text-[10px] text-foreground"
          >
            {ACTIONS.map((value) => (
              <option key={value} value={value}>
                {ACTION_LABEL[value]}
              </option>
            ))}
          </select>
        </label>
        {holdcoWide ? (
          <label className="flex items-center gap-1 font-mono text-[9px] text-muted-foreground uppercase">
            Scope
            <select
              value={companyId}
              onChange={(event) => setCompanyId(event.target.value)}
              className="h-7 flex-1 border border-border bg-background px-1 font-mono text-[10px] text-foreground"
            >
              <option value="">Holdco-wide</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.code} · {company.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <div className="mt-1 flex items-center gap-1">
        <Button size="xs" onClick={submit} disabled={!name.trim()}>
          Create
        </Button>
        <Button size="xs" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <span className="font-mono text-[9px] text-muted-foreground">
          When {TRIGGER_LABEL[trigger].toLowerCase()} → {ACTION_LABEL[action].toLowerCase()}
        </span>
      </div>
    </div>
  )
}

export { PRIORITIES }
