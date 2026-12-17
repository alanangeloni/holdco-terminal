import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { createSubscription, listBrainEvents, listSubscriptions, setSubscriptionActive, deleteSubscription, logBrainEvent } from "@/lib/brain/repo"

/**
 * The webhook / event feed.
 *
 * `GET` is the live feed, narrowed to the caller's companies. `POST` publishes an
 * event, which is how an outside agent reports something onto the shared wire.
 *
 * Subscriptions are stored configuration, not delivery: this book has no outbound
 * network, so a subscription is a durable record a receiver could be pointed at. The
 * desk says that in words rather than implying a delivery that never happens.
 */
export const GET = route(async ({ principal, request }) => {
  const companyId = query(request, "companyId")
  const events = await listBrainEvents(principal, {
    companyId,
    since: query(request, "since"),
    limit: Number(query(request, "limit") ?? 80),
  })
  const subscriptions = await listSubscriptions(principal)
  return { events, subscriptions, cursor: new Date().toISOString() }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const action = String(body.action ?? "publish")
  if (action === "subscribe") {
    return { subscription: await createSubscription(principal, {
      label: String(body.label ?? ""),
      url: String(body.url ?? ""),
      companyId: body.companyId ? String(body.companyId) : null,
      kinds: Array.isArray(body.kinds) ? body.kinds.map((kind) => String(kind)) : [],
    }) }
  }
  if (action === "toggle") {
    const id = String(body.id ?? "")
    if (!id) throw badRequest("Which subscription?")
    return { subscription: await setSubscriptionActive(principal, id, Boolean(body.active)) }
  }
  if (action === "unsubscribe") {
    const id = String(body.id ?? "")
    if (!id) throw badRequest("Which subscription?")
    return await deleteSubscription(principal, id)
  }
  const message = String(body.message ?? "").trim()
  if (!message) throw badRequest("An event needs a message.")
  const id = await logBrainEvent(principal, {
    kind: String(body.kind ?? "agent.note"),
    message: message.slice(0, 500),
    companyId: body.companyId ? String(body.companyId) : null,
    payload: typeof body.payload === "object" && body.payload ? (body.payload as Record<string, unknown>) : {},
  })
  return { event: { id } }
})

export const dynamic = "force-dynamic"
