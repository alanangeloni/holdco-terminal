import { CorporateDesk } from "@/components/desks/record-desks"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/corporate", <CorporateDesk />)
}
