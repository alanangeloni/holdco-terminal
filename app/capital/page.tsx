import { CapitalDesk } from "@/components/desks/capital-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/capital", <CapitalDesk />)
}
