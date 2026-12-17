/**
 * A small, deterministic PDF writer.
 *
 * This is deliberately not a general-purpose PDF library. It knows the four
 * standard Type 1 fonts, solid fills, hairlines, polylines and text — which is
 * everything the institutional report engine needs — and it emits an uncompressed
 * PDF 1.4 file from pure TypeScript. No headless browser, no canvas, no native
 * binding, so it runs identically in a Next.js route handler, in Vitest, and in a
 * build step.
 *
 * Coordinates here are top-left (the way a page is read); the writer flips them
 * into PDF user space, where the origin is bottom-left.
 */

export type FontId = "regular" | "bold" | "italic" | "mono"

export interface TextOptions {
  size?: number
  font?: FontId
  color?: string
  align?: "left" | "center" | "right"
  /** Extra character spacing, in points. Used for the small-caps labels. */
  tracking?: number
}

export interface ShapeOptions {
  fill?: string
  stroke?: string
  lineWidth?: number
}

export const PAGE_WIDTH = 612
export const PAGE_HEIGHT = 792

const FONT_RESOURCE: Record<FontId, string> = { regular: "F1", bold: "F2", italic: "F3", mono: "F4" }

const FONT_BASE: Record<FontId, string> = {
  regular: "Helvetica",
  bold: "Helvetica-Bold",
  italic: "Helvetica-Oblique",
  mono: "Courier",
}

/* ------------------------------------------------------------------ */
/* Font metrics                                                        */
/* ------------------------------------------------------------------ */

const HELV_UPPER = [667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611]
const HELV_LOWER = [556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500]
const BOLD_UPPER = [722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611]
const BOLD_LOWER = [556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500]

const HELV_PUNCT: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "#": 556, $: 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333,
  "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584,
  ">": 584, "?": 556, "@": 1015, "[": 278, "\\": 278, "]": 278, "^": 469, _: 556, "`": 333, "{": 334,
  "|": 260, "}": 334, "~": 584,
}

const BOLD_PUNCT: Record<string, number> = {
  " ": 278, "!": 333, '"': 474, "#": 556, $: 556, "%": 889, "&": 722, "'": 238, "(": 333, ")": 333,
  "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278, ":": 333, ";": 333, "<": 584, "=": 584,
  ">": 584, "?": 611, "@": 975, "[": 333, "\\": 278, "]": 333, "^": 584, _: 556, "`": 333, "{": 389,
  "|": 280, "}": 389, "~": 584,
}

/** Widths for the handful of WinAnsi characters the reports actually set. */
const EXTRA_WIDTH: Record<number, number> = {
  128: 556, 145: 222, 146: 222, 147: 333, 148: 333, 149: 350, 150: 556, 151: 1000, 153: 1000, 183: 278, 215: 584,
}

const EXTRA_CODE: Record<string, number> = {
  "€": 128, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "™": 153, "·": 183, "×": 215,
}

function widthOf(code: number, font: FontId): number {
  if (font === "mono") return 600
  const bold = font === "bold"
  if (code >= 48 && code <= 57) return 556
  if (code >= 65 && code <= 90) return (bold ? BOLD_UPPER : HELV_UPPER)[code - 65]
  if (code >= 97 && code <= 122) return (bold ? BOLD_LOWER : HELV_LOWER)[code - 97]
  const char = String.fromCharCode(code)
  const table = bold ? BOLD_PUNCT : HELV_PUNCT
  return table[char] ?? EXTRA_WIDTH[code] ?? 556
}

/* ------------------------------------------------------------------ */
/* Text encoding                                                       */
/* ------------------------------------------------------------------ */

/** Every character we can set, mapped to its WinAnsi byte. */
function winAnsiCodes(value: string): number[] {
  const codes: number[] = []
  for (const char of value) {
    const code = char.codePointAt(0) ?? 63
    if (code === 10 || code === 13 || code === 9) {
      codes.push(32)
      continue
    }
    if (code >= 32 && code <= 126) {
      codes.push(code)
      continue
    }
    const mapped = EXTRA_CODE[char]
    codes.push(mapped ?? 63)
  }
  return codes
}

/** A PDF literal string body, with the delimiters escaped. */
function literal(codes: number[]): string {
  let out = ""
  for (const code of codes) {
    if (code === 40) out += "\\("
    else if (code === 41) out += "\\)"
    else if (code === 92) out += "\\\\"
    else if (code < 32 || code > 126) out += `\\${code.toString(8).padStart(3, "0")}`
    else out += String.fromCharCode(code)
  }
  return out
}

