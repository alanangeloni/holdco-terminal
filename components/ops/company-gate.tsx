import { currentPrincipal } from "@/lib/db/session"
import { canSeeCompany } from "@/lib/ops/access"
import { ensureSeed } from "@/lib/ops/seed"
import { SignIn } from "@/lib/ops/gate"
import type { ReactNode } from "react"

/**
 * A company page is readable by a member of that company. Asking for a company
 * outside the wall renders the same "not yours" screen as an unknown id, so the
 * page cannot be used as an existence oracle either.
 */
export async function CompanyGate({ companyId, children }: { companyId: string; children: ReactNode }) {
  await ensureSeed()
  const principal = await currentPrincipal()
  if (!principal) return <SignIn pathname={`/companies/${companyId}`} reason="signed-out" />
  if (!canSeeCompany(principal, companyId)) {
    return <SignIn pathname={`/companies/${companyId}`} reason="walled" principalName={principal.name} />
  }
  return children
}
