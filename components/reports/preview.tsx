"use client"

import { cn } from "cn"
import type {
  BarsBlock,
  ChartBlock,
  ChartSeries,
  CoverBlock,
  KpiBlock,
  ListBlock,
  MatrixBlock,
  ReportBlock,
  ReportDoc,
  TableBlock,
} from "@/lib/reports/types"

/**
 * The print-style preview.
 *
 * It draws the same `ReportDoc` the PDF renderer draws, with the same palette and
 * the same column order, so what a reviewer inspects beside the controls is what
 * the download contains. It is deliberately plain DOM: no chart library, no canvas,
 * and no images, because the file has none of those either.
 */

const TONE_CLASS = {
  up: "text-[#166b45]",
  down: "text-[#9c2727]",
  warn: "text-[#a2661a]",
  neutral: "text-[#1b1b1b]",
} as const

const PAPER = "#ffffff"
const INK = "#1b1b1b"

export function ReportPreview({ doc }: { doc: ReportDoc }) {
  return (
    <div className="grid gap-4">
      {doc.pages.map((page, index) => (
        <article
          key={`${page.kicker}-${index}`}
          aria-label={`Page ${index + 1} of ${doc.pages.length}`}
          className="mx-auto w-full max-w-[720px] border border-[#d9d3c6] shadow-[0_18px_40px_-28px_rgba(0,0,0,0.55)]"
          style={{ background: PAPER, color: INK }}
        >
          <Masthead doc={doc} section={page.kicker} />
          <div className="px-9 pt-5 pb-10">
            {page.blocks[0]?.kind !== "cover" ? (
              <div className="mb-3 font-mono text-[9px] tracking-[0.18em] uppercase" style={{ color: "#a2661a" }}>
                {page.kicker}
              </div>
            ) : null}
            {page.blocks.map((block, blockIndex) => (
              <BlockView key={blockIndex} block={block} />
            ))}
          </div>
          <Footer doc={doc} index={index} total={doc.pages.length} />
        </article>
      ))}
    </div>
  )
}

function Masthead({ doc, section }: { doc: ReportDoc; section: string }) {
  return (
    <div className="px-9 py-3" style={{ background: INK, color: PAPER }}>
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-mono text-[9.5px] font-semibold tracking-[0.18em] uppercase">{doc.meta.scopeLabel}</span>
        <span className="font-mono text-[9px] font-semibold tracking-[0.14em] uppercase" style={{ color: "#e9b263" }}>
          {doc.meta.templateName}
        </span>
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-4 font-mono text-[8px] tracking-[0.12em] uppercase" style={{ color: "#c9c1b1" }}>
        <span>{doc.meta.periodLabel} · as-of close</span>
        <span>{section}</span>
      </div>
    </div>
  )
}

