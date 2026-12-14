import { NextResponse } from "next/server"
import { badRequest } from "@/lib/ops/access"
import { currentPrincipal, demoAccounts, endSession, readCookie, SESSION_COOKIE, startSession } from "@/lib/db/session"
import { fail, readJson } from "@/lib/ops/handler"
import { ensureSeed } from "@/lib/ops/seed"

/** The demo switcher reads this before anyone has signed in, so it takes no session. */
export async function GET() {
  try {
    await ensureSeed()
    const [accounts, principal] = await Promise.all([demoAccounts(), currentPrincipal()])
    return NextResponse.json({ accounts, principal })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    await ensureSeed()
    const body = await readJson<{ actorId?: string }>(request)
    if (!body.actorId) throw badRequest("Pick an account to continue.")
    const { id, principal, expires } = await startSession(body.actorId)
    const response = NextResponse.json({ principal })
    response.cookies.set(SESSION_COOKIE, id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      expires,
      secure: process.env.NODE_ENV === "production",
    })
    return response
  } catch (error) {
    return fail(error)
  }
}

export async function DELETE(request: Request) {
  try {
    const id = readCookie(request.headers.get("cookie"), SESSION_COOKIE)
    if (id) await endSession(id)
    const response = NextResponse.json({ ok: true })
    response.cookies.delete(SESSION_COOKIE)
    return response
  } catch (error) {
    return fail(error)
  }
}
