import { InvestmentsDesk } from "@/components/investments/desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/investments", <InvestmentsDesk />)
}
