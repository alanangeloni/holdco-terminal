import { OpsError, type Principal } from "@/lib/ops/access"

/**
 * The ratings wall.
 *
 * This is the strictest wall in the app, and it is deliberately narrower than the
 * company wall: a rating is owner-only, so an admin — who is holdco-wide everywhere
 * else — is refused here as well. Nothing about a grade may reach a person who is
 * being graded, and an admin is a person on the book like any other.
 *
 * The refusal is a fixed sentence with no name, no id, and no hint that a rating
 * exists. It is the same body whether the caller is a company member, an admin, an
 * agent token, or unauthenticated, so a caller cannot use the response to work out
 * which of those it is.
 *
 * Server-only.
 */

export const RATING_WALL = "owner"

/** The one sentence a refusal carries. No subject, no company, no figures. */
export const RATING_WALL_MESSAGE = "That desk is limited to the holdco owner."

export class RatingWallError extends Error {
  status: 403
  code: "forbidden"
  reason: string
  constructor(reason: string = RATING_WALL, message: string = RATING_WALL_MESSAGE) {
    super(message)
    this.name = "RatingWallError"
    this.status = 403
    this.code = "forbidden"
    this.reason = reason
  }
}

export function isRatingWallError(error: unknown): error is RatingWallError {
  return error instanceof RatingWallError
}

/**
 * The one HTTP body a refusal uses, from any route.
 *
 * Only three fields, exactly like the BI wall: a fixed sentence, the status code and
 * the reason. No `missing` list, no subject ids, no counts.
 */
export function ratingWallBody(error: RatingWallError = new RatingWallError()) {
  return { error: error.message, code: error.code, reason: error.reason }
}

/** The owner is the one role this desk answers to. Admins are walled. */
export function isOwner(principal: Principal | null | undefined): principal is Principal {
  return Boolean(principal && principal.role === "owner")
}

/**
 * Assert owner clearance, or refuse with the fixed body.
 *
 * Called at the top of every rating route and inside the page gate, before any row is
 * read, so nothing can leak through a repository that forgot to check.
 */
export function assertOwner(principal: Principal | null | undefined): Principal {
  if (!isOwner(principal)) throw new RatingWallError()
  return principal
}

/**
 * Whether a path is a rating path. Used by the page gate and the nav so the omission
 * is stated in one place rather than spelled out at each call site.
 */
export function isRatingPath(pathname: string) {
  return (
    pathname === "/front-office" ||
    pathname.startsWith("/front-office/") ||
    pathname === "/ratings" ||
    pathname.startsWith("/ratings/")
  )
}

/**
 * Whether a route handler path is a ratings API. The prefix is checked in the route
 * wrapper, so a new endpoint under it is walled by construction.
 */
export function isRatingApi(pathname: string) {
  return pathname.startsWith("/api/ratings")
}

/**
 * A `403` for a rating request, as an `OpsError` so the shared handler can render it
 * in the same shape as every other refusal. The message is the fixed one; nothing
 * about the request is echoed.
 */
export function ratingForbidden() {
  return new OpsError(403, RATING_WALL_MESSAGE, "forbidden")
}
