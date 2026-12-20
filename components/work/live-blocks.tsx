"use client"

import { cn } from "cn"
import Link from "next/link"
import { Meter, Tag } from "@/components/terminal/kit"
import { compactMoney, pct } from "@/lib/format"
import type { LiveMetric, WorkspacePayload } from "@/lib/ops/workspace"
import type { BoardBlock, KpiBlock, MetricBlock } from "@/lib/ops/doc"
import { buildBoard, statusIndex } from "@/lib/ops/work-engine"
import { TASK_STATUS_LABEL, type Task } from "@/lib/ops/types"

/**
 * The live blocks.
 *
 * A live block reads the same data the desk reads, at render time, from the
 * payload the page was opened with. There is no copy of a number in the page body:
 * a memo that embeds a metric re-reads it every time the page is drawn, so the
 * memo cannot go stale.
 *
 * A block also carries its binding, so the same page opened for another company
 * reads that company's figures.
 */

export function LiveKpiStrip({ block, payload }: { block: KpiBlock; payload: WorkspacePayload | null }) {
  if (!payload) return <Placeholder label="KPI strip" note="Reading the portfolio…" />
  const company = block.companyId ? payload.companies.find((entry) => entry.id === block.companyId) : null
  const metrics = block.companyId
    ? metricsForCompany(payload, block.companyId)
    : payload.metrics
  return (
    <figure className="border border-amber/30 bg-background">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1">
        <span className="flex items-center gap-1.5 font-mono text-[9px] tracking-[0.16em] text-amber uppercase">
          <span className="inline-block size-1.5 bg-amber" aria-hidden />
          Live KPI strip
        </span>
        <span className="font-mono text-[9px] text-muted-foreground">
          {company ? `${company.code} · ${company.name}` : "every company in scope"} · closed month {payload.asOf}
        </span>
      </figcaption>
      <div className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.id} className="bg-card px-2.5 py-2">
            <div className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">{metric.label}</div>
            <div className="mt-0.5 font-mono text-[15px] tabular-nums">{printMetric(metric)}</div>
            <div className="truncate font-mono text-[9px] text-muted-foreground">{metric.source}</div>
          </div>
        ))}
      </div>
    </figure>
  )
}

export function LiveMetricBadge({ block, payload }: { block: MetricBlock; payload: WorkspacePayload | null }) {
  if (!payload) return <Placeholder label="Metric" note="Reading the portfolio…" inline />
  const metric = (block.companyId ? metricsForCompany(payload, block.companyId) : payload.metrics).find((entry) => entry.id === block.metric) ?? payload.metrics[0]
  const company = block.companyId ? payload.companies.find((entry) => entry.id === block.companyId) : null
  if (!metric) return <Placeholder label="Metric" note="No figure in scope" inline />
  return (
    <span
      className="inline-flex items-baseline gap-1.5 border border-amber/40 bg-amber/[0.06] px-1.5 py-px align-baseline font-mono text-[11px]"
      title={`${metric.label}${company ? ` · ${company.name}` : ""} · ${metric.source}`}
    >
      <span className="text-[8.5px] tracking-[0.14em] text-amber uppercase">{metric.label}</span>
      <span className="tabular-nums">{printMetric(metric)}</span>
    </span>
  )
}

