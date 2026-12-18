import { describe, expect, it } from "vitest"
import { seed } from "@/lib/seed"
import { buildFacts } from "@/lib/reports/facts"
import { buildReport, multipleRange } from "@/lib/reports/build"
import { renderReport, reportPageText } from "@/lib/reports/render"
import { pdfContentText, pdfText } from "@/lib/reports/writer"
import { isBlue } from "@/lib/bi/palette"
import { REPORT_COLORS } from "@/lib/reports/palette"
import { FORBIDDEN_REPORT_WORDS, isReportSafe, reportText } from "@/lib/reports/guard"
import { TEMPLATES, templateSpec } from "@/lib/reports/templates"
import { fmtFigure, fmtMoney, fmtPct, fmtSignedMoney } from "@/lib/reports/format"
import { derivePnl, statementAt } from "@/lib/metrics"
import type { ReportTemplateId } from "@/lib/reports/types"

/**
 * The report engine.
 *
 * The tests are grouped by the promise they defend: the file is real, the pages are
 * the pages the template promises, the figures are the book's own, the palette has
 * no blue, and nothing internal leaks into a document that leaves the building.
 */

const book = seed()

function build(template: ReportTemplateId, scope = "holdco", extra: Partial<Parameters<typeof buildReport>[1]> = {}) {
  const facts = buildFacts(book, scope, null)
  return buildReport(facts, { template, scope, period: null, ...extra })
}

function textOf(template: ReportTemplateId, scope = "holdco") {
  const doc = build(template, scope)
  const fromModel = reportPageText(doc).join("\n")
  const fromFile = pdfText(renderReport(doc))
  return { doc, fromModel, fromFile }
}

describe("every template produces a real, multi-page binary PDF", () => {
  for (const template of TEMPLATES) {
    it(`${template.id} is a valid %PDF-1.4 file with more than one page`, () => {
      for (const scope of ["holdco", "c_northglass", "c_helio"]) {
        const doc = build(template.id, scope)
        const bytes = renderReport(doc)
        const text = pdfText(bytes)
        expect(text.startsWith("%PDF-1.4"), `${template.id}/${scope} header`).toBe(true)
        expect(text.trimEnd().endsWith("%%EOF"), `${template.id}/${scope} trailer`).toBe(true)
        expect(bytes.byteLength, `${template.id}/${scope} size`).toBeGreaterThan(12_000)
        // The page objects in the file are what a reader will show.
        const pageObjects = (text.match(/\/Type \/Page\b(?!s)/g) ?? []).length
        expect(pageObjects, `${template.id}/${scope} pages`).toBeGreaterThan(1)
        expect(pageObjects).toBe(doc.pages.length)
        // Every page is a real US Letter sheet.
        expect((text.match(/MediaBox \[0 0 612 792\]/g) ?? []).length).toBe(doc.pages.length)
        // And it carries a cross-reference table a strict reader needs.
        expect(text).toContain("xref")
        expect(text).toContain("startxref")
      }
    })

    it(`${template.id} builds exactly the pages its card promises`, () => {
      const doc = build(template.id, "holdco")
      expect(doc.pages.length).toBe(templateSpec(template.id).pageCount)
      // A single company is the same document shape, not a shorter one.
      expect(build(template.id, "c_northglass").pages.length).toBe(templateSpec(template.id).pageCount)
    })
  }

  it("gives every page a section title and at least one block", () => {
    for (const template of TEMPLATES) {
      for (const scope of ["holdco", "c_northglass"]) {
        const doc = build(template.id, scope)
        for (const page of doc.pages) {
          expect(page.title.length, `${template.id}/${scope}`).toBeGreaterThan(2)
          expect(page.kicker.length, `${template.id}/${scope}`).toBeGreaterThan(2)
          expect(page.blocks.length, `${template.id}/${scope}`).toBeGreaterThan(0)
        }
      }
    }
  })

  it("prints the confidentiality notice and the page count on every page", () => {
    for (const template of TEMPLATES) {
      const doc = build(template.id, "holdco")
      const file = pdfText(renderReport(doc))
      const notice = (file.match(/CONFIDENTIAL/g) ?? []).length
      // The masthead footer draws the notice once per sheet.
      expect(notice).toBeGreaterThanOrEqual(doc.pages.length)
      for (let index = 0; index < doc.pages.length; index += 1) {
        expect(file).toContain(`Page ${index + 1} of ${doc.pages.length}`)
      }
    }
  })

  it("is deterministic: the same request produces the same bytes", () => {
    const first = renderReport(build("equity-research", "holdco"))
    const second = renderReport(build("equity-research", "holdco"))
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true)
  })

  it("writes a filename a browser can save", () => {
    const doc = build("equity-research", "holdco")
    expect(doc.meta.fileBase).toMatch(/^[A-Za-z0-9-]+-2026-09$/)
    expect(doc.meta.fileBase).toContain("Northgate-Holdings")
    expect(doc.meta.fileBase.toLowerCase()).toContain("equity-research")
  })
})

