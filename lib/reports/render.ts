import { REPORT_COLORS as C } from "./palette"
import { reportText } from "./guard"
import { fmtMoney, fmtNum, fmtPct, fmtSignedMoney } from "./format"
import type {
  BarsBlock,
  ChartBlock,
  ChartSeries,
  CopyBlock,
  CoverBlock,
  KpiBlock,
  ListBlock,
  MatrixBlock,
  ReportBlock,
  ReportDoc,
  TableBlock,
} from "./types"
import { PdfWriter, PAGE_HEIGHT, PAGE_WIDTH, textWidth, type PdfPage } from "./writer"

/**
 * The print renderer.
 *
 * It draws the document model onto white paper: a masthead, a running header with
 * the section, a footer with the confidentiality line and the page number, and the
 * blocks in order. Everything is vector — rules, boxes, bars and polylines — so the
 * file stays crisp at any zoom and needs no image assets.
 *
 * A page is a fixed 612 × 792 sheet. Content that would run past the bottom margin
 * flows onto a continuation sheet that carries the same furniture, which is what
 * keeps a long trial balance printable without shrinking the type to nothing.
 */

const MARGIN = { left: 46, right: 46, top: 60, bottom: 56 }
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN.left - MARGIN.right
const BODY_TOP = MARGIN.top + 26
const BODY_BOTTOM = PAGE_HEIGHT - MARGIN.bottom

interface Cursor {
  writer: PdfWriter
  page: PdfPage
  y: number
  pageIndex: number
  total: number
  doc: ReportDoc
  /** The section code of the logical page being drawn, carried across a continuation. */
  section: string
}

function toneColor(tone: string | undefined): string {
  if (tone === "up") return C.up
  if (tone === "down") return C.down
  if (tone === "warn") return C.amber
  return C.ink
}

/* ------------------------------------------------------------------ */
/* Page furniture                                                      */
/* ------------------------------------------------------------------ */

function drawMasthead(page: PdfPage, doc: ReportDoc, section: string) {
  const meta = doc.meta
  page.rect(0, 0, PAGE_WIDTH, 42, { fill: C.ink })
  page.text(reportText(meta.scopeLabel.toUpperCase()), MARGIN.left, 18, { size: 8.5, font: "bold", color: C.paper, tracking: 1.4 })
  page.text(reportText(meta.templateName.toUpperCase()), PAGE_WIDTH - MARGIN.right, 18, {
    size: 7.5,
    font: "bold",
    color: C.amber,
    tracking: 1.2,
    align: "right",
  })
  page.text(`${meta.periodLabel.toUpperCase()} · AS-OF CLOSE`, MARGIN.left, 31, { size: 6.6, color: C.rule, tracking: 0.9 })
  page.text(reportText(section), PAGE_WIDTH - MARGIN.right, 31, { size: 6.6, color: C.rule, tracking: 0.9, align: "right" })
}

function drawFooter(page: PdfPage, doc: ReportDoc, index: number, total: number) {
  const meta = doc.meta
  page.line(MARGIN.left, PAGE_HEIGHT - MARGIN.bottom + 12, PAGE_WIDTH - MARGIN.right, PAGE_HEIGHT - MARGIN.bottom + 12, C.rule, 0.5)
  page.text(meta.confidentiality, MARGIN.left, PAGE_HEIGHT - MARGIN.bottom + 24, { size: 6.2, font: "bold", color: C.inkFaint, tracking: 0.9 })
  page.text(reportText(meta.fileBase), PAGE_WIDTH / 2, PAGE_HEIGHT - MARGIN.bottom + 24, {
    size: 6.2,
    color: C.inkFaint,
    align: "center",
  })
  page.text(`Page ${index + 1} of ${total}`, PAGE_WIDTH - MARGIN.right, PAGE_HEIGHT - MARGIN.bottom + 24, {
    size: 6.6,
    font: "bold",
    color: C.ink,
    align: "right",
  })
}

