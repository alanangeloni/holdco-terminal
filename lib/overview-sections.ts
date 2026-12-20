/**
 * The overview's sections, declared once.
 *
 * The company overview is a hub: every panel is a compact summary with a link to
 * the desk that owns the subject. This table is that promise written down, so a
 * section cannot be added without a home to link to and a sentence to print when
 * it has nothing to say. `lib/company-overview.test.ts` reads it, and the page
 * reads it for its links.
 */

export interface OverviewSection {
  id: string
  /** What the panel is about, in the words the panel uses. */
  title: string
  /** Printed when the section has no rows. */
  empty: string
  /** The desk that owns the subject. */
  href: string
  /** The canonical home's name, for the link copy. */
  home: string
}

const COMPANY_OVERVIEW_SECTIONS: OverviewSection[] = [
  {
    id: "numbers",
    title: "Key numbers",
    empty: "No closed month on this company yet. Enter the first statement.",
    href: "/financials",
    home: "Statements",
  },
  {
    id: "trends",
    title: "Trends",
    empty: "No closed months in this window, so there is nothing to draw.",
    href: "/financials",
    home: "Statements",
  },
  {
    id: "bridge",
    title: "P&L bridge",
    empty: "No statement for the as-of month, so there is no bridge to draw.",
    href: "/financials",
    home: "Statements",
  },
  {
    id: "kpis",
    title: "KPIs against target",
    empty: "No KPIs on this company. Add the first one on the scorecard.",
    href: "/scorecard",
    home: "Scorecard",
  },
  {
    id: "goals",
    title: "Goals",
    empty: "No goals for this company yet.",
    href: "/goals",
    home: "Goals",
  },
  {
    id: "attention",
    title: "Needs attention",
    empty: "Nothing is firing on this close.",
    href: "/alerts",
    home: "Alerts",
  },
  {
    id: "work",
    title: "Workload by Person & Agent",
    empty: "Nothing in flight on this company.",
    href: "/work",
    home: "Work",
  },
  {
    id: "decisions",
    title: "Decisions & meetings",
    empty: "No meeting has been logged for this company.",
    href: "/meetings",
    home: "Meetings",
  },
  {
    id: "customers",
    title: "Key customers",
    empty: "No invoice has been raised on this company.",
    href: "/customers",
    home: "Customers",
  },
  {
    id: "team",
    title: "Team and agents",
    empty: "Nobody is allocated to this company.",
    href: "/operations/who",
    home: "Unit board",
  },
  {
    id: "documents",
    title: "Data room",
    empty: "Nothing filed in this company's room.",
    href: "/documents",
    home: "Documents",
  },
  {
    id: "activity",
    title: "Recent activity",
    empty: "No activity names this company yet.",
    href: "/operations/activity",
    home: "Activity",
  },
]

/**
 * The same table, with the three sections that point at this company's own page
 * resolved to the tab that carries them.
 */
export function overviewSections(companyId: string): OverviewSection[] {
  return COMPANY_OVERVIEW_SECTIONS.map((section) => {
    if (section.id === "numbers" || section.id === "bridge") {
      return { ...section, href: `/companies/${companyId}?tab=statements` }
    }
    if (section.id === "trends") {
      return { ...section, href: `/companies/${companyId}?tab=statements` }
    }
    return section
  })
}

export { COMPANY_OVERVIEW_SECTIONS }
