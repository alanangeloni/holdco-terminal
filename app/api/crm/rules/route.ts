import { badRequest } from "@/lib/ops/access"
import { query, readJson, route } from "@/lib/ops/handler"
import {
  createRule,
  deleteRule,
  parseRuleInput,
  readCrm,
  runAllRules,
  runRule,
  updateRule,
} from "@/lib/crm/repo"

/**
 * The automation rules desk.
 *
 * `POST` with `run` names a rule to fire; `POST` with `runAll` fires every active
 * rule this principal can see. Both write the run log, which is the point of the
 * desk: the user watches a rule actually do something rather than reading a claim
 * that it would.
 */
export const GET = route(async ({ principal }) => {
  const snapshot = await readCrm(principal)
  return { rules: snapshot.rules, runs: snapshot.runs }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  if (body.runAll === true) {
    const result = await runAllRules(principal)
    return { runs: result.runs, hits: result.hits }
  }
  if (body.run) {
    const result = await runRule(principal, String(body.run))
    return { runs: result.runs, hits: result.hits }
  }
  const input = parseRuleInput(body)
  if (!input.name) throw badRequest("A rule needs a name.")
  return { rule: await createRule(principal, input) }
})

export const PATCH = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  const id = String(body.id ?? "")
  if (!id) throw badRequest("Which rule?")
  return { rule: await updateRule(principal, id, parseRuleInput(body)) }
})

export const DELETE = route(async ({ principal, request }) => {
  const id = query(request, "id")
  if (!id) throw badRequest("Which rule?")
  return deleteRule(principal, id)
})

export const dynamic = "force-dynamic"