/**
 * Footers are drawn after the body, because a long table can add a continuation
 * sheet and the total is only known once every sheet exists. A footer drawn during
 * the body would print "Page 5 of 4".
 */
function drawFooters(writer: PdfWriter, doc: ReportDoc) {
  const total = writer.pages.length
  writer.pages.forEach((page, index) => drawFooter(page, doc, index, total))
}

function newPage(writer: PdfWriter, cursor: Cursor, doc: ReportDoc, section: string) {
  const page = writer.addPage()
  cursor.page = page
  cursor.y = BODY_TOP
  cursor.pageIndex += 1
  drawMasthead(page, doc, section)
}

function ensureSpace(writer: PdfWriter, cursor: Cursor, needed: number, section: string) {
  if (cursor.y + needed <= BODY_BOTTOM) return
  newPage(writer, cursor, cursor.doc, section)
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

function wrap(text: string, font: "regular" | "bold" | "italic" | "mono", size: number, width: number): string[] {
  const words = reportText(text).split(/\s+/)
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (textWidth(candidate, font, size) <= width || !line) {
      line = candidate
    } else {
      lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  return lines
}

function paragraph(cursor: Cursor, text: string, options: { size?: number; font?: "regular" | "bold" | "italic"; color?: string; width?: number; leading?: number }) {
  const size = options.size ?? 8.2
  const leading = options.leading ?? size + 3.2
  const width = options.width ?? CONTENT_WIDTH
  const lines = wrap(text, options.font ?? "regular", size, width)
  for (const line of lines) {
    cursor.page.text(line, MARGIN.left, cursor.y, { size, font: options.font ?? "regular", color: options.color ?? C.ink })
    cursor.y += leading
  }
  return lines.length
}

function sectionHeading(cursor: Cursor, text: string, sub?: string) {
  cursor.page.text(reportText(text), MARGIN.left, cursor.y, { size: 12.5, font: "bold", color: C.ink })
  cursor.y += 6
  cursor.page.rect(MARGIN.left, cursor.y, 34, 1.6, { fill: C.amber })
  cursor.y += 12
  if (sub) {
    cursor.y += 1
    paragraph(cursor, sub, { size: 7.8, color: C.inkSoft, leading: 10 })
    cursor.y += 2
  }
}

function blockTitle(cursor: Cursor, title?: string, sub?: string) {
  if (title) {
    cursor.page.text(reportText(title), MARGIN.left, cursor.y, { size: 8.6, font: "bold", color: C.ink })
    cursor.y += 10.5
  }
  if (sub) {
    paragraph(cursor, sub, { size: 7.2, color: C.inkSoft, leading: 9 })
    cursor.y += 2.5
  }
}

/* ------------------------------------------------------------------ */
/* Blocks                                                              */
/* ------------------------------------------------------------------ */

function drawCover(cursor: Cursor, block: CoverBlock) {
  const page = cursor.page
  // The institutional masthead: a heavy rule, the eyebrow, and the target name.
  page.rect(MARGIN.left, cursor.y, CONTENT_WIDTH, 3, { fill: C.ink })
  cursor.y += 18
  page.text(reportText(block.eyebrow.toUpperCase()), MARGIN.left, cursor.y, { size: 8.4, font: "bold", color: C.amber, tracking: 1.6 })
  cursor.y += 26
  const titleSize = block.title.length > 26 ? 26 : 32
  page.text(reportText(block.title), MARGIN.left, cursor.y, { size: titleSize, font: "bold", color: C.ink })
  cursor.y += 15
  page.text(reportText(block.subtitle), MARGIN.left, cursor.y, { size: 9.4, color: C.inkSoft })
  cursor.y += 8
  if (block.preparedFor || block.coverNote) {
    cursor.y += 10
    const prepared = [block.preparedFor, block.coverNote].filter(Boolean).join("  ·  ")
    page.text(reportText(prepared), MARGIN.left, cursor.y, { size: 8, font: "italic", color: C.amber })
  }
  cursor.y += 8
  page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.amber, 1.2)
  cursor.y += 20

  // The rating summary box.
  const cellWidth = CONTENT_WIDTH / block.summary.length
  const boxTop = cursor.y
  block.summary.forEach((cell, index) => {
    const x = MARGIN.left + index * cellWidth
    if (index > 0) page.line(x, boxTop, x, boxTop + 34, C.rule, 0.5)
    page.text(reportText(cell.label.toUpperCase()), x + 8, boxTop + 12, { size: 6.4, font: "bold", color: C.inkFaint, tracking: 1 })
    page.text(reportText(cell.value), x + 8, boxTop + 26, { size: 11, font: "bold", color: toneColor(cell.tone) })
  })
  page.rect(MARGIN.left, boxTop, CONTENT_WIDTH, 34, { stroke: C.rule, lineWidth: 0.7 })
  cursor.y = boxTop + 46

  // The key financial snapshot: eight callout boxes in a four-by-two grid.
  page.text("KEY FINANCIAL SNAPSHOT", MARGIN.left, cursor.y, { size: 7.4, font: "bold", color: C.ink, tracking: 1.3 })
  cursor.y += 7
  page.line(MARGIN.left, cursor.y, MARGIN.left + 120, cursor.y, C.ruleStrong, 0.6)
  cursor.y += 8
  drawKpiGrid(cursor, block.facts, 4)

  cursor.y += 10
  page.text("KEY HIGHLIGHTS", MARGIN.left, cursor.y, { size: 7.4, font: "bold", color: C.ink, tracking: 1.3 })
  cursor.y += 7
  page.line(MARGIN.left, cursor.y, MARGIN.left + 120, cursor.y, C.ruleStrong, 0.6)
  cursor.y += 10
  for (const highlight of block.highlights) {
    const before = cursor.y
    page.rect(MARGIN.left, cursor.y - 2.4, 2.2, 2.2, { fill: C.amber })
    paragraph(cursor, highlight, { size: 8, color: C.ink, width: CONTENT_WIDTH - 14, leading: 10.2 })
    cursor.y = Math.max(cursor.y, before + 10.2) + 1.5
  }

  cursor.y += 8
  page.text(reportText(block.thesisTitle.toUpperCase()), MARGIN.left, cursor.y, { size: 7.4, font: "bold", color: C.ink, tracking: 1.3 })
  cursor.y += 7
  page.line(MARGIN.left, cursor.y, MARGIN.left + 120, cursor.y, C.ruleStrong, 0.6)
  cursor.y += 10
  // A tinted panel behind the thesis, drawn first so the type sits on top of it.
  const startY = cursor.y - 4
  const lineCount = block.thesis.reduce((sum, text) => sum + wrap(text, "regular", 8, CONTENT_WIDTH - 26).length, 0)
  const panelHeight = lineCount * 11 + block.thesis.length * 5 + 12
  page.rect(MARGIN.left, startY, CONTENT_WIDTH, panelHeight, { fill: C.amberWash })
  page.rect(MARGIN.left, startY, 2, panelHeight, { fill: C.amber })
  cursor.y += 4
  for (const text of block.thesis) {
    paragraph(cursor, text, { size: 8, color: C.ink, width: CONTENT_WIDTH - 26, leading: 11 })
    cursor.y += 5
  }
  cursor.y = startY + panelHeight + 6
}

function drawKpiGrid(cursor: Cursor, items: CoverBlock["facts"], columns: number) {
  const gap = 6
  const cellWidth = (CONTENT_WIDTH - gap * (columns - 1)) / columns
  const cellHeight = 34
  let index = 0
  for (const item of items) {
    const column = index % columns
    const row = Math.floor(index / columns)
    const x = MARGIN.left + column * (cellWidth + gap)
    const y = cursor.y + row * (cellHeight + gap)
    cursor.page.rect(x, y, cellWidth, cellHeight, { fill: C.panel })
    cursor.page.rect(x, y, cellWidth, cellHeight, { stroke: C.rule, lineWidth: 0.5 })
    cursor.page.text(reportText(item.label.toUpperCase()), x + 7, y + 11, { size: 5.9, font: "bold", color: C.inkFaint, tracking: 0.7 })
    cursor.page.text(reportText(item.value), x + 7, y + 23, { size: 10.2, font: "bold", color: toneColor(item.tone) })
    if (item.note) cursor.page.text(reportText(item.note), x + 7, y + 31, { size: 5.6, color: C.inkFaint })
    index += 1
  }
  const rows = Math.ceil(items.length / columns)
  cursor.y += rows * (cellHeight + gap)
}

function drawKpis(cursor: Cursor, block: KpiBlock) {
  blockTitle(cursor, block.title, undefined)
  drawKpiGrid(cursor, block.items, block.columns ?? 3)
  cursor.y += 4
}

function columnWidths(block: TableBlock): number[] {
  if (block.columns.length === 0) return []
  const fixed = block.columns.reduce((sum, column) => sum + (column.width ?? 0), 0)
  const flexible = block.columns.filter((column) => !column.width)
  const available = CONTENT_WIDTH - fixed
  const each = flexible.length ? available / flexible.length : 0
  return block.columns.map((column) => column.width ?? each)
}

function drawTable(cursor: Cursor, block: TableBlock) {
  blockTitle(cursor, block.title, block.sub)
  const widths = columnWidths(block)
  const rowHeight = 13
  const headHeight = 15

  const drawHead = () => {
    cursor.page.rect(MARGIN.left, cursor.y, CONTENT_WIDTH, headHeight, { fill: C.shade })
    let x = MARGIN.left
    block.columns.forEach((column, index) => {
      const width = widths[index]
      const align = column.align ?? "left"
      cursor.page.text(reportText(column.label.toUpperCase()), align === "right" ? x + width - 6 : x + 6, cursor.y + 10, {
        size: 6.3,
        font: "bold",
        color: C.inkSoft,
        align,
        tracking: 0.5,
      })
      x += width
    })
    cursor.y += headHeight
    cursor.page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.ruleStrong, 0.8)
  }

  ensureSpace(cursor.writer, cursor, headHeight + rowHeight * 2, sectionOf(cursor))
  drawHead()

  block.rows.forEach((row, rowIndex) => {
    if (cursor.y + rowHeight > BODY_BOTTOM) {
      newPage(cursor.writer, cursor, cursor.doc, sectionOf(cursor))
      drawHead()
    }
    if (block.rulesBefore?.includes(rowIndex)) {
      cursor.page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.ruleStrong, 0.6)
    }
    if (row.kind === "total") {
      cursor.page.rect(MARGIN.left, cursor.y, CONTENT_WIDTH, rowHeight, { fill: C.shade })
      cursor.page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.ruleStrong, 0.7)
    } else if (row.kind === "subtotal") {
      cursor.page.rect(MARGIN.left, cursor.y, CONTENT_WIDTH, rowHeight, { fill: C.panel })
      cursor.page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.rule, 0.5)
    }
    let x = MARGIN.left
    const bold = row.kind === "total" || row.kind === "subtotal"
    block.columns.forEach((column, index) => {
      const width = widths[index]
      const align = column.align ?? "left"
      const value = row.cells[index] ?? ""
      const tone = row.tones?.[index]
      const color = row.kind === "note" ? C.inkSoft : tone ? toneColor(tone) : C.ink
      cursor.page.text(reportText(String(value)), align === "right" ? x + width - 6 : x + 6, cursor.y + 9.4, {
        size: 7.4,
        font: bold ? "bold" : "regular",
        color,
        align,
      })
      x += width
    })
    cursor.y += rowHeight
    if (row.kind !== "total") cursor.page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.rule, 0.35)
  })
  cursor.y += 3
  if (block.note) {
    paragraph(cursor, block.note, { size: 6.6, color: C.inkFaint, leading: 8.4 })
  }
  cursor.y += 6
}

