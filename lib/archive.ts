/**
 * Archived rows.
 *
 * Archiving is a soft delete: the row stays in the book, every calculation that
 * reads it keeps reading it, and only the desk's own list stops showing it. That
 * is deliberate — a calculation must never change because a reader tidied a list.
 *
 * A seeded row has no archive flag at all, so `live()` is the identity on the seed
 * and the figures on every desk are exactly what they were.
 */

export interface Archivable {
  archived?: boolean
}

/** The rows a desk should list: everything that has not been archived. */
export function live<T>(rows: T[]): T[] {
  return rows.filter((row) => !isArchived(row as Archivable))
}

/** Whether a row has been archived. A collection with no flag is never archived. */
export function isArchived(row: Archivable | object) {
  return (row as Archivable).archived === true
}
