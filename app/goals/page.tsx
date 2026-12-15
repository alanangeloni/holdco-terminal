import { GoalsDesk } from "@/components/desks/goals-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/goals", <GoalsDesk />)
}
