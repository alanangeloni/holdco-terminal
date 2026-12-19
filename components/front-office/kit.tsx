"use client"

import Link from "next/link"
import { useMemo } from "react"
import { cn } from "cn"
import { ChartPanel } from "@/components/charts/frame"
import { usePalette } from "@/components/charts/charts"
import { Empty, Tag, type Tone } from "@/components/terminal/kit"
import { FORM_LABEL, FORM_NOTE, FORM_SPLIT, type FormState, type RatingTier } from "@/lib/front-office/types"
import type { RatedSeat } from "@/lib/front-office/repo"

/** A tier as a chip tone: the top of the scale reads positive, the watch list reads negative. */
export function tierTone(tier: RatingTier): Tone {
  if (tier === "franchise") return "up"
  if (tier === "all-star") return "accent"
  if (tier === "solid-starter") return "warn"
  if (tier === "developing") return "info"
  return "down"
}

export function formTone(form: FormState): Tone {
  if (form === "hot-streak") return "up"
  if (form === "underutilized") return "warn"
  if (form === "in-a-rut") return "down"
  return "neutral"
}

/**
 * The form diagnostic.
 *
 * A 2×2 scatter of load against efficiency, split at the mid lines, with the four
 * quadrants named. Each point is a seat, drawn in a categorical colour from the shared
 * palette and labelled with the name so the chart is readable without a hover.
 *
 * Built on the shared chart frame so it carries the same legend, table toggle, export
 * and expand as every other chart in the app, and — like every chart here — it never
 * uses blue: the four quadrants are drawn in amber, teal, pink and slate, which are
 * categorical, not directional.
 */
