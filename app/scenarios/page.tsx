import { ScenariosDesk } from "@/components/desks/scenarios-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/scenarios", <ScenariosDesk />)
}
