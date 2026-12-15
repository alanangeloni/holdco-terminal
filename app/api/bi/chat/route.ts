import { NextResponse } from "next/server"
import { OpsError, unauthorized } from "@/lib/ops/access"
import { principalFromSession, readCookie, SESSION_COOKIE } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import { ask } from "@/lib/bi/agent"
import { isBiWallError, wallBody } from "@/lib/bi/access"
import type { BiEvent } from "@/lib/bi/types"

/**
 * The BI desk's answer stream.
 *
 * The answer is resolved in full before the response begins, for two reasons:
 *
 * 1. A refused company is a genuine `403`, not a `200` with an apologetic body. The
 *    status has to be chosen before the first byte, so the work cannot happen inside
 *    the stream.
 * 2. The answer is a sequence of events — the mode, prose, chart specs, tables and
 *    the citations behind each figure — rather than a token stream. Resolving first
 *    means the desk renders the whole answer at once instead of half of one.
 *
 * A browser session is required. The agent API has its own endpoint with the same
 * scoping at /api/agent/bi.
 */

async function principalFor(request: Request) {
  await ensureSeed()
  const principal = await principalFromSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE))
  if (!principal) throw unauthorized("Sign in to ask the analyst.")
  return principal
}

/** The one shape a refusal takes, from this route and the agent route alike. */
function refuse(error: unknown) {
  if (isBiWallError(error)) return NextResponse.json(wallBody(error), { status: error.status })
  if (error instanceof OpsError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  const message = error instanceof Error ? error.message : "Something went wrong."
  return NextResponse.json({ error: message, code: "error" }, { status: 500 })
}

export async function POST(request: Request) {
  let principal
  try {
    principal = await principalFor(request)
  } catch (error) {
    return refuse(error)
  }

  let body: {
    question?: string
    conversationId?: string | null
    context?: { path?: string; companyId?: string | null; page?: string } | null
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    body = {}
  }

  const question = typeof body.question === "string" ? body.question.trim() : ""
  if (!question) return NextResponse.json({ error: "Ask a question first.", code: "bad_request" }, { status: 400 })
  if (question.length > 1000) return NextResponse.json({ error: "That question is too long.", code: "bad_request" }, { status: 400 })

  const conversationId = typeof body.conversationId === "string" ? body.conversationId : null
  const context = body.context && typeof body.context === "object" ? body.context : null

  let result
  try {
    result = await ask({ principal, question, conversationId, context })
  } catch (error) {
    // Nothing has been streamed and nothing has been recorded, so a refusal is a
    // clean `403` and the conversation is left exactly as it was.
    return refuse(error)
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (event: BiEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      // One meta frame, carrying the conversation the turn was saved to.
      write({ type: "meta", mode: result.mode, model: result.model, conversationId: result.conversationId })
      for (const event of result.events) {
        if (event.type === "meta") continue
        write(event)
      }
      controller.close()
    },
  })

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  })
}

export const dynamic = "force-dynamic"
