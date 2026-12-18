import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import {
  crmAccounts,
  crmActivity,
  crmBoard,
  crmContacts,
  crmDeals,
  crmQuotas,
  crmRuns,
  crmRules,
} from "@/lib/db/crm-schema"
import { migrateCrm } from "./migrate"
import type { ActionKind, ActivityKind, DealStage, HealthLevel, LifecycleStage, Priority, TriggerKind, WorkStatus } from "./model"

/**
 * Demo data for the CRM, the operations board and the automation desk.
 *
 * Every account, contact and deal here is fictional and belongs to a company the
 * book already knows, so the wall has something real to wall off. Dates are
 * relative to seed time — a deal that was last touched nineteen days ago is stale
 * on the morning the demo is opened, and stays stale for a week, which is what a
 * reviewer needs to see the flag.
 *
 * The seed is guarded by a row in `crm_runs` rather than a marker table, so a
 * reviewer can clear the CRM without also clearing a marker.
 */

const SEED_KEY = "crm_seed_v1"

const day = 86_400_000
const hour = 3_600_000

function ago(hours: number) {
  return new Date(Date.now() - hours * hour)
}

function ahead(days: number) {
  return new Date(Date.now() + days * day).toISOString().slice(0, 10)
}

function agoDate(days: number) {
  return new Date(Date.now() - days * day).toISOString().slice(0, 10)
}

interface SeedAccount {
  id: string
  companyId: string
  name: string
  segment: string
  lifecycle: LifecycleStage
  health: HealthLevel
  healthScore: number
  acv: number
  arr: number
  renewalInDays: number | null
  owner: string
  industry: string
  notes?: string
  createdDaysAgo: number
}

const accounts: SeedAccount[] = [
  // Northglass Systems — vertical software, the flagship.
  {
    id: "ca_ngl_mesa",
    companyId: "c_northglass",
    name: "Mesa Transit",
    segment: "Enterprise",
    lifecycle: "expansion",
    health: "healthy",
    healthScore: 88,
    acv: 216_000,
    arr: 216_000,
    renewalInDays: 74,
    owner: "hm_marcus",
    industry: "Public transit",
    notes: "Phase 2 is the largest open line on the Northglass book. No discount below list.",
    createdDaysAgo: 420,
  },
  {
    id: "ca_ngl_orchard",
    companyId: "c_northglass",
    name: "Orchard Grocers",
    segment: "SMB",
    lifecycle: "active",
    health: "watch",
    healthScore: 61,
    acv: 96_000,
    arr: 96_000,
    renewalInDays: 38,
    owner: "hm_marcus",
    industry: "Grocery",
    notes: "Rollout stalled at four of nine sites. The renewal is the nearer question.",
    createdDaysAgo: 310,
  },
  {
    id: "ca_ngl_harborline",
    companyId: "c_northglass",
    name: "Harborline Logistics",
    segment: "Mid-market",
    lifecycle: "active",
    health: "healthy",
    healthScore: 82,
    acv: 132_000,
    arr: 132_000,
    renewalInDays: 156,
    owner: "ag_roster",
    industry: "Logistics",
    createdDaysAgo: 640,
  },
  {
    id: "ca_ngl_sable",
    companyId: "c_northglass",
    name: "Sable Clinics",
    segment: "Mid-market",
    lifecycle: "prospect",
    health: "healthy",
    healthScore: 74,
    acv: 0,
    arr: 0,
    renewalInDays: null,
    owner: "hm_marcus",
    industry: "Healthcare",
    createdDaysAgo: 40,
  },
  // Helio Freight — the stressed freight book.
  {
    id: "ca_hlf_arcadia",
    companyId: "c_helio",
    name: "Arcadia Parts",
    segment: "Enterprise",
    lifecycle: "at_risk",
    health: "at_risk",
    healthScore: 38,
    acv: 288_000,
    arr: 288_000,
    renewalInDays: 21,
    owner: "hm_priya",
    industry: "Auto parts",
    notes: "Renewal in three weeks and two invoices past 61 days. The collar has to close first.",
    createdDaysAgo: 730,
  },
  {
    id: "ca_hlf_cinder",
    companyId: "c_helio",
    name: "Cinder Apparel",
    segment: "Mid-market",
    lifecycle: "active",
    health: "healthy",
    healthScore: 79,
    acv: 144_000,
    arr: 144_000,
    renewalInDays: 112,
    owner: "hm_priya",
    industry: "Apparel",
    createdDaysAgo: 520,
  },
  {
    id: "ca_hlf_northline",
    companyId: "c_helio",
    name: "Northline Retail",
    segment: "Enterprise",
    lifecycle: "expansion",
    health: "watch",
    healthScore: 64,
    acv: 204_000,
    arr: 204_000,
    renewalInDays: 66,
    owner: "ag_collect",
    industry: "Retail",
    createdDaysAgo: 610,
  },
  // Vesper & Rye — the wholesale book.
  {
    id: "ca_vrc_hoteljune",
    companyId: "c_vesper",
    name: "Hotel June",
    segment: "Wholesale",
    lifecycle: "prospect",
    health: "healthy",
    healthScore: 81,
    acv: 0,
    arr: 0,
    renewalInDays: null,
    owner: "hm_ruth",
    industry: "Hospitality",
    notes: "2027 contract is the whole quarter for the wholesale line.",
    createdDaysAgo: 55,
  },
  {
    id: "ca_vrc_marlow",
    companyId: "c_vesper",
    name: "Marlow Grocery",
    segment: "Wholesale",
    lifecycle: "active",
    health: "healthy",
    healthScore: 86,
    acv: 72_000,
    arr: 72_000,
    renewalInDays: 204,
    owner: "hm_ruth",
    industry: "Grocery",
    createdDaysAgo: 480,
  },
  {
    id: "ca_vrc_lowland",
    companyId: "c_vesper",
    name: "Lowland Bakery",
    segment: "Wholesale",
    lifecycle: "expansion",
    health: "healthy",
    healthScore: 84,
    acv: 36_000,
    arr: 36_000,
    renewalInDays: 143,
    owner: "hm_ruth",
    industry: "Bakery",
    createdDaysAgo: 260,
  },
  // Lumen Field — contract fit-out.
  {
    id: "ca_lfc_basin",
    companyId: "c_lumen",
    name: "Basin Schools",
    segment: "Contract",
    lifecycle: "prospect",
    health: "healthy",
    healthScore: 77,
    acv: 0,
    arr: 0,
    renewalInDays: null,
    owner: "hm_samir",
    industry: "Education",
    createdDaysAgo: 48,
  },
  {
    id: "ca_lfc_fremont",
    companyId: "c_lumen",
    name: "Fremont Labs",
    segment: "Project",
    lifecycle: "active",
    health: "watch",
    healthScore: 58,
    acv: 168_000,
    arr: 0,
    renewalInDays: 51,
    owner: "hm_samir",
    industry: "Life sciences",
    notes: "Fit-out is priced but not signed. The scope sheet went back twice.",
    createdDaysAgo: 190,
  },
  {
    id: "ca_lfc_brickwork",
    companyId: "c_lumen",
    name: "Brickwork Offices",
    segment: "Contract",
    lifecycle: "active",
    health: "healthy",
    healthScore: 90,
    acv: 120_000,
    arr: 120_000,
    renewalInDays: 188,
    owner: "hm_samir",
    industry: "Commercial real estate",
    createdDaysAgo: 700,
  },
  // Atlas Field Notes — subscriptions.
  {
    id: "ca_afn_keel",
    companyId: "c_atlas",
    name: "Keel Capital",
    segment: "Seat licence",
    lifecycle: "expansion",
    health: "healthy",
    healthScore: 91,
    acv: 36_000,
    arr: 36_000,
    renewalInDays: 129,
    owner: "hm_helen",
    industry: "Asset management",
    createdDaysAgo: 380,
  },
  {
    id: "ca_afn_union",
    companyId: "c_atlas",
    name: "Union Hardware",
    segment: "Seat licence",
    lifecycle: "at_risk",
    health: "at_risk",
    healthScore: 41,
    acv: 18_000,
    arr: 18_000,
    renewalInDays: 27,
    owner: "ag_traffic",
    industry: "Hardware",
    notes: "Seats opened down two months running. The renewal reads late.",
    createdDaysAgo: 420,
  },
  {
    id: "ca_afn_bright",
    companyId: "c_atlas",
    name: "Bright Parcel",
    segment: "Seat licence",
    lifecycle: "churned",
    health: "at_risk",
    healthScore: 12,
    acv: 0,
    arr: 0,
    renewalInDays: null,
    owner: "hm_helen",
    industry: "Courier",
    notes: "Churned in the spring. Kept on the book so the loss stays visible.",
    createdDaysAgo: 900,
  },
  // Kite & Co. — studio work.
  {
    id: "ca_kit_marble",
    companyId: "c_kite",
    name: "Marble Audio",
    segment: "Project",
    lifecycle: "prospect",
    health: "healthy",
    healthScore: 72,
    acv: 0,
    arr: 0,
    renewalInDays: null,
    owner: "hm_owen",
    industry: "Consumer audio",
    createdDaysAgo: 62,
  },
  {
    id: "ca_kit_softlantern",
    companyId: "c_kite",
    name: "Softlantern",
    segment: "Project",
    lifecycle: "churned",
    health: "watch",
    healthScore: 34,
    acv: 0,
    arr: 0,
    renewalInDays: null,
    owner: "hm_owen",
    industry: "Publishing",
    notes: "Lost on scope, not on price. Worth a re-read next quarter.",
    createdDaysAgo: 300,
  },
]

