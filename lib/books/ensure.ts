import { migrateBooks } from "@/lib/books/migrate"
import { booksSeedMarker } from "@/lib/books/repo"
import { seedBooks } from "@/lib/books/seed"

/**
 * Seed the Books demo once per database.
 *
 * The marker row from `lib/books/seed.ts` is the guard, so a reviewer's edits are
 * never overwritten by a restart. Only the demo companies are seeded; a company the
 * reviewer created stays exactly as they left it.
 */
let pending: Promise<void> | null = null

export async function ensureBooksSeed() {
  if (!pending) {
    pending = run().catch((error) => {
      pending = null
      throw error
    })
  }
  return pending
}

async function run() {
  await migrateBooks()
  const marker = await booksSeedMarker()
  if (marker) return
  await seedBooks()
}

/** Tests reset the memo so each suite sees a fresh seed. */
export function forgetBooksSeed() {
  pending = null
}
