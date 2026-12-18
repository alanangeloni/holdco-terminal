import { NextResponse } from "next/server"
import { ensureSeed } from "@/lib/ops/seed"
import { resolvePrincipal } from "@/lib/db/session"
import { fail, readJson } from "@/lib/ops/handler"
import { badRequest, type Principal } from "@/lib/ops/access"
import { resolveReportScope } from "@/lib/reports/access"
import { buildFacts } from "@/lib/reports/facts"
import { buildReport } from "@/lib/reports/build"
import { renderReport } from "@/lib/reports/render"
import { isTemplateId, templateSpec } from "@/lib/reports/templates"
import type { ReportRequest, ReportTemplateId } from "@/lib/reports/types"

/**
 * The report endpoint.
 *
 * `GET` returns the same document model the studio previews, so the page a reviewer
 * inspects is the page the file contains. `POST` returns the PDF itself.
 *
 * Both paths resolve the principal and narrow the book through
 * `resolveReportScope` before a figure is read, so the company wall is settled on
 * the server. A member asking for the holdco rollup, or for a sibling company, gets
 * an unnamed `403` with no company name and no number in it.
 */

interface RawRequest {
  template?: unknown
  scope?: unknown
  period?: unknown
  recipient?: unknown
  note?: unknown
  multiples?: unknown
  format?: unknown
}

function normalize(principal: Principal, raw: RawRequest): { request: ReportRequest; template: ReportTemplateId } {
  const templateValue = typeof raw.template === "string" ? raw.template : "equity-research"
  if (!isTemplateId(templateValue)) throw badRequest("That report template does not exist.")
  const scopeValue = typeof raw.scope === "string" && raw.scope.trim() ? raw.scope.trim() : undefined
  const resolved = resolveReportScope(principal, scopeValue)
  const period = typeof raw.period === "string" && /^\d{4}-\d{2}$/.test(raw.period) ? raw.period : undefined
  const multiples = normalizeMultiples(raw.multiples)
  return {
    template: templateValue,
    request: {
      template: templateValue,
      scope: resolved.scope,
      period: period ?? null,
      recipient: typeof raw.recipient === "string" ? raw.recipient.slice(0, 140) : null,
      note: typeof raw.note === "string" ? raw.note.slice(0, 400) : null,
      multiples,
    },
  }
}

function normalizeMultiples(value: unknown): { min: number; max: number } | null {
  if (!value || typeof value !== "object") return null
  const record = value as { min?: unknown; max?: unknown }
  const min = typeof record.min === "number" && Number.isFinite(record.min) ? record.min : null
  const max = typeof record.max === "number" && Number.isFinite(record.max) ? record.max : null
  if (min === null || max === null) return null
  const low = Math.max(0.5, Math.min(40, min))
  const high = Math.max(0.5, Math.min(40, max))
  return { min: Math.min(low, high), max: Math.max(low, high) }
}

async function principalOrThrow(request: Request) {
  return resolvePrincipal(request)
}

/** The document model, for the studio's live preview. */
export async function GET(request: Request) {
  try {
    await ensureSeed()
    const principal = await principalOrThrow(request)
    const url = new URL(request.url)
    const { request: spec } = normalize(principal, {
      template: url.searchParams.get("template") ?? undefined,
      scope: url.searchParams.get("scope") ?? undefined,
      period: url.searchParams.get("period") ?? undefined,
      recipient: url.searchParams.get("recipient") ?? undefined,
      note: url.searchParams.get("note") ?? undefined,
      multiples: parseMultiplesParam(url.searchParams.get("multiples")),
    })
    const resolved = resolveReportScope(principal, spec.scope)
    const facts = buildFacts(resolved.book, resolved.scope, spec.period)
    const doc = buildReport(facts, spec)
    return NextResponse.json({
      meta: doc.meta,
      pages: doc.pages,
      pageCount: doc.pages.length,
      template: templateSpec(spec.template),
    })
  } catch (error) {
    return fail(error)
  }
}

/** The file itself. */
export async function POST(request: Request) {
  try {
    await ensureSeed()
    const principal = await principalOrThrow(request)
    const raw = await readJson<RawRequest>(request)
    const { request: spec } = normalize(principal, raw)
    const resolved = resolveReportScope(principal, spec.scope)
    const facts = buildFacts(resolved.book, resolved.scope, spec.period)
    const doc = buildReport(facts, spec)
    const bytes = renderReport(doc)
    const filename = `${doc.meta.fileBase}.pdf`
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${filename}"`,
        "content-length": String(bytes.byteLength),
        "cache-control": "no-store",
        // The filename the studio reads to name the download.
        "x-report-filename": filename,
      },
    })
  } catch (error) {
    return fail(error)
  }
}

function parseMultiplesParam(value: string | null) {
  if (!value) return null
  const match = /^\s*([0-9]+(?:\.[0-9]+)?)\s*(?:-|–|to|,)\s*([0-9]+(?:\.[0-9]+)?)\s*$/.exec(value)
  if (!match) return null
  return { min: Number(match[1]), max: Number(match[2]) }
}

export const dynamic = "force-dynamic"
