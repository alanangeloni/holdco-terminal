"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { cn } from "cn"
import { OpsLink, StatusPip } from "@/components/warroom/kit"
import { Spark } from "@/components/charts/charts"
import { useHud } from "@/components/warroom/hud-state"
import { HEALTH_LABEL } from "@/lib/capital"
import { compactMoney, pct } from "@/lib/format"
import { companyCodeFor, deltaChip, type PortfolioNode } from "@/lib/hud"
import { sparkline } from "@/lib/view"
import type { Book } from "@/lib/types"

/**
 * The portfolio overview.
 *
 * One view, two readings of the same companies:
 *
 *   - **Radar view** — a constellation of every company in scope around a centre.
 *     A node's ring is its health tier, its arc is revenue velocity, its warning
 *     mark is a runway inside six months, and its pips are the people and agents
 *     currently assigned. Clicking a node opens its detail panel.
 *   - **Table view** — the same companies as a dense terminal grid: revenue,
 *     margin, net, runway, velocity, alerts, staffing, and a live sparkline.
 *
 * Both read the payload `/api/ops/hud` settled for this session, so a company
 * member's view holds one company and no holdco-level flag. Every figure is one
 * the book already carries.
 */

type View = "map" | "matrix"

const TONE_VAR: Record<PortfolioNode["tone"], string> = {
  up: "var(--up)",
  warn: "var(--amber)",
  down: "var(--down)",
  idle: "var(--steel)",
}

function healthRing(node: PortfolioNode) {
  // grow: a full ring; hold: three quarters; fix: half; stop: a broken arc.
  const health = node.health
  if (health === "grow") return 1
  if (health === "hold") return 0.75
  if (health === "fix") return 0.5
  return 0.3
}

function arcPath(cx: number, cy: number, radius: number, fraction: number) {
  if (fraction >= 1) {
    return `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius}`
  }
  const angle = fraction * Math.PI * 2
  const x = cx + radius * Math.sin(angle)
  const y = cy - radius * Math.cos(angle)
  return `M ${cx} ${cy - radius} A ${radius} ${radius} 0 ${fraction > 0.5 ? 1 : 0} 1 ${x} ${y}`
}