export function FormDiagnostic({ seats }: { seats: RatedSeat[] }) {
  const palette = usePalette()
  const points = useMemo(
    () =>
      seats.map((seat) => ({
        seat,
        load: seat.rating.load,
        efficiency: seat.rating.efficiency,
        form: seat.rating.form,
      })),
    [seats],
  )

  if (!points.length) return <Empty>No seats in this filter.</Empty>

  // The plot area. A 0–100 square with a 32px gutter for the axis labels, drawn as an
  // inline SVG so it stays crisp at any size and exports as a PNG through the frame.
  const width = 560
  const height = 360
  const pad = 34
  const plotW = width - pad * 2
  const plotH = height - pad * 2
  const x = (load: number) => pad + (load / 100) * plotW
  const y = (efficiency: number) => pad + plotH - (efficiency / 100) * plotH
  const splitX = x(FORM_SPLIT.load)
  const splitY = y(FORM_SPLIT.efficiency)

  const quadrantFill = (form: FormState) => {
    const slot = form === "hot-streak" ? 0 : form === "underutilized" ? 2 : form === "in-a-rut" ? 3 : 4
    return palette[slot % palette.length]
  }

  const csv = ["name,load,efficiency,form", ...points.map((point) => `${point.seat.subject.name},${Math.round(point.load)},${Math.round(point.efficiency)},${point.form}`)].join("\n")

  const table = (
    <table className="w-full border-collapse text-[10.5px]">
      <thead>
        <tr className="text-amber">
          <th className="border-b border-border px-2 py-1 text-left">Seat</th>
          <th className="border-b border-border px-2 py-1 text-right">Load</th>
          <th className="border-b border-border px-2 py-1 text-right">Efficiency</th>
          <th className="border-b border-border px-2 py-1 text-left">Form</th>
        </tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.seat.subject.id}>
            <td className="border-b border-border/50 px-2 py-1">{point.seat.subject.name}</td>
            <td className="border-b border-border/50 px-2 py-1 text-right font-mono tabular-nums">{Math.round(point.load)}</td>
            <td className="border-b border-border/50 px-2 py-1 text-right font-mono tabular-nums">{Math.round(point.efficiency)}</td>
            <td className="border-b border-border/50 px-2 py-1">{FORM_LABEL[point.form]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )

  return (
    <ChartPanel
      title="Load vs. efficiency"
      code="FRM"
      sub="Load is the share of a full book a seat is carrying; efficiency is verified output per attempt. The split is at 55 load and 65 efficiency."
      exportName="front-office-form-diagnostic"
      csv={csv}
      table={table}
      height="h-auto"
      bodyClassName="p-1"
    >
      <div className="min-w-0 overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full min-w-[420px]" role="img" aria-label="Load against efficiency, by seat">
          {/* Quadrant plates, faint, so the labels carry the meaning. The y axis is
              inverted (high efficiency at the top), so the top-left plate is the light
              book with strong output and the bottom-right is the heavy book that is not
              converting. */}
          <rect x={pad} y={pad} width={splitX - pad} height={splitY - pad} fill={quadrantFill("underutilized")} fillOpacity={0.06} />
          <rect x={splitX} y={pad} width={pad + plotW - splitX} height={splitY - pad} fill={quadrantFill("hot-streak")} fillOpacity={0.08} />
          <rect x={pad} y={splitY} width={splitX - pad} height={pad + plotH - splitY} fill={quadrantFill("coasting")} fillOpacity={0.05} />
          <rect x={splitX} y={splitY} width={pad + plotW - splitX} height={pad + plotH - splitY} fill={quadrantFill("in-a-rut")} fillOpacity={0.06} />

          {/* The split lines. */}
          <line x1={splitX} y1={pad} x2={splitX} y2={pad + plotH} stroke="var(--border)" strokeDasharray="3 3" />
          <line x1={pad} y1={splitY} x2={pad + plotW} y2={splitY} stroke="var(--border)" strokeDasharray="3 3" />
          <rect x={pad} y={pad} width={plotW} height={plotH} fill="none" stroke="var(--border)" />

          {/* Quadrant labels. */}
          <text x={pad + 8} y={pad + 14} fill={quadrantFill("underutilized")} fontSize={9} fontFamily="var(--app-font-mono)" letterSpacing="0.12em">
            UNDERUTILIZED
          </text>
          <text x={pad + plotW - 8} y={pad + 14} fill={quadrantFill("hot-streak")} fontSize={9} fontFamily="var(--app-font-mono)" letterSpacing="0.12em" textAnchor="end">
            HOT STREAK
          </text>
          <text x={pad + 8} y={pad + plotH - 6} fill="var(--muted-foreground)" fontSize={9} fontFamily="var(--app-font-mono)" letterSpacing="0.12em">
            COASTING
          </text>
          <text x={pad + plotW - 8} y={pad + plotH - 6} fill={quadrantFill("in-a-rut")} fontSize={9} fontFamily="var(--app-font-mono)" letterSpacing="0.12em" textAnchor="end">
            IN A RUT
          </text>

          {/* Axis labels. */}
          <text x={pad + plotW / 2} y={height - 6} fill="var(--muted-foreground)" fontSize={9} fontFamily="var(--app-font-mono)" textAnchor="middle" letterSpacing="0.14em">
            LOAD →
          </text>
          <text x={10} y={pad + plotH / 2} fill="var(--muted-foreground)" fontSize={9} fontFamily="var(--app-font-mono)" textAnchor="middle" transform={`rotate(-90 10 ${pad + plotH / 2})`} letterSpacing="0.14em">
            EFFICIENCY →
          </text>

          {/* The seats. Each point carries a ring in the quadrant colour and its name. */}
          {points.map((point) => {
            const colour = quadrantFill(point.form)
            const cx = x(Math.min(100, Math.max(0, point.load)))
            const cy = y(Math.min(100, Math.max(0, point.efficiency)))
            const labelRight = cx < pad + plotW - 110
            return (
              <g key={point.seat.subject.id}>
                <circle cx={cx} cy={cy} r={5} fill={colour} fillOpacity={0.9} stroke="var(--card)" strokeWidth={1.5} />
                <text
                  x={labelRight ? cx + 8 : cx - 8}
                  y={cy + 3}
                  fill="var(--foreground)"
                  fontSize={8.5}
                  fontFamily="var(--app-font-mono)"
                  textAnchor={labelRight ? "start" : "end"}
                >
                  {point.seat.subject.name.split(" ")[0]} {Math.round(point.seat.rating.ovr)}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </ChartPanel>
  )
}

/** The four form states, as a legend a reader can scan before the chart. */
export function FormLegend({ counts }: { counts: Record<FormState, number> }) {
  const order: FormState[] = ["hot-streak", "underutilized", "in-a-rut", "coasting"]
  return (
    <div className="grid gap-1 sm:grid-cols-2">
      {order.map((form) => (
        <div key={form} className="flex items-start gap-1.5 border border-border/60 bg-background/30 px-2 py-1">
          <Tag tone={formTone(form)}>{FORM_LABEL[form]}</Tag>
          <span className="min-w-0">
            <span className="block font-mono text-[10px] text-foreground">{counts[form] ?? 0} seats</span>
            <span className="block text-[9.5px] text-muted-foreground">{FORM_NOTE[form]}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

/** The sub-score bars a card leads with, coloured by the shared palette and never blue. */
export function SubScoreBars({
  lines,
  compact = false,
}: {
  lines: { key: string; label: string; score: number; weight: number; contribution: number }[]
  compact?: boolean
}) {
  const palette = usePalette()
  return (
    <div className="grid gap-1.5">
      {lines.map((line, index) => (
        <div key={line.key} className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-2">
          <span className="truncate font-mono text-[9.5px] tracking-[0.06em] text-muted-foreground uppercase" title={`${Math.round(line.weight * 100)}% of the rating`}>
            {line.label}
          </span>
          <span className="relative h-1.5 bg-border">
            <span className="absolute inset-y-0 left-0" style={{ width: `${line.score}%`, background: palette[index % palette.length] }} />
          </span>
          <span className="flex items-baseline gap-1.5 font-mono text-[10px] tabular-nums">
            <span>{Math.round(line.score)}</span>
            {compact ? null : <span className="text-[9px] text-muted-foreground">×{(line.weight * 100).toFixed(0)}%</span>}
          </span>
        </div>
      ))}
    </div>
  )
}

/** The tier ladder, so a card can place itself on the scale. */
export function TierLadder({ ovr, scout }: { ovr: number; scout: number | null }) {
  const bands = [
    { label: "Watch", range: "<65", max: 65 },
    { label: "Developing", range: "65–74", max: 75 },
    { label: "Established", range: "75–84", max: 85 },
    { label: "Outstanding", range: "85–94", max: 95 },
    { label: "Preeminent", range: "95–99", max: 100 },
  ]
  const tierOf = (value: number) => bands.find((band) => value < band.max) ?? bands[bands.length - 1]
  const current = tierOf(ovr)
  const scoutTier = scout === null ? null : tierOf(scout)
  return (
    <div className="grid gap-1">
      {bands.map((band) => {
        const on = band.label === current.label
        const scoutOn = scoutTier?.label === band.label
        return (
          <div
            key={band.label}
            className={cn(
              "flex items-center justify-between gap-2 border px-2 py-1 font-mono text-[9.5px] tracking-[0.08em] uppercase",
              on ? "border-amber bg-amber/10 text-amber" : "border-border/60 text-muted-foreground",
            )}
          >
            <span>{band.label}</span>
            <span className="flex items-center gap-1.5">
              {scoutOn ? <span className="text-[9px] text-foreground">benchmark</span> : null}
              <span>{band.range}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** A link back to the board, used at the top of a card. */
export function BackToBoard() {
  return (
    <Link href="/front-office" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
      ← Team Performance
    </Link>
  )
}
