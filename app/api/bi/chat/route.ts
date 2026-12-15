import { NextResponse } from "next/server"
import { OpsError, unauthorized } from "@/lib/ops/access"
import { principalFromSession, readCookie, SESSION_COOKIE } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import { ask, availableMode } from "@/lib/bi/agent"
import { appendMessage, ensureConversation } from "@/lib/bi/store"
import type { BiEvent } from "@/lib/bi/types"

/**
 * The BI desk's answer stream.
 *
 * The response is newline-delimited JSON rather than tokens, because an answer is
 * a sequence of events: the mode it answered in, prose, chart specs, tables, and
 * the citations behind each figure. The desk reads one line at a time, so the
 * operator sees the text as soon as the tools have run.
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

export async function POST(request: Request) {
  let principal
  try {
    principal = await principalFor(request)
  } catch (error) {
    const status = error instanceof OpsError ? error.status : 500
    const message = error instanceof OpsError ? error.message : "Something went wrong."
    return NextResponse.json({ error: message, code: "unauthorized" }, { status })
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

  const { id: resolvedId } = await ensureConversation(principal, conversationId, question)
  await appendMessage(principal, { conversationId: resolvedId, role: "user", body: question })

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const push = (event: BiEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      push({ type: "meta", mode: availableMode(), model: null, conversationId: resolvedId })
      try {
        const result = await ask({ principal, question, conversationId: resolvedId, context })
        // `ask` has already persisted the assistant turn, so replay its events
        // without sending a second meta frame.
        for (const event of result.events) {
          if (event.type !== "meta") push(event)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "The analyst failed."
        push({ type: "error", message })
        push({ type: "done" })
      } finally {
        controller.close()
      }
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
