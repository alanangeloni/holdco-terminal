import { RoutinesDesk } from "@/components/desks/routines-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/routines", <RoutinesDesk />)
}
