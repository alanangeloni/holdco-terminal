import { badRequest, forbidden } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { createDecision, decideDecision, getDecision, listDecisions } from "@/lib/brain/repo"
import type { DecisionStatus } from "@/lib/brain/repo"

/**
 * The decision escalation queue.
 *
 * An agent or an operator raises a decision that needs owner sign-off; the queue is
 * cleared by the owner with one of approve, reject or defer. A company member can
 * raise one on their own company but cannot sign off even their own, so the queue
 * cannot be cleared by the seat that opened it.
 */
const OUTCOMES: DecisionStatus[] = ["approved", "rejected", "deferred"]

export const GET = route(async ({ principal, request }) => {
  const id = query(request, "id")
  if (id) return { decision: await getDecision(principal, id) }
  const status = query(request, "status")
  return {
    decisions: await listDecisions(principal, {
      companyId: query(request, "companyId"),
      status: status === "pending" || status === "approved" || status === "rejected" || status === "deferred" || status === "all" ? status : "all",
    }),
  }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  return {
    decision: await createDecision(principal, {
      title: String(body.title ?? ""),
      detail: String(body.detail ?? ""),
      companyId: body.companyId ? String(body.companyId) : null,
    }),
  }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which decision?")
  const outcome = String(body.outcome ?? "")
  if (!OUTCOMES.includes(outcome as DecisionStatus)) throw forbidden("Approve, reject or defer a decision.")
  return { decision: await decideDecision(principal, id, outcome as DecisionStatus, String(body.note ?? "")) }
})

export const dynamic = "force-dynamic"
