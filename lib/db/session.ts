import { and, eq, gt } from "drizzle-orm"
import { getDb } from "@/lib/db/client"
import { agentTokens, actors, memberships, opsSessions } from "@/lib/db/schema"
import { notFound, unauthorized, type Principal } from "@/lib/ops/access"
import { hashToken, readBearer } from "@/lib/ops/tokens"
import type { AccessRole, ActorKind } from "@/lib/ops/types"

export const SESSION_COOKIE = "holdco_ops_session"
const SESSION_DAYS = 14

export function readCookie(header: string | null, name: string) {
  if (!header) return null
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=")
    if (key === name) return decodeURIComponent(rest.join("="))
  }
  return null
}

export async function principalFor(actorId: string, via: Principal["via"]): Promise<Principal> {
  const db = await getDb()
  const [row] = await db.select().from(actors).where(eq(actors.id, actorId))
  if (!row) throw notFound("That account is not on the roster.")
  if (row.archivedAt) throw unauthorized("That account has been archived.")
  const members = await db.select().from(memberships).where(eq(memberships.actorId, actorId))
  return {
    actorId: row.id,
    name: row.name,
    kind: row.kind as ActorKind,
    role: row.accessRole as AccessRole,
    companyIds: members.map((member) => member.companyId),
    via,
  }
}

export async function startSession(actorId: string) {
  const principal = await principalFor(actorId, "session")
  const db = await getDb()
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("")
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000)
  await db.insert(opsSessions).values({ id, actorId: principal.actorId, expiresAt: expires })
  return { id, principal, expires }
}

export async function endSession(id: string) {
  const db = await getDb()
  await db.delete(opsSessions).where(eq(opsSessions.id, id))
}

export async function principalFromSession(sessionId: string | undefined | null): Promise<Principal | null> {
  if (!sessionId) return null
  const db = await getDb()
  const [row] = await db
    .select()
    .from(opsSessions)
    .where(and(eq(opsSessions.id, sessionId), gt(opsSessions.expiresAt, new Date())))
  if (!row) return null
  try {
    return await principalFor(row.actorId, "session")
  } catch {
    return null
  }
}

/** `Authorization: Bearer hct_…` for agents calling the check-in API. */
export async function principalFromToken(header: string | null): Promise<Principal> {
  const plaintext = readBearer(header)
  if (!plaintext) throw unauthorized("Send an agent token as `Authorization: Bearer hct_…`.")
  const db = await getDb()
  const hash = hashToken(plaintext)
  const [row] = await db.select().from(agentTokens).where(eq(agentTokens.tokenHash, hash))
  if (!row) throw unauthorized("That token is not recognised.")
  if (row.revoked || row.revokedAt) throw unauthorized("That token has been revoked.")
  await db.update(agentTokens).set({ lastUsedAt: new Date() }).where(eq(agentTokens.id, row.id))
  return principalFor(row.actorId, "token")
}

/** Route handlers accept either a browser session or an agent token. */
export async function resolvePrincipal(request: Request): Promise<Principal> {
  const header = request.headers.get("authorization")
  if (header?.toLowerCase().startsWith("bearer ")) return principalFromToken(header)
  const principal = await principalFromSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE))
  if (!principal) throw unauthorized("Pick a demo user to continue.")
  return principal
}

/** Server-rendered pages read the session cookie from the request context. */
export async function currentPrincipal(): Promise<Principal | null> {
  const { cookies } = await import("next/headers")
  const jar = await cookies()
  return principalFromSession(jar.get(SESSION_COOKIE)?.value)
}

/** The demo switcher lists these; there are no passwords anywhere in the flow. */
export async function demoAccounts() {
  const db = await getDb()
  const rows = await db.select().from(actors).orderBy(actors.kind, actors.name)
  const members = await db.select().from(memberships)
  return rows
    .filter((row) => !row.archivedAt)
    .map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind as ActorKind,
      role: row.accessRole as AccessRole,
      jobTitle: row.jobTitle,
      platform: row.platform,
      companyIds: members.filter((member) => member.actorId === row.id).map((member) => member.companyId),
    }))
}
