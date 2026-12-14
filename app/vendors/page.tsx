import { PayablesDesk } from "@/components/desks/finance-desks"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/vendors", <PayablesDesk />)
}
