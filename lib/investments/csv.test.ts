import { describe, expect, it } from "vitest"
import { parsePublicCsv, parseVentureCsv, splitCsvLine, toBps, toCents, toCsv, toMilli } from "./csv"

/**
 * The CSV import parser.
 *
 * A bulk import is the one place a reader hands the book a number the desk did not
 * compute, so the parser is tested on what it accepts, what it refuses, and what it
 * says when it refuses. The preview a reviewer approves is this exact parse, so a
 * test here is a test of what would be written.
 */

describe("cell parsing", () => {
  it("reads money with symbols, separators and decimals", () => {
    expect(toCents("$1,234.50")).toBe(123_450)
    expect(toCents("1234.5")).toBe(123_450)
    expect(toCents("1 234")).toBe(123_400)
    expect(toCents("")).toBe(0)
    expect(toCents("n/a")).toBe(0)
    expect(toCents("-12.25")).toBe(-1_225)
  })

  it("reads ownership as basis points, from a percent or a fraction", () => {
    expect(toBps("12.5%")).toBe(1_250)
    expect(toBps("12.5")).toBe(1_250)
    // A bare fraction under 1 is read as a fraction, which is how an export writes it.
    expect(toBps("0.125")).toBe(1_250)
    expect(toBps("100")).toBe(10_000)
    expect(toBps("")).toBe(0)
  })

  it("reads share counts as thousandths so a fraction survives", () => {
    expect(toMilli("1500")).toBe(1_500_000)
    expect(toMilli("1.5")).toBe(1_500)
    expect(toMilli("0.125")).toBe(125)
    expect(toMilli("")).toBe(0)
  })
})

describe("line splitting", () => {
  it("keeps a quoted comma inside one cell", () => {
    expect(splitCsvLine('AAAA,"Alpha, Inc.",100')).toEqual(["AAAA", "Alpha, Inc.", "100"])
  })

  it("unescapes a doubled quote", () => {
    expect(splitCsvLine('AAAA,"The ""Alpha"" Corp",100')).toEqual(["AAAA", 'The "Alpha" Corp', "100"])
  })

  it("trims whitespace around cells", () => {
    expect(splitCsvLine("  AAAA , 100 ")).toEqual(["AAAA", "100"])
  })
})

describe("public equities import", () => {
  it("reads a clean file", () => {
    const csv = [
      "Ticker,Name,Shares,Avg Cost,Mark,Dividend,Custodian,Account",
      "AAAA,Alpha Corp,1500,$100.00,$120.00,$2.00,First Bank,ACC-1",
      "BBBB,Beta Corp,250.5,$50.00,$55.00,$0,Second Bank,ACC-2",
    ].join("\n")
    const preview = parsePublicCsv(csv)
    expect(preview.clean).toBe(true)
    expect(preview.rows).toHaveLength(2)
    expect(preview.issues).toEqual([])
    expect(preview.rows[0]).toMatchObject({
      ticker: "AAAA",
      name: "Alpha Corp",
      shares: 1_500_000,
      avgCostCents: 10_000,
      markCents: 12_000,
      dividendPerShareCents: 200,
      custodian: "First Bank",
    })
    expect(preview.rows[1].shares).toBe(250_500)
  })

  it("accepts the column aliases a broker export uses", () => {
    const csv = ["Symbol,Security,Quantity,Cost Basis,Last Price", "AAAA,Alpha,100,10.00,12.00"].join("\n")
    const preview = parsePublicCsv(csv)
    expect(preview.clean).toBe(true)
    expect(preview.rows[0]).toMatchObject({ ticker: "AAAA", shares: 100_000, avgCostCents: 1_000, markCents: 1_200 })
  })

  it("reports a row with no ticker or no shares, and never drops it silently", () => {
    const csv = ["Ticker,Shares,Mark", ",100,10", "BBBB,0,10"].join("\n")
    const preview = parsePublicCsv(csv)
    expect(preview.clean).toBe(false)
    expect(preview.rows).toHaveLength(2)
    expect(preview.issues.map((issue) => issue.column).sort()).toEqual(["shares", "ticker"])
    expect(preview.issues.every((issue) => issue.line >= 2)).toBe(true)
  })

  it("falls back to average cost when the file carries no mark", () => {
    const csv = ["Ticker,Shares,Cost", "AAAA,100,10.00"].join("\n")
    const preview = parsePublicCsv(csv)
    expect(preview.rows[0].markCents).toBe(1_000)
  })

  it("ignores a blank trailing line a spreadsheet leaves behind", () => {
    const csv = ["Ticker,Shares,Mark", "AAAA,100,10", "", "  "].join("\n")
    expect(parsePublicCsv(csv).rows).toHaveLength(1)
  })

  it("refuses an empty file with a reason", () => {
    const preview = parsePublicCsv("")
    expect(preview.clean).toBe(false)
    expect(preview.issues[0].message).toContain("empty")
  })
})

