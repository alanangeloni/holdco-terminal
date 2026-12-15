/**
 * Linking a book person to its roster identity.
 *
 * The command-center Actor (`/operations/team`) is the canonical identity record
 * for every human and agent: name, title, platform, access role, companies,
 * status, check-ins, tasks and tokens. It is also the record the walls and the
 * agent API resolve against.
 *
 * The browser book keeps the economics — annual cost, allocations, home company,
 * runtime and runs — and that stays exactly where it is. What was missing is a
 * stable link between the two, so this module owns the one rule that creates it.
 *
 * The rule is deliberately conservative:
 *
 *   - a match is on the normalised full name, exactly;
 *   - if two roster entries share that name, neither is linked, because a guess
 *     between two people is worse than no link;
 *   - every other record is left unlinked rather than merged, renamed or removed.
 *
 * Unlinked records are not an error. They are the set a person has to resolve by
 * hand, and the People economics desk lists them so they are visible rather than
 * silently missing.
 */

export interface LinkTarget {
  /** The roster actor id, e.g. `hm_elena`. */
  id: string
  name: string
  kind: string
}

export interface Linkable {
  id: string
  name: string
  kind: string
}

export type LinkResult<T extends Linkable> = {
  /** Book person id -> roster actor id. Only exact, unambiguous matches. */
  links: Record<string, string>
  /** Book people with no roster match. Named, never guessed at. */
  unlinked: T[]
  /** Book people whose name matched more than one roster row, so were not linked. */
  ambiguous: { person: T; candidates: string[] }[]
}

/** Names are compared case- and whitespace-insensitively, but not fuzzily. */
export function normaliseName(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase()
}

/**
 * Pair each book person with a roster actor, by exact name and nothing else.
 *
 * Kind is intentionally *not* part of the match key: a person who was modelled as
 * an agent in one place and a human in the other is still the same person, and
 * refusing to link them would hide a real inconsistency instead of surfacing the
 * link. The mismatch is reported separately by `kindMismatches`.
 */
export function linkPeople<T extends Linkable>(bookPeople: T[], actors: LinkTarget[]): LinkResult<T> {
  const byName = new Map<string, LinkTarget[]>()
  for (const actor of actors) {
    const key = normaliseName(actor.name)
    const list = byName.get(key) ?? []
    list.push(actor)
    byName.set(key, list)
  }

  const links: Record<string, string> = {}
  const unlinked: T[] = []
  const ambiguous: { person: T; candidates: string[] }[] = []

  for (const person of bookPeople) {
    const candidates = byName.get(normaliseName(person.name)) ?? []
    if (candidates.length === 1) {
      links[person.id] = candidates[0].id
      continue
    }
    if (candidates.length > 1) {
      ambiguous.push({ person, candidates: candidates.map((row) => row.id) })
      continue
    }
    unlinked.push(person)
  }

  return { links, unlinked, ambiguous }
}

/** A book person whose kind disagrees with the roster record it linked to. */
export function kindMismatches<T extends Linkable>(bookPeople: T[], actors: LinkTarget[], links: Record<string, string>) {
  const byId = new Map(actors.map((actor) => [actor.id, actor]))
  const out: { person: T; actor: LinkTarget }[] = []
  for (const person of bookPeople) {
    const actorId = links[person.id]
    if (!actorId) continue
    const actor = byId.get(actorId)
    if (!actor) continue
    // The book says "person"/"agent"; the roster says "human"/"agent".
    const bookKind = person.kind === "agent" ? "agent" : "human"
    if (actor.kind !== bookKind) out.push({ person, actor })
  }
  return out
}

/**
 * The roster as it is seeded, so the browser book can carry its link without
 * calling the server. These ids are the stable constants in `lib/ops/seed.ts`;
 * a rename there without a rename here shows up as an unlinked record on the
 * People economics desk rather than as a silent bad link.
 */
export const SEED_ACTOR_DIRECTORY: LinkTarget[] = [
  { id: "hm_alan", name: "Alan Angeloni", kind: "human" },
  { id: "hm_imani", name: "Imani Brooks", kind: "human" },
  { id: "hm_elena", name: "Elena Voss", kind: "human" },
  { id: "hm_marcus", name: "Marcus Hale", kind: "human" },
  { id: "hm_priya", name: "Priya Raman", kind: "human" },
  { id: "hm_ruth", name: "Ruth Okonkwo", kind: "human" },
  { id: "hm_samir", name: "Samir Iqbal", kind: "human" },
  { id: "hm_helen", name: "Helen Brooks", kind: "human" },
  { id: "hm_owen", name: "Owen Blake", kind: "human" },
  { id: "ag_ledger", name: "Ledger Clerk", kind: "agent" },
  { id: "ag_traffic", name: "Traffic Watch", kind: "agent" },
  { id: "ag_collect", name: "Collections Desk", kind: "agent" },
  { id: "ag_close", name: "Close Bot", kind: "agent" },
  { id: "ag_roster", name: "Roster Scout", kind: "agent" },
  { id: "ag_shelf", name: "Shelf Keeper", kind: "agent" },
]

/** Where a book person's roster profile lives. */
export function profileHref(actorId: string | null | undefined) {
  return actorId ? `/operations/team/${actorId}` : null
}