interface SeedContact {
  id: string
  accountId: string
  name: string
  title: string
  email: string
  phone: string
  role: string
}

const contacts: SeedContact[] = [
  { id: "cc_mesa_1", accountId: "ca_ngl_mesa", name: "Dana Whitfield", title: "Director of operations", email: "dana@mesatransit.example", phone: "312-555-0141", role: "Champion" },
  { id: "cc_mesa_2", accountId: "ca_ngl_mesa", name: "Rafael Ortiz", title: "Chief financial officer", email: "rafael@mesatransit.example", phone: "312-555-0142", role: "Economic buyer" },
  { id: "cc_orchard_1", accountId: "ca_ngl_orchard", name: "Nina Petrov", title: "VP retail systems", email: "nina@orchardgrocers.example", phone: "503-555-0188", role: "Champion" },
  { id: "cc_harbor_1", accountId: "ca_ngl_harborline", name: "Tomas Beck", title: "Head of dispatch", email: "tomas@harborline.example", phone: "206-555-0119", role: "User" },
  { id: "cc_sable_1", accountId: "ca_ngl_sable", name: "Amina Yusuf", title: "Clinic operations lead", email: "amina@sableclinics.example", phone: "512-555-0170", role: "Evaluator" },
  { id: "cc_arcadia_1", accountId: "ca_hlf_arcadia", name: "Grant Millar", title: "VP supply chain", email: "grant@arcadiaparts.example", phone: "414-555-0122", role: "Economic buyer" },
  { id: "cc_arcadia_2", accountId: "ca_hlf_arcadia", name: "Sofia Lang", title: "Controller", email: "sofia@arcadiaparts.example", phone: "414-555-0123", role: "Finance" },
  { id: "cc_cinder_1", accountId: "ca_hlf_cinder", name: "Wes Tanaka", title: "Logistics manager", email: "wes@cinderapparel.example", phone: "773-555-0164", role: "Champion" },
  { id: "cc_northline_1", accountId: "ca_hlf_northline", name: "Priya Desai", title: "Director of distribution", email: "priya@northlineretail.example", phone: "847-555-0131", role: "Champion" },
  { id: "cc_hoteljune_1", accountId: "ca_vrc_hoteljune", name: "Marguerite Aubert", title: "General manager", email: "marguerite@hoteljune.example", phone: "503-555-0155", role: "Economic buyer" },
  { id: "cc_marlow_1", accountId: "ca_vrc_marlow", name: "Cal Hendricks", title: "Category buyer", email: "cal@marlowgrocery.example", phone: "503-555-0166", role: "Champion" },
  { id: "cc_lowland_1", accountId: "ca_vrc_lowland", name: "June Okafor", title: "Owner", email: "june@lowlandbakery.example", phone: "971-555-0107", role: "Economic buyer" },
  { id: "cc_basin_1", accountId: "ca_lfc_basin", name: "Ellis Ward", title: "Facilities director", email: "ellis@basinschools.example", phone: "512-555-0193", role: "Evaluator" },
  { id: "cc_fremont_1", accountId: "ca_lfc_fremont", name: "Hana Kimura", title: "Lab operations", email: "hana@fremontlabs.example", phone: "512-555-0177", role: "Champion" },
  { id: "cc_brickwork_1", accountId: "ca_lfc_brickwork", name: "Owen Marsh", title: "Portfolio manager", email: "owen@brickworkoffices.example", phone: "512-555-0148", role: "Economic buyer" },
  { id: "cc_keel_1", accountId: "ca_afn_keel", name: "Beatrice Nwosu", title: "Head of research", email: "beatrice@keelcapital.example", phone: "212-555-0112", role: "Champion" },
  { id: "cc_union_1", accountId: "ca_afn_union", name: "Dale Ferris", title: "Purchasing lead", email: "dale@unionhardware.example", phone: "718-555-0136", role: "Champion" },
  { id: "cc_marble_1", accountId: "ca_kit_marble", name: "Ines Duarte", title: "Brand director", email: "ines@marbleaudio.example", phone: "213-555-0128", role: "Economic buyer" },
]

