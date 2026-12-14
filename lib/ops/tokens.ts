import { createHash, randomBytes, timingSafeEqual } from "node:crypto"

export const TOKEN_PREFIX = "hct"

export interface MintedToken {
  /** Shown to the person once, then never again. */
  plaintext: string
  prefix: string
  hash: string
}

export function hashToken(plaintext: string) {
  return createHash("sha256").update(plaintext, "utf8").digest("hex")
}

export function mintToken() {
  const body = randomBytes(24).toString("base64url")
  const plaintext = `${TOKEN_PREFIX}_${body}`
  return {
    plaintext,
    prefix: `${TOKEN_PREFIX}_${body.slice(0, 6)}`,
    hash: hashToken(plaintext),
  }
}

/** Tokens are compared by hash; this keeps a plaintext comparison out of the code path. */
export function tokenMatches(plaintext: string, expectedHash: string) {
  const left = Buffer.from(hashToken(plaintext), "hex")
  const right = Buffer.from(expectedHash, "hex")
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

/** Bearer tokens arrive as `Authorization: Bearer hct_…`. */
export function readBearer(header: string | null) {
  if (!header) return null
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  return match ? match[1] : null
}