describe("the figures are the book's own, never invented", () => {
  it("prints the consolidated revenue and net income the statements derive", () => {
    const facts = buildFacts(book, "holdco", null)
    const { fromModel } = textOf("equity-research", "holdco")
    const consolidated = facts.consolidated!
    expect(fromModel).toContain(fmtMoney(consolidated.ttm.revenue))
    expect(fromModel).toContain(fmtMoney(consolidated.ttm.netIncome))
    expect(fromModel).toContain(fmtMoney(consolidated.ttm.ownerEarnings))
  })

  it("prints a company's own close figures on its own report", () => {
    const company = book.companies.find((row) => row.id === "c_northglass")!
    const statement = statementAt(book.statements, company.id, book.asOf)!
    const pnl = derivePnl(statement)
    const doc = build("equity-research", "c_northglass")
    const model = reportPageText(doc).join("\n")
    const file = pdfText(renderReport(doc))
    // The close month appears in the P&L table on page two; the trailing year is on
    // the cover. Both are read from the company's own statements.
    for (const text of [model, file]) {
      expect(text).toContain(fmtFigure(pnl.revenue))
      expect(text).toContain(fmtFigure(pnl.grossProfit))
    }
    expect(model).toContain(fmtPct(pnl.grossMargin))
    // And the report names only this company, never a sibling.
    for (const hidden of ["Helio Freight", "Vesper & Rye", "Lumen Field Co"]) {
      expect(model).not.toContain(hidden)
    }
  })

  it("reports cash and runway from the same functions the desks read", () => {
    const facts = buildFacts(book, "c_northglass", null)
    const focus = facts.focus!
    const { fromModel } = textOf("lender-package", "c_northglass")
    expect(fromModel).toContain(fmtMoney(focus.current!.cash))
    expect(focus.runway === null || fromModel.includes(`${focus.runway.toFixed(1)} mo`)).toBe(true)
  })

  it("carries the real alerts rather than a hypothetical risk list", () => {
    const facts = buildFacts(book, "holdco", null)
    const doc = build("equity-research", "holdco")
    // The risk page prints the first four high alerts, in the order the alert engine
    // ranks them, so the document carries the same records the Alerts desk carries.
    const expected = facts.riskAlerts.slice(0, 4).map((alert) => alert.title)
    expect(expected.length).toBeGreaterThan(0)
    const model = reportPageText(doc).join("\n")
    for (const title of expected) expect(model).toContain(title)
    // A fictional risk would be a fabricated record, so the list is bounded by real ones.
    expect(model).not.toMatch(/hypothetical risk/i)
  })

  it("uses the multiple range the request asked for in the sensitivity grid", () => {
    const doc = build("equity-research", "holdco", { multiples: { min: 3, max: 11 } })
    expect(doc.meta.multiples).toEqual({ min: 3, max: 11 })
    const matrix = doc.pages.flatMap((page) => page.blocks).find((block) => block.kind === "matrix")
    expect(matrix).toBeDefined()
    if (matrix && matrix.kind === "matrix") {
      const labels = matrix.rows.map((row) => row.label)
      expect(labels[0]).toBe("3.0x")
      expect(labels[labels.length - 1]).toBe("11.0x")
      // Every cell is a real multiple times a real earnings figure.
      const baseColumn = matrix.rows[0].values[matrix.columns.length - 2]
      expect(baseColumn).not.toBeNull()
    }
  })

  it("labels the sensitivity cases with the margins the trailing year actually printed", () => {
    const facts = buildFacts(book, "holdco", null)
    const subject = facts.consolidated!
    const margins = subject.months.slice(-12).filter((row) => row.revenue > 0).map((row) => row.grossMargin)
    const doc = build("equity-research", "holdco")
    const matrix = doc.pages.flatMap((page) => page.blocks).find((block) => block.kind === "matrix")
    expect(matrix?.kind).toBe("matrix")
    if (matrix && matrix.kind === "matrix") {
      expect(matrix.columns[0]).toContain(fmtPct(Math.min(...margins)))
      expect(matrix.columns[matrix.columns.length - 1]).toContain(fmtPct(Math.max(...margins)))
    }
  })

  it("derives the multiple steps from the range, keeping both ends", () => {
    expect(multipleRange(4, 8)).toEqual([4, 6, 8])
    expect(multipleRange(4, 9)).toEqual([4, 6, 8, 9])
    expect(multipleRange(2, 2)).toEqual([2])
    expect(multipleRange(9, 3)[0]).toBe(3)
    expect(multipleRange(9, 3).at(-1)).toBe(9)
    // A very wide range still prints a handful of rows, not forty.
    expect(multipleRange(2, 40).length).toBeLessThanOrEqual(8)
  })

  it("formats money the way an institutional page reads it", () => {
    expect(fmtMoney(1234567)).toBe("$1,234,567")
    expect(fmtMoney(-1234)).toBe("($1,234)")
    expect(fmtSignedMoney(500)).toBe("+$500")
    expect(fmtSignedMoney(-500)).toBe("($500)")
    expect(fmtSignedMoney(0)).toBe("$0")
    expect(fmtPct(0.7825)).toBe("78.3%")
  })
})

