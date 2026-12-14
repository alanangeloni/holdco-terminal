import { OperatorDesk } from "@/components/desks/operator-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/week", <OperatorDesk />)
}