export function textWidth(value: string, font: FontId, size: number, tracking = 0): number {
  const codes = winAnsiCodes(value)
  const total = codes.reduce((sum, code) => sum + widthOf(code, font), 0)
  return (total / 1000) * size + tracking * Math.max(0, codes.length - 1)
}

/* ------------------------------------------------------------------ */
/* Colour                                                              */
/* ------------------------------------------------------------------ */

export type Rgb = { r: number; g: number; b: number }

export function hexToRgb(hex: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return { r: 0, g: 0, b: 0 }
  const value = Number.parseInt(match[1], 16)
  return { r: ((value >> 16) & 255) / 255, g: ((value >> 8) & 255) / 255, b: (value & 255) / 255 }
}

function colorOps(hex: string, mode: "rg" | "RG"): string {
  const { r, g, b } = hexToRgb(hex)
  return `${trim(r)} ${trim(g)} ${trim(b)} ${mode}`
}

function trim(value: number): string {
  return Number(value.toFixed(4)).toString()
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export class PdfPage {
  readonly width: number
  readonly height: number
  /** The raw content stream operators, in draw order. */
  readonly ops: string[] = []
  /** Every string drawn on the page. Tests read this to prove what is (not) on it. */
  readonly textLog: string[] = []
  /** Every colour the page used, so a test can assert the palette. */
  readonly colors = new Set<string>()

  constructor(width = PAGE_WIDTH, height = PAGE_HEIGHT) {
    this.width = width
    this.height = height
  }

  private fy(y: number) {
    return this.height - y
  }

  rect(x: number, y: number, width: number, height: number, options: ShapeOptions = {}) {
    const ops: string[] = []
    if (options.fill) {
      ops.push(colorOps(options.fill, "rg"))
      this.colors.add(options.fill)
    }
    if (options.stroke) {
      ops.push(colorOps(options.stroke, "RG"))
      ops.push(`${trim(options.lineWidth ?? 0.6)} w`)
      this.colors.add(options.stroke)
    }
    ops.push(`${trim(x)} ${trim(this.fy(y + height))} ${trim(width)} ${trim(height)} re`)
    ops.push(options.fill && options.stroke ? "B" : options.fill ? "f" : "S")
    this.ops.push(ops.join(" "))
  }

  line(x1: number, y1: number, x2: number, y2: number, color: string, lineWidth = 0.6) {
    this.colors.add(color)
    this.ops.push(
      `${colorOps(color, "RG")} ${trim(lineWidth)} w ${trim(x1)} ${trim(this.fy(y1))} m ${trim(x2)} ${trim(this.fy(y2))} l S`,
    )
  }

  polyline(points: { x: number; y: number }[], options: ShapeOptions = {}) {
    if (points.length < 2) return
    const ops: string[] = []
    if (options.fill) {
      ops.push(colorOps(options.fill, "rg"))
      this.colors.add(options.fill)
    }
    if (options.stroke) {
      ops.push(colorOps(options.stroke, "RG"))
      ops.push(`${trim(options.lineWidth ?? 1)} w`)
      this.colors.add(options.stroke)
    }
    ops.push(`${trim(points[0].x)} ${trim(this.fy(points[0].y))} m`)
    for (const point of points.slice(1)) ops.push(`${trim(point.x)} ${trim(this.fy(point.y))} l`)
    ops.push(options.fill && options.stroke ? "B" : options.fill ? "f" : "S")
    this.ops.push(ops.join(" "))
  }

  text(value: string, x: number, y: number, options: TextOptions = {}) {
    const size = options.size ?? 9
    const font = options.font ?? "regular"
    const tracking = options.tracking ?? 0
    const width = textWidth(value, font, size, tracking)
    let left = x
    if (options.align === "right") left = x - width
    else if (options.align === "center") left = x - width / 2
    const color = options.color ?? "#1b1b1b"
    this.colors.add(color)
    this.textLog.push(value)
    this.ops.push(
      `BT /${FONT_RESOURCE[font]} ${trim(size)} Tf ${trim(tracking)} Tc ${colorOps(color, "rg")} 1 0 0 1 ${trim(left)} ${trim(this.fy(y))} Tm (${literal(winAnsiCodes(value))}) Tj ET`,
    )
    return width
  }
}

/* ------------------------------------------------------------------ */
/* Document                                                            */
/* ------------------------------------------------------------------ */

export interface DocumentInfo {
  title: string
  subject: string
  author: string
  /** A PDF date string, `D:YYYYMMDDHHmmSSZ`. */
  created: string
}

export class PdfWriter {
  readonly pages: PdfPage[] = []

  addPage(width = PAGE_WIDTH, height = PAGE_HEIGHT): PdfPage {
    const page = new PdfPage(width, height)
    this.pages.push(page)
    return page
  }

  toBytes(info: DocumentInfo): Uint8Array {
    const objects: string[] = []
    const pageIds = this.pages.map((_, index) => 3 + index * 2)
    const fontIds = [1, 2, 3, 4].map((index) => 3 + this.pages.length * 2 + index)

    objects.push("<< /Type /Catalog /Pages 2 0 R >>")
    objects.push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${this.pages.length} >>`)

    this.pages.forEach((page, index) => {
      const contentId = pageIds[index] + 1
      const content = page.ops.join("\n")
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << /Font << /F1 ${fontIds[0]} 0 R /F2 ${fontIds[1]} 0 R /F3 ${fontIds[2]} 0 R /F4 ${fontIds[3]} 0 R >> >> /Contents ${contentId} 0 R >>`,
      )
      objects.push(`<< /Length ${byteLength(content)} >>\nstream\n${content}\nendstream`)
    })

    const fonts: FontId[] = ["regular", "bold", "italic", "mono"]
    fonts.forEach((font, index) => {
      objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_BASE[font]} /Encoding /WinAnsiEncoding >>`)
      void index
    })

    const infoId = objects.length + 1
    objects.push(
      `<< /Title (${literal(winAnsiCodes(info.title))}) /Subject (${literal(winAnsiCodes(info.subject))}) /Author (${literal(winAnsiCodes(info.author))}) /Creator (Holdco Terminal) /Producer (Holdco Terminal report engine) /CreationDate (${info.created}) >>`,
    )

    const chunks: string[] = ["%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n"]
    const offsets: number[] = []
    let cursor = byteLength(chunks[0])
    objects.forEach((body, index) => {
      const id = index + 1
      const text = `${id} 0 obj\n${body}\nendobj\n`
      offsets.push(cursor)
      chunks.push(text)
      cursor += byteLength(text)
    })

    const xrefOffset = cursor
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    for (const offset of offsets) xref += `${String(offset).padStart(10, "0")} 00000 n \n`
    chunks.push(xref)
    chunks.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

    return latin1Bytes(chunks.join(""))
  }
}

/**
 * The file is written one byte per character. Every content byte we emit is a
 * single-byte WinAnsi code, so latin1 is the exact and lossless encoding.
 */
function latin1Bytes(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length)
  for (let index = 0; index < value.length; index += 1) bytes[index] = value.charCodeAt(index) & 0xff
  return bytes
}

function byteLength(value: string): number {
  // Every character in a content stream is one byte, and the stream length in the
  // dictionary must match exactly or a strict reader will refuse the page.
  return value.length
}

/** Read a PDF back as latin1 text. Used by the tests, never by the app. */
export function pdfText(bytes: Uint8Array): string {
  let out = ""
  for (const byte of bytes) out += String.fromCharCode(byte)
  return out
}

/**
 * The strings a reader will actually see, decoded.
 *
 * A content stream escapes parentheses, backslashes and every non-ASCII byte as an
 * octal sequence, so searching the raw file for `1–30 days` would fail even though
 * the page shows it. This decodes each `Tj` operand back to text, which is what a
 * test asserting "the page prints this label" should compare against.
 */
export function pdfContentText(bytes: Uint8Array): string[] {
  const raw = pdfText(bytes)
  const out: string[] = []
  const pattern = /\(((?:\\.|[^()\\])*)\)\s*Tj/g
  for (const match of raw.matchAll(pattern)) {
    out.push(decodeLiteral(match[1]))
  }
  return out
}

function decodeLiteral(body: string): string {
  let out = ""
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]
    if (char !== "\\") {
      out += char
      continue
    }
    const next = body[index + 1]
    if (next === undefined) break
    if (next === "(" || next === ")" || next === "\\") {
      out += next
      index += 1
      continue
    }
    const octal = /^[0-7]{1,3}/.exec(body.slice(index + 1))
    if (octal) {
      out += WIN_ANSI_UNICODE[Number.parseInt(octal[0], 8)] ?? String.fromCharCode(Number.parseInt(octal[0], 8))
      index += octal[0].length
      continue
    }
    out += next
    index += 1
  }
  return out
}

/** The reverse of the WinAnsi map above, so a decoded page reads as Unicode. */
const WIN_ANSI_UNICODE: Record<number, string> = {
  128: "€", 145: "‘", 146: "’", 147: "“", 148: "”", 149: "•", 150: "–", 151: "—", 153: "™", 183: "·", 215: "×",
}