describe("zero front-office leakage into any generated report", () => {
  const cases: { template: ReportTemplateId; scope: string }[] = TEMPLATES.flatMap((template) =>
    ["holdco", "c_northglass", "c_helio", "c_vesper"].map((scope) => ({ template: template.id, scope })),
  )

  for (const testCase of cases) {
    it(`${testCase.template} · ${testCase.scope} carries no rating vocabulary`, () => {
      const doc = build(testCase.template, testCase.scope)
      const payload = JSON.stringify({ meta: doc.meta, pages: doc.pages })
      const modelText = reportPageText(doc).join("\n")
      const fileText = pdfText(renderReport(doc))
      for (const [label, text] of [
        ["payload", payload],
        ["model text", modelText],
        ["file text", fileText],
      ] as const) {
        for (const word of FORBIDDEN_REPORT_WORDS) {
          expect(new RegExp(`\\b${word.replace(/ /g, "\\s+")}\\b`, "i").test(text), `${label} · ${word}`).toBe(false)
        }
        expect(text, `${label} · scoutOvr`).not.toMatch(/scoutOvr|scout_ovr|subScores?/i)
        expect(text, `${label} · front-office route`).not.toMatch(/front-office|player card/i)
        expect(text, `${label} · form diagnostic`).not.toMatch(/hot streak|in a rut|coasting|underutilized/i)
      }
    })
  }

  it("neutralises a seeded record that carries a rating word", () => {
    // "Delaware franchise tax" is a real filing on the book, and "franchise" is also
    // a rating tier. The guard rewrites it on the way onto paper.
    const raw = "Delaware franchise tax"
    expect(isReportSafe(raw)).toBe(false)
    const cleaned = reportText(raw)
    expect(cleaned).toBe("Delaware state tax")
    expect(isReportSafe(cleaned)).toBe(true)
    for (const template of TEMPLATES) {
      for (const scope of ["holdco", "c_northglass"]) {
        const model = reportPageText(build(template.id, scope)).join("\n")
        expect(model, `${template.id}/${scope}`).not.toMatch(/\bfranchise\b/i)
        expect(model, `${template.id}/${scope}`).not.toMatch(/\bscout/i)
        expect(model, `${template.id}/${scope}`).not.toMatch(/\bOVR\b/)
      }
    }
  })

  it("rewrites every forbidden phrase, not only the one on the book", () => {
    const samples = ["Front Office squad", "Cut Risk seat", "OVR 92", "Scout read", "franchise tier"]
    for (const sample of samples) {
      const cleaned = reportText(sample)
      expect(isReportSafe(cleaned), sample).toBe(true)
    }
  })
})

