import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { NAV, allNavItems } from "./nav"
import { SLEEVES } from "./investments/types"
import { DESK_JUMPS } from "./hotkeys"
import { GROUP_LABELS } from "./unified-search"

/**
 * The terminology guard.
 *
 * The terminal speaks the language of an institutional holding company, and three
 * families of words must never creep back into what a reader can see:
 *
 *   1. **Net worth / NW.** The holdco's headline is Total HoldCo NAV, marked to
 *      market; a single company's headline is its own book equity. "Net worth" was
 *      the old word for the wrong figure, and the two-letter rail code made it worse.
 *   2. **Squad / player / scout / moneyball.** The front office is a performance
 *      review, not a sports roster.
 *   3. **Military, war and sports jargon**, plus casual "the book" where a desk
 *      means the portfolio, the ledger or the records.
 *
 * Two scans run here. The **visible copy** scan reads the string literals and JSX
 * text of the shipped source, so a word that reaches a screen fails even when the
 * identifier behind it is fine. The **identifier** scan is narrower and only covers
 * the net-worth domain names, because those were renamed outright and a stale one is
 * a label waiting to be printed.
 *
 * The scan reads `app/`, `components/`, `lib/nav.ts` and `lib/hud.ts`. Test files are
 * excluded, because a guard has to name what it forbids.
 */

const ROOT = process.cwd()

