"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import {
  bulletModel,
  CHART_SPANS,
  type ChartSpan,
  type DeltaTone,
  deltaChip,
  legendOpacity,
  toggleSeries,
  type SeriesLike,
} from "@/lib/chart-model"

/**
 * The chart frame.
 *
 * Every chart in the app can be drawn inside this: a header that carries the
 * current reading and the period delta, a period selector, expand to full screen,
 * the same figures as a table, PNG and CSV export, and honest empty, loading and
 * error states. It is built from plain DOM and the design tokens, so it is cheap
 * and it keeps working under every style on /styles.
 *
 * The frame also owns the two things a charting library cannot own itself: the
 * legend, where hovering highlights a series and clicking hides it, and the
 * reduced-motion flag, which the charts read before animating.
 *
 * A chart with no title renders chromeless — just the plot — so a caller that
 * already has its own panel header keeps the layout it had.
 */

export type ChartState = "ready" | "empty" | "loading" | "error"

export interface ChartSelection {
  hidden: string[]
  highlighted: string | null
  visible: (key: string) => boolean
  opacity: (key: string) => number
}

const SELECTION: ChartSelection = {
  hidden: [],
  highlighted: null,
  visible: () => true,
  opacity: () => 1,
}

const SelectionContext = createContext<ChartSelection>(SELECTION)

export function useChartSelection() {
  return useContext(SelectionContext)
}

/** True when the chart is being drawn in the expanded overlay. */
const ExpandedContext = createContext(false)

export function useChartExpanded() {
  return useContext(ExpandedContext)
}

/* ------------------------------------------------------------------ */
/* Motion                                                             */
/* ------------------------------------------------------------------ */

/** `prefers-reduced-motion`, read once and kept current. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const read = () => setReduced(query.matches)
    read()
    query.addEventListener("change", read)
    return () => query.removeEventListener("change", read)
  }, [])
  return reduced
}

/** The container's width, so an axis can decide how many labels fit. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width
      if (next && Math.abs(next - width) > 8) setWidth(next)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [width])
  return { ref, width }
}

/* ------------------------------------------------------------------ */
/* Export                                                             */
/* ------------------------------------------------------------------ */

function download(name: string, body: Blob | string, type = "text/csv;charset=utf-8") {
  const blob = typeof body === "string" ? new Blob([body], { type }) : body
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

/**
 * A chart as a PNG.
 *
 * The chart is an inline SVG, so it is serialised as it stands and painted onto a
 * canvas with the panel's own card colour behind it. No chart library involved:
 * the pixels are exactly what the reader is looking at, in the current style.
 */
export async function exportChartPng(root: HTMLElement | null, name: string) {
  const svg = root?.querySelector("svg")
  if (!svg) return false
  const box = svg.getBoundingClientRect()
  const width = Math.max(320, Math.round(box.width))
  const height = Math.max(180, Math.round(box.height))
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg")
  clone.setAttribute("width", String(width))
  clone.setAttribute("height", String(height))
  const background = getComputedStyle(document.documentElement).getPropertyValue("--card").trim() || "#0b0f14"
  const markup = new XMLSerializer().serializeToString(clone)
  const image = new Image()
  const loaded = new Promise<boolean>((resolve) => {
    image.onload = () => resolve(true)
    image.onerror = () => resolve(false)
  })
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  if (!(await loaded)) return false
  const canvas = document.createElement("canvas")
  canvas.width = width * 2
  canvas.height = height * 2
  const context = canvas.getContext("2d")
  if (!context) return false
  context.scale(2, 2)
  context.fillStyle = background
  context.fillRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((value) => resolve(value), "image/png"))
  if (!blob) return false
  download(`${name}.png`, blob)
  return true
}

export function exportChartCsv(name: string, csv: string) {
  download(`${name}.csv`, csv)
}

/* ------------------------------------------------------------------ */
/* Legend                                                             */
/* ------------------------------------------------------------------ */