function sectionOf(cursor: Cursor): string {
  return cursor.section
}

function drawChart(cursor: Cursor, block: ChartBlock) {
  blockTitle(cursor, block.title, block.sub)
  const height = block.height ?? 120
  const width = CONTENT_WIDTH
  const left = MARGIN.left
  const top = cursor.y
  const plotLeft = left + 46
  const plotRight = left + width - (block.dual ? 46 : 10)
  const plotTop = top + 10
  const plotBottom = top + height
  const page = cursor.page

  // The frame and horizontal gridlines.
  page.rect(left, top, width, height + 22, { stroke: C.rule, lineWidth: 0.5 })
  const gridCount = 4
  for (let step = 0; step <= gridCount; step += 1) {
    const y = plotTop + ((plotBottom - plotTop) * step) / gridCount
    page.line(plotLeft, y, plotRight, y, C.rule, 0.35)
  }

  const primary = block.series[0]
  const secondary = block.series[1]
  const primaryRange = rangeOf(primary?.values ?? [])
  const secondaryRange = rangeOf(secondary?.values ?? [])
  const labels = block.labels

  // Axis labels.
  page.text(axisLabel(primaryRange.max, block.format), plotLeft - 5, plotTop + 2, { size: 5.8, color: C.inkFaint, align: "right" })
  page.text(axisLabel(primaryRange.min, block.format), plotLeft - 5, plotBottom, { size: 5.8, color: C.inkFaint, align: "right" })
  if (block.dual && secondary) {
    page.text(fmtPct(secondaryRange.max, 0), plotRight + 5, plotTop + 2, { size: 5.8, color: C.inkFaint })
    page.text(fmtPct(secondaryRange.min, 0), plotRight + 5, plotBottom, { size: 5.8, color: C.inkFaint })
  }

  const xAt = (index: number) => (labels.length <= 1 ? plotLeft : plotLeft + ((plotRight - plotLeft) * index) / (labels.length - 1))

  if (primary && primary.values.length) {
    // A filled area under the revenue line, drawn as vertical hairlines at a fine
    // pitch so it reads as a wash without an image or a clip path.
    const points = primary.values.map((value, index) => ({
      x: xAt(index),
      y: yAt(value, primaryRange, plotTop, plotBottom),
    }))
    const steps = Math.max(1, Math.round(plotRight - plotLeft))
    for (let step = 0; step < steps; step += 2) {
      const x = plotLeft + step
      const y = interpolate(points, x)
      page.line(x, y, x, plotBottom, C.amberWash, 1.6)
    }
    page.polyline(points, { stroke: C.amber, lineWidth: 1.6 })
  }
  if (block.dual && secondary && secondary.values.length) {
    const points = secondary.values.map((value, index) => ({
      x: xAt(index),
      y: yAt(value, secondaryRange, plotTop, plotBottom),
    }))
    page.polyline(points, { stroke: C.ink, lineWidth: 1.1 })
  }

  // X labels, thinned so they never collide.
  const stride = Math.max(1, Math.ceil(labels.length / 8))
  labels.forEach((label, index) => {
    if (index % stride !== 0 && index !== labels.length - 1) return
    page.text(reportText(label), xAt(index), plotBottom + 10, { size: 5.8, color: C.inkFaint, align: "center" })
  })

  // The legend.
  let legendX = plotLeft
  block.series.forEach((series) => {
    page.rect(legendX, plotTop - 5, 6, 2, { fill: seriesColor(series) })
    page.text(reportText(series.name), legendX + 10, plotTop - 3, { size: 6, color: C.inkSoft })
    legendX += 12 + textWidth(series.name, "regular", 6) + 12
  })

  cursor.y = top + height + 26
}

