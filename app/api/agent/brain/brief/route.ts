import { agentRoute, query } from "@/lib/ops/handler"
import { buildBriefing } from "@/lib/brain/repo"
import { badRequest } from "@/lib/ops/access"

/**
 * The briefing packet, for an agent token.
 *
 * The same packet the browser desk reads, reached with `Authorization: Bearer hct_…`.
 * `agentRoute` insists on a token rather than a cookie, so an agent's own `companyIds`
 * is the whole story: the packet is narrowed in `buildBriefing` from the principal, and
 * a company outside the wall is simply not in it.
 *
 * `companyId` may narrow the packet further, inside the wall only.
 */
export const GET = agentRoute(async ({ principal, request }) => {
  const packet = await buildBriefing(principal)
  const companyId = query(request, "companyId")
  if (!companyId) return packet
  const scoped = packet.companies.find((company) => company.id === companyId)
  if (!scoped) throw badRequest("That company is not in this packet.")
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

export const dynamic = "force-dynamic"
