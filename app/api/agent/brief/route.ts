import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { buildBriefing, listDecisions, listHandoffs, listBrainEvents, listSubscriptions } from "@/lib/brain/repo"

/**
 * The live briefing packet.
 *
 * A browser session reads it here; an agent token reads the same packet at
 * `/api/agent/brief`. Both go through `buildBriefing`, which narrows to the caller's
 * companies before it assembles anything, so a company-scoped caller gets a packet
 * about their own company and cannot tell what is on the rest of the book.
 *
 * `companyId` is honoured only inside the wall: asking for another company's packet
 * is refused by the same repository that would refuse a task read.
 */
export const GET = route(async ({ principal, request }) => {
  const companyId = query(request, "companyId")
  const packet = await buildBriefing(principal)
  if (!companyId) return packet
  const scoped = packet.companies.find((company) => company.id === companyId)
  if (!scoped) {
    // The packet is already narrowed to the wall, so a company that is not in it is
    // either unknown or outside the wall. Both answer the same way, on purpose.
    throw badRequest("That company is not in this packet.")
  }
  return {
    ...packet,
    companies: [scoped],
    kpis: packet.kpis.filter((row) => row.companyId === companyId),
    alerts: packet.alerts.filter((row) => row.companyId === companyId),
    priorities: packet.priorities.filter((row) => row.companyId === companyId),
    handoffs: packet.handoffs.filter((row) => row.companyId === companyId),
    decisions: packet.decisions.filter((row) => row.companyId === companyId),
    activeAgents: packet.activeAgents.filter((agent) => agent.companyIds.includes(companyId)),
  }
})

/**
 * Raise a handoff or a decision from the desk, so the same records the API writes can
 * be created in the UI without a second shape.
 */
export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const kind = String(body.kind ?? "")
  if (kind === "handoff") {
    const { createHandoff } = await import("@/lib/brain/repo")
    return { handoff: await createHandoff(principal, { summary: String(body.summary ?? ""), blockers: String(body.blockers ?? ""), toActorId: body.toActorId ? String(body.toActorId) : null, companyId: body.companyId ? String(body.companyId) : null }) }
  }
  if (kind === "decision") {
    const { createDecision } = await import("@/lib/brain/repo")
    return { decision: await createDecision(principal, { title: String(body.title ?? ""), detail: String(body.detail ?? ""), companyId: body.companyId ? String(body.companyId) : null }) }
  }
  throw badRequest("Say whether this is a handoff or a decision.")
})

/** The event feed, the subscriptions and the queue, for the desk's panels. */
export const PUT = route(async ({ principal }) => {
  const [events, handoffs, decisions, subscriptions] = await Promise.all([
    listBrainEvents(principal, { limit: 80 }),
    listHandoffs(principal, { status: "all", limit: 100 }),
    listDecisions(principal, { status: "all", limit: 100 }),
    listSubscriptions(principal),
  ])
  return { events, handoffs, decisions, subscriptions }
})

export const dynamic = "force-dynamic"
