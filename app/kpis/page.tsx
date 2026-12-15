import { KpisDesk } from "@/components/desks/kpis-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/kpis", <KpisDesk />)
}
