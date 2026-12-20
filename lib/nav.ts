export interface NavItem {
  href: string
  code: string
  label: string
  /** One line a newcomer can act on. Shown in the rail tooltip and the search palette. */
  hint?: string
  /**
   * A slot a parallel pass owns: the entry exists, the page says "in progress".
   *
   * Both slots this once guarded — `/books` and `/bi` — have been delivered, so no
   * entry sets it today. It stays on the type because the next parallel pass needs the
   * same mechanism, and a test asserts that nothing is currently marked reserved so a
   * finished desk cannot quietly leave the flag on.
   */
  reserved?: string
  /**
   * Owner-only: the entry is not rendered for anyone but the holdco owner, and the
   * page behind it refuses a non-owner on the server. The ratings desks set this;
   * everything else leaves it off and is governed by the company wall.
   */
  ownerOnly?: boolean
}

export type NavGroupId = "command" | "portfolio" | "money" | "operations" | "people" | "corporate" | "look"

export interface NavGroup {
  id: NavGroupId
  group: string
  blurb: string
  items: NavItem[]
}

/**
 * THE navigation config. This is the only place a desk is listed.
 *
 * The rail, the mobile sheet, the Ctrl+K console, the search palette, the
 * breadcrumb trail and the page-scope table all read from this file, so a desk
 * cannot appear in one place and be missing from another. To add a desk: add an
 * entry here and set its scope in `PAGE_SCOPE` in `lib/ops/access.ts`.
 *
 * The grouping follows the job the operator is doing, not the table the data
 * happens to live in:
 *
 *   Command   - what changed, what needs me, what is due
 *   Portfolio - the companies as a portfolio: structure, pipeline, new bets
 *   Money     - the books, the cash, the budget, the next dollar
 *   Operations- the work, the assets behind it, the traffic
 *   People    - the roster, the goals, the hiring, the operations board
 *   Corporate - the record: dates, risks, minutes, documents, board pack
 *
 * Nothing was removed to create this grouping: every href here is a page that
 * already existed. Both reserved slots are now real desks — `/books` under Money and
 * `/bi` under Corporate — so no entry carries `reserved` today.
 */
