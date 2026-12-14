import { NextResponse } from "next/server"
import { OpsError, forbidden, type Principal } from "@/lib/ops/access"
import { resolvePrincipal } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"

export interface Ctx {
  principal: Principal
  request: Request
}

type Handler = (ctx: Ctx) => Promise<unknown>

/** Every ops route goes through here, so the wall cannot be skipped by accident. */
export function route(handler: Handler) {
  return async (request: Request) => {
    try {
      await ensureSeed()
      const principal = await resolvePrincipal(request)
      const body = await handler({ principal, request })
      if (body instanceof Response) return body
      return NextResponse.json(body ?? { ok: true })
    } catch (error) {
      return fail(error)
    }
  }
}

/** Same shape, but the agent API insists on a bearer token rather than a cookie. */
export function agentRoute(handler: Handler) {
  return async (request: Request) => {
    try {
      await ensureSeed()
      const header = request.headers.get("authorization")
      if (!header?.toLowerCase().startsWith("bearer ")) {
        throw new OpsError(401, "This endpoint needs an agent token: `Authorization: Bearer hct_…`.", "unauthorized")
      }
      const { principalFromToken } = await import("@/lib/db/session")
      const principal = await principalFromToken(header)
      if (principal.kind !== "agent") throw forbidden("Agent tokens only. Issue one for an agent on the roster.")
      const body = await handler({ principal, request })
      if (body instanceof Response) return body
      return NextResponse.json(body ?? { ok: true })
    } catch (error) {
      return fail(error)
    }
  }
}

export function fail(error: unknown) {
  if (error instanceof OpsError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  }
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