function Footer({ doc, index, total }: { doc: ReportDoc; index: number; total: number }) {
  return (
    <div className="border-t px-9 py-2.5" style={{ borderColor: "#d9d3c6" }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono text-[7.5px] tracking-[0.1em] uppercase" style={{ color: "#7d7a73" }}>
        <span className="font-semibold">{doc.meta.confidentiality}</span>
        <span className="hidden sm:inline">{doc.meta.fileBase}</span>
        <span className="font-semibold" style={{ color: INK }}>
          Page {index + 1} of {total}
        </span>
      </div>
    </div>
  )
}

function BlockView({ block }: { block: ReportBlock }) {
  switch (block.kind) {
    case "cover":
      return <CoverView block={block} />
    case "heading":
      return <HeadingView text={block.text} sub={block.sub} />
    case "copy":
      return (
        <p className={cn("mb-3 text-[11px] leading-relaxed", block.italic && "italic")} style={{ color: block.tone === "warn" ? "#a2661a" : block.tone === "down" ? "#9c2727" : "#55524c" }}>
          {block.text}
        </p>
      )
    case "kpis":
      return <KpisView block={block} />
    case "table":
      return <TableView block={block} />
    case "chart":
      return <ChartView block={block} />
    case "bars":
      return <BarsView block={block} />
    case "matrix":
      return <MatrixView block={block} />
    case "list":
      return <ListView block={block} />
    case "callout":
      return (
        <div className="mb-4">
          <div className="mb-1 text-[11px] font-semibold">{block.title}</div>
          {block.lines.map((line) => (
            <p key={line} className="text-[10.5px]" style={{ color: block.tone === "down" ? "#9c2727" : "#55524c" }}>
              {line}
            </p>
          ))}
        </div>
      )
    case "divider":
      return <div className="my-3 border-t" style={{ borderColor: "#d9d3c6" }} />
  }
}

function CoverView({ block }: { block: CoverBlock }) {
  return (
    <div>
      <div className="h-[3px] w-full" style={{ background: INK }} />
      <div className="mt-4 font-mono text-[9px] font-semibold tracking-[0.2em] uppercase" style={{ color: "#a2661a" }}>
        {block.eyebrow}
      </div>
      <h2 className="mt-3 text-[34px] leading-none font-bold tracking-tight">{block.title}</h2>
      <p className="mt-2 text-[11px]" style={{ color: "#55524c" }}>
        {block.subtitle}
      </p>
      {block.preparedFor || block.coverNote ? (
        <p className="mt-2 font-mono text-[9px] italic" style={{ color: "#a2661a" }}>
          {[block.preparedFor, block.coverNote].filter(Boolean).join("  ·  ")}
        </p>
      ) : null}
      <div className="my-3 h-[2px] w-full" style={{ background: "#a2661a" }} />

      <div className="grid border" style={{ borderColor: "#d9d3c6", gridTemplateColumns: `repeat(${block.summary.length}, minmax(0, 1fr))` }}>
        {block.summary.map((cell, index) => (
          <div key={cell.label} className={cn("px-2 py-2", index > 0 && "border-l")} style={{ borderColor: "#d9d3c6" }}>
            <div className="font-mono text-[7px] font-semibold tracking-[0.14em] uppercase" style={{ color: "#7d7a73" }}>
              {cell.label}
            </div>
            <div className={cn("mt-1 text-[13px] font-bold", TONE_CLASS[cell.tone ?? "neutral"])}>{cell.value}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 font-mono text-[8px] font-semibold tracking-[0.16em] uppercase">Key financial snapshot</div>
      <div className="mt-1.5 grid gap-1.5" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
        {block.facts.map((item) => (
          <div key={item.label} className="border px-2 py-1.5" style={{ borderColor: "#d9d3c6", background: "#faf8f2" }}>
            <div className="font-mono text-[6.5px] font-semibold tracking-[0.1em] uppercase" style={{ color: "#7d7a73" }}>
              {item.label}
            </div>
            <div className={cn("mt-0.5 text-[12px] font-bold", TONE_CLASS[item.tone ?? "neutral"])}>{item.value}</div>
            {item.note ? (
              <div className="text-[6.5px] leading-tight" style={{ color: "#7d7a73" }}>
                {item.note}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div className="mt-4 font-mono text-[8px] font-semibold tracking-[0.16em] uppercase">Key highlights</div>
      <ul className="mt-1.5 grid gap-1">
        {block.highlights.map((line) => (
          <li key={line} className="flex gap-2 text-[10.5px] leading-relaxed">
            <span className="mt-[5px] inline-block size-[3px] shrink-0" style={{ background: "#a2661a" }} />
            <span>{line}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 border-l-2 px-3 py-2.5" style={{ borderColor: "#a2661a", background: "#f7efe1" }}>
        <div className="font-mono text-[8px] font-semibold tracking-[0.16em] uppercase">{block.thesisTitle}</div>
        <div className="mt-1 grid gap-1.5">
          {block.thesis.map((line) => (
            <p key={line} className="text-[10.5px] leading-relaxed">
              {line}
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}

function HeadingView({ text, sub }: { text: string; sub?: string }) {
  return (
    <div className="mb-3">
      <h3 className="text-[17px] font-bold tracking-tight">{text}</h3>
      <div className="mt-1 h-[2px] w-8" style={{ background: "#a2661a" }} />
      {sub ? (
        <p className="mt-1.5 text-[10px] leading-relaxed" style={{ color: "#55524c" }}>
          {sub}
        </p>
      ) : null}
    </div>
  )
}

function KpisView({ block }: { block: KpiBlock }) {
  return (
    <div className="mb-4">
      {block.title ? <div className="mb-1 text-[10.5px] font-semibold">{block.title}</div> : null}
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${block.columns ?? 3}, minmax(0, 1fr))` }}>
        {block.items.map((item) => (
          <div key={item.label} className="border px-2 py-1.5" style={{ borderColor: "#d9d3c6", background: "#faf8f2" }}>
            <div className="font-mono text-[6.5px] font-semibold tracking-[0.1em] uppercase" style={{ color: "#7d7a73" }}>
              {item.label}
            </div>
            <div className={cn("mt-0.5 text-[12px] font-bold", TONE_CLASS[item.tone ?? "neutral"])}>{item.value}</div>
            {item.note ? (
              <div className="text-[6.5px]" style={{ color: "#7d7a73" }}>
                {item.note}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}

function TableView({ block }: { block: TableBlock }) {
  return (
    <div className="mb-4">
      {block.title ? <div className="text-[10.5px] font-semibold">{block.title}</div> : null}
      {block.sub ? (
        <div className="mb-1 text-[8.5px] leading-snug" style={{ color: "#55524c" }}>
          {block.sub}
        </div>
      ) : null}
      <table className="mt-1 w-full border-collapse text-[8.5px]">
        <thead>
          <tr style={{ background: "#f4f1e9" }}>
            {block.columns.map((column) => (
              <th
                key={column.label}
                className={cn("border-b px-1.5 py-1 font-mono text-[7px] font-semibold tracking-[0.08em] uppercase", column.align === "right" ? "text-right" : "text-left")}
                style={{ borderColor: "#b9b2a2", color: "#55524c" }}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr
              key={rowIndex}
              style={{
                background: row.kind === "total" ? "#f4f1e9" : row.kind === "subtotal" ? "#faf8f2" : undefined,
                borderTop: row.kind === "total" ? "1px solid #b9b2a2" : "1px solid #ece7da",
              }}
            >
              {block.columns.map((column, columnIndex) => {
                const tone = row.tones?.[columnIndex]
                return (
                  <td
                    key={column.label}
                    className={cn(
                      "px-1.5 py-[3px]",
                      column.align === "right" ? "text-right font-mono tabular-nums" : "text-left",
                      (row.kind === "total" || row.kind === "subtotal") && "font-semibold",
                    )}
                    style={{ color: tone ? TONE_COLOR[tone] : row.kind === "note" ? "#55524c" : INK }}
                  >
                    {row.cells[columnIndex] ?? ""}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {block.note ? (
        <div className="mt-1 text-[7.5px] leading-snug" style={{ color: "#7d7a73" }}>
          {block.note}
        </div>
      ) : null}
    </div>
  )
}

const TONE_COLOR = { up: "#166b45", down: "#9c2727", warn: "#a2661a", neutral: INK } as const

function ChartView({ block }: { block: ChartBlock }) {
  const height = 150
  const width = 560
  const plotLeft = 44
  const plotRight = block.dual ? width - 44 : width - 8
  const plotTop = 14
  const plotBottom = height - 20
  const primary = block.series[0]
  const secondary = block.series[1]
  const primaryRange = rangeOf(primary?.values ?? [])
  const secondaryRange = rangeOf(secondary?.values ?? [])
  const xAt = (index: number) => (block.labels.length <= 1 ? plotLeft : plotLeft + ((plotRight - plotLeft) * index) / (block.labels.length - 1))
  const yAt = (value: number, range: { min: number; max: number }) => plotBottom - ((value - range.min) / (range.max - range.min || 1)) * (plotBottom - plotTop)
  const line = (series: ChartSeries, range: { min: number; max: number }) =>
    series.values.map((value, index) => `${xAt(index)},${yAt(value, range)}`).join(" ")
  const area = primary
    ? `0,${plotBottom} ${primary.values.map((value, index) => `${xAt(index)},${yAt(value, primaryRange)}`).join(" ")} ${plotRight},${plotBottom}`
    : ""
  return (
    <div className="mb-4">
      <div className="text-[10.5px] font-semibold">{block.title}</div>
      {block.sub ? (
        <div className="mb-1 text-[8.5px]" style={{ color: "#55524c" }}>
          {block.sub}
        </div>
      ) : null}
      <div className="border" style={{ borderColor: "#d9d3c6" }}>
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={block.title}>
          {[0, 1, 2, 3, 4].map((step) => {
            const y = plotTop + ((plotBottom - plotTop) * step) / 4
            return <line key={step} x1={plotLeft} x2={plotRight} y1={y} y2={y} stroke="#e6e0d3" strokeWidth={0.6} />
          })}
          {area ? <polygon points={area} fill="#f7efe1" /> : null}
          {primary ? <polyline points={line(primary, primaryRange)} fill="none" stroke={SERIES_COLOR[primary.color]} strokeWidth={1.6} /> : null}
          {block.dual && secondary ? (
            <polyline points={line(secondary, secondaryRange)} fill="none" stroke={SERIES_COLOR[secondary.color]} strokeWidth={1.1} />
          ) : null}
          <text x={plotLeft - 4} y={plotTop + 3} textAnchor="end" fontSize={6} fill="#7d7a73">
            {axisLabel(primaryRange.max, block.format)}
          </text>
          <text x={plotLeft - 4} y={plotBottom} textAnchor="end" fontSize={6} fill="#7d7a73">
            {axisLabel(primaryRange.min, block.format)}
          </text>
          {block.dual && secondary ? (
            <>
              <text x={plotRight + 4} y={plotTop + 3} fontSize={6} fill="#7d7a73">
                {(secondaryRange.max * 100).toFixed(0)}%
              </text>
              <text x={plotRight + 4} y={plotBottom} fontSize={6} fill="#7d7a73">
                {(secondaryRange.min * 100).toFixed(0)}%
              </text>
            </>
          ) : null}
          {block.labels.map((label, index) => {
            const stride = Math.max(1, Math.ceil(block.labels.length / 8))
            if (index % stride !== 0 && index !== block.labels.length - 1) return null
            return (
              <text key={label} x={xAt(index)} y={height - 6} textAnchor="middle" fontSize={6} fill="#7d7a73">
                {label}
              </text>
            )
          })}
        </svg>
      </div>
      <div className="mt-1 flex flex-wrap gap-3">
        {block.series.map((series) => (
          <span key={series.name} className="flex items-center gap-1 text-[7.5px]" style={{ color: "#55524c" }}>
            <span className="inline-block h-[2px] w-3" style={{ background: SERIES_COLOR[series.color] }} />
            {series.name}
          </span>
        ))}
      </div>
    </div>
  )
}

const SERIES_COLOR = { amber: "#a2661a", up: "#166b45", down: "#9c2727", ink: "#1b1b1b" } as const

function BarsView({ block }: { block: BarsBlock }) {
  const max = Math.max(...block.rows.map((row) => Math.abs(row.value)), 1)
  return (
    <div className="mb-4">
      <div className="text-[10.5px] font-semibold">{block.title}</div>
      {block.sub ? (
        <div className="mb-1.5 text-[8.5px]" style={{ color: "#55524c" }}>
          {block.sub}
        </div>
      ) : null}
      <div className="grid gap-1">
        {block.rows.map((row) => (
          <div key={row.label} className="grid grid-cols-[110px_minmax(0,1fr)_80px] items-center gap-2">
            <span className="truncate text-[8px]" style={{ color: "#55524c" }}>
              {row.label}
            </span>
            <span className="relative block h-[7px]" style={{ background: "#f4f1e9" }}>
              <span
                className="absolute inset-y-0 left-0"
                style={{
                  width: `${(Math.abs(row.value) / max) * 100}%`,
                  background: block.color === "amber" ? "#a2661a" : row.value < 0 ? "#9c2727" : "#166b45",
                }}
              />
            </span>
            <span className="text-right font-mono text-[8px] font-semibold tabular-nums" style={{ color: row.value < 0 && !block.color ? "#9c2727" : INK }}>
              {block.format === "money" ? formatSigned(row.value) : block.format === "pct" ? `${(row.value * 100).toFixed(1)}%` : String(row.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function MatrixView({ block }: { block: MatrixBlock }) {
  return (
    <div className="mb-4">
      <div className="text-[10.5px] font-semibold">{block.title}</div>
      {block.sub ? (
        <div className="mb-1 text-[8.5px]" style={{ color: "#55524c" }}>
          {block.sub}
        </div>
      ) : null}
      <table className="mt-1 w-full border-collapse text-[8.5px]">
        <thead>
          <tr style={{ background: "#f4f1e9" }}>
            <th className="border-b px-1.5 py-1 text-left font-mono text-[7px] font-semibold tracking-[0.08em] uppercase" style={{ borderColor: "#b9b2a2", color: "#55524c" }}>
              {block.corner}
            </th>
            {block.columns.map((column, index) => (
              <th key={column} className="border-b px-1.5 py-1 text-center font-mono text-[7px] font-semibold" style={{ borderColor: "#b9b2a2", color: "#55524c" }}>
                <div>{column}</div>
                <div className="font-normal" style={{ color: "#7d7a73" }}>
                  case {index + 1}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr
              key={row.label}
              style={{
                background: block.highlight?.row === rowIndex ? "#f7efe1" : undefined,
                borderTop: "1px solid #ece7da",
              }}
            >
              <td className="px-1.5 py-[3px] font-semibold">{row.label}</td>
              {row.values.map((value, columnIndex) => (
                <td
                  key={columnIndex}
                  className="px-1.5 py-[3px] text-right font-mono tabular-nums"
                  style={{
                    background: block.highlight?.row === rowIndex && block.highlight?.column === columnIndex ? "#f4f1e9" : undefined,
                    fontWeight: block.highlight?.row === rowIndex && block.highlight?.column === columnIndex ? 700 : 400,
                  }}
                >
                  {value === null ? "—" : formatSigned(value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {block.note ? (
        <div className="mt-1 text-[7.5px] leading-snug" style={{ color: "#7d7a73" }}>
          {block.note}
        </div>
      ) : null}
    </div>
  )
}

function ListView({ block }: { block: ListBlock }) {
  return (
    <div className="mb-4">
      {block.title ? <div className="text-[10.5px] font-semibold">{block.title}</div> : null}
      {block.sub ? (
        <div className="mb-1.5 text-[8.5px]" style={{ color: "#55524c" }}>
          {block.sub}
        </div>
      ) : null}
      {block.items.length === 0 ? (
        <div className="text-[9px]" style={{ color: "#7d7a73" }}>
          {block.empty ?? "Nothing to report."}
        </div>
      ) : (
        <ul className="grid gap-1.5">
          {block.items.map((item) => (
            <li key={item.label} className="flex gap-2">
              <span className="mt-[3px] inline-block h-2 w-[3px] shrink-0" style={{ background: TONE_COLOR[item.tone ?? "neutral"] }} />
              <span>
                <span className="block text-[9.5px] font-semibold">{item.label}</span>
                {item.detail ? (
                  <span className="block text-[8px] leading-snug" style={{ color: "#55524c" }}>
                    {item.detail}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function rangeOf(values: number[]) {
  if (!values.length) return { min: 0, max: 1 }
  const min = Math.min(...values)
  const max = Math.max(...values)
  if (min === max) return { min: min - 1, max: max + 1 }
  return { min, max }
}

function axisLabel(value: number, format: "money" | "pct") {
  if (format === "pct") return `${(value * 100).toFixed(0)}%`
  if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}m`
  if (Math.abs(value) >= 1_000) return `$${Math.round(value / 1_000)}k`
  return `$${Math.round(value)}`
}

function formatSigned(value: number) {
  const rounded = Math.round(value)
  const body = `$${new Intl.NumberFormat("en-US").format(Math.abs(rounded))}`
  if (rounded === 0) return "$0"
  return rounded < 0 ? `(${body})` : `+${body}`
}
