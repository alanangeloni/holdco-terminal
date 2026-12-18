import { NextResponse } from "next/server"
import { resolvePrincipal } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import { OpsError, forbidden, type Principal } from "@/lib/ops/access"

/**
 * The deals desk's endpoints.
 *
 * The same wall as the capital desk: the acquisition pipeline and the incubation lab
 * are holdco-level books, so a company member is refused before any row is read. The
 * refusal body carries only the sentence and the code, so it says nothing about which
 * target exists or what stage it is at.
 */

export const DEALS_WALL_MESSAGE = "The deals desk is limited to holdco owners and admins."

export interface DealsCtx {
  principal: Principal
  request: Request
}

type Handler = (ctx: DealsCtx) => Promise<unknown>

export function dealsRoute(handler: Handler) {
  return async (request: Request) => {
    try {
      await ensureSeed()
      const principal = await resolvePrincipal(request)
      if (principal.role !== "owner" && principal.role !== "admin") throw forbidden(DEALS_WALL_MESSAGE)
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