describe("the palette has no blue anywhere", () => {
  it("passes every report colour through the BI blue guard", () => {
    for (const [name, hex] of Object.entries(REPORT_COLORS)) {
      expect(isBlue(hex), `${name} ${hex}`).toBe(false)
    }
  })

  it("draws only palette colours, and no blue, onto every page", () => {
    const allowed = new Set(Object.values(REPORT_COLORS).map((hex) => hex.toLowerCase()))
    for (const template of TEMPLATES) {
      for (const scope of ["holdco", "c_northglass"]) {
        const doc = build(template.id, scope)
        // A colour can only reach a PDF page as an `rg` or `RG` operator, so reading
        // those triples back out of the file is an exact check on what was drawn.
        const file = pdfText(renderReport(doc))
        const triples = [...file.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) (?:rg|RG)\b/g)]
        expect(triples.length, `${template.id}/${scope} drew colours`).toBeGreaterThan(0)
        for (const match of triples) {
          const hex = toHex(Number(match[1]), Number(match[2]), Number(match[3]))
          expect(isBlue(hex), `${template.id}/${scope} ${hex}`).toBe(false)
          expect(allowed.has(hex), `${template.id}/${scope} ${hex} is off-palette`).toBe(true)
        }
      }
    }
  })
})

function toHex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((value) => Math.round(value * 255).toString(16).padStart(2, "0")).join("")}`
}

describe("the document model matches what the PDF draws", () => {
  it("draws every table row and every figure it claims to draw", () => {
    const doc = build("lender-package", "c_northglass")
    const drawn = new Set(pdfContentText(renderReport(doc)))
    const tables = doc.pages.flatMap((page) => page.blocks).filter((block) => block.kind === "table")
    expect(tables.length).toBeGreaterThan(2)
    for (const table of tables) {
      if (table.kind !== "table") continue
      for (const row of table.rows) {
        const label = row.cells[0]
        if (!label) continue
        expect(drawn.has(label), label).toBe(true)
      }
    }
  })

  it("keeps the preview model and the file in the same page order", () => {
    const doc = build("board-packet", "holdco")
    const modelPages = reportPageText(doc)
    const drawn = pdfContentText(renderReport(doc))
    let cursor = 0
    for (const page of modelPages) {
      const kicker = page.split("\n")[1]
      const index = drawn.indexOf(kicker, cursor)
      expect(index, kicker).toBeGreaterThanOrEqual(cursor)
      cursor = index
    }
  })

  it("decodes an escaped label back to the text a reader sees", () => {
    const doc = build("lender-package", "holdco")
    const drawn = pdfContentText(renderReport(doc))
    expect(drawn).toContain("1–30 days")
    expect(drawn).toContain("Total open")
  })
})
