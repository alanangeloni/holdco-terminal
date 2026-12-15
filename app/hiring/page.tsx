import { HiringDesk } from "@/components/desks/hiring-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/hiring", <HiringDesk />)
}