interface SeedDeal {
  id: string
  accountId: string
  name: string
  stage: DealStage
  amount: number
  owner: string
  nextStep: string
  closeInDays: number | null
  createdDaysAgo: number
  touchedHoursAgo: number
  closedDaysAgo?: number
  accountName?: string
  companyId?: string
}

/**
 * Deals are seeded against accounts, but a couple of inbound lines have no account
 * yet — that is the honest shape of a pipeline, and the desk has to render it.
 */
const deals: SeedDeal[] = [
  { id: "cd_mesa_phase2", accountId: "ca_ngl_mesa", name: "Mesa phase 2", stage: "negotiation", amount: 180_000, owner: "hm_marcus", nextStep: "Send the phase 2 paper at list", closeInDays: 21, createdDaysAgo: 62, touchedHoursAgo: 30 },
  { id: "cd_orchard_rollout", accountId: "ca_ngl_orchard", name: "Orchard nine-site rollout", stage: "proposal", amount: 96_000, owner: "hm_marcus", nextStep: "Revise the rollout schedule for four sites", closeInDays: 34, createdDaysAgo: 88, touchedHoursAgo: 24 * 19 },
  { id: "cd_sable_pilot", accountId: "ca_ngl_sable", name: "Sable clinic pilot", stage: "discovery", amount: 54_000, owner: "ag_roster", nextStep: "Book the second discovery call", closeInDays: 58, createdDaysAgo: 26, touchedHoursAgo: 40 },
  { id: "cd_ngl_inbound", accountId: "", accountName: "Redbird Facilities", companyId: "c_northglass", name: "Redbird inbound demo", stage: "lead", amount: 40_000, owner: "hm_marcus", nextStep: "Qualify the site count", closeInDays: 74, createdDaysAgo: 9, touchedHoursAgo: 26 },
  { id: "cd_arcadia_renewal", accountId: "ca_hlf_arcadia", name: "Arcadia renewal", stage: "negotiation", amount: 288_000, owner: "hm_priya", nextStep: "Counter-sign the fuel collar", closeInDays: 19, createdDaysAgo: 120, touchedHoursAgo: 52 },
  { id: "cd_cinder_peak", accountId: "ca_hlf_cinder", name: "Cinder peak season", stage: "won", amount: 120_000, owner: "hm_priya", nextStep: "Hand the lane plan to operations", closeInDays: -12, createdDaysAgo: 96, touchedHoursAgo: 24 * 12, closedDaysAgo: 12 },
  { id: "cd_northline_expansion", accountId: "ca_hlf_northline", name: "Northline two-lane expansion", stage: "qualified", amount: 84_000, owner: "ag_collect", nextStep: "Send the lane economics", closeInDays: 66, createdDaysAgo: 34, touchedHoursAgo: 24 * 9 },
  { id: "cd_hlf_lost", accountId: "", accountName: "Glasshouse Foods", companyId: "c_helio", name: "Glasshouse seasonal bid", stage: "lost", amount: 62_000, owner: "hm_priya", nextStep: "Keep the file for the spring bid", closeInDays: -22, createdDaysAgo: 88, touchedHoursAgo: 24 * 22, closedDaysAgo: 22 },
  { id: "cd_hotel_june", accountId: "ca_vrc_hoteljune", name: "Hotel June 2027", stage: "proposal", amount: 48_000, owner: "hm_ruth", nextStep: "Walk the roast profile with the kitchen", closeInDays: 44, createdDaysAgo: 40, touchedHoursAgo: 24 * 22 },
  { id: "cd_marlow_volume", accountId: "ca_vrc_marlow", name: "Marlow volume step-up", stage: "negotiation", amount: 24_000, owner: "hm_ruth", nextStep: "Confirm the Tuesday cut", closeInDays: 17, createdDaysAgo: 58, touchedHoursAgo: 60 },
  { id: "cd_lowland_second", accountId: "ca_vrc_lowland", name: "Lowland second line", stage: "won", amount: 18_000, owner: "hm_ruth", nextStep: "Log the standing order", closeInDays: -8, createdDaysAgo: 70, touchedHoursAgo: 24 * 8, closedDaysAgo: 8 },
  { id: "cd_basin_option", accountId: "ca_lfc_basin", name: "Basin Schools option", stage: "qualified", amount: 86_000, owner: "hm_samir", nextStep: "Price the summer window", closeInDays: 51, createdDaysAgo: 30, touchedHoursAgo: 24 * 4 },
  { id: "cd_fremont_fitout", accountId: "ca_lfc_fremont", name: "Fremont Labs fit-out", stage: "proposal", amount: 140_000, owner: "hm_samir", nextStep: "Return the scope sheet with the revised crew", closeInDays: 38, createdDaysAgo: 74, touchedHoursAgo: 24 * 21 },
  { id: "cd_brickwork_refresh", accountId: "ca_lfc_brickwork", name: "Brickwork floor refresh", stage: "discovery", amount: 60_000, owner: "hm_samir", nextStep: "Walk the third floor", closeInDays: 63, createdDaysAgo: 21, touchedHoursAgo: 30 },
  { id: "cd_keel_seats", accountId: "ca_afn_keel", name: "Keel seat expansion", stage: "negotiation", amount: 36_000, owner: "hm_helen", nextStep: "Send the seat schedule", closeInDays: 12, createdDaysAgo: 52, touchedHoursAgo: 18 },
  { id: "cd_union_renewal", accountId: "ca_afn_union", name: "Union Hardware renewal", stage: "proposal", amount: 18_000, owner: "ag_traffic", nextStep: "Explain the seat drop in the renewal note", closeInDays: 27, createdDaysAgo: 66, touchedHoursAgo: 24 * 26 },
  { id: "cd_afn_inbound", accountId: "", accountName: "Civic Ledger", companyId: "c_atlas", name: "Civic Ledger team seats", stage: "lead", amount: 12_000, owner: "ag_traffic", nextStep: "Send the desk sample", closeInDays: 69, createdDaysAgo: 6, touchedHoursAgo: 12 },
  { id: "cd_marble_rebrand", accountId: "ca_kit_marble", name: "Marble Audio rebrand", stage: "proposal", amount: 75_000, owner: "hm_owen", nextStep: "Present the two directions", closeInDays: 41, createdDaysAgo: 58, touchedHoursAgo: 24 * 17 },
  { id: "cd_softlantern_lost", accountId: "ca_kit_softlantern", name: "Softlantern launch", stage: "lost", amount: 50_000, owner: "hm_owen", nextStep: "Re-read the scope in the new year", closeInDays: -60, createdDaysAgo: 150, touchedHoursAgo: 24 * 60, closedDaysAgo: 60 },
  { id: "cd_kit_studio", accountId: "", accountName: "Yardbird Warehouses", companyId: "c_kite", name: "Yardbird studio retainer", stage: "qualified", amount: 48_000, owner: "hm_owen", nextStep: "Scope the retainer hours", closeInDays: 56, createdDaysAgo: 24, touchedHoursAgo: 24 * 6 },
]