function drawBars(cursor: Cursor, block: BarsBlock) {
  blockTitle(cursor, block.title, block.sub)
  const rows = block.rows.slice(0, 12)
  if (!rows.length) {
    paragraph(cursor, "Nothing to draw at this close.", { size: 7.4, color: C.inkFaint })
    return
  }
  const labelWidth = 118
  const valueWidth = 66
  const trackLeft = MARGIN.left + labelWidth
  const trackRight = PAGE_WIDTH - MARGIN.right - valueWidth
  const max = Math.max(...rows.map((row) => Math.abs(row.value)), 1)
  const rowHeight = 13
  rows.forEach((row) => {
    cursor.page.text(reportText(row.label), MARGIN.left, cursor.y + 8, { size: 6.8, color: C.inkSoft })
    const barWidth = (Math.abs(row.value) / max) * (trackRight - trackLeft)
    const color = block.color ? (block.color === "amber" ? C.amber : block.color === "up" ? C.up : C.down) : row.value < 0 ? C.down : C.up
    cursor.page.rect(trackLeft, cursor.y + 3, Math.max(0.8, barWidth), 6, { fill: color })
    cursor.page.text(formatBar(row.value, block.format), PAGE_WIDTH - MARGIN.right, cursor.y + 8, {
      size: 6.8,
      font: "bold",
      color: row.value < 0 && !block.color ? C.down : C.ink,
      align: "right",
    })
    cursor.y += rowHeight
  })
  cursor.y += 6
}

