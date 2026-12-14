import { OriginationDesk } from "@/components/desks/origination-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/ideas", <OriginationDesk />)
}
