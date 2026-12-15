import { deriveAlerts, type Alert } from "./alerts"
import { todayISO } from "./format"
import type { Book } from "./types"

/**
 * Derived readings, cached on the identity of the book.
 *
 * The store replaces a collection only when a write touches it, so object
 * identity is a reliable "did anything change" signal. Several surfaces want the
 * same derivation — the brief, the notifications desk, the rail badge — and
 * without this each would recompute on every render and hand back a fresh array,
 * which makes any `useMemo` keyed on it useless.
 */
interface Cache<T> {
  key: unknown[] | null
  value: T | null
}

function cached<T>(cache: Cache<T>, key: unknown[], compute: () => T): T {
  const hit =
    cache.value !== null &&
    cache.key !== null &&
    cache.key.length === key.length &&
    cache.key.every((part, index) => part === key[index])
  if (hit) return cache.value as T
  const value = compute()
  cache.key = key
  cache.value = value
  return value
}

const alertCache: Cache<Alert[]> = { key: null, value: null }

/** The alerts for a book, derived once per book identity. */
export function alertsFor(book: Book, today = todayISO()) {
  return cached(alertCache, [book, today], () => deriveAlerts(book, today))
}

export function highAlertsFor(book: Book) {
  return alertsFor(book).filter((row) => row.severity === "high")
}