interface SeedActivity {
  id: string
  dealId?: string
  accountId?: string
  kind: ActivityKind
  subject: string
  body: string
  actor: string
  hoursAgo: number
}

const activity: SeedActivity[] = [
  { id: "cx_1", dealId: "cd_mesa_phase2", accountId: "ca_ngl_mesa", kind: "call", subject: "Phase 2 pricing call", body: "Rafael will take the paper at list if the implementation date holds.", actor: "hm_marcus", hoursAgo: 30 },
  { id: "cx_2", dealId: "cd_mesa_phase2", accountId: "ca_ngl_mesa", kind: "agent", subject: "Agent drafted the phase 2 paper", body: "Roster Scout assembled the site schedule and the two open commercial points.", actor: "ag_roster", hoursAgo: 34 },
  { id: "cx_3", dealId: "cd_orchard_rollout", accountId: "ca_ngl_orchard", kind: "email", subject: "Rollout schedule revised", body: "Nina asked for four sites first and a review at the end of the quarter.", actor: "hm_marcus", hoursAgo: 24 * 19 },
  { id: "cx_4", dealId: "cd_arcadia_renewal", accountId: "ca_hlf_arcadia", kind: "note", subject: "Collar still unsigned", body: "Counterparty has had the paper eleven days. Priya is chasing the signature.", actor: "hm_priya", hoursAgo: 52 },
  { id: "cx_5", dealId: "cd_arcadia_renewal", accountId: "ca_hlf_arcadia", kind: "agent", subject: "Collections Desk drafted two reminders", body: "Two invoices past 61 days. The reminders are drafted and waiting on release.", actor: "ag_collect", hoursAgo: 40 },
  { id: "cx_6", dealId: "cd_hotel_june", accountId: "ca_vrc_hoteljune", kind: "demo", subject: "Cupping at the Division Street room", body: "Marguerite's kitchen team preferred the second roast profile.", actor: "hm_ruth", hoursAgo: 24 * 22 },
  { id: "cx_7", dealId: "cd_fremont_fitout", accountId: "ca_lfc_fremont", kind: "email", subject: "Scope sheet returned", body: "Hana sent the scope back with the lab bench counts corrected.", actor: "hm_samir", hoursAgo: 24 * 21 },
  { id: "cx_8", dealId: "cd_union_renewal", accountId: "ca_afn_union", kind: "agent", subject: "Traffic Watch flagged the seat drop", body: "Seats opened down for a second month. The renewal note needs a plain explanation.", actor: "ag_traffic", hoursAgo: 24 * 26 },
  { id: "cx_9", dealId: "cd_keel_seats", accountId: "ca_afn_keel", kind: "call", subject: "Seat schedule agreed", body: "Beatrice wants eight seats now and four in January.", actor: "hm_helen", hoursAgo: 18 },
  { id: "cx_10", dealId: "cd_marble_rebrand", accountId: "ca_kit_marble", kind: "note", subject: "Two directions in progress", body: "Ines asked for the quieter direction first. Studio time is booked.", actor: "hm_owen", hoursAgo: 24 * 17 },
  { id: "cx_11", dealId: "cd_cinder_peak", accountId: "ca_hlf_cinder", kind: "note", subject: "Peak season signed", body: "Wes signed the lane plan. Operations has the handoff.", actor: "hm_priya", hoursAgo: 24 * 12 },
  { id: "cx_12", dealId: "cd_lowland_second", accountId: "ca_vrc_lowland", kind: "note", subject: "Second line standing order", body: "June will take the second line weekly from Monday.", actor: "hm_ruth", hoursAgo: 24 * 8 },
]

