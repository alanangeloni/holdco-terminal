import { HoldingsDesk } from "@/components/desks/holdings-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/holdings", <HoldingsDesk />)
}
