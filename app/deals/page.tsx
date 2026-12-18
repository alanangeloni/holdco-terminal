import { DealsDesk } from "@/components/deals/deals-desk"
import { gate } from "@/lib/ops/gate"

/**
 * The M&A and incubation desk.
 *
 * Holdco-only. The gate refuses a company member before the desk renders, and every
 * `/api/deals/*` route refuses the same caller, so neither the pipeline nor the studio
 * is ever sent to a company-scoped browser.
 */
export default async function Page() {
  return gate("/deals", <DealsDesk />)
}