interface SeedBoardItem {
  id: string
  companyId: string
  title: string
  detail: string
  owner: string
  status: WorkStatus
  priority: Priority
  dueInDays: number | null
  progress: number
  blockedHoursAgo?: number
  escalatedHoursAgo?: number
  createdHoursAgo: number
  completedHoursAgo?: number
}

const board: SeedBoardItem[] = [
  { id: "cb_ngl_mesa", companyId: "c_northglass", title: "Sign Mesa phase 2 at list", detail: "No discount below the published per-site rate.", owner: "hm_marcus", status: "in_progress", priority: "critical", dueInDays: 4, progress: 65, createdHoursAgo: 200 },
  { id: "cb_ngl_binder", companyId: "c_northglass", title: "Close the September binder", detail: "Ledger Clerk drafts; Imani signs and files it.", owner: "ag_ledger", status: "on_track", priority: "high", dueInDays: 2, progress: 80, createdHoursAgo: 96 },
  { id: "cb_ngl_orchard", companyId: "c_northglass", title: "Re-cut the Orchard rollout plan", detail: "Four sites first, then a review at quarter end.", owner: "hm_elena", status: "needs_review", priority: "medium", dueInDays: 8, progress: 45, createdHoursAgo: 300 },
  { id: "cb_ngl_cash", companyId: "c_northglass", title: "Tie September cash to the bank statement", detail: "Working paper filed against the binder.", owner: "ag_ledger", status: "done", priority: "high", dueInDays: -3, progress: 100, createdHoursAgo: 120, completedHoursAgo: 30 },
  { id: "cb_hlf_collar", companyId: "c_helio", title: "Get the fuel collar counter-signed", detail: "Priya will take a one-quarter collar, not a year.", owner: "hm_priya", status: "blocked", priority: "critical", dueInDays: 1, progress: 40, blockedHoursAgo: 56, createdHoursAgo: 220 },
  { id: "cb_hlf_aging", companyId: "c_helio", title: "Work the 61+ receivables on the freight book", detail: "Three invoices, two counterparties.", owner: "ag_collect", status: "blocked", priority: "high", dueInDays: 6, progress: 30, blockedHoursAgo: 40, createdHoursAgo: 260 },
  { id: "cb_hlf_lane", companyId: "c_helio", title: "Close out the September lane review", detail: "Everything but the collar is done.", owner: "hm_priya", status: "done", priority: "medium", dueInDays: -1, progress: 100, createdHoursAgo: 180, completedHoursAgo: 60 },
  { id: "cb_hlf_arcadia_renewal", companyId: "c_helio", title: "Prepare the Arcadia renewal file", detail: "Health reads At Risk; the file needs the collar outcome first.", owner: "ag_collect", status: "at_risk", priority: "high", dueInDays: -2, progress: 55, createdHoursAgo: 400 },
  { id: "cb_vrc_wholesale", companyId: "c_vesper", title: "Send the wholesale price letter", detail: "Went out Tuesday; two accounts already said yes.", owner: "hm_ruth", status: "done", priority: "high", dueInDays: -2, progress: 100, createdHoursAgo: 200, completedHoursAgo: 90 },
  { id: "cb_vrc_tuesday", companyId: "c_vesper", title: "Review the Tuesday 3pm cut after two weeks", detail: "Reversible. Review date is on the decision page.", owner: "hm_ruth", status: "waiting", priority: "medium", dueInDays: 9, progress: 20, createdHoursAgo: 340 },
  { id: "cb_vrc_hotel", companyId: "c_vesper", title: "Close the Hotel June 2027 contract", detail: "Wholesale line for the whole quarter.", owner: "hm_ruth", status: "in_progress", priority: "high", dueInDays: 12, progress: 50, createdHoursAgo: 150 },
  { id: "cb_lfc_technician", companyId: "c_lumen", title: "Close the technician offer", detail: "One seat open since the spring.", owner: "hm_samir", status: "in_progress", priority: "high", dueInDays: 3, progress: 70, createdHoursAgo: 300 },
  { id: "cb_lfc_utilization", companyId: "c_lumen", title: "Pull utilization back to 75%", detail: "Crew mix moved the wrong way in September.", owner: "hm_samir", status: "at_risk", priority: "medium", dueInDays: 14, progress: 35, createdHoursAgo: 420 },
  { id: "cb_lfc_fremont", companyId: "c_lumen", title: "Return the Fremont scope sheet", detail: "Lab bench counts corrected; crew revised.", owner: "hm_samir", status: "needs_review", priority: "high", dueInDays: 2, progress: 60, createdHoursAgo: 240 },
  { id: "cb_afn_freight", companyId: "c_atlas", title: "Publish the freight brief", detail: "Ships this week, paid mix note included.", owner: "hm_helen", status: "in_progress", priority: "high", dueInDays: 5, progress: 75, createdHoursAgo: 180 },
  { id: "cb_afn_paidmix", companyId: "c_atlas", title: "Bring paid mix back under 30%", detail: "Needs a budget decision before the traffic can shift.", owner: "ag_traffic", status: "blocked", priority: "medium", dueInDays: 11, progress: 25, blockedHoursAgo: 26, createdHoursAgo: 260 },
  { id: "cb_afn_seats", companyId: "c_atlas", title: "Open two new subscription seats", detail: "Research the two likeliest desks.", owner: "ag_shelf", status: "on_track", priority: "low", dueInDays: 30, progress: 15, createdHoursAgo: 480 },
  { id: "cb_kit_ratecard", companyId: "c_kite", title: "Rebuild the portfolio client rate card", detail: "Two years old and one tier out of date.", owner: "hm_owen", status: "in_progress", priority: "medium", dueInDays: 18, progress: 40, createdHoursAgo: 360 },
  { id: "cb_kit_bench", companyId: "c_kite", title: "Fill bench utilization above 70%", detail: "Studio bench is one seat light.", owner: "hm_owen", status: "waiting", priority: "medium", dueInDays: 21, progress: 30, createdHoursAgo: 300 },
  { id: "cb_kit_marble", companyId: "c_kite", title: "Present the two Marble directions", detail: "Quieter direction first, per Ines.", owner: "hm_owen", status: "on_track", priority: "high", dueInDays: 6, progress: 55, createdHoursAgo: 120 },
  { id: "cb_holdco_ratecard", companyId: "c_northglass", title: "Settle the holdco rate card with every GM", detail: "One card, one set of tiers, signed by each GM.", owner: "hm_alan", status: "waiting", priority: "high", dueInDays: 12, progress: 25, createdHoursAgo: 400 },
  { id: "cb_holdco_calendar", companyId: "c_northglass", title: "File the Q4 close calendar", detail: "Every GM posts their line before the pack prints.", owner: "hm_imani", status: "on_track", priority: "high", dueInDays: 7, progress: 70, createdHoursAgo: 140 },
]

