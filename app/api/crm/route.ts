import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import { createAccount, parseAccountInput, readCrm, updateAccount } from "@/lib/crm/repo"

/**
 * The CRM snapshot.
 *
 * One call returns the whole desk — accounts, contacts, deals, activity, the board,
 * the rules, the run log and the computed metrics — already narrowed to the
 * principal. There is no company parameter a member could use to widen it: the
 * scope is the session's, and `companyId` only ever narrows within it.
 */
export const GET = route(async ({ principal, request }) => {
  const companyId = query(request, "companyId")
  const snapshot = await readCrm(principal, { companyId })
  return snapshot
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const input = parseAccountInput(body)
  if (!input.name) throw badRequest("An account needs a name.")
  return { account: await createAccount(principal, input) }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which account?")
  return { account: await updateAccount(principal, id, parseAccountInput(body)) }
})

export const dynamic = "force-dynamic"
