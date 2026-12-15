import type { Book, BudgetCategory, BudgetLine } from "./types"
import { SEED_AS_OF } from "./types"
import { shiftPeriod } from "./metrics"

/**
 * The additive half of the demo book.
 *
 * Every figure here is either read straight out of a statement the book already
 * carries (budgets come from the same `budget*` columns the Statements desk
 * prints) or is a qualitative record: a meeting, a document reference, a routine,
 * a candidate. Nothing recomputes revenue, cash or any other closed-month figure,
 * so the seeded numbers cannot drift from the ones the desks already show.
 */

/** Budget categories, in the order the Statements desk prints them. */
export const BUDGET_CATEGORIES: BudgetCategory[] = [
  "revenue",
  "cogs",
  "payroll",
  "marketing",
  "ga",
  "otherOpex",
  "interest",
  "tax",
]

const BUDGET_FIELD: Record<BudgetCategory, keyof Book["statements"][number]> = {
  revenue: "budgetRevenue",
  cogs: "budgetCogs",
  payroll: "budgetPayroll",
  marketing: "budgetMarketing",
  ga: "budgetGa",
  otherOpex: "budgetOtherOpex",
  interest: "budgetInterest",
  tax: "budgetTax",
}

/**
 * Budgets are read out of the seeded statements rather than invented, so
 * "budget vs actual" reconciles to the Statements desk to the dollar.
 */
export function deriveBudgetLines(statements: Book["statements"]): BudgetLine[] {
  const rows: BudgetLine[] = []
  for (const statement of statements) {
    for (const category of BUDGET_CATEGORIES) {
      const amount = statement[BUDGET_FIELD[category]]
      if (typeof amount !== "number" || amount === 0) continue
      rows.push({
        id: `bg_${statement.companyId}_${statement.period}_${category}`,
        companyId: statement.companyId,
        period: statement.period,
        category,
        amount,
        note: "From the closed-month budget columns.",
      })
    }
  }
  return rows
}

export function seedExtras(book: Pick<Book, "statements" | "people" | "companies">): Pick<
  Book,
  | "meetings"
  | "documents"
  | "kpiDefs"
  | "budgets"
  | "scenarios"
  | "dealTouches"
  | "candidates"
  | "routines"
  | "auditLog"
  | "notificationReads"
  | "savedViews"
