/**
 * The BI access wall.
 *
 * A tool asked for a company outside the caller's wall is refused with a fixed
 * reason code. The refusal never names the company, never carries an id, and never
 * lists what the caller could have asked for instead, so it says nothing the caller
 * did not already supply.
 *
 * A company that does not exist and a company the caller may not read raise the
 * exact same error. That is deliberate: if the two differed even in wording, a
 * member could confirm whether another company is on the book by asking about it.
 * The company page gate takes the same position.
 *
 * Server-only.
 */

/** The only reason a BI call is refused today. Fixed, so it is safe to return. */
export const COMPANY_WALL = "company"

/** The fixed sentence a refusal carries. No company name, no id, no list. */
export const COMPANY_WALL_MESSAGE = "A company in that request is outside your access."

export class BiWallError extends Error {
  status: 403
  code: "forbidden"
  reason: string
  constructor(reason: string = COMPANY_WALL, message: string = COMPANY_WALL_MESSAGE) {
    super(message)
    this.name = "BiWallError"
    this.status = 403
    this.code = "forbidden"
    this.reason = reason
  }
}

export function isBiWallError(error: unknown): error is BiWallError {
  return error instanceof BiWallError
}

/**
 * The one HTTP body a refusal uses, from any route.
 *
 * Only these three fields: a fixed sentence, the status code, and the reason code.
 * No `missing` list, no ids, no company names.
 */
export function wallBody(error: BiWallError = new BiWallError()) {
  return { error: error.message, code: error.code, reason: error.reason }
}
