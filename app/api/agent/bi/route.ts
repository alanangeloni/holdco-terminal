import { NextResponse } from "next/server"
import { badRequest, forbidden, OpsError, unauthorized, type Principal } from "@/lib/ops/access"
import { readJson } from "@/lib/ops/handler"
import { ensureSeed } from "@/lib/ops/seed"
import { ask, availableMode } from "@/lib/bi/agent"
import { isBiWallError, wallBody } from "@/lib/bi/access"
import { buildContext } from "@/lib/bi/context"
import { listMetrics } from "@/lib/bi/metrics"
import { listTools } from "@/lib/bi/tools"
import { listMessages } from "@/lib/bi/store"

/**
 * The agent BI endpoint.
 *
 * Same tool layer, same walls, same citations as the browser desk, but reached with
 * an agent token instead of a cookie. The principal comes from the bearer token, so
 * `companyIds` on the token is the whole story: an agent asking about a company
 * outside its wall gets a `403` and the fixed refusal body, never a figure.
 *
 *   GET  /api/agent/bi                       → the tool catalogue and metric list
 *   POST /api/agent/bi  { question, conversationId? }  → a complete answer
 *   GET  /api/agent/bi?conversation=<id>     → the saved turns of one conversation
 *
 * The principal is resolved here rather than through `agentRoute` because a refused
 * company needs a `403` with its own body, chosen before the handler returns.
 */

async function agentPrincipal(request: Request): Promise<Principal> {
  await ensureSeed()
  const header = request.headers.get("authorization")
  if (!header?.toLowerCase().startsWith("bearer ")) {
    throw unauthorized("This endpoint needs an agent token: `Authorization: Bearer hct_…`.")
  }
  const { principalFromToken } = await import("@/lib/db/session")
  const principal = await principalFromToken(header)
  if (principal.kind !== "agent") throw forbidden("Agent tokens only. Issue one for an agent on the roster.")
  return principal
}

function fail(error: unknown) {
  if (isBiWallError(error)) return NextResponse.json(wallBody(error), { status: error.status })
  if (error instanceof OpsError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  const message = error instanceof Error ? error.message : "Something went wrong."
  return NextResponse.json({ error: message, code: "error" }, { status: 500 })
}

export async function GET(request: Request) {
  try {
    const principal = await agentPrincipal(request)
    const conversation = new URL(request.url).searchParams.get("conversation")
    if (conversation) {
      return NextResponse.json({ agent: principal.name, conversation, messages: await listMessages(principal, conversation) })
    }
    const context = buildContext(principal)
    return NextResponse.json({
      agent: principal.name,
      mode: availableMode(),
      scope: {
        holdcoWide: context.holdcoWide,
        companyIds: context.companies.map((company) => company.id),
        asOf: context.asOf,
      },
      tools: listTools().map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters })),
      metrics: listMetrics().map((metric) => ({ id: metric.id, label: metric.label, unit: metric.unit, definition: metric.definition })),
    })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    const principal = await agentPrincipal(request)
    const body = await readJson<{ question?: string; conversationId?: string | null }>(request)
    const question = typeof body.question === "string" ? body.question.trim() : ""
    if (!question) throw badRequest("Send a `question`.")
    if (question.length > 1000) throw badRequest("That question is too long.")

    // `ask` refuses before recording anything, so a wall leaves the conversation
    // exactly as it was and no company reaches the transcript.
    const result = await ask({ principal, question, conversationId: typeof body.conversationId === "string" ? body.conversationId : null })
    return NextResponse.json({
      conversationId: result.conversationId,
      mode: result.mode,
      model: result.model,
      answer: result.text,
      charts: result.charts,
      tables: result.tables,
      citations: result.citations,
      events: result.events,
    })
  } catch (error) {
    return fail(error)
  }
}

export const dynamic = "force-dynamic"
