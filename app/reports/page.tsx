import { currentPrincipal } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import { availableScopes } from "@/lib/reports/access"
import { ReportsStudio } from "@/components/reports/studio"
import { SignIn } from "@/lib/ops/gate"

/**
 * The Reports & Dossiers studio.
 *
 * The page resolves the principal on the server and passes the scopes it may pick,
 * so a company member is offered only their own company. The download endpoint
 * refuses anything wider independently, which is what makes the wall a wall rather
 * than a hidden option.
 */
export default async function Page({ searchParams }: PageProps<"/reports">) {
  await ensureSeed()
  const principal = await currentPrincipal()
  if (!principal) return <SignIn pathname="/reports" reason="signed-out" />
  const scopes = availableScopes(principal)
  if (!scopes.holdco && scopes.companies.length === 0) {
    return <SignIn pathname="/reports" reason="walled" principalName={principal.name} />
  }
  const params = await searchParams
  const requested = typeof params.scope === "string" ? params.scope : undefined
  const initial =
    requested && (requested === "holdco" ? scopes.holdcoWide : scopes.companies.some((company) => company.id === requested))
      ? requested
      : undefined
  return <ReportsStudio scopes={scopes} initialScope={initial} />
}