function walk(dir: string, out: string[] = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      if (entry === "node_modules" || entry === ".next" || entry === ".git") continue
      walk(full, out)
    } else if (/\.(tsx|ts)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

const SOURCES = [
  ...walk(join(ROOT, "app")),
  ...walk(join(ROOT, "components")),
  join(ROOT, "lib/nav.ts"),
  join(ROOT, "lib/hud.ts"),
]

const FILES = SOURCES.map((path) => ({
  path: path.replace(`${ROOT}/`, ""),
  text: readFileSync(path, "utf8"),
  lines: readFileSync(path, "utf8").split("\n"),
}))

/** Every line of a file, for the identifier scan. */
function hitsEverywhere(pattern: RegExp): string[] {
  const out: string[] = []
  for (const file of FILES) {
    file.lines.forEach((line, index) => {
      pattern.lastIndex = 0
      if (pattern.test(line)) out.push(`${file.path}:${index + 1} · ${line.trim()}`)
    })
  }
  return out
}

/**
 * The copy a reader actually sees: every prose-like string literal, plus the text
 * nodes between JSX tags.
 *
 * "Prose-like" is the filter that keeps the scan honest. A module specifier
 * (`@/components/warroom/kit`), a route path, a CSS attribute value and a lowercase
 * state id are code, not copy, and failing on them would push a rename into the
 * filesystem for no reader's benefit. A label, by contrast, is capitalised or has a
 * space in it — every visible string on this terminal does. Comments are included
 * because a quoted phrase in a comment is usually a label someone meant to print.
 */
function visibleCopy(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = []
  for (const file of FILES) {
    const pieces: string[] = []
    // Quoted strings, including template literals. Escapes are not important here:
    // a label is plain prose, so a rough match is the right match.
    for (const match of file.text.matchAll(/(["'`])((?:[^\\\n]|\\.)*?)\1/g)) {
      const value = match[2].trim()
      if (!value) continue
      if (value.includes("/") || value.includes("\\")) continue
      // A template literal that is only interpolations is code, not copy.
      if (/^\$\{.*\}$/.test(value)) continue
      if (!/[A-Z]/.test(value) && !value.includes(" ")) continue
      pieces.push(value)
    }
    // JSX text nodes: whatever sits between a `>` and the next `<` on one line.
    for (const line of file.lines) {
      for (const match of line.matchAll(/>([^<>{}]+)</g)) {
        const text = match[1].trim()
        if (text.length > 2) pieces.push(text)
      }
    }
    out.push({ path: file.path, text: pieces.join("\n") })
  }
  return out
}

const COPY = visibleCopy()

function hitsInCopy(pattern: RegExp): string[] {
  const out: string[] = []
  for (const file of COPY) {
    for (const line of file.text.split("\n")) {
      pattern.lastIndex = 0
      if (pattern.test(line)) out.push(`${file.path} · ${line.trim()}`)
    }
  }
  return out
}

describe("the terminal never says net worth", () => {
  it("has no visible net-worth label, in any casing", () => {
    // The phrase, with or without the hyphen: there is no correct use of it in the
    // shipped source, in a label or in a comment.
    expect(hitsEverywhere(/\bnet[\s-]?worth\b/i)).toEqual([])
  })

  it("has no net-worth identifier left in the HUD or the NAV model", () => {
    // The domain names are `bookEquity`, `holdcoNav` and
    // `liquidAssetsNetOfDebtCents`. An identifier is a label waiting to be printed.
    expect(hitsEverywhere(/\bnetWorth|\bnet_worth|\bpriorNetWorth/)).toEqual([])
  })

  it("has no NW rail code or NW telemetry label", () => {
    // The two-letter code was the rail's and the top bar's shorthand for the old
    // figure. `NAV` replaced the rail code and `NAV`/`EQUITY` replaced the reading.
    expect(hitsEverywhere(/\bNW\b/)).toEqual([])
  })

  it("labels the portfolio desk NAV, not NW", () => {
    const portfolio = NAV.find((group) => group.id === "portfolio")
    const investments = portfolio?.items.find((item) => item.href === "/investments")
    expect(investments?.code).toBe("NAV")
  })
})

describe("the front office is a performance review, not a sports roster", () => {
  it("has no visible squad, player-card, scout or moneyball wording", () => {
    expect(hitsInCopy(/\bsquad\b/i)).toEqual([])
    expect(hitsInCopy(/\bplayer[\s-]?cards?\b/i)).toEqual([])
    expect(hitsInCopy(/\bscout(ing|ed|s)?\b/i)).toEqual([])
    expect(hitsInCopy(/\bmoneyball\b/i)).toEqual([])
  })

  it("has no visible OVR label", () => {
    // `OVR` was the sports-card shorthand for the rating. The desk says "rating".
    expect(hitsInCopy(/\bOVR\b/)).toEqual([])
  })

  it("has no visible cut-risk, hot-streak or in-a-rut wording", () => {
    expect(hitsInCopy(/\bcut[\s-]?risk\b/i)).toEqual([])
    expect(hitsInCopy(/\bhot[\s-]?streak\b/i)).toEqual([])
    expect(hitsInCopy(/\bin a rut\b/i)).toEqual([])
  })
})

describe("the copy avoids military, war and sports jargon", () => {
  it("has no visible war, military or sports metaphor", () => {
    for (const word of [
      /\bwar[\s-]?room\b/i,
      /\bbattle\b/i,
      /\bcombat\b/i,
      /\bsquadron\b/i,
      /\bregiment\b/i,
      /\bfleet\b/i,
      /\bneedle[\s-]?movers?\b/i,
      /\bcommand center\b/i,
      /\bmoneyball\b/i,
      /\bfirst blood\b/i,
    ]) {
      expect(hitsInCopy(word), String(word)).toEqual([])
    }
  })

  it("keeps the Lock-In name, which is a product name and stays", () => {
    expect(DESK_JUMPS.length).toBeGreaterThan(0)
    const lockIn = [...FILES.flatMap((file) => file.lines)].some((line) => /lock[\s-]?in/i.test(line))
    expect(lockIn).toBe(true)
  })
})

describe("the portfolio speaks the holdco taxonomy", () => {
  it("calls the controlled operating companies private equity", () => {
    const operating = SLEEVES.find((sleeve) => sleeve.id === "operating")
    expect(operating?.label).toBe("Private Equity · Controlled Companies")
  })

  it("calls an LP stake a fund investment, not private equity", () => {
    const funds = SLEEVES.find((sleeve) => sleeve.id === "funds")
    expect(funds?.label).toBe("Fund Investments (LP Stakes)")
  })

  it("keeps public equities named as public equities", () => {
    expect(SLEEVES.find((sleeve) => sleeve.id === "public")?.label).toBe("Public Equities")
  })
})

describe("the navigation reads as an institutional terminal", () => {
  const labels = new Map(allNavItems(true).map((item) => [item.href, item.label]))

  it("names each desk the way the brief does", () => {
    expect(labels.get("/demand")).toBe("Customer Concentration & Retention")
    expect(labels.get("/owner")).toBe("Owner Earnings & Look-Through Returns")
    expect(labels.get("/bi")).toBe("BI Analyst")
    expect(labels.get("/ideas")).toBe("New Venture Pipeline")
    expect(labels.get("/deals")).toBe("M&A Pipeline & New Builds")
    expect(labels.get("/investments")).toBe("Portfolio & NAV")
  })

  it("gives every desk a crisp institutional hint, not a cutesy one", () => {
    for (const item of allNavItems(true)) {
      expect(item.hint?.length ?? 0, item.href).toBeGreaterThan(8)
      // A hint that ends in an exclamation mark or names a weekday is a magazine
      // strapline, not a desk description.
      expect(item.hint ?? "", item.href).not.toMatch(/!|friday|monday/i)
    }
  })

  it("carries no cutesy nav blurb", () => {
    for (const group of NAV) {
      expect(group.blurb.length, group.id).toBeGreaterThan(10)
      expect(group.blurb, group.id).not.toMatch(/!|Friday/i)
    }
  })
})

describe("the search groups match the rail", () => {
  it("calls the analyst group BI Analyst", () => {
    expect(GROUP_LABELS.ask).toBe("BI Analyst")
  })
})