interface SeedRule {
  id: string
  companyId: string | null
  name: string
  trigger: TriggerKind
  condition: string
  thresholdDays: number
  action: ActionKind
  actionNote: string
  active: boolean
}

const rules: SeedRule[] = [
  {
    id: "cr_won_onboarding",
    companyId: null,
    name: "Won deal opens the onboarding file",
    trigger: "deal_stage",
    condition: "won",
    thresholdDays: 0,
    action: "create_task",
    actionNote: "Create the onboarding work item and log the revenue alert against the company.",
    active: true,
  },
  {
    id: "cr_blocked_escalation",
    companyId: null,
    name: "A block past two days reaches the CEO",
    trigger: "board_blocked",
    condition: "blocked",
    thresholdDays: 2,
    action: "flag_escalation",
    actionNote: "Flag the item for escalation on the accountability strip.",
    active: true,
  },
  {
    id: "cr_proposal_stale",
    companyId: null,
    name: "A proposal sitting too long is stale",
    trigger: "deal_stale",
    condition: "proposal",
    thresholdDays: 7,
    action: "mark_stale",
    actionNote: "Mark the deal stale and notify its owner.",
    active: true,
  },
  {
    id: "cr_health_checkin",
    companyId: null,
    name: "At-risk account triggers an executive check-in",
    trigger: "account_health",
    condition: "at_risk",
    thresholdDays: 0,
    action: "create_task",
    actionNote: "Open an executive check-in task against the account owner.",
    active: true,
  },
  {
    id: "cr_helio_collar",
    companyId: "c_helio",
    name: "Helio keeps the collar on the desk",
    trigger: "deal_stage",
    condition: "negotiation",
    thresholdDays: 0,
    action: "notify_owner",
    actionNote: "Notify Priya that a Helio line has reached negotiation.",
    active: true,
  },
  {
    id: "cr_ngl_won_handoff",
    companyId: "c_northglass",
    name: "Northglass hands a win to delivery",
    trigger: "deal_stage",
    condition: "won",
    thresholdDays: 0,
    action: "create_task",
    actionNote: "Open the Northglass implementation handoff for the account owner.",
    active: true,
  },
  {
    id: "cr_ngl_stale_discovery",
    companyId: "c_northglass",
    name: "Northglass discovery going quiet",
    trigger: "deal_stale",
    condition: "discovery",
    thresholdDays: 10,
    action: "mark_stale",
    actionNote: "Mark the discovery stale and ask the owner for a next step.",
    active: true,
  },
  {
    id: "cr_vrc_health",
    companyId: "c_vesper",
    name: "A Vesper account slipping",
    trigger: "account_health",
    condition: "at_risk",
    thresholdDays: 0,
    action: "notify_owner",
    actionNote: "Notify Ruth that a wholesale account has slipped.",
    active: true,
  },
  {
    id: "cr_lfc_blocked",
    companyId: "c_lumen",
    name: "A Lumen block past a day",
    trigger: "board_blocked",
    condition: "blocked",
    thresholdDays: 1,
    action: "flag_escalation",
    actionNote: "Flag the Lumen item for escalation to the general manager.",
    active: true,
  },
  {
    id: "cr_afn_renewal",
    companyId: "c_atlas",
    name: "An Atlas renewal reading at risk",
    trigger: "account_health",
    condition: "at_risk",
    thresholdDays: 0,
    action: "create_task",
    actionNote: "Open the Atlas renewal save plan against the account owner.",
    active: true,
  },
]

interface SeedRun {
  id: string
  ruleId: string
  ruleName: string
  companyId: string | null
  targetId: string | null
  targetLabel: string
  summary: string
  result: "fired" | "skipped" | "error"
  hoursAgo: number
}

