"use client"

import { useCallback, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import { BiChart, BiChartTable, BiLegend } from "@/components/bi/chart"
import { HeroChartHeader, TermDonut } from "@/components/charts/charts"
import { chartCsv, formatChartValue } from "@/lib/bi/chart-spec"
import { TIMEFRAMES, rangeDelta, sliceChartSpec, sparkValues, type Timeframe } from "@/lib/chart-range"
import type { ChartSpec } from "@/lib/bi/types"

/**
 * A BI chart, with the four things a reader wants next: expand it, see the table
 * behind it, take the figures away as a CSV or a PNG, and pin it to the board.
 *
 * The PNG is drawn from the live SVG rather than a screenshot library, so the
 * export keeps the terminal's colours without a new dependency.
 */
export function BiChartCard({
  chart,
  onPin,
  pinned,
  compact,
}: {
  chart: ChartSpec
  onPin?: (chart: ChartSpec) => void | Promise<void>
  pinned?: boolean
  compact?: boolean
}) {
  const [mode, setMode] = useState<"chart" | "table">("chart")
  const [shape, setShape] = useState<"plot" | "ring">("plot")
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [timeframe, setTimeframe] = useState<Timeframe>("ALL")
  const frame = useRef<HTMLDivElement | null>(null)

  /**
   * A time-series answer can be narrowed to a window; a ranked comparison cannot,
   * because its axis is company names rather than dates. The range bar is only
   * offered when every axis point is a month.
   */
  const timeSeries = chart.periods.length > 1 && chart.periods.every((period) => /^\d{4}-\d{2}$/.test(period))
  const shown = useMemo(() => (timeSeries ? sliceChartSpec(chart, timeframe) : chart), [chart, timeframe, timeSeries])
  const primary = shown.series[0]
  const lastIndex = shown.periods.length - 1
  const delta = useMemo(() => {
    if (!primary || !timeSeries) return null
    return rangeDelta(
      shown.periods.map((period, index) => ({ period, value: primary.values[index] ?? 0 })),
      "value",
    )
  }, [primary, shown.periods, timeSeries])

  const download = useCallback((blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = filename
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }, [])

  const exportCsv = useCallback(() => {
    const safe = chart.id.replace(/[^a-z0-9-]+/gi, "-")
    download(new Blob([chartCsv(chart)], { type: "text/csv;charset=utf-8" }), `${safe}.csv`)
  }, [chart, download])

  const exportPng = useCallback(async () => {
    const node = frame.current?.querySelector("svg")
    if (!node) return
    setBusy(true)
    try {
      const clone = node.cloneNode(true) as SVGSVGElement
      const box = node.getBoundingClientRect()
      const width = Math.max(320, Math.round(box.width))
      const height = Math.max(200, Math.round(box.height))
      clone.setAttribute("width", String(width))
      clone.setAttribute("height", String(height))
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg")
      // Bake the dark canvas in so the export is readable outside the app.
      const background = document.createElementNS("http://www.w3.org/2000/svg", "rect")
      background.setAttribute("width", "100%")
      background.setAttribute("height", "100%")
      background.setAttribute("fill", "#05070a")
      clone.insertBefore(background, clone.firstChild)
      const markup = new XMLSerializer().serializeToString(clone)
      const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
      const image = new Image()
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error("The chart could not be drawn to an image."))
        image.src = url
      })
      const canvas = document.createElement("canvas")
      canvas.width = width * 2
      canvas.height = height * 2
      const context = canvas.getContext("2d")
      if (!context) return
      context.scale(2, 2)
      context.fillStyle = "#05070a"
      context.fillRect(0, 0, width, height)
      context.drawImage(image, 0, 0, width, height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((value) => resolve(value), "image/png"))
      if (blob) download(blob, `${chart.id.replace(/[^a-z0-9-]+/gi, "-")}.png`)
    } catch {
      // A browser that refuses the canvas export leaves the SVG on screen; nothing
      // else changes, so the reader is not thrown out of the answer.
    } finally {
      setBusy(false)
    }
  }, [chart.id, download])

  const lastIndexRaw = chart.periods.length - 1
  const readout = chart.series
    .map((series) => ({
      name: series.name,
      color: series.color,
      value: series.values[lastIndexRaw] ?? null,
    }))
    .filter((row) => row.value !== null)

  /**
   * A ranked comparison and a single-period split are both allocations, and both
   * read better as a ring than as bars. The donut view is offered only where the
   * arithmetic is a genuine split of one total, so a time series never gets one.
   */
  const ranked = !timeSeries && chart.periods.length > 1
  const singlePeriodStack = chart.periods.length === 1 && chart.series.length > 1
  const shareView = ranked || singlePeriodStack
  const shareSlices = useMemo(() => {
    if (ranked) {
      const series = chart.series[0]
      return chart.periods.map((period, index) => ({
        label: period,
        value: Math.max(0, series?.values[index] ?? 0),
        color: chart.pointColors?.[index],
      }))
    }
    if (singlePeriodStack) {
      return chart.series.map((series) => ({ label: series.name, value: Math.max(0, series.values[0] ?? 0), color: series.color }))
    }
    return []
  }, [chart.periods, chart.pointColors, chart.series, ranked, singlePeriodStack])

  return (
    <div className="wr-panel wr-corners-4 min-w-0" data-bi-card={chart.id}>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/80 px-2.5 py-1.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] tracking-[0.18em] text-amber/80">BIC</span>
            <h3 className="truncate text-[11px] font-medium tracking-[0.1em] uppercase">{chart.title}</h3>
          </div>
          {chart.note ? <div className="mt-0.5 truncate font-mono text-[9.5px] text-muted-foreground">{chart.note}</div> : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {shareView && mode === "chart" ? (
            <CardButton on={shape === "ring"} onClick={() => setShape(shape === "ring" ? "plot" : "ring")}>
              {shape === "ring" ? "Bars" : "Ring"}
            </CardButton>
          ) : null}
          <CardButton on={mode === "table"} onClick={() => setMode(mode === "table" ? "chart" : "table")}>
            {mode === "table" ? "Chart" : "Table"}
          </CardButton>
          <CardButton onClick={() => setExpanded(true)}>Expand</CardButton>
          <CardButton onClick={exportCsv}>CSV</CardButton>
          <CardButton onClick={exportPng} disabled={busy}>
            {busy ? "PNG…" : "PNG"}
          </CardButton>
          {onPin ? (
            <CardButton on={pinned} onClick={() => void onPin(chart)}>
              {pinned ? "Pinned" : "Pin"}
            </CardButton>
          ) : null}
        </div>
      </div>

      <div className="p-2">
        {mode === "table" ? (
          <BiChartTable chart={shown} />
        ) : (
          <>
            {timeSeries && primary ? (
              <div className="mb-1.5">
                <HeroChartHeader
                  value={primary.values[lastIndex] ?? 0}
                  kind={chart.unit === "currency" ? "money" : chart.unit === "percent" ? "percent" : chart.unit === "months" ? "months" : "number"}
                  delta={delta}
                  deltaLabel={`${timeframe} change`}
                  spark={sparkValues(
                    shown.periods.map((period, index) => ({ period, value: primary.values[index] ?? 0 })),
                    "value",
                  )}
                  size="compact"
                  range={timeframe}
                  onRange={setTimeframe}
                  timeframes={TIMEFRAMES.filter((option) => option !== "1D" && option !== "1W")}
                />
              </div>
            ) : null}
            <div ref={frame}>
              {shape === "ring" && shareView ? (
                <TermDonut
                  slices={shareSlices}
                  totalLabel="Total"
                  kind={chart.unit === "currency" ? "money" : chart.unit === "percent" ? "percent" : chart.unit === "months" ? "months" : "number"}
                  height={compact ? 148 : 172}
                  emptyLabel="This answer has no split to show."
                />
              ) : (
                <BiChart chart={shown} height={compact ? "h-48" : "h-56"} />
              )}
            </div>
            <div className={cn("mt-1 flex flex-wrap items-center justify-between gap-2", readout.length ? "" : "hidden")}>
              <BiLegend chart={shown} />
              <span className="font-mono text-[9.5px] text-muted-foreground">
                {shown.periods.length > 1 ? `${shown.periods[0]} → ${shown.periods[lastIndex]}` : shown.periods[0]}
              </span>
            </div>
          </>
        )}
      </div>

      {expanded ? (
        <div className="no-print fixed inset-0 z-[120] flex items-center justify-center bg-background/80 p-3 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label={chart.title}>
          <button type="button" aria-label="Close the chart" className="absolute inset-0 cursor-default" onClick={() => setExpanded(false)} />
          <div className="wr-panel wr-corners-4 relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden border-amber/30">
            <div className="flex items-center justify-between gap-2 border-b border-border/80 px-3 py-2">
              <div className="min-w-0">
                <div className="font-mono text-[9px] tracking-[0.2em] text-amber">EXPANDED CHART</div>
                <h3 className="truncate text-sm">{chart.title}</h3>
                {chart.note ? <div className="truncate font-mono text-[10px] text-muted-foreground">{chart.note}</div> : null}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <CardButton onClick={exportCsv}>CSV</CardButton>
                <CardButton onClick={exportPng}>PNG</CardButton>
                {onPin ? <CardButton on={pinned} onClick={() => void onPin(chart)}>{pinned ? "Pinned" : "Pin"}</CardButton> : null}
                <CardButton onClick={() => setExpanded(false)}>Close</CardButton>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-3">
              <BiChart chart={chart} height="h-[52vh]" accent />
              <div className="mt-2">
                <BiLegend chart={chart} />
              </div>
              <div className="mt-2">
                <BiChartTable chart={chart} />
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9.5px] text-muted-foreground">
                <span>{chart.series.length} series</span>
                <span>·</span>
                <span>{chart.periods.length} columns</span>
                <span>·</span>
                <span>unit {chart.unit}</span>
                <span>·</span>
                <span>{readout.length ? `latest ${formatChartValue(chart.unit, readout[0].value)}` : "no figure"}</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function CardButton({
  children,
  onClick,
  on,
  disabled,
}: {
  children: React.ReactNode
  onClick: () => void
  on?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      className={cn(
        "border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase transition-colors disabled:opacity-50",
        on ? "border-amber bg-amber/15 text-amber" : "border-border text-muted-foreground hover:border-amber/60 hover:text-amber",
      )}
    >
      {children}
    </button>
  )
}