function drawMatrix(cursor: Cursor, block: MatrixBlock) {
  blockTitle(cursor, block.title, block.sub)
  const labelWidth = 74
  const columns = block.columns.length
  const cellWidth = (CONTENT_WIDTH - labelWidth) / Math.max(1, columns)
  const headHeight = 20
  const rowHeight = 15
  const page = cursor.page

  // Column heads.
  page.rect(MARGIN.left, cursor.y, CONTENT_WIDTH, headHeight, { fill: C.shade })
  page.text(reportText(block.corner), MARGIN.left + 6, cursor.y + 12, { size: 6.2, font: "bold", color: C.inkSoft, tracking: 0.4 })
  block.columns.forEach((column, index) => {
    const x = MARGIN.left + labelWidth + index * cellWidth
    page.text(reportText(column), x + cellWidth / 2, cursor.y + 9, { size: 5.9, font: "bold", color: C.inkSoft, align: "center" })
    page.text(`case ${index + 1}`, x + cellWidth / 2, cursor.y + 16, { size: 5.2, color: C.inkFaint, align: "center" })
  })
  cursor.y += headHeight
  page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.ruleStrong, 0.8)

  block.rows.forEach((row, rowIndex) => {
    const highlightRow = block.highlight?.row === rowIndex
    if (highlightRow) page.rect(MARGIN.left, cursor.y, CONTENT_WIDTH, rowHeight, { fill: C.amberWash })
    page.text(reportText(row.label), MARGIN.left + 6, cursor.y + 10, { size: 7, font: "bold", color: C.ink })
    row.values.forEach((value, columnIndex) => {
      const x = MARGIN.left + labelWidth + columnIndex * cellWidth
      const highlight = block.highlight?.row === rowIndex && block.highlight?.column === columnIndex
      if (highlight) page.rect(x, cursor.y, cellWidth, rowHeight, { fill: C.shade })
      page.text(value === null ? "—" : fmtMoney(value), x + cellWidth - 6, cursor.y + 10, {
        size: 6.8,
        font: highlight ? "bold" : "regular",
        color: C.ink,
        align: "right",
      })
    })
    cursor.y += rowHeight
    page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.rule, 0.35)
  })
  cursor.y += 4
  if (block.note) paragraph(cursor, block.note, { size: 6.4, color: C.inkFaint, leading: 8 })
  cursor.y += 6
}

