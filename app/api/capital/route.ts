import { capitalRoute, readJson, query } from "@/lib/capital/route"
import { buildCapitalPayload, entryInterest, entryRepaid, savePool } from "@/lib/capital/repo"
import { BUCKETS, BUCKET_DEFAULTS, BUCKET_LABEL, type BucketId } from "@/lib/capital/types"
import { project, verdict } from "@/lib/capital/model"

/**
 * The capital HUD, the pool, and the deployment simulator.
 *
 * `GET` returns the whole desk: pool, summary, operator scorecard, ledger and the
 * derived ledger readings. `POST` writes the pool (dry powder and hurdles) or runs a
 * projection, so the simulator's arithmetic is the server's arithmetic — the browser
 * renders an answer it did not invent.
 */
export const GET = capitalRoute(async ({ principal }) => {
  const payload = await buildCapitalPayload(principal)
  return {
    ...payload,
    ledger: payload.ledger.map((row) => ({ ...row, interest: entryInterest(row), repaid: entryRepaid(row) })),
    buckets: BUCKETS.map((id) => ({ id, label: BUCKET_LABEL[id], defaults: BUCKET_DEFAULTS[id] })),
  }
})

export const POST = capitalRoute(async ({ principal, request }) => {
  const body = await readJson<{
    action?: string
    deployableCash?: number
    targetRoic?: number
    targetIrr?: number
    bucket?: BucketId
    amount?: number
    cashYield?: number
    growth?: number
    multiple?: number
    holdYears?: number
  }>(request)

  if (body.action === "pool") {
    const pool = await savePool(principal, {
      deployableCash: body.deployableCash,
      targetRoic: body.targetRoic,
      targetIrr: body.targetIrr,
    })
    return { pool, summary: (await buildCapitalPayload(principal)).summary }
  }

  if (body.action === "simulate") {
    const bucket = BUCKETS.includes(body.bucket as BucketId) ? (body.bucket as BucketId) : "reinvest"
    const base = BUCKET_DEFAULTS[bucket]
    const amount = Math.max(0, Number(body.amount) || 0)
    const projection = project({
      bucket,
      amount,
      cashYield: numberOr(body.cashYield, base.cashYield),
      growth: numberOr(body.growth, base.growth),
      multiple: numberOr(body.multiple, base.multiple),
      holdYears: Math.max(1, Math.round(numberOr(body.holdYears, base.holdYears))),
    })
    const pool = await buildCapitalPayload(principal)
    return {
      bucket,
      projection,
      verdict: verdict(projection, pool.pool.targetIrr, pool.pool.targetRoic),
      pool: pool.pool,
    }
  }

  return { ok: true, action: query(request, "action") ?? null }
})

function numberOr(value: unknown, fallback: number) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

export const dynamic = "force-dynamic"