export const NAV: NavGroup[] = [
  {
    id: "command",
    group: "Command",
    blurb: "Monthly close summary and priority queue.",
    items: [
      { href: "/", code: "CMD", label: "Executive desk", hint: "The command view over the close" },
      { href: "/brief", code: "BRF", label: "Daily brief", hint: "What changed, what needs you, what is due" },
      { href: "/alerts", code: "ALR", label: "Alerts", hint: "Everything that crossed a line" },
      { href: "/notifications", code: "NTF", label: "Notifications", hint: "Unread signals across the portfolio" },
      { href: "/week", code: "WK", label: "My week", hint: "Due, blocked, and overdue this week" },
    ],
  },
  {
    id: "portfolio",
    group: "Portfolio",
    blurb: "The companies as a portfolio, not as tables.",
    items: [
      { href: "/holdings", code: "HLD", label: "Holdings", hint: "Operating subsidiaries and ownership structure" },
      { href: "/investments", code: "NAV", label: "Portfolio & NAV", hint: "Total HoldCo NAV, every sleeve, every mark" },
      { href: "/deals", code: "M&A", label: "M&A Pipeline & New Builds", hint: "Acquisition pipeline and the new-build programme" },
      { href: "/ideas", code: "ORI", label: "New Venture Pipeline", hint: "New-build concepts under evaluation and declined" },
      { href: "/demand", code: "DMD", label: "Customer Concentration & Retention", hint: "Concentration, retention, and the close memo" },
    ],
  },
  {
    id: "money",
    group: "Money",
    blurb: "The books, the cash, the budget, and the next dollar.",
    items: [
      { href: "/financials", code: "P&L", label: "Statements", hint: "The closed month against the budget" },
      { href: "/treasury", code: "CSH", label: "Treasury", hint: "Cash, debt, loans, runway" },
      { href: "/owner", code: "OWN", label: "Owner Earnings & Look-Through Returns", hint: "Owner earnings on capital employed" },
      { href: "/capital", code: "CAP", label: "Capital", hint: "Capital allocation, ROIC, and hurdle rates" },
      { href: "/scenarios", code: "SCN", label: "Scenarios", hint: "Labeled what-ifs over the closed month" },
      { href: "/customers", code: "CUS", label: "Customers", hint: "Invoices, aging, and who owes what" },
      { href: "/vendors", code: "VEN", label: "Vendors", hint: "Bills, aging, and the cost mix" },
      { href: "/books", code: "BKS", label: "Books", hint: "The double-entry ledger, period close and reports" },
    ],
  },
  {
    id: "operations",
    group: "Operations",
    blurb: "The work, the assets behind it, and the traffic.",
    items: [
      { href: "/work", code: "WRK", label: "Work", hint: "The board of everything in flight" },
      { href: "/crm", code: "CRM", label: "CRM & agents", hint: "Pipeline, accounts, and the team and agent board" },
      { href: "/routines", code: "RTN", label: "Routines", hint: "The recurring work the close depends on" },
      { href: "/assets", code: "AST", label: "Assets", hint: "What the companies own besides cash" },
      { href: "/audience", code: "WEB", label: "Audience", hint: "Traffic, channel mix, and social" },
      { href: "/audit", code: "LOG", label: "Audit log", hint: "Every write the terminal recorded" },
    ],
  },
  {
    id: "people",
    group: "People & Agents",
    blurb: "The roster, what each seat is accountable for, and what it is on.",
    items: [
      { href: "/operations/who", code: "WHO", label: "Team board", hint: "Everyone and the work in front of them" },
      { href: "/operations/tasks", code: "TSK", label: "Tasks", hint: "The board and the list" },
      { href: "/operations/collab", code: "CHN", label: "Channels", hint: "Company and holdco rooms" },
      { href: "/operations/team", code: "TEA", label: "Roster", hint: "Memberships, roles, agent tokens" },
      { href: "/operations/activity", code: "ACT", label: "Activity", hint: "The global feed" },
      { href: "/operations/agent-brain", code: "BRN", label: "Agent brain", hint: "The live briefing every agent shares" },
      { href: "/people", code: "PPL", label: "People economics", hint: "Cost, allocation and open roles, linked to each profile" },
      { href: "/goals", code: "OKR", label: "Goals", hint: "Objectives, key results, and the work behind them" },
      { href: "/hiring", code: "HIR", label: "Hiring", hint: "Open roles and the candidates against them" },
      { href: "/scorecard", code: "SCR", label: "Scorecard", hint: "Inputs, outputs, and the gap to target" },
      { href: "/kpis", code: "KPI", label: "KPI definitions", hint: "Targets, sources, and alert thresholds" },
      // Owner-only. The nav omits these for every other session, the page gate refuses
      // them on the server, and every /api/ratings route answers 403 to a non-owner.
      { href: "/front-office", code: "FOC", label: "Front office", hint: "Owner-only: team performance ratings and the value-for-cost board", ownerOnly: true },
      { href: "/front-office/cards", code: "CRD", label: "Performance Cards", hint: "Owner-only: the 0–99 card, six sub-scores, and the evaluation summary", ownerOnly: true },
    ],
  },
  {
    id: "corporate",
    group: "Corporate",
    blurb: "The record that survives the month.",
    items: [
      { href: "/corporate", code: "COR", label: "Corporate", hint: "Officers, cap table, filings, risks" },
      { href: "/corporate/structure", code: "STR", label: "Structure", hint: "The multi-tier ownership tree and the roll-up" },
      { href: "/meetings", code: "MTG", label: "Meetings & decisions", hint: "What was decided, and when it gets reviewed" },
      { href: "/documents", code: "DOC", label: "Data room", hint: "Where each company's documents live" },
      { href: "/wiki", code: "WIK", label: "Wiki", hint: "Briefs, SOPs, and the long form" },
      { href: "/board-pack", code: "BPK", label: "Board pack", hint: "One holdco, one month, printable" },
      { href: "/reports", code: "RPT", label: "Reports studio", hint: "One-click institutional PDFs: research, board, lender, close, tax" },
      { href: "/bi", code: "BI", label: "BI Analyst", hint: "A private analyst over your own data" },
    ],
  },
  {
    id: "look",
    group: "Look",
    blurb: "The skin, not the substance.",
    items: [{ href: "/styles", code: "STL", label: "Styles", hint: "Executive and every other look" }],
  },
]

/**
 * Old paths that fold into a new home.
 *
 * Nothing is retired today: every desk in `NAV` is a page that existed before this
 * pass. The table stays so a future consolidation declares its redirect in one place,
 * and `lib/preserved.test.ts` fails if a retired path stops resolving or a redirect
 * points at nothing.
 */
export const REDIRECTS: { from: string; to: string; why: string }[] = []

export function navActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/"
  if (href === "/holdings") return pathname.startsWith("/holdings") || pathname.startsWith("/companies")
  if (href === "/operations/team") return pathname === "/operations/team" || pathname.startsWith("/operations/team/")
  return pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * Desks a holdco-wide session sees. Company members lose the rolled-up views.
 *
 * `/board-pack` is the printable pack, which rolls the whole holding company up and
 * so is holdco-only. `/reports` is *not* in this set: the studio is open to a member
 * for their own company, and the server refuses the holdco scope inside it.
 */