function drawList(cursor: Cursor, block: ListBlock) {
  blockTitle(cursor, block.title, block.sub)
  if (!block.items.length) {
    paragraph(cursor, block.empty ?? "Nothing to report.", { size: 7.2, color: C.inkFaint })
    cursor.y += 4
    return
  }
  for (const item of block.items) {
    const color = toneColor(item.tone)
    cursor.page.rect(MARGIN.left, cursor.y - 2.4, 2.4, 8, { fill: color })
    cursor.page.text(reportText(item.label), MARGIN.left + 10, cursor.y + 4, { size: 7.6, font: "bold", color: C.ink })
    cursor.y += 10.4
    if (item.detail) {
      paragraph(cursor, item.detail, { size: 6.9, color: C.inkSoft, width: CONTENT_WIDTH - 12, leading: 8.6 })
      cursor.y += 1.5
    }
    cursor.y += 3.5
  }
  cursor.y += 3
}

function drawCopy(cursor: Cursor, block: CopyBlock) {
  paragraph(cursor, block.text, {
    size: 7.6,
    font: block.italic ? "italic" : "regular",
    color: block.tone === "warn" ? C.amber : block.tone === "down" ? C.down : C.inkSoft,
    leading: 9.6,
  })
  cursor.y += 6
}

/* ------------------------------------------------------------------ */
/* Chart maths                                                         */
/* ------------------------------------------------------------------ */

