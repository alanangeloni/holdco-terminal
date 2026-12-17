import { describe, expect, it } from "vitest"
import { TEMPLATES, TEMPLATE_IDS, isTemplateId, templateSpec } from "@/lib/reports/templates"
import { reportText, isReportSafe, FORBIDDEN_REPORT_WORDS } from "@/lib/reports/guard"
import { fmtMoney, fmtMultiple, fmtPct, fmtPeriodLong, fmtPeriodShort, fmtPeriodTick, fmtRunway, fmtSignedMoney, fmtSignedPct } from "@/lib/reports/format"
import { textWidth } from "@/lib/reports/writer"
import { isBlue } from "@/lib/bi/palette"
import { REPORT_COLORS } from "@/lib/reports/palette"

/**
 * The small pieces the reports feature is built from: the template catalogue, the
 * copy guard, the print formatters, and the font metrics the renderer lays out with.
 */

describe("the template catalogue", () => {
  it("offers exactly the five institutional reports", () => {
    expect(TEMPLATE_IDS).toEqual(["equity-research", "board-packet", "lender-package", "close-binder", "tax-package"])
    expect(TEMPLATES).toHaveLength(5)
  })

  it("describes every template with a page count, contents, and an audience", () => {
    for (const template of TEMPLATES) {
      expect(template.pageCount, template.id).toBeGreaterThanOrEqual(3)
      expect(template.contents.length, template.id).toBe(template.pageCount)
      expect(template.audience.length, template.id).toBeGreaterThan(10)
      expect(template.tagline.length, template.id).toBeGreaterThan(30)
      expect(template.defaultRecipient.length, template.id).toBeGreaterThan(5)
      expect(template.code.length, template.id).toBe(2)
    }
  })

  it("makes the multiple range apply to the equity research report only", () => {
    const withMultiples = TEMPLATES.filter((template) => template.usesMultiples).map((template) => template.id)
    expect(withMultiples).toEqual(["equity-research"])
  })

  it("never uses military or third-party vocabulary in the copy", () => {
    const copy = JSON.stringify(TEMPLATES).toLowerCase()
    for (const word of ["war room", "warroom", "mission", "target package", "wealthfolio", "meridian", "mira", "maybe"]) {
      expect(copy, word).not.toContain(word)
    }
  })

  it("resolves an id and rejects a string that is not one", () => {
    expect(isTemplateId("board-packet")).toBe(true)
    expect(isTemplateId("board-packet ")).toBe(false)
    expect(isTemplateId("")).toBe(false)
    expect(templateSpec("tax-package").name).toBe("CPA & Year-End Tax Package")
    // An unknown id falls back to the first template rather than throwing in a render.
    expect(templateSpec("nope" as never).id).toBe("equity-research")
  })
})

describe("the copy guard", () => {
  it("rewrites every forbidden phrase", () => {
    expect(reportText("Front Office board")).toBe("the desk board")
    expect(reportText("Cut Risk seat")).toBe("watch seat")
    expect(reportText("Scout read")).toBe("research read")
    expect(reportText("scouting note")).toBe("research note")
    expect(reportText("franchise tier")).toBe("state tier")
    expect(reportText("player card")).toBe("profile")
    expect(reportText("OVR 92")).toBe("92")
  })

  it("keeps a legitimate sentence intact apart from the one word", () => {
    expect(reportText("Delaware franchise tax")).toBe("Delaware state tax")
    expect(reportText("The revenue grew 12%.")).toBe("The revenue grew 12%.")
  })

  it("cleans up the whitespace a replacement leaves behind", () => {
    expect(reportText("Front Office  report")).toBe("the desk report")
    expect(reportText("OVR score, by seat")).toBe("score, by seat")
  })

  it("reports a string as safe only when every forbidden word is gone", () => {
    for (const word of FORBIDDEN_REPORT_WORDS) {
      expect(isReportSafe(word), word).toBe(false)
      expect(isReportSafe(`a report about ${word} and its numbers`), word).toBe(false)
    }
    expect(isReportSafe("a report about the close")).toBe(true)
  })
})

describe("the print formatters", () => {
  it("sets money in the institutional convention", () => {
    expect(fmtMoney(0)).toBe("$0")
    expect(fmtMoney(1234.6)).toBe("$1,235")
    expect(fmtMoney(-987654)).toBe("($987,654)")
    expect(fmtMoney(1234.567, { cents: true })).toBe("$1,234.57")
    expect(fmtMoney(null)).toBe("—")
  })

  it("signs a delta explicitly", () => {
    expect(fmtSignedMoney(250)).toBe("+$250")
    expect(fmtSignedMoney(-250)).toBe("($250)")
    expect(fmtSignedMoney(0)).toBe("$0")
    expect(fmtSignedPct(0.123)).toBe("+12.3%")
    expect(fmtSignedPct(-0.123)).toBe("-12.3%")
  })

  it("sets a percentage and a multiple", () => {
    expect(fmtPct(0.5)).toBe("50.0%")
    expect(fmtPct(1)).toBe("100.0%")
    expect(fmtMultiple(6.25)).toBe("6.3x")
    expect(fmtMultiple(null)).toBe("—")
  })

  it("reads runway without turning 'not burning' into a zero", () => {
    expect(fmtRunway(null)).toBe("n/m")
    expect(fmtRunway(2.44)).toBe("2.4 mo")
  })

  it("labels a period three ways for the page, the table and the axis", () => {
    expect(fmtPeriodLong("2026-09")).toBe("September 2026")
    expect(fmtPeriodShort("2026-09")).toBe("Sep 2026")
    expect(fmtPeriodTick("2026-09")).toBe("Sep '26")
    expect(fmtPeriodLong("bad")).toBe("bad")
  })
})

describe("the print palette", () => {
  it("has no blue in any slot", () => {
    for (const [name, hex] of Object.entries(REPORT_COLORS)) expect(isBlue(hex), `${name} ${hex}`).toBe(false)
  })

  it("keeps amber, up and down as three distinct readings", () => {
    expect(new Set([REPORT_COLORS.amber, REPORT_COLORS.up, REPORT_COLORS.down]).size).toBe(3)
  })
})

describe("the font metrics", () => {
  it("measures a string in points, so a column can be laid out before it is drawn", () => {
    const narrow = textWidth("iiii", "regular", 10)
    const wide = textWidth("WWWW", "regular", 10)
    expect(wide).toBeGreaterThan(narrow)
    expect(textWidth("", "regular", 10)).toBe(0)
  })

  it("adds tracking per gap, which is what the small-caps labels rely on", () => {
    const plain = textWidth("REPORT", "bold", 8)
    const tracked = textWidth("REPORT", "bold", 8, 1.5)
    expect(tracked).toBeCloseTo(plain + 1.5 * 5, 4)
  })

  it("sets a monospaced font at a fixed pitch", () => {
    expect(textWidth("abcde", "mono", 10)).toBeCloseTo(30, 4)
    expect(textWidth("abcde", "mono", 10)).toBe(textWidth("vwxyz", "mono", 10))
  })
})