const runs: SeedRun[] = [
  {
    id: "crn_1",
    ruleId: "cr_won_onboarding",
    ruleName: "Won deal opens the onboarding file",
    companyId: "c_helio",
    targetId: "cd_cinder_peak",
    targetLabel: "Cinder Apparel · Cinder peak season",
    summary: "Created the onboarding work item for Cinder Apparel and logged the revenue alert.",
    result: "fired",
    hoursAgo: 288,
  },
  {
    id: "crn_2",
    ruleId: "cr_won_onboarding",
    ruleName: "Won deal opens the onboarding file",
    companyId: "c_vesper",
    targetId: "cd_lowland_second",
    targetLabel: "Lowland Bakery · Lowland second line",
    summary: "Created the onboarding work item for Lowland Bakery and logged the revenue alert.",
    result: "fired",
    hoursAgo: 192,
  },
  {
    id: "crn_3",
    ruleId: "cr_blocked_escalation",
    ruleName: "A block past two days reaches the CEO",
    companyId: "c_helio",
    targetId: "cb_hlf_collar",
    targetLabel: "Get the fuel collar counter-signed",
    summary: "Flagged the collar for CEO escalation after 56 hours blocked.",
    result: "fired",
    hoursAgo: 2,
  },
  {
    id: "crn_4",
    ruleId: "cr_proposal_stale",
    ruleName: "A proposal sitting too long is stale",
    companyId: "c_northglass",
    targetId: "cd_orchard_rollout",
    targetLabel: "Orchard Grocers · Orchard nine-site rollout",
    summary: "Marked the Orchard rollout stale at nineteen days and notified Marcus.",
    result: "fired",
    hoursAgo: 26,
  },
  {
    id: "crn_5",
    ruleId: "cr_health_checkin",
    ruleName: "At-risk account triggers an executive check-in",
    companyId: "c_helio",
    targetId: "ca_hlf_arcadia",
    targetLabel: "Arcadia Parts",
    summary: "Opened an executive check-in task against Priya Raman.",
    result: "fired",
    hoursAgo: 48,
  },
  {
    id: "crn_6",
    ruleId: "cr_ngl_stale_discovery",
    ruleName: "Northglass discovery going quiet",
    companyId: "c_northglass",
    targetId: "cd_sable_pilot",
    targetLabel: "Sable Clinics · Sable clinic pilot",
    summary: "Marked the Sable pilot stale at eleven days and asked the owner for a next step.",
    result: "fired",
    hoursAgo: 20,
  },
  {
    id: "crn_7",
    ruleId: "cr_ngl_won_handoff",
    ruleName: "Northglass hands a win to delivery",
    companyId: "c_northglass",
    targetId: "cd_ngl_inbound",
    targetLabel: "Redbird Facilities · Redbird inbound demo",
    summary: "Opened the implementation handoff for Redbird Facilities.",
    result: "fired",
    hoursAgo: 68,
  },
  {
    id: "crn_8",
    ruleId: "cr_vrc_health",
    ruleName: "A Vesper account slipping",
    companyId: "c_vesper",
    targetId: "ca_vrc_lowland",
    targetLabel: "Lowland Bakery",
    summary: "Nothing matched on this pass; the wholesale book reads healthy.",
    result: "skipped",
    hoursAgo: 90,
  },
  {
    id: "crn_9",
    ruleId: "cr_lfc_blocked",
    ruleName: "A Lumen block past a day",
    companyId: "c_lumen",
    targetId: "cb_lfc_fremont",
    targetLabel: "Return the Fremont scope sheet",
    summary: "Flagged the Fremont scope sheet for escalation to the general manager.",
    result: "fired",
    hoursAgo: 14,
  },
  {
    id: "crn_10",
    ruleId: "cr_afn_renewal",
    ruleName: "An Atlas renewal reading at risk",
    companyId: "c_atlas",
    targetId: "ca_afn_union",
    targetLabel: "Union Hardware",
    summary: "Opened the renewal save plan against Traffic Watch.",
    result: "fired",
    hoursAgo: 36,
  },
]

interface SeedQuota {
  actorId: string
  companyId: string
  quota: number
}

const quotas: SeedQuota[] = [
  { actorId: "hm_marcus", companyId: "c_northglass", quota: 600_000 },
  { actorId: "hm_priya", companyId: "c_helio", quota: 720_000 },
  { actorId: "hm_ruth", companyId: "c_vesper", quota: 240_000 },
  { actorId: "hm_samir", companyId: "c_lumen", quota: 480_000 },
  { actorId: "hm_helen", companyId: "c_atlas", quota: 180_000 },
  { actorId: "hm_owen", companyId: "c_kite", quota: 240_000 },
  { actorId: "ag_roster", companyId: "c_northglass", quota: 240_000 },
  { actorId: "ag_collect", companyId: "c_helio", quota: 300_000 },
  { actorId: "ag_traffic", companyId: "c_atlas", quota: 90_000 },
]

/** The account a deal hangs off, resolved from the seed rather than typed twice. */
const accountById = new Map(accounts.map((account) => [account.id, account]))

export async function seeded() {
  const db = await getDb()
  const rows = await db.select().from(crmRuns).where(eq(crmRuns.id, SEED_KEY))
  return rows.length > 0
}

/**
 * Idempotent demo data for the CRM. Runs once per database, guarded by a marker
 * row, so a reviewer can reset the CRM without wiping the roster.
 */