export function LiveBoardSlice({ block, payload, onOpenTask }: { block: BoardBlock; payload: WorkspacePayload | null; onOpenTask?: (task: Task) => void }) {
  if (!payload) return <Placeholder label="Board slice" note="Reading the board…" />
  const scoped = payload.tasks.filter((task) => (!block.companyId || task.companyId === block.companyId) && (!block.tag || task.tag === block.tag))
  const lanes = buildBoard(scoped)
  const company = block.companyId ? payload.companies.find((entry) => entry.id === block.companyId) : null
  const open = scoped.filter((task) => task.status !== "done")
  return (
    <figure className="border border-border bg-background">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1">
        <span className="flex items-center gap-1.5 font-mono text-[9px] tracking-[0.16em] text-amber uppercase">
          <span className="inline-block size-1.5 bg-up" aria-hidden />
          Live board slice
        </span>
        <span className="font-mono text-[9px] text-muted-foreground">
          {company ? company.name : "every company in scope"}
          {block.tag ? ` · #${block.tag}` : ""} · {open.length} open of {scoped.length}
        </span>
      </figcaption>
      <div className="grid gap-px bg-border sm:grid-cols-3 xl:grid-cols-5">
        {lanes.map((lane) => (
          <div key={lane.spec.status} className="min-w-0 bg-card px-1.5 py-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-[9px] tracking-[0.12em] text-muted-foreground uppercase">{lane.spec.label}</span>
              <span className={cn("font-mono text-[9px] tabular-nums", lane.wip === "over" ? "text-down" : lane.wip === "at" ? "text-amber" : "text-muted-foreground")}>{lane.count}</span>
            </div>
            <ul className="mt-1 grid gap-0.5">
              {lane.tasks.slice(0, 5).map((task) => (
                <li key={task.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenTask?.(task)}
                    className={cn(
                      "block w-full truncate border-l-2 pl-1 text-left text-[10px] leading-tight",
                      task.status === "blocked" ? "border-down/70 text-down" : task.status === "done" ? "border-up/60 text-muted-foreground line-through" : "border-amber/50 hover:text-amber",
                    )}
                    title={task.title}
                  >
                    {task.title}
                  </button>
                </li>
              ))}
              {lane.count === 0 ? <li className="font-mono text-[9px] text-muted-foreground/60">—</li> : null}
              {lane.count > 5 ? <li className="font-mono text-[9px] text-muted-foreground">+{lane.count - 5} more</li> : null}
            </ul>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-2 py-1 font-mono text-[9px] text-muted-foreground">
        <span>Progress</span>
        <Meter value={scoped.length ? (scoped.filter((task) => task.status === "done").length / scoped.length) * 100 : 0} tone="up" height={3} />
        <span className="tabular-nums">{scoped.length ? Math.round((scoped.filter((task) => task.status === "done").length / scoped.length) * 100) : 0}%</span>
        <Link href="/work" className="ml-auto hover:text-amber">
          open the desk ↗
        </Link>
      </div>
    </figure>
  )
}

function Placeholder({ label, note, inline }: { label: string; note: string; inline?: boolean }) {
  return (
    <span className={cn("border border-dashed border-border font-mono text-[10px] text-muted-foreground", inline ? "px-1.5 py-px" : "block px-2 py-1.5")}>
      {label} · {note}
    </span>
  )
}

export function printMetric(metric: LiveMetric) {
  // A figure the book cannot support prints as a dash with its reason under it,
  // rather than as a zero the reader would mistake for a real reading.
  if (metric.value === null) return "—"
  if (metric.kind === "money") return compactMoney(metric.value)
  if (metric.kind === "pct") return pct(metric.value)
  if (metric.kind === "months") return `${metric.value.toFixed(1)} mo`
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(metric.value)
}

/**
 * The six figures for one company.
 *
 * A live block bound to a company reads that company's own statement rather than
 * the rollup, which is the whole point of a company memo: the figures under the
 * prose are the figures the prose is about.
 */
export function metricsForCompany(payload: WorkspacePayload, companyId: string): LiveMetric[] {
  const company = payload.companies.find((entry) => entry.id === companyId)
  if (!company) return payload.metrics
  const tasks = payload.tasks.filter((task) => task.companyId === companyId)
  const shipped = tasks.filter((task) => task.status === "done").length
  const live = tasks.filter((task) => task.status !== "done").length
  const blocked = tasks.filter((task) => task.status === "blocked" || task.blockedReason).length
  return [
    { ...pick(payload.metrics, "mrr"), source: `${company.code} · closed month` },
    { ...pick(payload.metrics, "cash"), source: `${company.code} · closing balance` },
    { ...pick(payload.metrics, "runway"), source: `${company.code} · months at this burn` },
    { ...pick(payload.metrics, "net_margin"), source: `${company.code} · closed month` },
    { id: "shipped", label: "Shipped", value: shipped, kind: "count", source: `of ${tasks.length} on the board` },
    { id: "velocity", label: "Live", value: live, kind: "count", source: `${blocked} blocked · ${company.model}` },
  ]
}

function pick(metrics: LiveMetric[], id: LiveMetric["id"]): LiveMetric {
  return metrics.find((metric) => metric.id === id) ?? { id, label: id, value: 0, kind: "count", source: "" }
}

/** The lane a live board prints, for a caller that wants the same order. */
export function liveLaneOrder() {
  return (["backlog", "todo", "doing", "review", "done"] as const).map((status) => ({ status, label: TASK_STATUS_LABEL[status], index: statusIndex(status) }))
}

export function LiveTag({ children }: { children: React.ReactNode }) {
  return <Tag tone="warn">{children}</Tag>
}
