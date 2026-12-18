/**
 * Where a link should point for a session that cannot open the holdco rollups.
 *
 * The alert desk already had this rule inline. The brief needed the same one, and
 * two copies of a wall rule is one too many: this is the single implementation,
 * and `alertHref` delegates to it so the two can never disagree.
 *
 * A `holdcoWide` session, or a link with no company attached, is left alone. A
 * company member is sent to the tab on their own company that carries the same
 * figure, rather than at a desk the page gate would refuse.
 */
const RETARGET: Record<string, (companyId: string) => string> = {
  "/owner": (id) => `/companies/${id}?tab=treasury`,
  "/treasury": (id) => `/companies/${id}?tab=treasury`,
  "/reports": (id) => `/companies/${id}?tab=statements`,
  "/capital": (id) => `/companies/${id}`,
  "/deals": (id) => `/companies/${id}`,
  "/holdings": (id) => `/companies/${id}`,
  "/scorecard": (id) => `/companies/${id}?tab=scorecard`,
}

export function retargetHref(href: string, companyId: string | null, holdcoWide: boolean) {
  if (holdcoWide) return href
  const path = href.split("?")[0]
  const rule = companyId ? RETARGET[path] : null
  if (rule) return rule(companyId as string)
  // A holdco-only desk with no company of its own: send the member to the desk
  // that carries the same fact and that they can actually open.
  return SAFE.get(path) ?? href
}

/**
 * Where a holdco-only desk goes when the row has no company to attach it to.
 * A close check, for instance, belongs to the whole close, but a member still has
 * to be able to open something rather than hit a wall.
 */
const SAFE = new Map<string, string>([
  ["/owner", "/financials"],
  ["/treasury", "/financials"],
  ["/reports", "/financials"],
  ["/capital", "/"],
  ["/deals", "/"],
  ["/holdings", "/"],
  ["/books", "/"],
])

/** Desks only a holdco owner or admin may open. */
export const HOLDCO_ONLY_PATHS = new Set(["/owner", "/treasury", "/reports", "/capital", "/deals", "/holdings", "/books"])
