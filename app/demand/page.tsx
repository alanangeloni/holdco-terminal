import { CustomerDesk } from "@/components/desks/customer-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/demand", <CustomerDesk />)
}