export async function seedCrm(force = false) {
  await migrateCrm()
  const db = await getDb()
  const marker = await db.select().from(crmRuns).where(eq(crmRuns.id, SEED_KEY))
  if (marker.length && !force) return { seeded: false }

  for (const account of accounts) {
    await db
      .insert(crmAccounts)
      .values({
        id: account.id,
        companyId: account.companyId,
        name: account.name,
        segment: account.segment,
        lifecycle: account.lifecycle,
        health: account.health,
        healthScore: account.healthScore,
        acv: account.acv,
        arr: account.arr,
        renewalDate: account.renewalInDays === null ? null : ahead(account.renewalInDays),
        ownerActorId: account.owner,
        industry: account.industry,
        notes: account.notes ?? "",
        createdAt: ago(account.createdDaysAgo * 24),
        updatedAt: ago(24),
      })
      .onConflictDoNothing()
  }

  for (const contact of contacts) {
    const account = accountById.get(contact.accountId)
    if (!account) continue
    await db
      .insert(crmContacts)
      .values({
        id: contact.id,
        companyId: account.companyId,
        accountId: contact.accountId,
        name: contact.name,
        title: contact.title,
        email: contact.email,
        phone: contact.phone,
        role: contact.role,
        createdAt: ago(account.createdDaysAgo * 24),
      })
      .onConflictDoNothing()
  }

  for (const deal of deals) {
    const account = deal.accountId ? accountById.get(deal.accountId) : undefined
    const companyId = deal.companyId ?? account?.companyId
    if (!companyId) continue
    await db
      .insert(crmDeals)
      .values({
        id: deal.id,
        companyId,
        accountId: deal.accountId || null,
        accountName: deal.accountName ?? account?.name ?? "Unnamed account",
        name: deal.name,
        stage: deal.stage,
        amount: deal.amount,
        // -1 means "use the stage probability", which the model resolves.
        probability: -1,
        ownerActorId: deal.owner,
        nextStep: deal.nextStep,
        expectedClose: deal.closeInDays === null ? null : deal.closeInDays < 0 ? agoDate(-deal.closeInDays) : ahead(deal.closeInDays),
        createdAt: ago(deal.createdDaysAgo * 24),
        updatedAt: ago(deal.touchedHoursAgo),
        closedAt: deal.closedDaysAgo === undefined ? null : ago(deal.closedDaysAgo * 24),
        touchedAt: ago(deal.touchedHoursAgo),
      })
      .onConflictDoNothing()
  }

  for (const entry of activity) {
    const deal = entry.dealId ? deals.find((row) => row.id === entry.dealId) : undefined
    const accountId = entry.accountId ?? (deal?.accountId || null)
    const account = accountId ? accountById.get(accountId) : undefined
    const companyId = deal?.companyId ?? account?.companyId
    if (!companyId) continue
    await db
      .insert(crmActivity)
      .values({
        id: entry.id,
        companyId,
        accountId,
        dealId: entry.dealId ?? null,
        kind: entry.kind,
        subject: entry.subject,
        body: entry.body,
        actorActorId: entry.actor,
        at: ago(entry.hoursAgo),
        createdAt: ago(entry.hoursAgo),
      })
      .onConflictDoNothing()
  }

  for (const item of board) {
    await db
      .insert(crmBoard)
      .values({
        id: item.id,
        companyId: item.companyId,
        title: item.title,
        detail: item.detail,
        ownerActorId: item.owner,
        status: item.status,
        priority: item.priority,
        dueDate: item.dueInDays === null ? null : item.dueInDays < 0 ? agoDate(-item.dueInDays) : ahead(item.dueInDays),
        progress: item.progress,
        blockedSince: item.blockedHoursAgo === undefined ? null : ago(item.blockedHoursAgo),
        escalatedAt: item.escalatedHoursAgo === undefined ? null : ago(item.escalatedHoursAgo),
        createdAt: ago(item.createdHoursAgo),
        updatedAt: ago(6),
        completedAt: item.completedHoursAgo === undefined ? null : ago(item.completedHoursAgo),
      })
      .onConflictDoNothing()
  }

  for (const rule of rules) {
    await db
      .insert(crmRules)
      .values({
        id: rule.id,
        companyId: rule.companyId,
        name: rule.name,
        trigger: rule.trigger,
        condition: rule.condition,
        thresholdDays: rule.thresholdDays,
        action: rule.action,
        actionNote: rule.actionNote,
        active: rule.active,
        createdByActorId: "hm_alan",
        createdAt: ago(30 * 24),
        updatedAt: ago(4 * 24),
      })
      .onConflictDoNothing()
  }

  for (const run of runs) {
    await db
      .insert(crmRuns)
      .values({
        id: run.id,
        ruleId: run.ruleId,
        ruleName: run.ruleName,
        companyId: run.companyId,
        firedAt: ago(run.hoursAgo),
        targetId: run.targetId,
        targetLabel: run.targetLabel,
        summary: run.summary,
        result: run.result,
      })
      .onConflictDoNothing()
  }

  for (const quota of quotas) {
    await db.insert(crmQuotas).values(quota).onConflictDoNothing()
  }

  await db
    .insert(crmRuns)
    .values({
      id: SEED_KEY,
      ruleId: "seed",
      ruleName: "Seed marker",
      companyId: null,
      firedAt: ago(1),
      targetId: null,
      targetLabel: "",
      summary: "Demo CRM loaded.",
      result: "fired",
    })
    .onConflictDoNothing()

  return { seeded: true }
}

/** The ids a test can name without reading the seed back. */
export const CRM_SEED_IDS = {
  northglassAccount: "ca_ngl_mesa",
  helioAccount: "ca_hlf_arcadia",
  atlasAccount: "ca_afn_union",
  northglassDeal: "cd_mesa_phase2",
  helioDeal: "cd_arcadia_renewal",
  wonDeal: "cd_cinder_peak",
  lostDeal: "cd_hlf_lost",
  staleDeal: "cd_orchard_rollout",
  blockedItem: "cb_hlf_collar",
  wonRule: "cr_won_onboarding",
  blockedRule: "cr_blocked_escalation",
} as const
