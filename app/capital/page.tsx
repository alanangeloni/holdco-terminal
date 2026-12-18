import { CapitalDesk } from "@/components/capital/capital-desk"
import { gate } from "@/lib/ops/gate"

/**
 * The capital allocation and ROIC desk.
 *
 * Holdco-only. The gate refuses a company member before the desk renders, and every
 * `/api/capital/*` route refuses the same caller with the same sentence, so the page
 * and its data agree about who may see the pool.
 */
export default async function Page() {
  return gate("/capital", <CapitalDesk />)
}
