import { NextResponse } from "next/server"
import { OpsError } from "@/lib/ops/access"
import { principalFromSession, readCookie, SESSION_COOKIE } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import { validateChartSpec, ChartSpecError } from "@/lib/bi/chart-spec"
import { createPin, deletePin, listPins } from "@/lib/bi/store"

/**
 * Pinned charts. A pin is a validated chart spec plus a title, scoped to the
 * account that saved it, so the pinned board is per operator.
 */

async function principalFor(request: Request) {
  await ensureSeed()
  const principal = await principalFromSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE))
  if (!principal) throw new OpsError(401, "Sign in to pin a chart.", "unauthorized")
  return principal
}

function fail(error: unknown) {
  if (error instanceof OpsError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  if (error instanceof ChartSpecError) return NextResponse.json({ error: error.message, code: "bad_chart" }, { status: 400 })
  const message = error instanceof Error ? error.message : "Something went wrong."
  return NextResponse.json({ error: message, code: "error" }, { status: 500 })
}

export async function GET(request: Request) {
  try {
    const principal = await principalFor(request)
    const pins = await listPins(principal)
    return NextResponse.json({ pins })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    const principal = await principalFor(request)
    const body = (await request.json().catch(() => ({}))) as { chart?: unknown; title?: string }
    if (!body.chart) return NextResponse.json({ error: "A chart is required.", code: "bad_request" }, { status: 400 })
    // Re-validated on the way in: a client cannot store a spec the desk could not draw.
    const chart = validateChartSpec(body.chart)
    const pin = await createPin(principal, chart, body.title)
    return NextResponse.json({ pin })
  } catch (error) {
    return fail(error)
  }
}

export async function DELETE(request: Request) {
  try {
    const principal = await principalFor(request)
    const id = new URL(request.url).searchParams.get("id")
    if (!id) return NextResponse.json({ error: "Which pin?", code: "bad_request" }, { status: 400 })
    await deletePin(principal, id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    return fail(error)
  }
}

export const dynamic = "force-dynamic"
