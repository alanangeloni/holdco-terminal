import { NextResponse } from "next/server"
import { OpsError } from "@/lib/ops/access"
import { principalFromSession, readCookie, SESSION_COOKIE } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import {
  createConversation,
  deleteConversation,
  listConversations,
  listMessages,
  renameConversation,
} from "@/lib/bi/store"

/**
 * Conversation history for the BI desk, scoped to the signed-in account.
 * Every handler resolves the principal from the session cookie and passes it to
 * the store, so one user's conversation id is never readable by another.
 */

async function principalFor(request: Request) {
  await ensureSeed()
  const principal = await principalFromSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE))
  if (!principal) throw new OpsError(401, "Sign in to keep a history.", "unauthorized")
  return principal
}

function fail(error: unknown) {
  if (error instanceof OpsError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  const message = error instanceof Error ? error.message : "Something went wrong."
  return NextResponse.json({ error: message, code: "error" }, { status: 500 })
}

export async function GET(request: Request) {
  try {
    const principal = await principalFor(request)
    const url = new URL(request.url)
    const conversationId = url.searchParams.get("id")
    if (conversationId) {
      const messages = await listMessages(principal, conversationId)
      return NextResponse.json({ conversationId, messages })
    }
    const conversations = await listConversations(principal)
    return NextResponse.json({ conversations })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    const principal = await principalFor(request)
    const body = (await request.json().catch(() => ({}))) as { title?: string }
    const conversation = await createConversation(principal, body.title ?? "New conversation")
    return NextResponse.json({ conversation })
  } catch (error) {
    return fail(error)
  }
}

export async function PATCH(request: Request) {
  try {
    const principal = await principalFor(request)
    const body = (await request.json().catch(() => ({}))) as { id?: string; title?: string }
    if (!body.id) return NextResponse.json({ error: "Which conversation?", code: "bad_request" }, { status: 400 })
    const conversation = await renameConversation(principal, body.id, body.title ?? "")
    if (!conversation) return NextResponse.json({ error: "That conversation is not yours.", code: "not_found" }, { status: 404 })
    return NextResponse.json({ conversation })
  } catch (error) {
    return fail(error)
  }
}

export async function DELETE(request: Request) {
  try {
    const principal = await principalFor(request)
    const url = new URL(request.url)
    const id = url.searchParams.get("id")
    if (!id) return NextResponse.json({ error: "Which conversation?", code: "bad_request" }, { status: 400 })
    const removed = await deleteConversation(principal, id)
    if (!removed) return NextResponse.json({ error: "That conversation is not yours.", code: "not_found" }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (error) {
    return fail(error)
  }
}

export const dynamic = "force-dynamic"