const HOLDCO_ONLY = new Set([
  "/owner",
  "/demand",
  "/week",
  "/capital",
  "/deals",
  "/ideas",
  "/holdings",
  "/investments",
  "/treasury",
  "/board-pack",
  "/scenarios",
])

/**
 * The scope a rail is built for.
 *
 * `holdcoWide` is the company wall. `owner` is the narrower ratings wall: the
 * front-office desks are omitted for everyone except the holdco owner, and the page
 * gate refuses a direct URL to anyone else. The default is `owner: false`, so a call
 * site that has not been taught about the ratings wall cannot accidentally show one.
 */
export interface NavScope {
  holdcoWide: boolean
  owner?: boolean
}

function scopeOf(value: boolean | NavScope): NavScope {
  return typeof value === "boolean" ? { holdcoWide: value } : value
}

/**
 * The desks a session may see.
 *
 * `navFor(true)` is the legacy "every desk" form: it returns `NAV` itself and is what
 * the preservation guard checks. Everything in the app calls `navForScope` with an
 * explicit owner flag, so the owner-only desks are never rendered for an admin or a
 * member even though the full list still contains them.
 */
export function navFor(scope: boolean | NavScope): NavGroup[] {
  if (scope === true) return NAV
  const { holdcoWide, owner = false } = scopeOf(scope)
  return NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (item.ownerOnly && !owner) return false
      if (!holdcoWide && HOLDCO_ONLY.has(item.href)) return false
      return true
    }),
  })).filter((group) => group.items.length > 0)
}

/** The scope-aware form the rail, the console, the palette and the breadcrumbs use. */
export function navForScope(scope: NavScope): NavGroup[] {
  return navFor(scope)
}

/** A desk with the section it was listed under, which is what the rail draws. */
export type NavDesk = NavItem & { group: string; groupId: NavGroupId }

/** Flat desk list, for the console, the palette and the breadcrumbs. */
export function allNavItems(scope: boolean | NavScope): NavDesk[] {
  return navFor(scope).flatMap((group) => group.items.map((item) => ({ ...item, group: group.group, groupId: group.id })))
}

export interface Crumb {
  href: string
  label: string
}

/**
 * The breadcrumb trail for a path, derived from the same config.
 *
 * Superseded by `trailFor` in `lib/nav-desks.ts`, which adds the section and the
 * detail-page parent. Kept because the trail shape it returns is still the shape
 * the page-scope table and older callers read.
 */
export function crumbsFor(pathname: string): Crumb[] {
  const trail: Crumb[] = [{ href: "/", label: "Command" }]
  if (pathname === "/") return trail
  if (pathname.startsWith("/companies/")) {
    trail.push({ href: "/holdings", label: "Holdings" }, { href: pathname, label: "Company" })
    return trail
  }
  if (pathname.startsWith("/reports/")) {
    trail.push({ href: "/reports", label: "Reports studio" }, { href: pathname, label: "Report" })
    return trail
  }
  if (pathname.startsWith("/holdings/")) {
    trail.push({ href: "/holdings", label: "Holdings" }, { href: pathname, label: "Rollup" })
    return trail
  }
  if (pathname.startsWith("/operations/team/")) {
    trail.push({ href: "/operations/team", label: "Roster" }, { href: pathname, label: "Profile" })
    return trail
  }
  if (pathname.startsWith("/operations/tasks/")) {
    trail.push({ href: "/operations/tasks", label: "Tasks" }, { href: pathname, label: "Task" })
    return trail
  }
  if (pathname.startsWith("/front-office/") && pathname !== "/front-office/cards") {
    // A card is reached from the board, so the trail names both.
    trail.push({ href: "/front-office", label: "Front office" }, { href: pathname, label: "Card" })
    return trail
  }
  // The trail is built for an owner session, because a trail is only rendered inside a
  // page the gate has already admitted — and the only pages with an owner-only entry
  // are owner pages.
  const match = allNavItems({ holdcoWide: true, owner: true })
    .filter((item) => item.href !== "/" && (pathname === item.href || pathname.startsWith(`${item.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]
  if (match) {
    if (match.groupId !== "command") trail.push({ href: match.href, label: match.group })
    trail.push({ href: match.href, label: match.label })
    return trail
  }
  trail.push({ href: pathname, label: pathname.replace(/^\//, "").replace(/-/g, " ") || "Desk" })
  return trail
}
