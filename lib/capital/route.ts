import { NextResponse } from "next/server"
import { resolvePrincipal } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import { OpsError, forbidden } from "@/lib/ops/access"
import type { Principal } from "@/lib/ops/access"

/**
 * The capital desk's endpoints.
 *
 * Every route here goes through `capitalRoute`, which resolves the principal and
 * refuses anything that is not a holdco owner or admin *before* a handler runs. That
 * is the wall: a company member's request never reaches a query, so there is no
 * payload to leak and no row to blank. The refusal is a `403` with the one sentence
 * the page gate uses, so the browser and the API tell the same story.
 */

export const CAPITAL_WALL_MESSAGE = "The capital desk is limited to holdco owners and admins."

export interface CapitalCtx {
  principal: Principal
  request: Request
}

type Handler = (ctx: CapitalCtx) => Promise<unknown>

export function capitalRoute(handler: Handler) {
  return async (request: Request) => {
    try {
      await ensureSeed()
      const principal = await resolvePrincipal(request)
      if (principal.role !== "owner" && principal.role !== "admin") throw forbidden(CAPITAL_WALL_MESSAGE)
      const body = await handler({ principal, request })
      if (body instanceof Response) return body
      return NextResponse.json(body ?? { ok: true })
    } catch (error) {
      return fail(error)
    }
  }
}

export function fail(error: unknown) {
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
