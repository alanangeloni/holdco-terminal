export interface NavItem {
  href: string
  code: string
  label: string
}

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Picture",
    items: [
      { href: "/", code: "CMD", label: "Command" },
      { href: "/owner", code: "OWN", label: "Owner's math" },
      { href: "/demand", code: "DMD", label: "Customer's math" },
      { href: "/week", code: "WK", label: "My week" },
      { href: "/capital", code: "CAP", label: "Capital" },
      { href: "/ideas", code: "ORI", label: "Origination" },
      { href: "/holdings", code: "HLD", label: "Holdings" },
      { href: "/alerts", code: "ALR", label: "Alerts" },
    ],
  },
  {
    group: "Books",
    items: [
      { href: "/financials", code: "P&L", label: "Statements" },
      { href: "/books", code: "BKS", label: "Books" },
      { href: "/customers", code: "CUS", label: "Customers" },
      { href: "/vendors", code: "VEN", label: "Vendors" },
      { href: "/treasury", code: "CSH", label: "Treasury" },
    ],
  },
  {
    group: "Market",
    items: [{ href: "/audience", code: "WEB", label: "Audience" }],
  },
  {
    group: "Firm",
    items: [
      { href: "/people", code: "PPL", label: "People" },
      { href: "/assets", code: "AST", label: "Assets" },
      { href: "/work", code: "WRK", label: "Work" },
      { href: "/wiki", code: "DOC", label: "Wiki" },
    ],
  },
  {
    group: "Command center",
    items: [
      { href: "/operations/who", code: "WHO", label: "Who is on what" },
      { href: "/operations/tasks", code: "TSK", label: "Tasks" },
      { href: "/operations/collab", code: "CHN", label: "Channels" },
      { href: "/operations/team", code: "TEA", label: "Roster" },
      { href: "/operations/activity", code: "ACT", label: "Activity" },
    ],
  },
  {
    group: "Record",
    items: [
      { href: "/corporate", code: "COR", label: "Corporate" },
      { href: "/scorecard", code: "SCR", label: "Scorecard" },
      { href: "/reports", code: "RPT", label: "Board pack" },
    ],
  },
  {
    group: "Look",
    items: [{ href: "/styles", code: "STL", label: "Styles" }],
  },
]

export function navActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/"
  if (href === "/holdings") return pathname.startsWith("/holdings") || pathname.startsWith("/companies")
  if (href === "/operations/team") return pathname === "/operations/team" || pathname.startsWith("/operations/team/")
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** Desks a holdco-wide session sees. Company members lose the rolled-up views. */
const HOLDCO_ONLY = new Set([
  "/owner",
  "/demand",
  "/week",
  "/capital",
  "/ideas",
  "/holdings",
  "/treasury",
  "/reports",
])

export function navFor(holdcoWide: boolean) {
  if (holdcoWide) return NAV
  return NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => !HOLDCO_ONLY.has(item.href)),
  })).filter((group) => group.items.length > 0)
}
