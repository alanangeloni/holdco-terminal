import type { ReactNode } from "react"
import Link from "next/link"
import { currentPrincipal } from "@/lib/db/session"
import { canOpenPage, pageScopeFor } from "@/lib/ops/access"
import { ensureSeed } from "@/lib/ops/seed"

/**
 * Server-side page gate. The nav hides what a member may not open, but the gate is
 * what actually stops a URL being typed in — and it runs before the desk renders,
 * so no holdco figure is ever sent to a company-scoped browser.
 */
export async function gate(pathname: string, element: ReactNode) {
  await ensureSeed()
  const principal = await currentPrincipal()
  if (!principal) return <SignIn pathname={pathname} reason="signed-out" />
  if (!canOpenPage(principal, pathname)) return <SignIn pathname={pathname} reason="walled" principalName={principal.name} />
  return element
}

export function SignIn({ pathname, reason, principalName }: { pathname: string; reason: "signed-out" | "walled"; principalName?: string }) {
  const scope = pageScopeFor(pathname)
  return (
    <div className="flex min-h-full items-start justify-center p-6">
      <div className="w-full max-w-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <div className="font-mono text-[10px] tracking-[0.18em] text-amber uppercase">
            {reason === "walled" ? "Access wall" : "Choose a demo user"}
          </div>
          <h1 className="mt-1 text-lg font-medium">
            {reason === "walled" ? "This desk is holdco-only" : "Sign in to the terminal"}
          </h1>
        </div>
        <div className="grid gap-3 p-4 text-xs">
          {reason === "walled" ? (
            <>
              <p className="text-muted-foreground">
                {principalName ?? "This account"} is a company member, so {pathname} ({scope}) is outside their wall. The desk, the rollup
                and the books behind it are never sent to a company-scoped session.
              </p>
              <p className="text-muted-foreground">
                Switch to a holdco owner or admin to read it. Nothing is deleted — the wall only hides.
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">
              This demo has no passwords. Pick a person or agent on the roster; the session lasts two weeks. Holdco owners and admins see
              everything. Company members only see the companies they belong to.
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Link className="border border-amber bg-amber px-2.5 py-1 font-mono text-[10px] tracking-wider text-primary-foreground uppercase" href="/switch">
              Open the user switcher
            </Link>
            <Link className="border border-border px-2.5 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase" href="/operations/team">
              Team and members
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
