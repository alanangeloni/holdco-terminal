import { badRequest, forbidden } from "@/lib/ops/access"
import { agentRoute, readJson } from "@/lib/ops/handler"
import { ask, availableMode } from "@/lib/bi/agent"
import { buildContext } from "@/lib/bi/context"
import { listMetrics } from "@/lib/bi/metrics"
import { listTools } from "@/lib/bi/tools"
import { appendMessage, ensureConversation, listMessages } from "@/lib/bi/store"

/**
 * The agent BI endpoint.
 *
 * Same tool layer, same walls, same citations as the browser desk, but reached
 * with an agent token instead of a cookie. The principal comes from the bearer
 * token, so `companyIds` on the token is the whole story: an agent asking about a
 * company outside its wall gets a refusal, never a figure.
 *
 *   GET  /api/agent/bi                       → the tool catalogue and metric list
 *   POST /api/agent/bi  { question, conversationId? }  → a complete answer
 *   GET  /api/agent/bi?conversation=<id>     → the saved turns of one conversation
 */

export const GET = agentRoute(async ({ principal, request }) => {
  const url = new URL(request.url)
  const conversation = url.searchParams.get("conversation")
  if (conversation) {
    const messages = await listMessages(principal, conversation)
    return { agent: principal.name, conversation, messages }
  }
  const context = buildContext(principal)
  return {
    agent: principal.name,
    mode: availableMode(),
    scope: {
      holdcoWide: context.holdcoWide,
      companyIds: context.companies.map((company) => company.id),
      asOf: context.asOf,
    },
    tools: listTools().map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters })),
    metrics: listMetrics().map((metric) => ({ id: metric.id, label: metric.label, unit: metric.unit, definition: metric.definition })),
  }
})

export const POST = agentRoute(async ({ principal, request }) => {
  if (principal.kind !== "agent") throw forbidden("Agent tokens only.")
  const body = await readJson<{ question?: string; conversationId?: string | null }>(request)
  const question = typeof body.question === "string" ? body.question.trim() : ""
  if (!question) throw badRequest("Send a `question`.")
  if (question.length > 1000) throw badRequest("That question is too long.")

  const { id: conversationId } = await ensureConversation(principal, body.conversationId ?? null, question)
  await appendMessage(principal, { conversationId, role: "user", body: question })
  const result = await ask({ principal, question, conversationId })
  return {
    conversationId,
    mode: result.mode,
    model: result.model,
    answer: result.text,
    charts: result.charts,
    tables: result.tables,
    citations: result.citations,
    events: result.events,
  }
})

export const dynamic = "force-dynamic"