function rangeOf(values: number[]) {
  if (!values.length) return { min: 0, max: 1 }
  const min = Math.min(...values)
  const max = Math.max(...values)
  if (min === max) return { min: min - 1, max: max + 1 }
  return { min, max }
}

function yAt(value: number, range: { min: number; max: number }, top: number, bottom: number) {
  const ratio = (value - range.min) / (range.max - range.min || 1)
  return bottom - ratio * (bottom - top)
}

function interpolate(points: { x: number; y: number }[], x: number) {
  if (!points.length) return 0
  if (x <= points[0].x) return points[0].y
  if (x >= points[points.length - 1].x) return points[points.length - 1].y
  for (let index = 1; index < points.length; index += 1) {
    const left = points[index - 1]
    const right = points[index]
    if (x <= right.x) {
      const ratio = (x - left.x) / (right.x - left.x || 1)
      return left.y + (right.y - left.y) * ratio
    }
  }
  return points[points.length - 1].y
}

function seriesColor(series: ChartSeries) {
  if (series.color === "up") return C.up
  if (series.color === "down") return C.down
  if (series.color === "ink") return C.ink
  return C.amber
}

function axisLabel(value: number, format: "money" | "pct") {
  if (format === "pct") return fmtPct(value, 0)
  if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}m`
  if (Math.abs(value) >= 1_000) return `$${Math.round(value / 1_000)}k`
  return `$${Math.round(value)}`
}

function formatBar(value: number, format: "money" | "pct" | "num") {
  if (format === "pct") return fmtPct(value)
  if (format === "num") return fmtNum(value)
  return fmtSignedMoney(value)
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

function drawBlock(cursor: Cursor, block: ReportBlock) {
  switch (block.kind) {
    case "cover":
      drawCover(cursor, block)
      return
    case "heading":
      sectionHeading(cursor, block.text, block.sub)
      return
    case "copy":
      drawCopy(cursor, block)
      return
    case "kpis":
      drawKpis(cursor, block)
      return
    case "table":
      drawTable(cursor, block)
      return
    case "chart":
      drawChart(cursor, block)
      return
    case "bars":
      drawBars(cursor, block)
      return
    case "matrix":
      drawMatrix(cursor, block)
      return
    case "list":
      drawList(cursor, block)
      return
    case "callout":
      blockTitle(cursor, block.title, undefined)
      for (const line of block.lines) paragraph(cursor, line, { size: 7.6, color: toneColor(block.tone), leading: 9.6 })
      cursor.y += 6
      return
    case "divider":
      cursor.page.line(MARGIN.left, cursor.y, PAGE_WIDTH - MARGIN.right, cursor.y, C.rule, 0.5)
      cursor.y += 10
      return
  }
}

export function renderReport(doc: ReportDoc): Uint8Array {
  const writer = new PdfWriter()
  const total = doc.pages.length
  const first = writer.addPage()
  const cursor: Cursor = { writer, page: first, y: BODY_TOP, pageIndex: 0, total, doc, section: doc.pages[0]?.kicker ?? "" }
  drawMasthead(first, doc, doc.pages[0]?.kicker ?? "")

  doc.pages.forEach((page, index) => {
    if (index > 0) {
      const next = writer.addPage()
      cursor.page = next
      cursor.pageIndex = index
      cursor.y = BODY_TOP
      drawMasthead(next, doc, page.kicker)
    }
    cursor.section = page.kicker
    // The section title sits under the running header on every page but the cover,
    // where the cover block carries its own masthead.
    if (page.blocks[0]?.kind !== "cover") {
      cursor.page.text(reportText(page.kicker), MARGIN.left, cursor.y, { size: 6.6, font: "bold", color: C.amber, tracking: 1.2 })
      cursor.y += 12
    }
    for (const block of page.blocks) {
      drawBlock(cursor, block)
    }
  })

  drawFooters(writer, doc)

  return writer.toBytes({
    title: `${doc.meta.templateName} · ${doc.meta.scopeLabel}`,
    subject: `${doc.meta.periodLabel} close`,
    author: "Holdco Terminal",
    created: pdfDate(doc.meta.asOf),
  })
}

/** A deterministic PDF creation stamp: the close month, not the wall clock. */
function pdfDate(period: string) {
  const [year, month] = period.split("-").map(Number)
  const safeYear = year || 2026
  const safeMonth = month || 1
  return `D:${safeYear}${String(safeMonth).padStart(2, "0")}01000000Z`
}

/** Everything a page set draws, for a test that searches the file's own content. */
export function reportPageText(doc: ReportDoc): string[] {
  return doc.pages.map((page) => {
    const parts: string[] = [page.title, page.kicker]
    for (const block of page.blocks) parts.push(blockText(block))
    return parts.join("\n")
  })
}

function blockText(block: ReportBlock): string {
  switch (block.kind) {
    case "cover":
      return [block.eyebrow, block.title, block.subtitle, block.preparedFor ?? "", block.coverNote ?? "", block.thesisTitle, ...block.summary.map((row) => `${row.label} ${row.value}`), ...block.facts.map((row) => `${row.label} ${row.value} ${row.note ?? ""}`), ...block.highlights, ...block.thesis].join("\n")
    case "heading":
      return [block.text, block.sub ?? ""].join("\n")
    case "copy":
      return block.text
    case "kpis":
      return [block.title ?? "", ...block.items.map((row) => `${row.label} ${row.value} ${row.note ?? ""}`)].join("\n")
    case "table":
      return [block.title ?? "", block.sub ?? "", block.note ?? "", ...block.columns.map((column) => column.label), ...block.rows.flatMap((row) => row.cells)].join("\n")
    case "chart":
      return [block.title, block.sub ?? "", ...block.labels, ...block.series.flatMap((series) => [series.name, ...series.values.map((value) => String(value))])].join("\n")
    case "bars":
      return [block.title, block.sub ?? "", ...block.rows.map((row) => `${row.label} ${row.value} ${row.note ?? ""}`)].join("\n")
    case "matrix":
      return [block.title, block.sub ?? "", block.note ?? "", block.corner, ...block.columns, ...block.rows.flatMap((row) => [row.label, ...row.values.map((value) => (value === null ? "—" : fmtMoney(value)))])].join("\n")
    case "list":
      return [block.title ?? "", block.sub ?? "", ...block.items.map((row) => `${row.label} ${row.detail ?? ""}`)].join("\n")
    case "callout":
      return [block.title, ...block.lines].join("\n")
    case "divider":
      return ""
  }
}

export { MARGIN, CONTENT_WIDTH, BODY_TOP, BODY_BOTTOM }