function LegendItem({
  item,
  hidden,
  highlighted,
  onHover,
  onToggle,
}: {
  item: SeriesLike
  hidden: boolean
  highlighted: string | null
  onHover: (key: string | null) => void
  onToggle: (key: string) => void
}) {
  return (
    <button
      type="button"
      onMouseEnter={() => onHover(item.key)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(item.key)}
      onBlur={() => onHover(null)}
      onClick={() => onToggle(item.key)}
      aria-pressed={!hidden}
      title={hidden ? `Show ${item.name}` : `Hide ${item.name}`}
      className="inline-flex items-center gap-1.5 font-mono text-[9.5px] tracking-[0.08em] uppercase transition-opacity duration-150"
      style={{ opacity: legendOpacity(item.key, highlighted, hidden ? [item.key] : []) }}
    >
      <span
        aria-hidden
        className="inline-block size-2 shrink-0"
        style={{ background: item.color, outline: hidden ? "1px dashed var(--border)" : undefined, outlineOffset: 1 }}
      />
      <span className={cn("whitespace-nowrap", hidden ? "text-muted-foreground/60 line-through" : "text-muted-foreground")}>{item.name}</span>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* States                                                             */
/* ------------------------------------------------------------------ */

function ChartSkeleton() {
  return (
    <div className="grid h-full grid-rows-[1fr_auto] gap-2 px-1 pb-2" aria-hidden>
      <div className="flex items-end gap-1.5">
        {[38, 52, 44, 66, 58, 74, 62, 80, 70, 88, 76, 94].map((height, index) => (
          <span
            key={index}
            className="flex-1 animate-pulse bg-border"
            style={{ height: `${height}%`, animationDelay: `${index * 60}ms`, animationDuration: "1.6s" }}
          />
        ))}
      </div>
      <span className="font-mono text-[9px] tracking-[0.18em] text-muted-foreground uppercase">Loading</span>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The frame                                                          */
/* ------------------------------------------------------------------ */

export interface ChartFrameProps {
  title?: ReactNode
  sub?: ReactNode
  /** A three-letter code shown before the title, in the terminal's own voice. */
  code?: string
  /** The current reading, already formatted. */
  value?: ReactNode
  /** The change against the prior point, as a fraction. */
  delta?: number | null
  /** Which direction is good, so the chip reads green or red rather than signed. */
  betterWhen?: "up" | "down"
  /** Where the delta is measured against, e.g. `vs prior point`. */
  deltaNote?: string
  series?: SeriesLike[]
  span?: ChartSpan
  onSpan?: (span: ChartSpan) => void
  /** The same rows as a table, for the toggle. */
  table?: ReactNode
  csv?: string
  /** A filename stem for PNG and CSV. */
  exportName?: string
  state?: ChartState
  emptyLabel?: ReactNode
  errorLabel?: ReactNode
  /** Extra chrome before the controls, e.g. an Ask button for this chart. */
  toolbar?: ReactNode
  /** A note drawn above the plot, e.g. "the dashed months are a scenario". */
  note?: ReactNode
  /**
   * The hero header, drawn between the frame's own chrome and the plot.
   *
   * A hero figure is too large to sit in a title row, so a caller hands it here and
   * the frame keeps owning the legend, the table toggle, the exports and the
   * fullscreen overlay around it. Nothing about the controls changes.
   */
  hero?: ReactNode
  height?: string
  className?: string
  children: ReactNode
}

export function ChartFrame({
  title,
  sub,
  code,
  value,
  delta = null,
  betterWhen = "up",
  deltaNote = "vs prior point",
  series = [],
  span,
  onSpan,
  table,
  csv,
  exportName,
  state = "ready",
  emptyLabel = "No closed months in this window.",
  errorLabel = "That series could not be read.",
  toolbar,
  note,
  hero,
  height = "h-56",
  className,
  children,
}: ChartFrameProps) {
  const [hidden, setHidden] = useState<string[]>([])
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const [view, setView] = useState<"chart" | "table">("chart")
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const body = useRef<HTMLDivElement | null>(null)
  const expandedBody = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!expanded) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [expanded])

  // A series that leaves the data should not stay in the hidden list, or it comes
  // back hidden the next time the same key is drawn. Filtered during render
  // rather than in an effect: the render already knows which keys are live.
  const live = useMemo(() => new Set(series.map((item) => item.key)), [series])
  const activeHidden = useMemo(() => hidden.filter((key) => live.has(key)), [hidden, live])

  const selection = useMemo<ChartSelection>(
    () => ({
      hidden: activeHidden,
      highlighted,
      visible: (key) => !activeHidden.includes(key),
      opacity: (key) => legendOpacity(key, highlighted, activeHidden),
    }),
    [activeHidden, highlighted],
  )

  const chip = useMemo(() => (delta === null ? null : deltaChip(delta, betterWhen)), [delta, betterWhen])
  const chipClass: Record<DeltaTone, string> = {
    up: "border-up/50 bg-up/10 text-up",
    down: "border-down/50 bg-down/10 text-down",
    flat: "border-border text-muted-foreground",
  }

  const savePng = useCallback(async () => {
    setBusy(true)
    try {
      await exportChartPng(expanded ? expandedBody.current : body.current, exportName ?? "chart")
    } finally {
      setBusy(false)
    }
  }, [exportName, expanded])

  const framed = Boolean(title || code || value !== undefined || span || table || csv || exportName || toolbar || hero)

  const legend = series.length ? (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      {series.map((item) => (
        <LegendItem
          key={item.key}
          item={item}
          hidden={activeHidden.includes(item.key)}
          highlighted={highlighted}
          onHover={setHighlighted}
          onToggle={(key) => setHidden((current) => toggleSeries(current, key))}
        />
      ))}
    </div>
  ) : null

  const controls = framed ? (
    <>
      {span && onSpan ? (
        <div className="span-toggle flex shrink-0 border border-border">
          {CHART_SPANS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onSpan(option)}
              aria-pressed={span === option}
              className={cn(
                "px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] uppercase",
                span === option ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option}
            </button>
          ))}
        </div>
      ) : null}
      {table ? (
        <button
          type="button"
          onClick={() => setView((current) => (current === "chart" ? "table" : "chart"))}
          aria-pressed={view === "table"}
          className="shrink-0 border border-border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase hover:text-amber"
        >
          {view === "table" ? "Chart" : "Table"}
        </button>
      ) : null}
      {csv ? (
        <button
          type="button"
          onClick={() => exportChartCsv(exportName ?? "chart", csv)}
          className="shrink-0 border border-border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase hover:text-amber"
        >
          CSV
        </button>
      ) : null}
      <button
        type="button"
        onClick={savePng}
        disabled={busy || state !== "ready"}
        className="shrink-0 border border-border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase hover:text-amber disabled:opacity-40"
      >
        PNG
      </button>
      <button
        type="button"
        onClick={() => setExpanded(true)}
        aria-label={`Expand ${typeof title === "string" ? title : "chart"}`}
        title="Expand"
        className="shrink-0 border border-border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase hover:text-amber"
      >
        ⤢
      </button>
    </>
  ) : null

  const plot =
    state === "loading" ? (
      <div className={height}>
        <ChartSkeleton />
      </div>
    ) : state === "empty" ? (
      <div className={cn("grid place-items-center px-3 text-center", height)}>
        <p className="max-w-xs text-xs text-muted-foreground">{emptyLabel}</p>
      </div>
    ) : state === "error" ? (
      <div className={cn("grid place-items-center px-3 text-center", height)}>
        <p className="max-w-xs text-xs text-down">{errorLabel}</p>
      </div>
    ) : (
      <div ref={body} className={cn("min-w-0", height)}>
        {children}
      </div>
    )

  return (
    <SelectionContext.Provider value={selection}>
      <figure className={cn("min-w-0", className)}>
        {framed ? (
          <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <figcaption className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              {code ? <span className="font-mono text-[9px] tracking-[0.18em] text-amber/80">{code}</span> : null}
              {title ? <span className="truncate text-[11px] font-medium tracking-[0.12em] text-amber uppercase">{title}</span> : null}
              {value !== undefined ? <span className="font-mono text-[13px] tabular-nums">{value}</span> : null}
              {chip ? (
                <span
                  className={cn("border px-1 py-px font-mono text-[9px] tracking-[0.06em] tabular-nums", chipClass[chip.tone])}
                  title={`${delta === null ? "no prior point" : `${(delta * 100).toFixed(2)}%`} ${deltaNote}`}
                >
                  {chip.text}
                </span>
              ) : null}
              {legend ? <span className="ml-1">{legend}</span> : null}
            </figcaption>
            <div className="flex flex-wrap items-center gap-1">
              {toolbar}
              {controls}
            </div>
          </div>
        ) : null}
        {sub ? <div className="mb-1 font-mono text-[9.5px] text-muted-foreground">{sub}</div> : null}
        {hero ? <div className="mb-1.5">{hero}</div> : null}
        {note}
        {view === "table" && table ? <div className="overflow-x-auto">{table}</div> : plot}
      </figure>

      {expanded ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${typeof title === "string" ? title : "Chart"} expanded`}
          className="fixed inset-0 z-[120] flex flex-col bg-background/95 p-3 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget) setExpanded(false)
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              {title ? <span className="truncate text-[11px] font-medium tracking-[0.14em] uppercase">{title}</span> : null}
              {value !== undefined ? <span className="font-mono text-sm tabular-nums">{value}</span> : null}
              {chip ? (
                <span className={cn("border px-1 py-px font-mono text-[9px] tabular-nums", chipClass[chip.tone])}>{chip.text}</span>
              ) : null}
              {sub ? <span className="truncate font-mono text-[9.5px] text-muted-foreground">{sub}</span> : null}
            </div>
            <div className="flex items-center gap-2">
              {legend}
              <Button size="sm" variant="outline" onClick={savePng} disabled={busy || state !== "ready"}>
                PNG
              </Button>
              {csv ? (
                <Button size="sm" variant="outline" onClick={() => exportChartCsv(exportName ?? "chart", csv)}>
                  CSV
                </Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={() => setExpanded(false)}>
                Close
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 border border-border bg-card p-2">
            <div ref={expandedBody} className="h-full w-full">
              <ExpandedContext.Provider value>
                <div className="h-full">{children}</div>
              </ExpandedContext.Provider>
            </div>
          </div>
        </div>
      ) : null}
    </SelectionContext.Provider>
  )
}

/**
 * A framed chart in its own card, which is what a desk wants: the chart frame's
 * header inside the terminal's panel border.
 *
 * `badge` is the compact panel code the terminal puts before a title (`NAV`,
 * `ALLOC`, `CF`). The frame already carries a `code`, so the badge is passed
 * straight through to it; it exists as a named prop so a call site reads as a panel
 * with a code rather than a chart with a stray string.
 */
export function ChartPanel({ className, bodyClassName, badge, ...props }: ChartFrameProps & { bodyClassName?: string; badge?: string }) {
  return (
    <section className={cn("min-w-0 border border-border bg-card", className)}>
      <div className={cn("p-2", bodyClassName)}>
        <ChartFrame {...props} code={props.code ?? badge} />
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Small, eager charts                                                */
/* ------------------------------------------------------------------ */

/**
 * A KPI as a bullet: the reading against a target, on one shared track.
 *
 * Deliberately not a chart-library component. It is a bar with a target marker, so
 * a scorecard of twenty KPIs costs twenty divs rather than twenty SVGs.
 */
export function TermBullet({
  label,
  actual,
  target,
  unit = "",
  direction = "up",
  format,
  sub,
  height = 6,
}: {
  label: string
  actual: number
  target: number
  unit?: string
  direction?: "up" | "down"
  format?: (value: number) => string
  sub?: ReactNode
  height?: number
}) {
  const model = bulletModel(actual, target, unit, direction)
  const { percent, targetPercent, onTarget } = model
  const text = format ?? ((value: number) => `${value}${unit}`)
  // The gap is formatted from the KPI's own unit, never printed as a raw float:
  // 0.7999999999999998 is a subtraction artefact, not a reading.
  const gapText =
    model.gap === 0
      ? "on target"
      : `${model.gap > 0 ? "+" : "−"}${text(Number(Math.abs(model.gap).toFixed(Math.abs(model.gap) < 10 ? 2 : 0)))}`
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[11px]" title={label}>
          {label}
        </span>
        <span className={cn("shrink-0 font-mono text-[11px] tabular-nums", onTarget ? "text-up" : "text-down")}>{text(actual)}</span>
      </div>
      <div className="relative mt-1 bg-border" style={{ height }} title={`Target ${text(target)}`}>
        <div
          className="h-full"
          style={{ width: `${percent}%`, background: onTarget ? "var(--up)" : "var(--down)", transition: "width 320ms ease-out" }}
        />
        <span aria-hidden className="absolute -top-0.5 bottom-[-2px] w-px bg-foreground" style={{ left: `${targetPercent}%` }} />
      </div>
      <div className="mt-0.5 flex items-baseline justify-between gap-2 font-mono text-[9px] text-muted-foreground">
        <span className="truncate">target {text(target)}</span>
        <span className={cn("shrink-0 tabular-nums", onTarget ? "text-up" : "text-down")}>{gapText}</span>
      </div>
      {sub ? <div className="mt-0.5 font-mono text-[9px] text-muted-foreground">{sub}</div> : null}
    </div>
  )
}

/** A gauge for one KPI against its target, drawn as a half ring with a marker. */
export function TermGauge({
  actual,
  target,
  unit = "",
  direction = "up",
  label,
  format,
}: {
  actual: number
  target: number
  unit?: string
  direction?: "up" | "down"
  label: string
  format?: (value: number) => string
}) {
  const top = Math.max(Math.abs(actual), Math.abs(target), 1) * 1.15
  const ratio = Math.min(1, Math.abs(actual) / top)
  const targetRatio = Math.min(1, Math.abs(target) / top)
  const onTarget = direction === "up" ? actual >= target : actual <= target
  const text = format ?? ((value: number) => `${value}${unit}`)
  const radius = 34
  const circumference = Math.PI * radius
  return (
    <div className="min-w-0 text-center">
      <svg viewBox="0 0 80 46" className="mx-auto w-24" role="img" aria-label={`${label}: ${text(actual)} against ${text(target)}`}>
        <path d={`M 6 40 A ${radius} ${radius} 0 0 1 74 40`} fill="none" stroke="var(--border)" strokeWidth="7" />
        <path
          d={`M 6 40 A ${radius} ${radius} 0 0 1 74 40`}
          fill="none"
          stroke={onTarget ? "var(--up)" : "var(--down)"}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${ratio * circumference} ${circumference}`}
          style={{ transition: "stroke-dasharray 380ms ease-out" }}
        />
        <line
          x1={40 - Math.cos(Math.PI * targetRatio) * radius}
          y1={40 - Math.sin(Math.PI * targetRatio) * radius}
          x2={40 - Math.cos(Math.PI * targetRatio) * (radius - 10)}
          y2={40 - Math.sin(Math.PI * targetRatio) * (radius - 10)}
          stroke="var(--foreground)"
          strokeWidth="1.5"
        />
      </svg>
      <div className="font-mono text-sm tabular-nums">{text(actual)}</div>
      <div className="truncate text-[10px] text-muted-foreground" title={label}>
        {label}
      </div>
    </div>
  )
}

export const CHART_SPAN_OPTIONS = CHART_SPANS
