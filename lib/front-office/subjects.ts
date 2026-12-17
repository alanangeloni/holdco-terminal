import { seed } from "@/lib/seed"
import type { PersonOrAgent } from "@/lib/types"
import type { Department, RoleProfileId, Subject } from "./types"

/**
 * The subjects the front office scores.
 *
 * A subject is an identity plus the economics behind it. Identity comes from the
 * existing people register — the same rows `/people` renders and the roster links
 * to — so a card and an economics line are always the same person. Nothing is
 * re-created here: the register is read, mapped to a role profile and a squad
 * department, and left otherwise untouched.
 *
 * A seat that has economics but no roster profile still gets a card (its `actorId`
 * is `null`, exactly as `/people` shows it as unlinked). A seat is never invented.
 */

/** Role keywords to a profile. First match wins, so the order is the priority. */
const PROFILE_RULES: { pattern: RegExp; profile: RoleProfileId }[] = [
  { pattern: /\bchief executive|\bmanaging director|\bgeneral manager|\bpresident|\bowner\b/i, profile: "leadership" },
  { pattern: /\bchief revenue|\brevenue\b|\bsales\b|\bretail\b|\bcommercial\b/i, profile: "sales" },
  { pattern: /\bchief financial|\bcontroller|\bfinance\b|\btreasur|\banalyst\b|\baccount/i, profile: "finance" },
  { pattern: /\bengineer|\btechnical\b|\bplatform\b|\bdeveloper/i, profile: "engineering" },
  { pattern: /\bchief operating|\boperations\b|\bfield ops\b|\beditor\b|\bdesign\b|\bproducer/i, profile: "operations" },
]

/** The agents' functions, matched on the role the register gives them. */
const AGENT_PROFILE_RULES: { pattern: RegExp; profile: RoleProfileId }[] = [
  { pattern: /\bclose\b|\bmonth-end\b|\bbook|\bledger|\breceivab|\bcollect/i, profile: "finance" },
  { pattern: /\baudience|\btraffic|\bmarket|\bwatch\b|\bsocial/i, profile: "operations" },
  { pattern: /\bhiring|\bresearch|\bshelf|\borigination|\broster/i, profile: "operations" },
]

export function profileForRole(role: string, kind: "person" | "agent"): RoleProfileId {
  const rules = kind === "agent" ? AGENT_PROFILE_RULES : PROFILE_RULES
  for (const rule of rules) if (rule.pattern.test(role)) return rule.profile
  return kind === "agent" ? "operations" : "operations"
}

/**
 * The squad department a seat rolls up to.
 *
 * Revenue is anything whose profile is sales. Tech & Agents is every agent plus the
 * engineering seats. Everything else is Operations. This is a partition, so the
 * three squad figures always add back to the whole book.
 */
export function departmentFor(profile: RoleProfileId, kind: "person" | "agent"): Department {
  if (kind === "agent") return "tech-agents"
  if (profile === "sales") return "revenue"
  if (profile === "engineering") return "tech-agents"
  return "operations"
}

interface BuildInput {
  people: PersonOrAgent[]
  /** Roster actors, so a seat can carry its profile link. */
  roster: { id: string; name: string }[]
}

/** The roster id a book person is linked to, by the exact name rule `/people` uses. */
function rosterIdFor(person: PersonOrAgent, roster: { id: string; name: string }[]) {
  if (person.actorId) return person.actorId
  const matches = roster.filter((actor) => actor.name.trim().toLowerCase() === person.name.trim().toLowerCase())
  return matches.length === 1 ? matches[0].id : null
}

/**
 * Build every subject from the book's people register.
 *
 * The agent spend on a human's seat is the annual cost of every agent whose
 * `reportsToId` points at that person's book id — the same reporting line the
 * register already carries — so the contract-value maths uses the book, not a
 * second table.
 */
export function buildSubjects(input: BuildInput): Subject[] {
  const roster = input.roster
  const agentsByOwner = new Map<string, number>()
  for (const person of input.people) {
    if (person.kind !== "agent") continue
    const owner = person.reportsToId
    if (!owner) continue
    agentsByOwner.set(owner, (agentsByOwner.get(owner) ?? 0) + person.annualCost)
  }

  return input.people
    .map((person) => {
      const kind = person.kind === "agent" ? ("agent" as const) : ("person" as const)
      const profile = profileForRole(person.role, kind)
      return {
        id: person.id,
        name: person.name,
        kind,
        actorId: rosterIdFor(person, roster),
        role: person.role,
        jobTitle: person.role,
        companyIds: [person.homeCompanyId],
        homeCompanyId: person.homeCompanyId,
        profile,
        department: departmentFor(profile, kind),
        reportsToId: person.reportsToId,
        annualCost: person.annualCost,
        agentSpend: agentsByOwner.get(person.id) ?? 0,
        runtime: person.runtime,
        monthlyRuns: person.monthlyRuns,
      } satisfies Subject
    })
    .sort((left, right) => left.name.localeCompare(right.name))
}

/** The subjects for the seeded book, with the seeded roster ids attached. */
export function seededSubjects(): Subject[] {
  const book = seed()
  // The roster ids are stable constants; a rename in the roster without a rename in
  // the register shows up as an unlinked seat rather than a wrong link.
  const roster = [
    { id: "hm_alan", name: "Alan Angeloni" },
    { id: "hm_imani", name: "Imani Brooks" },
    { id: "hm_elena", name: "Elena Voss" },
    { id: "hm_marcus", name: "Marcus Hale" },
    { id: "hm_priya", name: "Priya Raman" },
    { id: "hm_ruth", name: "Ruth Okonkwo" },
    { id: "hm_samir", name: "Samir Iqbal" },
    { id: "hm_helen", name: "Helen Brooks" },
    { id: "hm_owen", name: "Owen Blake" },
    { id: "ag_ledger", name: "Ledger Clerk" },
    { id: "ag_traffic", name: "Traffic Watch" },
    { id: "ag_collect", name: "Collections Desk" },
    { id: "ag_close", name: "Close Bot" },
    { id: "ag_roster", name: "Roster Scout" },
    { id: "ag_shelf", name: "Shelf Keeper" },
  ]
  return buildSubjects({ people: book.people, roster })
}

export function subjectById(id: string) {
  return seededSubjects().find((subject) => subject.id === id) ?? null
}
