import { investmentsRoute, readJson } from "@/lib/investments/route"
import { deleteHolding, importRows, loadPortfolio, markHistory, portfolioRollUp } from "@/lib/investments/repo"
import { parsePublicCsv, parseVentureCsv } from "@/lib/investments/csv"

/**
 * Bulk import.
 *
 * `POST` takes a CSV body and returns a preview — the parsed rows, the columns it
 * read, and every issue with its line number. Nothing is written until the same
 * payload comes back with `commit: true`, so a reader always approves the rows they
 * actually saw.
 *
 * The parse is the same function the unit tests exercise, so what a preview promises
 * is what the write does.
 */
export const POST = investmentsRoute(async ({ principal, request }) => {
  const body = await readJson<{ kind?: "public" | "venture"; csv?: string; commit?: boolean }>(request)
  const kind = body.kind === "venture" ? "venture" : "public"
  const csv = typeof body.csv === "string" ? body.csv : ""
  const preview = kind === "public" ? parsePublicCsv(csv) : parseVentureCsv(csv)
  if (!body.commit) return { preview, written: 0 }
  if (!preview.clean) {
    return { preview, written: 0, error: "Fix the reported rows before importing." }
  }
  const result = await importRows(principal, kind, preview.rows as unknown as Record<string, unknown>[])
  return { preview, ...result }
})

export const GET = investmentsRoute(async ({ principal, request }) => {
  const url = new URL(request.url)
  const kind = url.searchParams.get("kind")
  const id = url.searchParams.get("id")
  if (kind && id) {
    const history = await markHistory(principal, kind as "operating" | "public" | "venture" | "fund" | "real_asset", id)
    return { history }
  }
  const portfolio = await loadPortfolio(principal)
  return { marks: portfolio.marks }
})

export const DELETE = investmentsRoute(async ({ principal, request }) => {
  const url = new URL(request.url)
  const sleeve = url.searchParams.get("sleeve") as
    | "operating"
    | "public"
    | "venture"
    | "fund"
    | "real_asset"
    | "cash"
    | "liability"
    | null
  const id = url.searchParams.get("id")
  if (!sleeve || !id) throw new Error("Which holding?")
  await deleteHolding(principal, sleeve, id)
  const rollUp = await portfolioRollUp(principal)
  return { ok: true, rollUp }
})

export const dynamic = "force-dynamic"