describe("venture import", () => {
  it("reads a clean file and normalises the instrument and stage", () => {
    const csv = [
      "Company,Instrument,Stage,Check Size,Ownership,Valuation Cap,Lead Investor,Vintage",
      'Alpha Bio,Priced Equity,Series A,"$1,500,000",3.57%,,$0,2022',
    ].join("\n")
    const preview = parseVentureCsv(csv)
    expect(preview.clean).toBe(true)
    expect(preview.rows[0]).toMatchObject({
      name: "Alpha Bio",
      instrument: "priced_equity",
      stage: "series_a",
      checkSizeCents: 150_000_000,
      ownershipBps: 357,
      vintageYear: 2022,
    })
  })

  it("reads an unquoted comma in a money cell as a column shift, not as a guess", () => {
    // A file that writes `$1,500,000` without quotes is malformed. The parser reads
    // the shifted cells as they land rather than silently reassembling a number it
    // cannot prove, which is why a reviewer sees a preview before anything is written.
    const csv = ["Company,Instrument,Stage,Check Size", "Alpha Bio,Priced Equity,Series A,$1,500,000"].join("\n")
    const preview = parseVentureCsv(csv)
    expect(preview.rows[0].checkSizeCents).toBe(100)
  })

  it("reads a SAFE with a cap and a pre-seed stage", () => {
    const csv = ["Company,Instrument,Stage,Check,Ownership,Valuation Cap", "Beta,SAFE,Pre-Seed,500000,2.5%,18000000"].join("\n")
    const preview = parseVentureCsv(csv)
    expect(preview.clean).toBe(true)
    expect(preview.rows[0]).toMatchObject({ instrument: "safe", stage: "pre_seed", valuationCapCents: 1_800_000_000 })
  })

  it("flags an unknown instrument and stage but still reads the row", () => {
    const csv = ["Company,Instrument,Stage,Check", "Gamma,Mystery,Series Q,100000"].join("\n")
    const preview = parseVentureCsv(csv)
    expect(preview.clean).toBe(false)
    expect(preview.rows).toHaveLength(1)
    const columns = preview.issues.map((issue) => issue.column)
    expect(columns).toContain("instrument")
    expect(columns).toContain("stage")
  })

  it("requires a name and a check size", () => {
    const csv = ["Company,Check Size", ",0"].join("\n")
    const preview = parseVentureCsv(csv)
    expect(preview.clean).toBe(false)
    expect(preview.issues.map((issue) => issue.column).sort()).toEqual(["checkSize", "name"])
  })

  it("defaults the vintage to this year when the file leaves it blank", () => {
    const csv = ["Company,Check Size", "Alpha,1000"].join("\n")
    const preview = parseVentureCsv(csv)
    expect(preview.rows[0].vintageYear).toBe(new Date().getUTCFullYear())
  })
})

describe("csv export", () => {
  it("writes the header and quotes a value with a comma", () => {
    const csv = toCsv([{ ticker: "AAAA", name: "Alpha, Inc." }], [
      { key: "ticker", label: "Ticker" },
      { key: "name", label: "Name" },
    ])
    expect(csv.split("\n")[0]).toBe("Ticker,Name")
    expect(csv.split("\n")[1]).toBe('AAAA,"Alpha, Inc."')
  })
})