> {
  const person = (name: string) => book.people.find((row) => row.name === name)?.id ?? null
  const prior = shiftPeriod(SEED_AS_OF, -1)

  const meetings: Book["meetings"] = [
    {
      id: "mtg_northglass_board",
      companyId: "c_northglass",
      kind: "board",
      title: "September board review",
      at: `${SEED_AS_OF}-24`,
      attendees: ["Elena Voss", "Amira Shah", "Alan Angeloni"],
      notes:
        "Margin compressed as the support mix moved. The board asked for a cohort view before the next pack, and for the Mesa phase 2 pricing to come back with the legal redlines resolved.",
      decisions: [
        {
          id: "mdec_mesa_list",
          title: "Hold Mesa phase 2 at list",
          detail: "No discount. If the buyer will not move, the deal waits for the January cohort.",
          ownerId: person("Marcus Hale"),
          due: "2026-10-16",
          status: "decided",
        },
        {
          id: "mdec_cohort_view",
          title: "Publish a cohort view before the next pack",
          detail: "Revenue retention by signup cohort, not by month.",
          ownerId: person("Jonah Peck"),
          due: "2026-10-20",
          status: "decided",
        },
      ],
    },
    {
      id: "mtg_vesper_cash",
      companyId: "c_vesper",
      kind: "operating",
      title: "Cash weekly",
      at: `${prior}-28`,
      attendees: ["Ruth Okonkwo", "Amira Shah"],
      notes:
        "Runway sits inside six months at the trailing burn. The wholesale price letter is the lever the room agreed on; the Tuesday early close is the second.",
      decisions: [
        {
          id: "mdec_price_letter",
          title: "Send the wholesale price letter",
          detail: "Hotel June asked for a call before it lands.",
          ownerId: person("Ruth Okonkwo"),
          due: "2026-10-09",
          status: "decided",
        },
        {
          id: "mdec_close_tuesday",
          title: "Close Tuesday at 15:00",
          detail: "Labor is the whole margin problem on that day.",
          ownerId: person("Leo Park"),
          due: "2026-10-07",
          status: "proposed",
        },
      ],
    },
    {
      id: "mtg_helio_arcadia",
      companyId: "c_helio",
      kind: "customer",
      title: "Arcadia Parts renewal kickoff",
      at: `${SEED_AS_OF}-18`,
      attendees: ["Priya Raman", "Chris Daley"],
      notes: "Fuel surcharge is the open item. Arcadia wants a cap; we want a floor and a volume commitment.",
      decisions: [
        {
          id: "mdec_arcadia_floor",
          title: "Counter with a floor and a volume step",
          detail: "Two lanes at the current rate, a third at the step price.",
          ownerId: person("Priya Raman"),
          due: "2026-10-22",
          status: "decided",
        },
      ],
    },
    {
      id: "mtg_holdco_capital",
      companyId: "c_northglass",
      kind: "capital",
      title: "Capital call review",
      at: `${SEED_AS_OF}-29`,
      attendees: ["Alan Angeloni", "Amira Shah", "Imani Brooks"],
      notes:
        "The room walked every open ask against its owner-earnings math. The Mesa squad was the only ask that both cleared the hurdle and could not wait a quarter.",
      decisions: [
        {
          id: "mdec_mesa_squad",
          title: "Fund the Mesa squad",
          detail: "Clears the hurdle on the closed month. Everything else waits for the January call.",
          ownerId: person("Alan Angeloni"),
          due: "2026-10-31",
          status: "decided",
        },
      ],
    },
  ]

  const documents: Book["documents"] = [
    {
      id: "doc_mesa_master",
      companyId: "c_northglass",
      name: "Mesa Transit master agreement",
      kind: "contract",
      location: "Data room / contracts / mesa-master.pdf",
      added: `${SEED_AS_OF}-12`,
      addedBy: "Elena Voss",
      note: "Executed copy. The expansion schedule is an exhibit, not an amendment.",
    },
    {
      id: "doc_pack_sep",
      companyId: "c_northglass",
      name: "September board pack",
      kind: "board",
      location: "Data room / board / 2026-09-pack.pdf",
      added: `${SEED_AS_OF}-25`,
      addedBy: "Amira Shah",
      note: "Printed from the board pack desk.",
    },
    {
      id: "doc_dock_lease",
      companyId: "c_helio",
      name: "Dock 14 lease",
      kind: "legal",
      location: "Data room / leases / dock-14.pdf",
      added: "2026-07-14",
      addedBy: "Chris Daley",
      note: "Option notice window opens in November.",
    },
    {
      id: "doc_roaster_log",
      companyId: "c_vesper",
      name: "Roaster maintenance log",
      kind: "policy",
      location: "Data room / operations / roaster-log.xlsx",
      added: `${prior}-30`,
      addedBy: "Leo Park",
      note: "Quarterly service, signed off each visit.",
    },
    {
      id: "doc_basin_schedule",
      companyId: "c_lumen",
      name: "Basin Schools service schedule",
      kind: "contract",
      location: "Data room / contracts / basin-schedule.pdf",
      added: "2026-06-02",
      addedBy: "Samir Iqbal",
      note: "Utilisation is thin on the current route plan.",
    },
    {
      id: "doc_contributor",
      companyId: "c_atlas",
      name: "Freelance contributor agreement",
      kind: "policy",
      location: "Data room / policies / contributor-template.docx",
      added: "2026-04-11",
      addedBy: "Helen Brooks",
      note: "Template, not a signed copy.",
    },
    {
      id: "doc_studio_insurance",
      companyId: "c_kite",
      name: "Studio insurance certificate",
      kind: "legal",
      location: "Data room / insurance / 2026-certificate.pdf",
      added: `${SEED_AS_OF}-08`,
      addedBy: "Owen Blake",
      note: "Renews with the studio policy in the spring.",
    },
  ]

  const kpiDefs: Book["kpiDefs"] = [
    {
      id: "kpid_gross_margin",
      companyId: "c_northglass",
      name: "Gross margin",
      definition: "Revenue less cost of revenue, divided by revenue, for the closed month.",
      source: "Statements, closed month",
      alertAt: 0.03,
      ownerId: person("Amira Shah"),
    },
    {
      id: "kpid_net_retention",
      companyId: "c_northglass",
      name: "Net revenue retention",
      definition: "Trailing revenue from customers already on the book a year ago, over that same revenue a year prior.",
      source: "Customers, invoices",
      alertAt: 0.05,
      ownerId: person("Marcus Hale"),
    },
    {
      id: "kpid_cost_per_drop",
      companyId: "c_helio",
      name: "Cost per drop",
      definition: "Cost of revenue divided by completed drops in the month.",
      source: "Cost template",
      alertAt: null,
      ownerId: person("Priya Raman"),
    },
    {
      id: "kpid_runway",
      companyId: "c_vesper",
      name: "Runway",
      definition: "Closing cash divided by the trailing three-month burn.",
      source: "Treasury, closed month",
      alertAt: 0.25,
      ownerId: person("Ruth Okonkwo"),
    },
    {
      id: "kpid_utilisation",
      companyId: "c_lumen",
      name: "Technician utilisation",
      definition: "Billable hours over available hours across the field team.",
      source: "Work, allocations",
      alertAt: 0.1,
      ownerId: person("Dana Cho"),
    },
    {
      id: "kpid_sessions_per_brief",
      companyId: "c_atlas",
      name: "Sessions per brief",
      definition: "Site sessions in the month divided by briefs published that month.",
      source: "Audience, posts",
      alertAt: null,
      ownerId: person("Helen Brooks"),
    },
    {
      id: "kpid_studio_hours",
      companyId: "c_kite",
      name: "Studio hours booked",
      definition: "Hours on a signed scope over hours available in the month.",
      source: "Work",
      alertAt: 0.15,
      ownerId: person("Owen Blake"),
    },
  ]

  const scenarios: Book["scenarios"] = [
    {
      id: "scn_revenue_gives_back",
      name: "Revenue gives back a tenth",
      note: "A scenario, not a forecast: every company loses 10% of the closed month and costs hold.",
      revenueDelta: -0.1,
      costDelta: 0,
      horizon: 6,
    },
    {
      id: "scn_payroll_squad",
      name: "Payroll adds one squad",
      note: "A scenario, not a forecast: cost rises 4% a month with no revenue response for six months.",
      revenueDelta: 0,
      costDelta: 0.04,
      horizon: 6,
    },
    {
      id: "scn_price_up",
      name: "Price up, volume flat",
      note: "A scenario, not a forecast: revenue +6% and cost flat, which is the whole argument for the price letter.",
      revenueDelta: 0.06,
      costDelta: 0,
      horizon: 12,
    },
  ]

  const dealTouches: Book["dealTouches"] = [
    { id: "dt_mesa_site", dealId: "dl_1", at: `${SEED_AS_OF}-21`, kind: "call", note: "Mesa wants the expansion priced per site, not per seat." },
    { id: "dt_mesa_prop", dealId: "dl_1", at: `${SEED_AS_OF}-14`, kind: "proposal", note: "Sent the per-site schedule. Legal redlines came back the same day." },
    { id: "dt_orchard_demo", dealId: "dl_2", at: `${SEED_AS_OF}-17`, kind: "demo", note: "Orchard ran the pilot in two stores. Both reordered." },
    { id: "dt_arcadia_email", dealId: "dl_4", at: `${SEED_AS_OF}-09`, kind: "email", note: "Arcadia asked for a fuel surcharge cap." },
    { id: "dt_hoteljune_note", dealId: "dl_6", at: `${prior}-26`, kind: "note", note: "Hotel June wants the 2027 rate held flat." },
    { id: "dt_keel_demo", dealId: "dl_9", at: `${SEED_AS_OF}-11`, kind: "demo", note: "Keel Capital wants the seat expansion before the fund close." },
    { id: "dt_marble_call", dealId: "dl_10", at: `${SEED_AS_OF}-04`, kind: "call", note: "Marble Audio asked for a rebrand scope with photography." },
  ]

  const candidates: Book["candidates"] = [
    { id: "cand_priya_n", roleId: "or_1", name: "Priya N.", stage: "interview", source: "Referral", updated: `${SEED_AS_OF}-13`, note: "Strong on mid-market renewals." },
    { id: "cand_devon_r", roleId: "or_1", name: "Devon R.", stage: "screen", source: "Inbound", updated: `${SEED_AS_OF}-18`, note: "Wants a remote-first setup." },
    { id: "cand_marisol_t", roleId: "or_2", name: "Marisol T.", stage: "offer", source: "Local", updated: `${SEED_AS_OF}-20`, note: "Offer is out. Start date would be the first Monday of the month." },
    { id: "cand_kai_b", roleId: "or_2", name: "Kai B.", stage: "passed", source: "Local", updated: `${SEED_AS_OF}-27`, note: "Passed. Wanted a fixed schedule the shop cannot give." },
  ]

  const routines: Book["routines"] = [
    {
      id: "rtn_bank_tie",
      companyId: "c_northglass",
      title: "Bank balances tie to the cash line",
      cadence: "monthly",
      ownerId: person("Amira Shah"),
      nextDue: "2026-10-05",
      lastDone: "2026-09-04",
      steps: ["Pull the two bank statements", "Tie to closing cash", "Note any gap on the close memo"],
      checkId: "ck_1",
    },
    {
      id: "rtn_intercompany",
      companyId: "c_northglass",
      title: "Intercompany loans scheduled",
      cadence: "monthly",
      ownerId: person("Jonah Peck"),
      nextDue: "2026-10-05",
      lastDone: "2026-09-04",
      steps: ["Recompute interest at the stated rate", "Post the accrual", "Agree the balance with the borrower"],
      checkId: "ck_2",
    },
    {
      id: "rtn_covenants",
      companyId: "c_northglass",
      title: "Covenants calculated",
      cadence: "monthly",
      ownerId: person("Amira Shah"),
      nextDue: "2026-10-06",
      lastDone: null,
      steps: ["Read the covenant definition", "Calculate from the close", "File the certificate"],
      checkId: "ck_3",
    },
    {
      id: "rtn_owner_earnings",
      companyId: "c_northglass",
      title: "Owner earnings reviewed",
      cadence: "monthly",
      ownerId: person("Elena Voss"),
      nextDue: "2026-10-07",
      lastDone: null,
      steps: ["Add back depreciation", "Subtract maintenance capex", "Compare to the hurdle"],
      checkId: "ck_4",
    },
    {
      id: "rtn_vesper_cash",
      companyId: "c_vesper",
      title: "Cash weekly",
      cadence: "weekly",
      ownerId: person("Ruth Okonkwo"),
      nextDue: "2026-10-05",
      lastDone: "2026-09-28",
      steps: ["Read the trailing burn", "Update the runway note", "Send the note to the holdco"],
      checkId: null,
    },
    {
      id: "rtn_helio_collections",
      companyId: "c_helio",
      title: "Collections sweep",
      cadence: "weekly",
      ownerId: person("Priya Raman"),
      nextDue: "2026-10-02",
      lastDone: "2026-09-25",
      steps: ["Open the aging", "Call everything past 30 days", "Log the promises"],
      checkId: null,
    },
    {
      id: "rtn_atlas_brief",
      companyId: "c_atlas",
      title: "Weekly brief out the door",
      cadence: "weekly",
      ownerId: person("Helen Brooks"),
      nextDue: "2026-10-02",
      lastDone: "2026-09-25",
      steps: ["Pick the argument", "Draft", "Publish and log the sessions"],
      checkId: null,
    },
    {
      id: "rtn_kite_books",
      companyId: "c_kite",
      title: "Studio books reviewed",
      cadence: "quarterly",
      ownerId: person("Owen Blake"),
      nextDue: "2026-10-15",
      lastDone: "2026-07-15",
      steps: ["Reconcile billable hours", "Check the pipeline", "Set the next quarter's utilisation target"],
      checkId: null,
    },
  ]

  const auditLog: Book["auditLog"] = [
    {
      id: "aud_seed_statement",
      at: `${SEED_AS_OF}-25T09:12:00.000Z`,
      actor: "Amira Shah",
      kind: "update",
      action: "upsertStatement",
      summary: "Updated the 2026-09 statement.",
      rowId: null,
    },
    {
      id: "aud_seed_invoice",
      at: `${SEED_AS_OF}-26T16:40:00.000Z`,
      actor: "Jonah Peck",
      kind: "create",
      action: "addInvoice",
      summary: "Added an invoice.",
      rowId: null,
    },
    {
      id: "aud_seed_work",
      at: `${SEED_AS_OF}-27T11:05:00.000Z`,
      actor: "Ruth Okonkwo",
      kind: "update",
      action: "moveWork",
      summary: "Updated the wholesale price letter.",
      rowId: "wk_9",
    },
    {
      id: "aud_seed_capital",
      at: `${SEED_AS_OF}-28T08:30:00.000Z`,
      actor: "Alan Angeloni",
      kind: "update",
      action: "updateCapital",
      summary: "Updated the capital call.",
      rowId: null,
    },
    {
      id: "aud_seed_memo",
      at: `${SEED_AS_OF}-29T14:22:00.000Z`,
      actor: "Elena Voss",
      kind: "update",
      action: "saveMemo",
      summary: "Updated the close memo.",
      rowId: "memo_2026-09",
    },
  ]

  return {
    meetings,
    documents,
    kpiDefs,
    budgets: deriveBudgetLines(book.statements),
    scenarios,
    dealTouches,
    candidates,
    routines,
    auditLog,
    notificationReads: [],
    savedViews: [
      {
        id: "sv_blocked",
        href: "/work",
        name: "Blocked only",
        query: "status=blocked",
        at: `${SEED_AS_OF}-20T10:00:00.000Z`,
      },
    ],
  }
}
