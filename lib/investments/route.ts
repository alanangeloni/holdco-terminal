import { NextResponse } from "next/server"
import { OpsError, forbidden, type Principal } from "@/lib/ops/access"
import { resolvePrincipal } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import { ensureInvestmentsSeed } from "@/lib/investments/seed"
import { assertPortfolioAccess } from "@/lib/investments/repo"

/**
 * The wrapper every `/api/investments/*` endpoint goes through.
 *
 * It resolves the principal, asserts the holdco wall, and only then hands control to
 * the handler. Because the check lives here, a new portfolio endpoint is walled by
 * construction: a handler that forgets to check cannot exist, and there is no
 * company parameter anywhere in the portfolio to widen the wall with.
 *
 * The refusal is the same sentence for a company member, an agent token and an
 * unauthenticated caller, so the response cannot be used to work out which one the
 * caller is, and it carries no figure, company or holding.
 */
export interface InvestmentsCtx {
  principal: Principal
  request: Request
}

type Handler = (ctx: InvestmentsCtx) => Promise<unknown>

export function investmentsRoute(handler: Handler) {
  return async (request: Request) => {
    try {
      await ensureSeed()
      await ensureInvestmentsSeed()
      const principal = await resolvePrincipal(request)
      assertPortfolioAccess(principal)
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

/** A refusal for a member who tried to open a portfolio route directly. */
export function portfolioForbidden() {
  return forbidden("The portfolio is limited to holdco owners and admins.")
}