export function PortfolioRadar({ book }: { book: Book }) {
  const hud = useHud()
  const nodes = useMemo(() => hud.payload?.nodes ?? [], [hud.payload])
  const [view, setView] = useState<View>("map")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = useMemo(() => nodes.find((node) => node.id === selectedId) ?? nodes[0] ?? null, [nodes, selectedId])
  const currency = book.holdcos[0]?.currency ?? "USD"
  const elevated = nodes.reduce((sum, node) => sum + node.highAlerts, 0)

  return (
    <section className="wr-panel wr-corners-4 min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-[9px] tracking-[0.18em] text-amber/80">OVR</span>
          <h2 className="truncate text-[11px] font-medium tracking-[0.16em] uppercase">Portfolio overview</h2>
          <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">
            {nodes.length} compan{nodes.length === 1 ? "y" : "ies"} · {elevated} elevated · {hud.payload?.holdcoWide ? "holdco scope" : "company scope"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <div className="flex border border-border">
            {([
              ["map", "Radar view"],
              ["matrix", "Table view"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => setView(value)}
                className={cn(
                  "px-2 py-1 font-mono text-[9.5px] tracking-[0.14em] uppercase",
                  view === value ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {nodes.length === 0 ? (
        <p className="px-2.5 py-6 text-[11px] text-muted-foreground">No company is in scope for this session.</p>
      ) : view === "map" ? (
        <div>
          {/* A keyboard-reachable selector for the same companies the radar draws,
              so it is usable without a pointer and every company is one Tab away. */}
          <div className="flex flex-wrap items-center gap-1 border-b border-border/60 px-2 py-1">
            <span className="font-mono text-[8.5px] tracking-[0.16em] text-muted-foreground uppercase">Companies</span>
            {nodes.map((node) => (
              <button
                key={node.id}
                type="button"
                onClick={() => setSelectedId(node.id)}
                aria-pressed={selected?.id === node.id}
                title={`${node.name} · ${HEALTH_LABEL[node.health]}`}
                className={cn(
                  "border px-1 font-mono text-[8.5px] tracking-[0.1em] uppercase",
                  selected?.id === node.id ? "border-amber bg-amber/15 text-amber" : "border-border text-muted-foreground hover:border-amber/60 hover:text-amber",
                )}
              >
                {companyCodeFor(node.id)}
                {node.highAlerts ? <span className="ml-0.5 text-down">{node.highAlerts}</span> : null}
              </button>
            ))}
          </div>
          <div className="grid gap-0 xl:h-[356px] xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <RadarView nodes={nodes} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
            <div className="min-h-0 overflow-y-auto">
              <DetailPanel node={selected} book={book} currency={currency} />
            </div>
          </div>
        </div>
      ) : (
        <TableView nodes={nodes} book={book} currency={currency} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
      )}
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Radar view                                                         */
/* ------------------------------------------------------------------ */

function RadarView({
  nodes,
  selectedId,
  onSelect,
}: {
  nodes: PortfolioNode[]
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const [hovered, setHovered] = useState<string | null>(null)
  return (
    <div className="relative h-[340px] border-b border-border/60 xl:h-full xl:min-h-0 xl:border-r xl:border-b-0">
      <svg viewBox="0 0 100 100" className="h-full min-h-[300px] w-full" role="img" aria-label="Portfolio overview chart" style={{ pointerEvents: "none" }}>
        <defs>
          <radialGradient id="rdr-hub" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--amber)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--amber)" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* The grid the chart is drawn on: hairline, faint, and never blue. */}
        {[16, 32, 48, 64, 80].map((line) => (
          <g key={line} stroke="var(--border)" strokeWidth="0.12" opacity="0.55">
            <line x1={line} y1="4" x2={line} y2="96" />
            <line x1="4" y1={line} x2="96" y2={line} />
          </g>
        ))}
        {/* Rings around the hub, labelled by radius so the reading is spatial. */}
        {[35, 24].map((radius, index) => (
          <circle
            key={radius}
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke="var(--border)"
            strokeWidth="0.16"
            strokeDasharray={index === 0 ? "0" : "1 2"}
            opacity="0.7"
          />
        ))}
        <circle cx="50" cy="50" r="9" fill="url(#rdr-hub)" />
        <circle cx="50" cy="50" r="0.9" fill="var(--amber)" />
        <text x="50" y="47" textAnchor="middle" className="fill-muted-foreground" style={{ fontSize: 2.4, letterSpacing: "0.18em", fontFamily: "var(--app-font-mono)" }}>
          HOLDCO
        </text>
        {/* One sweep, only when motion is allowed; it is CSS, not JS. */}
        <g className="rdr-sweep" style={{ transformOrigin: "50px 50px" }}>
          <line x1="50" y1="50" x2="50" y2="15" stroke="var(--amber)" strokeWidth="0.3" opacity="0.35" />
        </g>

        {nodes.map((node) => {
          const colour = TONE_VAR[node.tone]
          const on = node.id === selectedId
          const hot = node.id === hovered
          const ringFraction = healthRing(node)
          const velocity = node.velocity ?? 0
          // A node grows a little with revenue rank, so the biggest company reads first.
          const size = 3.2 + Math.min(1.6, (node.revenue ?? 0) / 1_400_000)
          return (
            <g
              key={node.id}
              transform={`translate(${node.x} ${node.y})`}
              className="cursor-pointer"
              style={{ pointerEvents: "auto" }}
              onMouseEnter={() => setHovered(node.id)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelect(node.id)}
              role="button"
              tabIndex={0}
              aria-label={`${node.name} · ${HEALTH_LABEL[node.health]} · ${node.revenueLabel} revenue`}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault()
                  onSelect(node.id)
                }
              }}
            >
              {/* A leader line back to the centre, so the constellation reads as one system. */}
              <line x1="0" y1="0" x2={50 - node.x} y2={50 - node.y} stroke="var(--border)" strokeWidth="0.1" opacity="0.4" />
              {/* Selection halo. */}
              {(on || hot) && <circle r={size + 2.4} fill="none" stroke={colour} strokeWidth="0.2" opacity={on ? 0.8 : 0.4} />}
              {/* Runway warning: a broken outer mark, never a colour of its own. */}
              {node.runwayThreat && (
                <circle r={size + 1.4} fill="none" stroke="var(--down)" strokeWidth="0.25" strokeDasharray="0.7 0.9" opacity="0.85" />
              )}
              {/* Health tier as an arc: full for grow, broken for stop. */}
              <path d={arcPath(0, 0, size, ringFraction)} fill="none" stroke={colour} strokeWidth="0.35" strokeLinecap="round" opacity="0.9" />
              {/* The node body. */}
              <circle r={size - 0.9} fill="var(--card)" stroke={colour} strokeWidth="0.22" />
              {/* Revenue velocity: a bar off the node's edge, green up, red down. */}
              <line
                x1={size + 0.4}
                y1="0"
                x2={size + 0.4 + Math.min(3.2, Math.abs(velocity) * 22)}
                y2="0"
                stroke={velocity >= 0 ? "var(--up)" : "var(--down)"}
                strokeWidth="0.4"
                opacity="0.9"
              />
              {/* Staffing pips: one per assigned human and agent, lit when live. */}
              {Array.from({ length: Math.min(5, node.online) }).map((_, index) => (
                <circle key={index} cx={-size + 0.6 + index * 1.05} cy={size + 0.9} r="0.32" fill="var(--up)" opacity="0.9" />
              ))}
              <text
                x="0"
                y={size + 3.4}
                textAnchor="middle"
                style={{ fontSize: 2.2, letterSpacing: "0.1em", fontFamily: "var(--app-font-mono)" }}
                className={on ? "fill-amber" : "fill-foreground/80"}
              >
                {companyCodeFor(node.id)}
              </text>
              {node.highAlerts > 0 ? (
                <text x={size + 1.4} y={-size - 0.4} style={{ fontSize: 2.1, fontFamily: "var(--app-font-mono)" }} className="fill-down">
                  {node.highAlerts}
                </text>
              ) : null}
              {node.flagship ? <circle cx="0" cy={-size - 1.3} r="0.45" fill="var(--amber)" /> : null}
            </g>
          )
        })}
      </svg>
      <div className="pointer-events-none absolute bottom-1.5 left-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[8.5px] tracking-[0.12em] text-muted-foreground uppercase">
        <span className="flex items-center gap-1">
          <span className="inline-block size-1.5 rounded-full" style={{ background: "var(--up)" }} /> grow
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-1.5 rounded-full" style={{ background: "var(--amber)" }} /> hold / fix
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-1.5 rounded-full" style={{ background: "var(--down)" }} /> stop
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-1.5 rounded-full border border-dashed" style={{ borderColor: "var(--down)" }} /> runway &lt; 6mo
        </span>
        <span>click a company for details</span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Detail panel                                                       */
/* ------------------------------------------------------------------ */

function DetailPanel({ node, book, currency }: { node: PortfolioNode | null; book: Book; currency: string }) {
  if (!node) {
    return <p className="px-2.5 py-6 text-[11px] text-muted-foreground">Select a company on the chart.</p>
  }
  const velocity = deltaChip(node.velocity)
  const runwayTone = node.runway === null ? "neutral" : node.runwayThreat ? "down" : "up"
  return (
    <div className="flex min-w-0 flex-col">
      <div className="border-b border-border/70 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <StatusPip tone={node.highAlerts ? "down" : node.tone} live={node.flagship} label={node.highAlerts ? "Under alert" : "Nominal"} />
          <span className="font-mono text-[9px] tracking-[0.16em] text-amber/80">{companyCodeFor(node.id)}</span>
          <span className="truncate text-[12px] font-medium">{node.name}</span>
          {node.flagship ? <span className="ml-auto shrink-0 border border-amber/50 px-1 font-mono text-[8px] tracking-[0.14em] text-amber">FLAGSHIP</span> : null}
        </div>
        <div className="mt-0.5 font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">
          {HEALTH_LABEL[node.health]} · {node.highAlerts} high / {node.alerts} alerts · {node.online} online
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-px bg-border/60">
        <Cell label="Revenue" value={node.revenueLabel} sub={`${velocity.text} m/m`} tone={velocity.tone} />
        <Cell label="Gross margin" value={node.grossMargin === null ? "—" : pct(node.grossMargin)} />
        <Cell label="Net" value={node.netIncome === null ? "—" : compactMoney(node.netIncome, currency)} tone={node.netIncome !== null && node.netIncome < 0 ? "down" : "neutral"} />
        <Cell label="Runway" value={node.runway === null ? "n/m" : `${node.runway.toFixed(1)} mo`} tone={runwayTone} />
        <Cell label="Humans" value={String(node.humans)} />
        <Cell label="Agents" value={String(node.agents)} sub={node.agentNames.slice(0, 2).join(", ") || "none assigned"} />
      </dl>
      <div className="border-t border-border/70 px-2 py-1.5">
        <div className="font-mono text-[8.5px] tracking-[0.16em] text-muted-foreground uppercase">12-month revenue</div>
        <Spark data={sparkline(book, node.id)} />
      </div>
      <div className="mt-auto flex flex-wrap gap-1.5 border-t border-border/70 px-2 py-1.5">
        <OpsLink href={node.href} tone="amber">
          Open company
        </OpsLink>
        <OpsLink href={node.booksHref}>Books</OpsLink>
        <OpsLink href={`/bi?q=${encodeURIComponent(`How is ${node.name} performing this close?`)}`}>Ask BI</OpsLink>
      </div>
    </div>
  )
}

function Cell({ label, value, sub, tone = "neutral" }: { label: string; value: string; sub?: string; tone?: "up" | "down" | "neutral" }) {
  return (
    <div className="min-w-0 bg-card px-2 py-1.5">
      <dt className="text-[8.5px] tracking-[0.16em] text-muted-foreground uppercase">{label}</dt>
      <dd className={cn("font-mono text-[12px] tabular-nums", tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-foreground")}>{value}</dd>
      {sub ? <div className="truncate font-mono text-[8.5px] text-muted-foreground">{sub}</div> : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Table view                                                         */
/* ------------------------------------------------------------------ */

function TableView({
  nodes,
  book,
  currency,
  selectedId,
  onSelect,
}: {
  nodes: PortfolioNode[]
  book: Book
  currency: string
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="text-[8.5px] tracking-[0.12em] text-amber uppercase">
            {["Company", "Health", "Revenue", "M/M", "Margin", "Net", "Runway", "Alerts", "Staff", "12M"].map((header, index) => (
              <th
                key={header}
                className={cn(
                  "border-b border-border bg-card px-2 py-1 font-medium whitespace-nowrap",
                  index >= 2 && index <= 7 ? "text-right" : "text-left",
                )}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {nodes.map((node) => {
            const velocity = deltaChip(node.velocity)
            const on = node.id === selectedId
            return (
              <tr
                key={node.id}
                onClick={() => onSelect(node.id)}
                className={cn(
                  "cursor-pointer border-b border-border/50 hover:bg-amber/[0.06]",
                  on ? "bg-amber/[0.09]" : "",
                  node.highAlerts ? "border-l-2 border-l-down" : "border-l-2 border-l-transparent",
                )}
              >
                <td className="px-2 py-1 whitespace-nowrap">
                  <span className="flex items-center gap-1.5">
                    <StatusPip tone={node.tone} live={node.flagship} />
                    <span className="truncate">{node.name}</span>
                    {node.flagship ? <span className="font-mono text-[8px] text-amber">#1</span> : null}
                  </span>
                </td>
                <td className="px-2 py-1 font-mono text-[9px] tracking-[0.08em] whitespace-nowrap uppercase text-muted-foreground">
                  {node.health}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">{node.revenueLabel}</td>
                <td className={cn("px-2 py-1 text-right font-mono tabular-nums", velocity.tone === "up" ? "text-up" : velocity.tone === "down" ? "text-down" : "text-muted-foreground")}>
                  {velocity.text}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">{node.grossMargin === null ? "—" : pct(node.grossMargin)}</td>
                <td className={cn("px-2 py-1 text-right font-mono tabular-nums", node.netIncome !== null && node.netIncome < 0 ? "text-down" : "text-foreground")}>
                  {node.netIncome === null ? "—" : compactMoney(node.netIncome, currency)}
                </td>
                <td className={cn("px-2 py-1 text-right font-mono tabular-nums", node.runwayThreat ? "text-down" : "text-foreground")}>
                  {node.runway === null ? "n/m" : `${node.runway.toFixed(1)}`}
                </td>
                <td className={cn("px-2 py-1 text-right font-mono tabular-nums", node.highAlerts ? "text-down" : "text-up")}>
                  {node.highAlerts}/{node.alerts}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums text-muted-foreground">
                  {node.humans}·{node.agents}
                </td>
                <td className="px-1 py-1">
                  <Spark data={sparkline(book, node.id)} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1 font-mono text-[8.5px] text-muted-foreground">
        <span className="tracking-[0.18em] text-amber uppercase">Table</span>
        <span>health = the judgement made at the last review</span>
        <span>·</span>
        <span>runway in months against the trailing burn</span>
        <span>·</span>
        <span>alerts high / total</span>
        <span>·</span>
        <span>staff = people·agents assigned</span>
        <Link href="/scorecard" className="ml-auto text-amber/80 hover:text-amber">
          Scorecard
        </Link>
      </div>
    </div>
  )
}
