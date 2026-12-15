/**
 * Small text helpers shared by the tool layer and the parser.
 *
 * Isomorphic: nothing here reads the environment, the database, or the seed, so a
 * component may import it too.
 */

/** `“A”`, `“A” or “B”`, `“A”, “B” or “C”` — an English list of names. */
export function joinQuoted(names: string[]) {
  const quoted = names.map((name) => `“${name}”`)
  if (quoted.length <= 1) return quoted[0] ?? ""
  if (quoted.length === 2) return `${quoted[0]} or ${quoted[1]}`
  return `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}`
}

/** "1 company" / "3 companies". */
export function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`
}
