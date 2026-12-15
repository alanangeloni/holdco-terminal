import { NextResponse } from "next/server"
import { fail } from "@/lib/ops/handler"
import { currentPrincipal } from "@/lib/db/session"
import { booksError, assertBooksCompany } from "@/lib/books/access"
import { ensureBooksSeed } from "@/lib/books/ensure"
import { readReceipt } from "@/lib/books/expenses"

/**
 * Read a stored receipt back.
 *
 * The wall is checked first, then the path is resolved against this company's own
 * receipt folder, so a crafted path cannot reach a file outside it. The bytes come
 * from disk; nothing is proxied to a hosted store.
 */
export async function GET(request: Request) {
  try {
    await ensureBooksSeed()
    const principal = await currentPrincipal()
    if (!principal) throw booksError(401, "Pick a demo user to continue.", "unauthorized")
    const url = new URL(request.url)
    const companyId = url.searchParams.get("companyId") ?? ""
    const path = url.searchParams.get("path") ?? ""
    if (!companyId || !path) throw booksError(400, "Which receipt?", "bad_request")
    await assertBooksCompany(principal, companyId)
    const bytes = await readReceipt(companyId, path)
    const name = path.split("/").pop() ?? "receipt"
    const type = name.toLowerCase().endsWith(".pdf") ? "application/pdf" : name.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg"
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": type,
        "content-disposition": `inline; filename="${name.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
        "cache-control": "private, no-store",
      },
    })
  } catch (error) {
    return fail(error)
  }
}

export const dynamic = "force-dynamic"
