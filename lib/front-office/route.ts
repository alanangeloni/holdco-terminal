import { NextResponse } from "next/server"
import { OpsError } from "@/lib/ops/access"
import { resolvePrincipal } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import { assertOwner, isRatingWallError, ratingWallBody } from "@/lib/front-office/access"
import { ensureBrainSeed } from "@/lib/brain/repo"
import type { Principal } from "@/lib/ops/access"

/**
 * The route wrapper every `/api/ratings/*` endpoint goes through.
 *
 * It resolves the principal, asserts owner clearance, and only then hands control to
 * the handler. A refusal is a `403` with the fixed body — no subject, no company, no
 * figures — and it is the same body for a company member, an admin, an agent token,
 * or an unauthenticated caller, so the response cannot be used to work out which one
 * the caller is.
 *
 * Because the check lives here, a new endpoint under `/api/ratings` is walled by
 * construction: a handler that forgets to check cannot exist.
 */
export interface RatingCtx {
  principal: Principal
  request: Request
}

type Handler = (ctx: RatingCtx) => Promise<unknown>

export function ratingRoute(handler: Handler) {
  return async (request: Request) => {
    try {
      await ensureSeed()
      await ensureBrainSeed()
      const principal = await resolvePrincipal(request)
      assertOwner(principal)
      const body = await handler({ principal, request })
      if (body instanceof Response) return body
      return NextResponse.json(body ?? { ok: true })
    } catch (error) {
      return fail(error)
    }
  }
}

export function fail(error: unknown) {
  if (isRatingWallError(error)) return NextResponse.json(ratingWallBody(error), { status: error.status })
  if (error instanceof OpsError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  const message = error instanceof Error ? error.message : "Something went wrong."
  return NextResponse.json({ error: message, code: "error" }, { status: 500 })
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T
  } catch {
    return {} as T
  }
}

export function query(request: Request, key: string) {
  return new URL(request.url).searchParams.get(key)
}
