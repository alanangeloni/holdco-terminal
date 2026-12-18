import { CrmDesk } from "@/components/crm/desk"
import { gate } from "@/lib/ops/gate"

/**
 * The CRM desk.
 *
 * A company page in the gate's sense: a member may open it and is answered with
 * their own company's pipeline, accounts, board and rules, because every read behind
 * it narrows on the server. The cross-company command view is the HoldCo owner's and
 * an admin's, and it is the same page — the wall is in `lib/crm/repo.ts`, not in a
 * second route.
 */
export default async function Page() {
  return gate("/crm", <CrmDesk />)
}
